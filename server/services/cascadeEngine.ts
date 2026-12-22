import { getDb } from '../db.ts';
import { writeAuditLog } from '../audit.ts';
import { fetchLiveAirspaceSnapshot } from './externalFeeds.ts';

export interface CascadeSimulationInput {
  targetFlightId?: string;
  addedDelayMinutes?: number;
  runwayCapacityPct?: number;
  closedGatesCount?: number;
}

export interface CascadeRippleNode {
  id: string;
  kind: 'FLIGHT' | 'TAIL' | 'GATE' | 'CREW' | 'BAGGAGE' | 'PAX';
  label: string;
  sublabel: string;
  severity: 'NOMINAL' | 'WARNING' | 'CRITICAL';
  impactMinutes?: number;
}

export interface CascadeRippleEdge {
  from: string;
  to: string;
  reason: string;
}

export interface CascadeMitigationOption {
  id: string;
  type: 'GATE_SWAP' | 'CREW_STANDBY' | 'SLOT_RECOVERY';
  title: string;
  detail: string;
  estimatedMinutesSaved: number;
  estimatedCostSavedInr: number;
  payload: {
    flightId?: string;
    newGateCode?: string;
    crewId?: string;
    targetDelayMinutes?: number;
  };
}

export interface CascadeSimulationResult {
  airportCode: string;
  generatedAt: string;
  baselineFlight: {
    id: string;
    flightNumber: string;
    airline: string;
    route: string;
    gateCode: string | null;
    status: string;
    baseDelayMinutes: number;
    simulatedTotalDelayMinutes: number;
    passengerCount: number;
  } | null;
  inputs: {
    addedDelayMinutes: number;
    runwayCapacityPct: number;
    closedGatesCount: number;
  };
  metrics: {
    downstreamFlightsHit: number;
    totalPassengersExposed: number;
    missedConnectionsCount: number;
    transferRiskBagsCount: number;
    fdtlCrewBreachesCount: number;
    gateConflictsCount: number;
    estimatedExposureInr: number;
    recoverableInr: number;
  };
  nodes: CascadeRippleNode[];
  edges: CascadeRippleEdge[];
  mitigations: CascadeMitigationOption[];
}

export interface TurnaroundFlightStage {
  flightId: string;
  flightNumber: string;
  airline: string;
  direction: 'ARRIVAL' | 'DEPARTURE';
  route: string;
  aircraftType: string;
  gateCode: string | null;
  scheduledTime: string;
  estimatedTime: string;
  delayMinutes: number;
  status: string;
  turnaroundTargetMin: number;
  projectedTurnaroundMin: number;
  slackMinutes: number;
  slackState: 'NOMINAL' | 'TIGHT' | 'CRITICAL';
  stages: Array<{
    name: 'Deplane' | 'Fuel & Clean' | 'Bags & Catering' | 'Boarding';
    durationMin: number;
    status: 'DONE' | 'ACTIVE' | 'DELAYED' | 'QUEUED';
  }>;
}

export interface ShiftBriefingPayload {
  airportCode: string;
  icaoCode: string;
  airportName: string;
  generatedAt: string;
  weatherSummary: {
    flightCategory: string;
    rawMetar: string | null;
    windLabel: string;
    visibilityKm: number | null;
    dataSource: string;
  };
  watchMetrics: {
    totalFlights: number;
    delayedFlights: number;
    activeDisruptions: number;
    criticalDisruptions: number;
    pendingRecoveryPlans: number;
    unackedInstructions: number;
    transferRiskBags: number;
    fdtlNearLimitCrew: number;
    availableGates: number;
    totalGates: number;
  };
  turnarounds: TurnaroundFlightStage[];
  criticalAlerts: Array<{
    id: string;
    severity: string;
    title: string;
    flightNumber: string | null;
    affectedPassengers: number;
  }>;
  pendingPlans: Array<{
    id: string;
    title: string;
    priority: string;
    createdAt: string;
  }>;
  unackedClearances: Array<{
    id: string;
    flightNumber: string;
    instructionType: string;
    priority: string;
    message: string;
    createdAt: string;
  }>;
  lastHandover: {
    actorEmail: string;
    createdAt: string;
    note: string;
    shiftLabel: string;
  } | null;
}

interface FlightRow {
  id: string;
  flight_number: string;
  airline: string;
  direction: 'ARRIVAL' | 'DEPARTURE';
  origin_code: string;
  destination_code: string;
  aircraft_type: string;
  gate_code: string | null;
  scheduled_hour: number;
  scheduled_time: string;
  estimated_time: string;
  status: string;
  delay_minutes: number;
  passenger_count: number;
}

interface GateRow {
  id: string;
  terminal: string;
  gate_code: string;
  stand_type: string;
  status: string;
}

interface CrewRow {
  id: string;
  employee_code: string;
  full_name: string;
  role: string;
  availability: string;
  duty_hours_used: number;
  duty_hours_limit: number;
}

function toMinutes(hhmm: string, fallbackHour: number): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return fallbackHour * 60;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function simulateCascadeRipple(
  airportCode: string,
  input: CascadeSimulationInput
): CascadeSimulationResult {
  const db = getDb();
  const addedDelayMinutes = Math.max(0, Math.min(180, Math.round(Number(input.addedDelayMinutes ?? 45))));
  const runwayCapacityPct = Math.max(40, Math.min(100, Math.round(Number(input.runwayCapacityPct ?? 100))));
  const closedGatesCount = Math.max(0, Math.min(6, Math.round(Number(input.closedGatesCount ?? 0))));

  const flights = db
    .prepare(
      `SELECT * FROM flights WHERE airport_code = ? AND status != 'CANCELLED' ORDER BY scheduled_hour ASC, scheduled_time ASC`
    )
    .all(airportCode) as unknown as FlightRow[];

  const gates = db
    .prepare(`SELECT * FROM gates WHERE airport_code = ? ORDER BY gate_code ASC`)
    .all(airportCode) as unknown as GateRow[];

  const crew = db
    .prepare(`SELECT * FROM crew_members WHERE airport_code = ? ORDER BY duty_hours_used DESC`)
    .all(airportCode) as unknown as CrewRow[];

  const aircraftList = db
    .prepare(`SELECT * FROM aircraft WHERE airport_code = ?`)
    .all(airportCode) as Array<Record<string, unknown>>;

  const atRiskBags = db
    .prepare(
      `SELECT b.*, f.flight_number FROM baggage_items b LEFT JOIN flights f ON f.id = b.flight_id WHERE b.airport_code = ?`
    )
    .all(airportCode) as Array<Record<string, unknown>>;

  const passengers = db
    .prepare(`SELECT * FROM passengers WHERE airport_code = ?`)
    .all(airportCode) as Array<Record<string, unknown>>;

  const targetFlight =
    (input.targetFlightId
      ? flights.find((f) => f.id === input.targetFlightId)
      : undefined) ||
    [...flights].sort((a, b) => b.delay_minutes - a.delay_minutes)[0] ||
    null;

  if (!targetFlight) {
    return {
      airportCode,
      generatedAt: new Date().toISOString(),
      baselineFlight: null,
      inputs: { addedDelayMinutes, runwayCapacityPct, closedGatesCount },
      metrics: {
        downstreamFlightsHit: 0,
        totalPassengersExposed: 0,
        missedConnectionsCount: 0,
        transferRiskBagsCount: 0,
        fdtlCrewBreachesCount: 0,
        gateConflictsCount: 0,
        estimatedExposureInr: 0,
        recoverableInr: 0,
      },
      nodes: [],
      edges: [],
      mitigations: [],
    };
  }

  const runwayPenaltyMin = runwayCapacityPct < 100 ? Math.round(((100 - runwayCapacityPct) / 100) * 42) : 0;
  const simulatedTotalDelay = targetFlight.delay_minutes + addedDelayMinutes + runwayPenaltyMin;
  const rootScheduledMin = toMinutes(targetFlight.scheduled_time, targetFlight.scheduled_hour);
  const rootNewMin = rootScheduledMin + simulatedTotalDelay;

  const nodes: CascadeRippleNode[] = [];
  const edges: CascadeRippleEdge[] = [];

  const rootNodeId = `flt-${targetFlight.id}`;
  nodes.push({
    id: rootNodeId,
    kind: 'FLIGHT',
    label: targetFlight.flight_number,
    sublabel: `${targetFlight.origin_code}→${targetFlight.destination_code} · +${simulatedTotalDelay}m`,
    severity: simulatedTotalDelay >= 60 ? 'CRITICAL' : simulatedTotalDelay >= 20 ? 'WARNING' : 'NOMINAL',
    impactMinutes: simulatedTotalDelay,
  });

  // Linked aircraft tail
  const assignedTail = aircraftList.find((a) => String(a.assigned_flight_id || '') === targetFlight.id);
  const tailNodeId = assignedTail ? `tail-${String(assignedTail.id)}` : `tail-virtual-${targetFlight.id}`;
  nodes.push({
    id: tailNodeId,
    kind: 'TAIL',
    label: assignedTail ? String(assignedTail.registration) : `${targetFlight.aircraft_type} Tail`,
    sublabel: assignedTail ? `${String(assignedTail.model)} · ${String(assignedTail.status)}` : 'Turnaround rotation',
    severity: simulatedTotalDelay >= 45 ? 'WARNING' : 'NOMINAL',
  });
  edges.push({
    from: rootNodeId,
    to: tailNodeId,
    reason: `+${simulatedTotalDelay}m late block-in`,
  });

  // Find downstream flights impacted by same gate turnaround window or runway throttling
  const closedSet = new Set(gates.slice(0, closedGatesCount).map((g) => g.gate_code));
  const downstreamFlights = flights.filter((f) => {
    if (f.id === targetFlight.id) return false;
    const fMin = toMinutes(f.scheduled_time, f.scheduled_hour);
    const sameGateConflict =
      targetFlight.gate_code &&
      f.gate_code === targetFlight.gate_code &&
      fMin >= rootScheduledMin &&
      fMin <= rootNewMin + 45;
    const gateClosedConflict = Boolean(f.gate_code && closedSet.has(f.gate_code));
    const runwayWaveImpact = runwayCapacityPct <= 70 && fMin >= rootScheduledMin && fMin <= rootScheduledMin + 120;
    return sameGateConflict || gateClosedConflict || runwayWaveImpact;
  });

  // Ensure at least realistic tail-turnaround wave if severe delay added
  if (downstreamFlights.length === 0 && simulatedTotalDelay >= 35) {
    const nextFlight = flights.find((f) => {
      if (f.id === targetFlight.id) return false;
      const fMin = toMinutes(f.scheduled_time, f.scheduled_hour);
      return fMin > rootScheduledMin && fMin <= rootNewMin + 60;
    });
    if (nextFlight) downstreamFlights.push(nextFlight);
  }

  let totalPax = targetFlight.passenger_count;
  let gateConflictsCount = targetFlight.gate_code && closedSet.has(targetFlight.gate_code) ? 1 : 0;

  for (const df of downstreamFlights.slice(0, 4)) {
    const dfNodeId = `flt-${df.id}`;
    const propagatedMin = Math.max(12, Math.round(simulatedTotalDelay * 0.58));
    totalPax += df.passenger_count;
    if (df.gate_code && (df.gate_code === targetFlight.gate_code || closedSet.has(df.gate_code))) {
      gateConflictsCount += 1;
    }
    nodes.push({
      id: dfNodeId,
      kind: 'FLIGHT',
      label: df.flight_number,
      sublabel: `Gate ${df.gate_code || 'TBD'} · +${propagatedMin}m ripple`,
      severity: propagatedMin >= 45 ? 'CRITICAL' : 'WARNING',
      impactMinutes: propagatedMin,
    });
    edges.push({
      from: tailNodeId,
      to: dfNodeId,
      reason:
        df.gate_code && closedSet.has(df.gate_code)
          ? `Gate ${df.gate_code} offline`
          : df.gate_code === targetFlight.gate_code
          ? `Gate ${df.gate_code} slot overrun`
          : `Runway & rotation cascade`,
    });
  }

  // Gate contention node
  const availableGates = gates.filter((g) => g.status === 'AVAILABLE' && !closedSet.has(g.gate_code));
  if (targetFlight.gate_code || gateConflictsCount > 0 || closedGatesCount > 0) {
    const gateNodeId = 'gate-impact';
    nodes.push({
      id: gateNodeId,
      kind: 'GATE',
      label: targetFlight.gate_code ? `Stand ${targetFlight.gate_code}` : 'Apron Stands',
      sublabel: `${availableGates.length} free stands (${closedGatesCount} closed)`,
      severity: gateConflictsCount > 0 || availableGates.length <= 1 ? 'CRITICAL' : 'WARNING',
    });
    edges.push({
      from: rootNodeId,
      to: gateNodeId,
      reason: closedGatesCount > 0 ? `${closedGatesCount} gate closure(s)` : 'Turnaround overlap',
    });
  }

  // Crew FDTL duty legality analysis
  const addedHours = simulatedTotalDelay / 60;
  const activeCrew = crew.filter((c) => c.availability === 'ON_DUTY' || c.availability === 'AVAILABLE');
  const breachingCrew = activeCrew.filter((c) => c.duty_hours_used + addedHours > c.duty_hours_limit);
  const reserveCrew = crew.filter(
    (c) => c.availability === 'AVAILABLE' && c.duty_hours_used + addedHours <= c.duty_hours_limit
  );

  const crewNodeId = 'crew-fdtl';
  nodes.push({
    id: crewNodeId,
    kind: 'CREW',
    label: breachingCrew.length > 0 ? `${breachingCrew.length} FDTL Breach` : 'Crew Margin OK',
    sublabel:
      breachingCrew.length > 0
        ? `${breachingCrew[0].full_name} (${(breachingCrew[0].duty_hours_used + addedHours).toFixed(1)}/${breachingCrew[0].duty_hours_limit}h)`
        : `${reserveCrew.length} standby qualified`,
    severity: breachingCrew.length > 0 ? 'CRITICAL' : 'NOMINAL',
  });
  edges.push({
    from: rootNodeId,
    to: crewNodeId,
    reason: `+${addedHours.toFixed(1)}h duty extension`,
  });

  // Passenger & Baggage Transfer Cascade
  const missedConnections = passengers.filter(
    (p) =>
      String(p.flight_id || '') === targetFlight.id ||
      String(p.connection_status || '') === 'AT_RISK' ||
      String(p.connection_status || '') === 'MISSED'
  ).length + Math.round((simulatedTotalDelay >= 40 ? 0.14 : 0.05) * totalPax);

  const transferRiskBagsCount =
    atRiskBags.filter((b) => String(b.status) === 'TRANSFER_RISK').length +
    (simulatedTotalDelay >= 45 ? Math.max(2, Math.round(missedConnections * 0.6)) : 0);

  const paxNodeId = 'pax-impact';
  nodes.push({
    id: paxNodeId,
    kind: 'PAX',
    label: `${totalPax.toLocaleString()} Pax`,
    sublabel: `${missedConnections} misconnect risk`,
    severity: missedConnections >= 20 ? 'CRITICAL' : 'WARNING',
  });
  edges.push({
    from: tailNodeId,
    to: paxNodeId,
    reason: 'Tight transfer MCT',
  });

  const bagNodeId = 'bag-impact';
  nodes.push({
    id: bagNodeId,
    kind: 'BAGGAGE',
    label: `${transferRiskBagsCount} Bags`,
    sublabel: 'Sortation & offload queue',
    severity: transferRiskBagsCount >= 8 ? 'CRITICAL' : transferRiskBagsCount > 0 ? 'WARNING' : 'NOMINAL',
  });
  edges.push({
    from: paxNodeId,
    to: bagNodeId,
    reason: 'Tail-to-tail bag sweep',
  });

  // Transparent DGCA/care exposure formula in INR (meals/vouchers/rebooking + crew OT + fuel/slot burn)
  const perPaxCareInr = simulatedTotalDelay >= 120 ? 4200 : simulatedTotalDelay >= 60 ? 1850 : 650;
  const estimatedExposureInr = Math.round(
    totalPax * (missedConnections > 0 ? 0.35 : 0.2) * perPaxCareInr +
      breachingCrew.length * 48000 +
      transferRiskBagsCount * 3200 +
      gateConflictsCount * 55000
  );

  // Build actionable 1-click mitigations backed by real SQLite records
  const mitigations: CascadeMitigationOption[] = [];
  if (availableGates.length > 0) {
    const swapGate = availableGates[0];
    const conflictedFlight = downstreamFlights[0] || targetFlight;
    mitigations.push({
      id: `mit-gate-${swapGate.gate_code}`,
      type: 'GATE_SWAP',
      title: `Reassign ${conflictedFlight.flight_number} to Stand ${swapGate.gate_code}`,
      detail: `Eliminates gate turnaround conflict on ${conflictedFlight.gate_code || 'current stand'} using ${swapGate.terminal} (${swapGate.stand_type}).`,
      estimatedMinutesSaved: 22,
      estimatedCostSavedInr: Math.round(estimatedExposureInr * 0.28),
      payload: {
        flightId: conflictedFlight.id,
        newGateCode: swapGate.gate_code,
      },
    });
  }

  if (reserveCrew.length > 0) {
    const standby = reserveCrew[0];
    mitigations.push({
      id: `mit-crew-${standby.id}`,
      type: 'CREW_STANDBY',
      title: `Activate Standby ${standby.role.replace('_', ' ')} ${standby.full_name}`,
      detail: `${standby.employee_code} has ${(standby.duty_hours_limit - standby.duty_hours_used).toFixed(1)}h FDTL margin remaining.`,
      estimatedMinutesSaved: 18,
      estimatedCostSavedInr: 48000,
      payload: {
        crewId: standby.id,
      },
    });
  }

  if (targetFlight.delay_minutes > 0 || addedDelayMinutes > 0) {
    const reducedDelay = Math.max(0, Math.round(targetFlight.delay_minutes * 0.45));
    mitigations.push({
      id: `mit-slot-${targetFlight.id}`,
      type: 'SLOT_RECOVERY',
      title: `Prioritize Turnaround & Slot Recovery for ${targetFlight.flight_number}`,
      detail: `Trims active turnaround buffer by ${Math.max(15, targetFlight.delay_minutes - reducedDelay)} minutes via priority pushback clearance.`,
      estimatedMinutesSaved: Math.max(15, Math.round(simulatedTotalDelay * 0.32)),
      estimatedCostSavedInr: Math.round(estimatedExposureInr * 0.34),
      payload: {
        flightId: targetFlight.id,
        targetDelayMinutes: reducedDelay,
      },
    });
  }

  const recoverableInr = Math.min(
    estimatedExposureInr,
    mitigations.reduce((acc, m) => acc + m.estimatedCostSavedInr, 0)
  );

  return {
    airportCode,
    generatedAt: new Date().toISOString(),
    baselineFlight: {
      id: targetFlight.id,
      flightNumber: targetFlight.flight_number,
      airline: targetFlight.airline,
      route: `${targetFlight.origin_code} → ${targetFlight.destination_code}`,
      gateCode: targetFlight.gate_code,
      status: targetFlight.status,
      baseDelayMinutes: targetFlight.delay_minutes,
      simulatedTotalDelayMinutes: simulatedTotalDelay,
      passengerCount: targetFlight.passenger_count,
    },
    inputs: { addedDelayMinutes, runwayCapacityPct, closedGatesCount },
    metrics: {
      downstreamFlightsHit: downstreamFlights.length,
      totalPassengersExposed: totalPax,
      missedConnectionsCount: missedConnections,
      transferRiskBagsCount,
      fdtlCrewBreachesCount: breachingCrew.length,
      gateConflictsCount,
      estimatedExposureInr,
      recoverableInr,
    },
    nodes,
    edges,
    mitigations,
  };
}

export function applyCascadeMitigation(
  airportCode: string,
  actorUserId: string | undefined,
  actorEmail: string,
  input: {
    type: 'GATE_SWAP' | 'CREW_STANDBY' | 'SLOT_RECOVERY';
    flightId?: string;
    newGateCode?: string;
    crewId?: string;
    targetDelayMinutes?: number;
  }
): { ok: boolean; summary: string } {
  const db = getDb();
  const now = new Date().toISOString();

  if (input.type === 'GATE_SWAP' && input.flightId && input.newGateCode) {
    const flight = db
      .prepare('SELECT id, flight_number, gate_code FROM flights WHERE id = ? AND airport_code = ?')
      .get(input.flightId, airportCode) as { id: string; flight_number: string; gate_code: string | null } | undefined;
    if (!flight) throw new Error('Target flight not found for gate swap.');

    const gate = db
      .prepare('SELECT id, gate_code FROM gates WHERE airport_code = ? AND gate_code = ?')
      .get(airportCode, input.newGateCode) as { id: string; gate_code: string } | undefined;
    if (!gate) throw new Error('Target gate stand not found.');

    db.prepare('UPDATE flights SET gate_code = ?, updated_at = ? WHERE id = ? AND airport_code = ?').run(
      gate.gate_code,
      now,
      flight.id,
      airportCode
    );
    db.prepare("UPDATE gates SET status = 'RESERVED', updated_at = ? WHERE id = ?").run(now, gate.id);

    const summary = `Reassigned ${flight.flight_number} from ${flight.gate_code || 'unassigned'} to Stand ${gate.gate_code}.`;
    writeAuditLog({
      actorUserId,
      actorEmail,
      airportCode,
      action: 'CASCADE_MITIGATION_GATE_SWAP',
      entityType: 'FLIGHT',
      entityId: flight.id,
      details: { summary, newGateCode: gate.gate_code },
    });
    return { ok: true, summary };
  }

  if (input.type === 'CREW_STANDBY' && input.crewId) {
    const member = db
      .prepare('SELECT id, employee_code, full_name FROM crew_members WHERE id = ? AND airport_code = ?')
      .get(input.crewId, airportCode) as { id: string; employee_code: string; full_name: string } | undefined;
    if (!member) throw new Error('Standby crew member not found.');

    db.prepare("UPDATE crew_members SET availability = 'ON_DUTY', updated_at = ? WHERE id = ?").run(
      now,
      member.id
    );
    const summary = `Activated standby crew ${member.full_name} (${member.employee_code}) to ON_DUTY.`;
    writeAuditLog({
      actorUserId,
      actorEmail,
      airportCode,
      action: 'CASCADE_MITIGATION_CREW_ASSIGN',
      entityType: 'CREW',
      entityId: member.id,
      details: { summary },
    });
    return { ok: true, summary };
  }

  if (input.type === 'SLOT_RECOVERY' && input.flightId) {
    const flight = db
      .prepare('SELECT id, flight_number, delay_minutes FROM flights WHERE id = ? AND airport_code = ?')
      .get(input.flightId, airportCode) as { id: string; flight_number: string; delay_minutes: number } | undefined;
    if (!flight) throw new Error('Target flight not found for slot recovery.');

    const targetDelay = Math.max(0, Math.min(flight.delay_minutes, Math.round(Number(input.targetDelayMinutes ?? 0))));
    const nextStatus = targetDelay <= 10 ? 'ON_TIME' : 'DELAYED';
    db.prepare('UPDATE flights SET delay_minutes = ?, status = ?, updated_at = ? WHERE id = ?').run(
      targetDelay,
      nextStatus,
      now,
      flight.id
    );
    const summary = `Applied priority slot recovery on ${flight.flight_number} (delay reduced to ${targetDelay}m, status ${nextStatus}).`;
    writeAuditLog({
      actorUserId,
      actorEmail,
      airportCode,
      action: 'CASCADE_MITIGATION_SLOT_RECOVERY',
      entityType: 'FLIGHT',
      entityId: flight.id,
      details: { summary, targetDelay },
    });
    return { ok: true, summary };
  }

  throw new Error('Invalid mitigation request payload.');
}

export async function buildShiftBriefing(airportCode: string): Promise<ShiftBriefingPayload> {
  const db = getDb();
  const airport = db
    .prepare('SELECT iata_code, icao_code, name, weather_mode FROM airports WHERE iata_code = ?')
    .get(airportCode) as { iata_code: string; icao_code: string; name: string; weather_mode: string } | undefined;

  if (!airport) {
    throw new Error('Airport not found.');
  }

  const flights = db
    .prepare(
      `SELECT * FROM flights WHERE airport_code = ? AND status != 'CANCELLED' ORDER BY scheduled_hour ASC, scheduled_time ASC LIMIT 12`
    )
    .all(airportCode) as unknown as FlightRow[];

  const gates = db
    .prepare(`SELECT status FROM gates WHERE airport_code = ?`)
    .all(airportCode) as Array<{ status: string }>;

  const disruptions = db
    .prepare(
      `SELECT d.id, d.severity, d.status, d.title, d.affected_passengers, f.flight_number
       FROM disruptions d LEFT JOIN flights f ON f.id = d.flight_id
       WHERE d.airport_code = ? AND d.status != 'RESOLVED'
       ORDER BY CASE d.severity WHEN 'CRITICAL' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END, d.detected_at DESC`
    )
    .all(airportCode) as Array<{
    id: string;
    severity: string;
    status: string;
    title: string;
    affected_passengers: number;
    flight_number: string | null;
  }>;

  const pendingPlans = db
    .prepare(
      `SELECT id, title, priority, created_at FROM recovery_plans
       WHERE airport_code = ? AND approval_status = 'PENDING_APPROVAL'
       ORDER BY created_at DESC LIMIT 6`
    )
    .all(airportCode) as Array<{ id: string; title: string; priority: string; created_at: string }>;

  const unackedClearances = db
    .prepare(
      `SELECT id, flight_number, instruction_type, priority, message, created_at
       FROM flight_instructions WHERE airport_code = ? AND status = 'DISPATCHED'
       ORDER BY created_at DESC LIMIT 6`
    )
    .all(airportCode) as Array<{
    id: string;
    flight_number: string;
    instruction_type: string;
    priority: string;
    message: string;
    created_at: string;
  }>;

  const transferRiskBags = (
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM baggage_items WHERE airport_code = ? AND status = 'TRANSFER_RISK'`)
      .get(airportCode) as { cnt: number }
  ).cnt;

  const fdtlNearLimitCrew = (
    db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM crew_members WHERE airport_code = ? AND (duty_hours_limit - duty_hours_used) <= 2.0`
      )
      .get(airportCode) as { cnt: number }
  ).cnt;

  const lastHandoverRow = db
    .prepare(
      `SELECT actor_email, details_json, created_at FROM audit_logs
       WHERE airport_code = ? AND action = 'SHIFT_HANDOVER_SIGNED'
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(airportCode) as { actor_email: string; details_json: string; created_at: string } | undefined;

  let lastHandover: ShiftBriefingPayload['lastHandover'] = null;
  if (lastHandoverRow) {
    try {
      const parsed = JSON.parse(lastHandoverRow.details_json) as { note?: string; shiftLabel?: string };
      lastHandover = {
        actorEmail: lastHandoverRow.actor_email,
        createdAt: lastHandoverRow.created_at,
        note: parsed.note || '',
        shiftLabel: parsed.shiftLabel || 'AOCC Watch',
      };
    } catch {
      lastHandover = {
        actorEmail: lastHandoverRow.actor_email,
        createdAt: lastHandoverRow.created_at,
        note: '',
        shiftLabel: 'AOCC Watch',
      };
    }
  }

  let liveWeather: ShiftBriefingPayload['weatherSummary'] = {
    flightCategory: airport.weather_mode,
    rawMetar: null,
    windLabel: 'Checking...',
    visibilityKm: null,
    dataSource: 'LIVE',
  };

  try {
    const airspace = await fetchLiveAirspaceSnapshot(airportCode, { radiusNm: 80 });
    liveWeather = {
      flightCategory: airspace.weather.flightCategory || airport.weather_mode,
      rawMetar: airspace.weather.rawMetar,
      windLabel: `${airspace.weather.windDeg ?? 'VRB'}° / ${airspace.weather.windSpeedKts ?? '—'} kt`,
      visibilityKm: airspace.weather.visibilityKm,
      dataSource: airspace.weather.dataSource,
    };
  } catch {
    // non-fatal weather fallback
  }

  const turnarounds: TurnaroundFlightStage[] = flights.slice(0, 8).map((f) => {
    const target = f.aircraft_type.includes('777') || f.aircraft_type.includes('787') || f.aircraft_type.includes('350') ? 65 : 45;
    const extraSvc = Math.round(f.delay_minutes * 0.45);
    const projected = target + extraSvc;
    const slack = target - projected + (f.status === 'ON_TIME' ? 8 : f.status === 'BOARDING' ? 4 : -Math.max(4, Math.round(f.delay_minutes * 0.4)));
    const slackState: TurnaroundFlightStage['slackState'] =
      slack < 0 ? 'CRITICAL' : slack <= 6 ? 'TIGHT' : 'NOMINAL';

    const isDelayed = f.status === 'DELAYED' || f.delay_minutes > 15;
    const isDeparted = f.status === 'DEPARTED';
    const isBoarding = f.status === 'BOARDING';

    return {
      flightId: f.id,
      flightNumber: f.flight_number,
      airline: f.airline,
      direction: f.direction,
      route: `${f.origin_code} → ${f.destination_code}`,
      aircraftType: f.aircraft_type,
      gateCode: f.gate_code,
      scheduledTime: f.scheduled_time,
      estimatedTime: f.estimated_time,
      delayMinutes: f.delay_minutes,
      status: f.status,
      turnaroundTargetMin: target,
      projectedTurnaroundMin: projected,
      slackMinutes: slack,
      slackState,
      stages: [
        { name: 'Deplane', durationMin: 10, status: isDeparted || isBoarding ? 'DONE' : 'ACTIVE' },
        { name: 'Fuel & Clean', durationMin: 14 + Math.round(extraSvc * 0.4), status: isDeparted ? 'DONE' : isDelayed ? 'DELAYED' : 'ACTIVE' },
        { name: 'Bags & Catering', durationMin: 12 + Math.round(extraSvc * 0.35), status: isDeparted ? 'DONE' : isDelayed ? 'DELAYED' : 'QUEUED' },
        { name: 'Boarding', durationMin: target >= 60 ? 22 : 14, status: isDeparted ? 'DONE' : isBoarding ? 'ACTIVE' : 'QUEUED' },
      ],
    };
  });

  return {
    airportCode,
    icaoCode: airport.icao_code,
    airportName: airport.name,
    generatedAt: new Date().toISOString(),
    weatherSummary: liveWeather,
    watchMetrics: {
      totalFlights: flights.length,
      delayedFlights: flights.filter((f) => f.status === 'DELAYED').length,
      activeDisruptions: disruptions.length,
      criticalDisruptions: disruptions.filter((d) => d.severity === 'CRITICAL').length,
      pendingRecoveryPlans: pendingPlans.length,
      unackedInstructions: unackedClearances.length,
      transferRiskBags,
      fdtlNearLimitCrew,
      availableGates: gates.filter((g) => g.status === 'AVAILABLE').length,
      totalGates: gates.length,
    },
    turnarounds,
    criticalAlerts: disruptions.slice(0, 6).map((d) => ({
      id: d.id,
      severity: d.severity,
      title: d.title,
      flightNumber: d.flight_number,
      affectedPassengers: d.affected_passengers,
    })),
    pendingPlans: pendingPlans.map((p) => ({
      id: p.id,
      title: p.title,
      priority: p.priority,
      createdAt: p.created_at,
    })),
    unackedClearances: unackedClearances.map((c) => ({
      id: c.id,
      flightNumber: c.flight_number,
      instructionType: c.instruction_type,
      priority: c.priority,
      message: c.message,
      createdAt: c.created_at,
    })),
    lastHandover,
  };
}
