import crypto from 'node:crypto';
import { getDb } from '../db.ts';
import { writeAuditLog } from '../audit.ts';

export interface DetectionSummary {
  airportCode: string;
  scannedAt: string;
  createdDisruptions: number;
  findings: Array<{ category: string; severity: string; title: string; detail: string }>;
}

export function runDisruptionDetection(airportCode: string, actorEmail: string, actorUserId?: string): DetectionSummary {
  const db = getDb();
  const now = new Date().toISOString();
  const findings: DetectionSummary['findings'] = [];
  let created = 0;

  const insertIfNew = (
    flightId: string | null,
    title: string,
    category: string,
    severity: string,
    affectedPassengers: number,
    summary: string
  ) => {
    const exists = db
      .prepare(`SELECT id FROM disruptions WHERE airport_code = ? AND title = ? AND status != 'RESOLVED'`)
      .get(airportCode, title);
    findings.push({ category, severity, title, detail: summary });
    if (!exists) {
      db.prepare(`
        INSERT INTO disruptions (
          id, airport_code, flight_id, title, category, severity, status,
          affected_passengers, summary, data_source, detected_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, 'SIMULATED', ?, ?)
      `).run(
        `${airportCode}-DET-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        airportCode,
        flightId,
        title,
        category,
        severity,
        affectedPassengers,
        summary,
        now,
        now
      );
      created += 1;
    }
  };

  // 1. Flight delay & cancellation scan
  const delayedFlights = db.prepare(`
    SELECT id, flight_number, status, delay_minutes, passenger_count, gate_code
    FROM flights WHERE airport_code = ? AND (status = 'CANCELLED' OR delay_minutes >= 35)
  `).all(airportCode) as Array<{
    id: string;
    flight_number: string;
    status: string;
    delay_minutes: number;
    passenger_count: number;
    gate_code: string | null;
  }>;

  for (const f of delayedFlights) {
    if (f.status === 'CANCELLED') {
      insertIfNew(
        f.id,
        `Cancellation impact — ${f.flight_number}`,
        'TECHNICAL',
        'HIGH',
        f.passenger_count,
        `${f.flight_number} is cancelled with ${f.passenger_count} booked passengers requiring rebooking and baggage offload.`
      );
    } else if (f.delay_minutes >= 55) {
      insertIfNew(
        f.id,
        `Severe delay — ${f.flight_number} (+${f.delay_minutes}m)`,
        'ATC_HOLD',
        'HIGH',
        f.passenger_count,
        `${f.flight_number} exceeds 55-minute delay threshold on gate ${f.gate_code || 'TBD'}.`
      );
    }
  }

  // 2. Gate overlap detection (multiple delayed/active flights sharing the same stand)
  const gateClashes = db.prepare(`
    SELECT gate_code, COUNT(*) AS cnt, GROUP_CONCAT(flight_number, ', ') AS flts, SUM(passenger_count) AS pax
    FROM flights
    WHERE airport_code = ? AND gate_code IS NOT NULL AND status IN ('DELAYED', 'ON_TIME', 'BOARDING')
    GROUP BY gate_code
    HAVING COUNT(*) > 1
  `).all(airportCode) as Array<{ gate_code: string; cnt: number; flts: string; pax: number }>;

  for (const g of gateClashes) {
    insertIfNew(
      null,
      `Stand contention on ${g.gate_code}`,
      'GATE_CONFLICT',
      'MEDIUM',
      g.pax || 0,
      `Flights ${g.flts} share stand ${g.gate_code}; verify turnaround separation window.`
    );
  }

  // 3. Crew duty-time threshold scan (>= 90% of limit)
  const fatiguedCrew = db.prepare(`
    SELECT full_name, employee_code, role, duty_hours_used, duty_hours_limit
    FROM crew_members
    WHERE airport_code = ? AND duty_hours_used >= duty_hours_limit * 0.9
  `).all(airportCode) as Array<{
    full_name: string;
    employee_code: string;
    role: string;
    duty_hours_used: number;
    duty_hours_limit: number;
  }>;

  if (fatiguedCrew.length > 0) {
    insertIfNew(
      null,
      `Crew duty-limit alert (${fatiguedCrew.length} staff)`,
      'CREW_SHORTAGE',
      fatiguedCrew.length >= 2 ? 'HIGH' : 'MEDIUM',
      0,
      `${fatiguedCrew.map((c) => `${c.employee_code} (${c.duty_hours_used}/${c.duty_hours_limit}h)`).join(', ')} approaching mandatory rest limit.`
    );
  }

  // 4. Baggage transfer risk scan
  const bagRisks = db.prepare(`
    SELECT COUNT(*) AS cnt FROM baggage_items
    WHERE airport_code = ? AND status = 'TRANSFER_RISK'
  `).get(airportCode) as { cnt: number };

  if (bagRisks.cnt > 0) {
    insertIfNew(
      null,
      `Baggage transfer risk (${bagRisks.cnt} bags)`,
      'BAGGAGE',
      bagRisks.cnt >= 2 ? 'MEDIUM' : 'LOW',
      bagRisks.cnt,
      `${bagRisks.cnt} checked bag(s) flagged TRANSFER_RISK due to compressed connection windows.`
    );
  }

  writeAuditLog({
    actorUserId,
    actorEmail,
    airportCode,
    action: 'DISRUPTION_SCAN_EXECUTED',
    entityType: 'DISRUPTION',
    entityId: airportCode,
    details: { findingsCount: findings.length, newlyCreated: created },
  });

  return {
    airportCode,
    scannedAt: now,
    createdDisruptions: created,
    findings,
  };
}

export type ScenarioKind = 'WEATHER_IFR' | 'DELAY_WAVE' | 'GATE_OUTAGE' | 'RESOLVE_ACTIVE';

export function simulateScenario(
  airportCode: string,
  scenario: ScenarioKind,
  actorEmail: string,
  actorUserId?: string
): { summary: string; detection: DetectionSummary } {
  const db = getDb();
  const now = new Date().toISOString();
  let summary = '';

  if (scenario === 'WEATHER_IFR') {
    db.prepare(`
      UPDATE airports
      SET runway_status = 'REDUCED_CAPACITY', weather_mode = 'IFR',
          operational_notes = 'Simulated convective weather alert: IFR separation active; arrival wave slowed.',
          updated_at = ?
      WHERE iata_code = ?
    `).run(now, airportCode);
    db.prepare(`
      UPDATE flights
      SET status = 'DELAYED', delay_minutes = delay_minutes + 35, updated_at = ?
      WHERE airport_code = ? AND status = 'ON_TIME' AND id IN (
        SELECT id FROM flights WHERE airport_code = ? AND status = 'ON_TIME' LIMIT 2
      )
    `).run(now, airportCode, airportCode);
    summary = `Simulated IFR weather event at ${airportCode}: runway reduced capacity and 2 on-time flights delayed +35m.`;
  } else if (scenario === 'DELAY_WAVE') {
    db.prepare(`
      UPDATE flights
      SET status = 'DELAYED', delay_minutes = CASE WHEN delay_minutes < 45 THEN 45 ELSE delay_minutes + 20 END, updated_at = ?
      WHERE airport_code = ? AND id IN (
        SELECT id FROM flights WHERE airport_code = ? AND status IN ('ON_TIME', 'DELAYED') LIMIT 3
      )
    `).run(now, airportCode, airportCode);
    db.prepare(`
      UPDATE passengers SET connection_status = 'AT_RISK', updated_at = ?
      WHERE airport_code = ? AND connection_flight_id IS NOT NULL AND connection_status = 'OK'
    `).run(now, airportCode);
    summary = `Simulated cascading delay wave across 3 flights at ${airportCode}.`;
  } else if (scenario === 'GATE_OUTAGE') {
    db.prepare(`
      UPDATE gates SET status = 'MAINTENANCE', updated_at = ?
      WHERE airport_code = ? AND id IN (
        SELECT id FROM gates WHERE airport_code = ? AND status = 'AVAILABLE' LIMIT 1
      )
    `).run(now, airportCode, airportCode);
    summary = `Simulated temporary stand maintenance outage removing 1 available gate at ${airportCode}.`;
  } else if (scenario === 'RESOLVE_ACTIVE') {
    db.prepare(`UPDATE disruptions SET status = 'RESOLVED', updated_at = ? WHERE airport_code = ? AND status = 'ACTIVE'`).run(
      now,
      airportCode
    );
    db.prepare(`
      UPDATE airports SET runway_status = 'OPERATIONAL', weather_mode = 'VFR', updated_at = ?
      WHERE iata_code = ?
    `).run(now, airportCode);
    summary = `Marked active disruptions resolved and restored ${airportCode} runway status to OPERATIONAL.`;
  }

  writeAuditLog({
    actorUserId,
    actorEmail,
    airportCode,
    action: `SCENARIO_${scenario}`,
    entityType: 'SIMULATION',
    entityId: airportCode,
    details: { summary, dataSource: 'SIMULATED' },
  });

  const detection = runDisruptionDetection(airportCode, actorEmail, actorUserId);
  return { summary, detection };
}
