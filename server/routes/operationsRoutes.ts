import crypto from 'node:crypto';
import { Router } from 'express';
import { getDb } from '../db.ts';
import { writeAuditLog } from '../audit.ts';
import { requireAuth, requireRole, type AuthedRequest } from '../auth.ts';
import { normalizeAirportCode, sanitizeText } from '../security.ts';
import { runDisruptionDetection, simulateScenario, type ScenarioKind } from '../services/disruptionDetector.ts';
import { fetchLiveAirspaceSnapshot } from '../services/externalFeeds.ts';
import {
  applyCascadeMitigation,
  buildShiftBriefing,
  simulateCascadeRipple,
} from '../services/cascadeEngine.ts';

const router = Router();

const VALID_FLIGHT_STATUS = new Set(['ON_TIME', 'DELAYED', 'CANCELLED', 'BOARDING', 'DEPARTED']);
const VALID_GATE_STATUS = new Set(['AVAILABLE', 'OCCUPIED', 'MAINTENANCE', 'RESERVED']);
const VALID_CREW_AVAIL = new Set(['AVAILABLE', 'ON_DUTY', 'REST_REQUIRED', 'UNAVAILABLE']);
const VALID_BAG_STATUS = new Set(['CHECKED_IN', 'SORTING', 'LOADED', 'TRANSFER_RISK', 'OFFLOADED', 'REROUTED']);
const VALID_SCENARIOS = new Set<ScenarioKind>(['WEATHER_IFR', 'DELAY_WAVE', 'GATE_OUTAGE', 'RESOLVE_ACTIVE']);

function assertHubScope(req: AuthedRequest, code: string): string | null {
  if (
    req.user?.role === 'duty_manager' &&
    req.user.assignedAirportCode &&
    req.user.assignedAirportCode !== code
  ) {
    return `You are assigned to ${req.user.assignedAirportCode} and cannot modify ${code}.`;
  }
  return null;
}

function safeJson(raw: string): Record<string, unknown> {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function registrationPrefixForCountry(country: string): string {
  const c = country.toLowerCase();
  if (c.includes('india')) return 'VT';
  if (c.includes('arab emirates')) return 'A6';
  if (c.includes('qatar')) return 'A7';
  if (c.includes('united kingdom')) return 'G';
  if (c.includes('united states')) return 'N';
  if (c.includes('germany')) return 'D';
  if (c.includes('france')) return 'F';
  if (c.includes('singapore')) return '9V';
  if (c.includes('japan')) return 'JA';
  if (c.includes('australia')) return 'VH';
  if (c.includes('canada')) return 'C';
  return 'AN';
}

function seatCapacityForModel(model: string): number {
  if (model.includes('380')) return 484;
  if (model.includes('777')) return 352;
  if (model.includes('350')) return 316;
  if (model.includes('787')) return 290;
  if (model.includes('321')) return 222;
  if (model.includes('737')) return 189;
  if (model.includes('ATR')) return 78;
  return 180;
}

function ensureAirportTwinAssets(
  db: ReturnType<typeof getDb>,
  code: string,
  airport: Record<string, unknown>
): void {
  const acCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM aircraft WHERE airport_code = ?').get(code) as { cnt: number }
  ).cnt;
  const bagCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM baggage_items WHERE airport_code = ?').get(code) as { cnt: number }
  ).cnt;
  if (acCount > 0 && bagCount > 0) return;

  const flights = db
    .prepare('SELECT id, flight_number, aircraft_type, status, gate_code FROM flights WHERE airport_code = ? ORDER BY scheduled_hour ASC')
    .all(code) as Array<{
      id: string;
      flight_number: string;
      aircraft_type: string;
      status: string;
      gate_code: string | null;
    }>;

  const now = new Date().toISOString();
  const country = String(airport.country || '');
  const prefix = registrationPrefixForCountry(country);

  if (acCount === 0 && flights.length > 0) {
    const insertAc = db.prepare(`
      INSERT OR IGNORE INTO aircraft (
        id, airport_code, registration, model, seat_capacity, status, assigned_flight_id, data_source, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SIMULATED', ?)
    `);
    flights.forEach((f, idx) => {
      const model = f.aircraft_type || 'A320neo';
      const reg = `${prefix}-${code}${idx + 1}`;
      const status =
        f.status === 'DELAYED'
          ? 'TURNAROUND'
          : f.status === 'BOARDING'
          ? 'TURNAROUND'
          : f.status === 'CANCELLED'
          ? 'GROUNDED'
          : 'ACTIVE';
      insertAc.run(
        `${code}-AC-${String(idx + 1).padStart(2, '0')}`,
        code,
        reg,
        model,
        seatCapacityForModel(model),
        status,
        f.id,
        now
      );
    });
  }

  if (bagCount === 0 && flights.length > 0) {
    const existingPax = db
      .prepare('SELECT id FROM passengers WHERE airport_code = ? ORDER BY id ASC')
      .all(code) as Array<{ id: string }>;

    const paxIds: string[] = existingPax.map((p) => p.id);
    if (paxIds.length === 0) {
      const insertPax = db.prepare(`
        INSERT OR IGNORE INTO passengers (
          id, airport_code, flight_id, pnr, full_name, phone, seat_number, cabin_class,
          connection_flight_id, connection_status, checkin_status, qr_token, data_source, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SIMULATED', ?)
      `);
      const sampleNames = ['Aarav Sharma', 'Elena Vance', 'Rohan Mehta', 'Maya Lin'];
      flights.slice(0, 4).forEach((f, idx) => {
        const pid = `${code}-PAX-${String(idx + 1).padStart(2, '0')}`;
        const transferF = idx === 0 && flights.length > 1 ? flights[1].id : null;
        const connStatus = f.status === 'DELAYED' ? 'AT_RISK' : 'OK';
        const qr = `ANX-${code}-${crypto.createHash('sha1').update(`${pid}:${now}`).digest('hex').slice(0, 10).toUpperCase()}`;
        insertPax.run(
          pid,
          code,
          f.id,
          `PNR${code}${idx + 1}`,
          sampleNames[idx % sampleNames.length],
          `+91900010${idx + 1}0${idx + 1}`,
          `${10 + idx * 3}A`,
          idx === 1 ? 'BUSINESS' : 'ECONOMY',
          transferF,
          connStatus,
          'CHECKED_IN',
          qr,
          now
        );
        paxIds.push(pid);
      });
    }

    const insertBag = db.prepare(`
      INSERT OR IGNORE INTO baggage_items (
        id, airport_code, tag_number, passenger_id, flight_id, transfer_flight_id,
        weight_kg, status, handling_note, data_source, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'SIMULATED', ?)
    `);
    const bagStatuses = ['TRANSFER_RISK', 'SORTING', 'LOADED', 'CHECKED_IN'] as const;
    flights.slice(0, 4).forEach((f, idx) => {
      const pid = paxIds[idx % paxIds.length] || null;
      const transferF = idx === 0 && flights.length > 1 ? flights[1].id : null;
      const st = f.status === 'DELAYED' ? 'TRANSFER_RISK' : bagStatuses[idx % bagStatuses.length];
      insertBag.run(
        `${code}-BAG-${String(idx + 1).padStart(2, '0')}`,
        code,
        `098-${code}-${501 + idx}`,
        pid,
        f.id,
        transferF,
        15.4 + idx * 2.3,
        st,
        st === 'TRANSFER_RISK'
          ? `Expedite ramp transfer for ${f.flight_number} at stand ${f.gate_code || 'T1'}.`
          : `Staged for ${f.flight_number} baggage carousel & hold loading.`,
        now
      );
    });
  }
}

// Aggregated Digital Twin view for a hub
router.get('/airports/:code/digital-twin', requireAuth, (req, res) => {
  const code = normalizeAirportCode(req.params.code);
  if (!code) {
    res.status(400).json({ error: 'Invalid airport code.' });
    return;
  }

  const db = getDb();
  const airport = db.prepare('SELECT * FROM airports WHERE iata_code = ?').get(code) as Record<string, unknown> | undefined;
  if (!airport) {
    res.status(404).json({ error: 'Airport not found.' });
    return;
  }

  ensureAirportTwinAssets(db, code, airport);

  const aircraft = db.prepare(`
    SELECT a.*, f.flight_number
    FROM aircraft a
    LEFT JOIN flights f ON f.id = a.assigned_flight_id
    WHERE a.airport_code = ? ORDER BY a.registration ASC
  `).all(code);

  const gates = db.prepare(`
    SELECT * FROM gates WHERE airport_code = ? ORDER BY terminal ASC, gate_code ASC
  `).all(code);

  const crew = db.prepare(`
    SELECT * FROM crew_members WHERE airport_code = ? ORDER BY role ASC, employee_code ASC
  `).all(code);

  const baggage = db.prepare(`
    SELECT b.*, p.full_name AS passenger_name, p.pnr, f.flight_number, tf.flight_number AS transfer_flight_number
    FROM baggage_items b
    LEFT JOIN passengers p ON p.id = b.passenger_id
    LEFT JOIN flights f ON f.id = b.flight_id
    LEFT JOIN flights tf ON tf.id = b.transfer_flight_id
    WHERE b.airport_code = ? ORDER BY b.tag_number ASC
  `).all(code);

  const flights = db.prepare(`
    SELECT * FROM flights WHERE airport_code = ? ORDER BY scheduled_hour ASC, scheduled_time ASC
  `).all(code);

  const disruptions = db.prepare(`
    SELECT d.*, f.flight_number
    FROM disruptions d
    LEFT JOIN flights f ON f.id = d.flight_id
    WHERE d.airport_code = ?
    ORDER BY d.detected_at DESC
  `).all(code);

  const openSky = db.prepare(`
    SELECT * FROM external_feed_snapshots
    WHERE airport_code = ? AND feed_type = 'OPENSKY'
    ORDER BY fetched_at DESC LIMIT 1
  `).get(code) as { id: string; data_source: string; payload_json: string; status_note: string; fetched_at: string } | undefined;

  const weather = db.prepare(`
    SELECT * FROM external_feed_snapshots
    WHERE airport_code = ? AND feed_type = 'WEATHER'
    ORDER BY fetched_at DESC LIMIT 1
  `).get(code) as { id: string; data_source: string; payload_json: string; status_note: string; fetched_at: string } | undefined;

  res.json({
    airport,
    aircraft,
    gates,
    crew,
    baggage,
    flights,
    disruptions,
    feeds: {
      openSky: openSky
        ? { dataSource: openSky.data_source, statusNote: openSky.status_note, fetchedAt: openSky.fetched_at, payload: safeJson(openSky.payload_json) }
        : null,
      weather: weather
        ? { dataSource: weather.data_source, statusNote: weather.status_note, fetchedAt: weather.fetched_at, payload: safeJson(weather.payload_json) }
        : null,
    },
  });
});

// Create a new flight record
router.post('/airports/:code/flights', requireAuth, requireRole(['admin', 'duty_manager']), (req: AuthedRequest, res) => {
  const code = normalizeAirportCode(req.params.code);
  if (!code) {
    res.status(400).json({ error: 'Invalid airport code.' });
    return;
  }
  const scopeErr = assertHubScope(req, code);
  if (scopeErr) {
    res.status(403).json({ error: scopeErr });
    return;
  }

  const flightNumber = sanitizeText(req.body?.flightNumber, 16).toUpperCase();
  const airline = sanitizeText(req.body?.airline, 64);
  const direction = sanitizeText(req.body?.direction, 16).toUpperCase();
  const originCode = normalizeAirportCode(req.body?.originCode) || code;
  const destinationCode = normalizeAirportCode(req.body?.destinationCode) || code;
  const aircraftType = sanitizeText(req.body?.aircraftType, 32) || 'A320neo';
  const gateCode = sanitizeText(req.body?.gateCode, 12).toUpperCase() || null;
  const scheduledTime = sanitizeText(req.body?.scheduledTime, 8) || '12:00';
  const passengerCount = Math.max(0, Math.min(600, Number(req.body?.passengerCount) || 150));

  if (!flightNumber || !airline || (direction !== 'ARRIVAL' && direction !== 'DEPARTURE')) {
    res.status(400).json({ error: 'Flight number, airline, and direction (ARRIVAL/DEPARTURE) are required.' });
    return;
  }

  const hourMatch = /^(\d{1,2}):\d{2}$/.exec(scheduledTime);
  const scheduledHour = hourMatch ? Math.min(23, Math.max(0, Number(hourMatch[1]))) : 12;
  const id = `${code}-FLT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();

  getDb().prepare(`
    INSERT INTO flights (
      id, airport_code, flight_number, airline, direction, origin_code, destination_code,
      aircraft_type, gate_code, scheduled_hour, scheduled_time, estimated_time, status,
      delay_minutes, passenger_count, data_source, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ON_TIME', 0, ?, 'SIMULATED', ?)
  `).run(id, code, flightNumber, airline, direction, originCode, destinationCode, aircraftType, gateCode, scheduledHour, scheduledTime, scheduledTime, passengerCount, now);

  writeAuditLog({
    actorUserId: req.user?.id,
    actorEmail: req.user?.email || 'unknown',
    airportCode: code,
    action: 'FLIGHT_CREATED',
    entityType: 'FLIGHT',
    entityId: id,
    details: { flightNumber, airline, direction, originCode, destinationCode },
  });

  res.status(201).json({ id, flightNumber, airportCode: code });
});

// Update flight status/delay/gate
router.patch('/airports/:code/flights/:id', requireAuth, requireRole(['admin', 'duty_manager']), (req: AuthedRequest, res) => {
  const code = normalizeAirportCode(req.params.code);
  const id = sanitizeText(req.params.id, 64);
  if (!code || !id) {
    res.status(400).json({ error: 'Invalid parameters.' });
    return;
  }
  const scopeErr = assertHubScope(req, code);
  if (scopeErr) {
    res.status(403).json({ error: scopeErr });
    return;
  }

  const db = getDb();
  const existing = db.prepare('SELECT * FROM flights WHERE id = ? AND airport_code = ?').get(id, code) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Flight not found.' });
    return;
  }

  const nextStatus = req.body?.status !== undefined ? sanitizeText(req.body.status, 20).toUpperCase() : String(existing.status);
  if (!VALID_FLIGHT_STATUS.has(nextStatus)) {
    res.status(400).json({ error: 'Invalid flight status.' });
    return;
  }
  const nextDelay = req.body?.delayMinutes !== undefined ? Math.max(0, Math.min(720, Number(req.body.delayMinutes) || 0)) : Number(existing.delay_minutes);
  const nextGate = req.body?.gateCode !== undefined ? sanitizeText(req.body.gateCode, 12).toUpperCase() || null : (existing.gate_code as string | null);
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE flights SET status = ?, delay_minutes = ?, gate_code = ?, updated_at = ? WHERE id = ? AND airport_code = ?
  `).run(nextStatus, nextDelay, nextGate, now, id, code);

  writeAuditLog({
    actorUserId: req.user?.id,
    actorEmail: req.user?.email || 'unknown',
    airportCode: code,
    action: 'FLIGHT_UPDATED',
    entityType: 'FLIGHT',
    entityId: id,
    details: { status: nextStatus, delayMinutes: nextDelay, gateCode: nextGate },
  });

  res.json({ ok: true, id, status: nextStatus, delayMinutes: nextDelay, gateCode: nextGate });
});

// Update gate status
router.patch('/airports/:code/gates/:id', requireAuth, requireRole(['admin', 'duty_manager']), (req: AuthedRequest, res) => {
  const code = normalizeAirportCode(req.params.code);
  const id = sanitizeText(req.params.id, 64);
  if (!code || !id) {
    res.status(400).json({ error: 'Invalid parameters.' });
    return;
  }
  const scopeErr = assertHubScope(req, code);
  if (scopeErr) {
    res.status(403).json({ error: scopeErr });
    return;
  }

  const status = sanitizeText(req.body?.status, 24).toUpperCase();
  if (!VALID_GATE_STATUS.has(status)) {
    res.status(400).json({ error: 'Invalid gate status.' });
    return;
  }

  const db = getDb();
  const resUpdate = db.prepare('UPDATE gates SET status = ?, updated_at = ? WHERE id = ? AND airport_code = ?').run(
    status,
    new Date().toISOString(),
    id,
    code
  );
  if (resUpdate.changes === 0) {
    res.status(404).json({ error: 'Gate not found.' });
    return;
  }

  writeAuditLog({
    actorUserId: req.user?.id,
    actorEmail: req.user?.email || 'unknown',
    airportCode: code,
    action: 'GATE_STATUS_UPDATED',
    entityType: 'GATE',
    entityId: id,
    details: { status },
  });

  res.json({ ok: true, id, status });
});

// Update crew availability/duty hours with hard constraint validation
router.patch('/airports/:code/crew/:id', requireAuth, requireRole(['admin', 'duty_manager']), (req: AuthedRequest, res) => {
  const code = normalizeAirportCode(req.params.code);
  const id = sanitizeText(req.params.id, 64);
  if (!code || !id) {
    res.status(400).json({ error: 'Invalid parameters.' });
    return;
  }
  const scopeErr = assertHubScope(req, code);
  if (scopeErr) {
    res.status(403).json({ error: scopeErr });
    return;
  }

  const db = getDb();
  const row = db.prepare('SELECT * FROM crew_members WHERE id = ? AND airport_code = ?').get(id, code) as {
    duty_hours_used: number;
    duty_hours_limit: number;
    availability: string;
  } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Crew member not found.' });
    return;
  }

  const nextAvail = req.body?.availability !== undefined ? sanitizeText(req.body.availability, 24).toUpperCase() : row.availability;
  if (!VALID_CREW_AVAIL.has(nextAvail)) {
    res.status(400).json({ error: 'Invalid crew availability.' });
    return;
  }
  const nextHours =
    req.body?.dutyHoursUsed !== undefined
      ? Math.max(0, Math.min(24, Number(req.body.dutyHoursUsed) || 0))
      : row.duty_hours_used;

  if (nextAvail === 'AVAILABLE' && nextHours >= row.duty_hours_limit) {
    res.status(400).json({
      error: `Duty-time rule violation: ${nextHours}h used meets/exceeds ${row.duty_hours_limit}h limit.`,
    });
    return;
  }

  db.prepare(`
    UPDATE crew_members SET availability = ?, duty_hours_used = ?, updated_at = ?
    WHERE id = ? AND airport_code = ?
  `).run(nextAvail, nextHours, new Date().toISOString(), id, code);

  writeAuditLog({
    actorUserId: req.user?.id,
    actorEmail: req.user?.email || 'unknown',
    airportCode: code,
    action: 'CREW_UPDATED',
    entityType: 'CREW',
    entityId: id,
    details: { availability: nextAvail, dutyHoursUsed: nextHours },
  });

  res.json({ ok: true, id, availability: nextAvail, dutyHoursUsed: nextHours });
});

// Update baggage handling status
router.patch('/airports/:code/baggage/:id', requireAuth, requireRole(['admin', 'duty_manager']), (req: AuthedRequest, res) => {
  const code = normalizeAirportCode(req.params.code);
  const id = sanitizeText(req.params.id, 64);
  if (!code || !id) {
    res.status(400).json({ error: 'Invalid parameters.' });
    return;
  }
  const scopeErr = assertHubScope(req, code);
  if (scopeErr) {
    res.status(403).json({ error: scopeErr });
    return;
  }

  const status = sanitizeText(req.body?.status, 24).toUpperCase();
  const handlingNote = sanitizeText(req.body?.handlingNote, 300);
  if (!VALID_BAG_STATUS.has(status)) {
    res.status(400).json({ error: 'Invalid baggage status.' });
    return;
  }

  const db = getDb();
  const updated = db.prepare(`
    UPDATE baggage_items SET status = ?, handling_note = COALESCE(NULLIF(?, ''), handling_note), updated_at = ?
    WHERE id = ? AND airport_code = ?
  `).run(status, handlingNote, new Date().toISOString(), id, code);

  if (updated.changes === 0) {
    res.status(404).json({ error: 'Baggage record not found.' });
    return;
  }

  writeAuditLog({
    actorUserId: req.user?.id,
    actorEmail: req.user?.email || 'unknown',
    airportCode: code,
    action: 'BAGGAGE_UPDATED',
    entityType: 'BAGGAGE',
    entityId: id,
    details: { status, handlingNote },
  });

  res.json({ ok: true, id, status });
});

// Passengers list + rebooking + QR check-in
router.get('/airports/:code/passengers', requireAuth, (req, res) => {
  const code = normalizeAirportCode(req.params.code);
  if (!code) {
    res.status(400).json({ error: 'Invalid airport code.' });
    return;
  }

  const db = getDb();
  const passengers = db.prepare(`
    SELECT p.*, f.flight_number, f.status AS flight_status, cf.flight_number AS connection_flight_number
    FROM passengers p
    LEFT JOIN flights f ON f.id = p.flight_id
    LEFT JOIN flights cf ON cf.id = p.connection_flight_id
    WHERE p.airport_code = ?
    ORDER BY
      CASE p.connection_status WHEN 'MISSED' THEN 1 WHEN 'AT_RISK' THEN 2 WHEN 'REBOOKED' THEN 3 ELSE 4 END,
      p.full_name ASC
  `).all(code);

  const candidateFlights = db.prepare(`
    SELECT id, flight_number, airline, origin_code, destination_code, scheduled_time, status, passenger_count
    FROM flights
    WHERE airport_code = ? AND status IN ('ON_TIME', 'BOARDING', 'DELAYED')
    ORDER BY scheduled_hour ASC
  `).all(code);

  res.json({ passengers, candidateFlights, dataProvenance: 'SIMULATED' });
});

router.post('/airports/:code/passengers/:id/rebook', requireAuth, requireRole(['admin', 'duty_manager']), (req: AuthedRequest, res) => {
  const code = normalizeAirportCode(req.params.code);
  const id = sanitizeText(req.params.id, 64);
  const newFlightId = sanitizeText(req.body?.newFlightId, 64);
  if (!code || !id || !newFlightId) {
    res.status(400).json({ error: 'Passenger ID and newFlightId are required.' });
    return;
  }
  const scopeErr = assertHubScope(req, code);
  if (scopeErr) {
    res.status(403).json({ error: scopeErr });
    return;
  }

  const db = getDb();
  const flight = db.prepare(`SELECT id, flight_number, status FROM flights WHERE id = ? AND airport_code = ?`).get(newFlightId, code) as { id: string; flight_number: string; status: string } | undefined;
  if (!flight || flight.status === 'CANCELLED') {
    res.status(400).json({ error: 'Selected flight is not available for rebooking.' });
    return;
  }

  const newQrToken = `ANX-${code}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const updated = db.prepare(`
    UPDATE passengers
    SET flight_id = ?, connection_status = 'REBOOKED', checkin_status = 'NOT_CHECKED_IN', qr_token = ?, updated_at = ?
    WHERE id = ? AND airport_code = ?
  `).run(newFlightId, newQrToken, new Date().toISOString(), id, code);

  if (updated.changes === 0) {
    res.status(404).json({ error: 'Passenger not found.' });
    return;
  }

  // Flag linked baggage as rerouted
  db.prepare(`
    UPDATE baggage_items SET status = 'REROUTED', flight_id = ?, handling_note = ?, updated_at = ?
    WHERE passenger_id = ? AND airport_code = ?
  `).run(newFlightId, `Rerouted with passenger onto ${flight.flight_number}`, new Date().toISOString(), id, code);

  writeAuditLog({
    actorUserId: req.user?.id,
    actorEmail: req.user?.email || 'unknown',
    airportCode: code,
    action: 'PASSENGER_REBOOKED',
    entityType: 'PASSENGER',
    entityId: id,
    details: { newFlightId, flightNumber: flight.flight_number },
  });

  res.json({ ok: true, id, newFlightId, flightNumber: flight.flight_number, qrToken: newQrToken });
});

router.post('/airports/:code/passengers/checkin-qr', requireAuth, (req: AuthedRequest, res) => {
  const code = normalizeAirportCode(req.params.code);
  const qrToken = sanitizeText(req.body?.qrToken, 80);
  if (!code || !qrToken) {
    res.status(400).json({ error: 'Airport code and qrToken are required.' });
    return;
  }

  const db = getDb();
  const pax = db.prepare(`
    SELECT p.*, f.flight_number FROM passengers p
    LEFT JOIN flights f ON f.id = p.flight_id
    WHERE p.airport_code = ? AND p.qr_token = ?
  `).get(code, qrToken) as { id: string; full_name: string; pnr: string; flight_number: string; checkin_status: string } | undefined;

  if (!pax) {
    res.status(404).json({ error: `QR token not recognized for hub ${code}.` });
    return;
  }

  db.prepare(`UPDATE passengers SET checkin_status = 'CHECKED_IN', updated_at = ? WHERE id = ?`).run(
    new Date().toISOString(),
    pax.id
  );

  writeAuditLog({
    actorUserId: req.user?.id,
    actorEmail: req.user?.email || 'unknown',
    airportCode: code,
    action: 'QR_CHECKIN_VERIFIED',
    entityType: 'PASSENGER',
    entityId: pax.id,
    details: { pnr: pax.pnr, flightNumber: pax.flight_number },
  });

  res.json({
    ok: true,
    passenger: {
      id: pax.id,
      fullName: pax.full_name,
      pnr: pax.pnr,
      flightNumber: pax.flight_number,
      checkinStatus: 'CHECKED_IN',
    },
  });
});

// Deterministic disruption scan
router.post('/airports/:code/disruptions/scan', requireAuth, (req: AuthedRequest, res) => {
  const code = normalizeAirportCode(req.params.code);
  if (!code) {
    res.status(400).json({ error: 'Invalid airport code.' });
    return;
  }
  const summary = runDisruptionDetection(code, req.user?.email || 'unknown', req.user?.id);
  res.json(summary);
});

// Scenario simulator
router.post('/airports/:code/simulate', requireAuth, requireRole(['admin', 'duty_manager']), (req: AuthedRequest, res) => {
  const code = normalizeAirportCode(req.params.code);
  const scenario = sanitizeText(req.body?.scenario, 32).toUpperCase() as ScenarioKind;
  if (!code || !VALID_SCENARIOS.has(scenario)) {
    res.status(400).json({ error: 'Invalid airport code or scenario type.' });
    return;
  }
  const scopeErr = assertHubScope(req, code);
  if (scopeErr) {
    res.status(403).json({ error: scopeErr });
    return;
  }
  const result = simulateScenario(code, scenario, req.user?.email || 'unknown', req.user?.id);
  res.json(result);
});

// Real-time live airspace traffic (flights currently travelling now) + live METAR weather
router.get('/airports/:code/live-airspace', requireAuth, async (req, res) => {
  const code = normalizeAirportCode(req.params.code);
  if (!code) {
    res.status(400).json({ error: 'Invalid airport code.' });
    return;
  }

  const force = req.query.force === '1' || req.query.force === 'true';
  const radiusRaw = Number(req.query.radiusNm);
  const radiusNm = Number.isFinite(radiusRaw) ? radiusRaw : 120;

  try {
    const live = await fetchLiveAirspaceSnapshot(code, { force, radiusNm });
    res.json(live);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to fetch live airspace traffic.' });
  }
});

// External live feeds refresh (ADS-B / OpenSky + AviationWeather METAR)
router.post('/airports/:code/feeds/refresh', requireAuth, async (req: AuthedRequest, res) => {
  const code = normalizeAirportCode(req.params.code);
  if (!code) {
    res.status(400).json({ error: 'Invalid airport code.' });
    return;
  }

  try {
    const live = await fetchLiveAirspaceSnapshot(code, { force: true });
    const openSky = {
      dataSource: live.dataSource,
      statusNote: live.statusNote,
      fetchedAt: live.fetchedAt,
      payload: {
        provider: live.provider,
        aircraftCount: live.aircraftCount,
        airborneCount: live.airborneCount,
        groundCount: live.groundCount,
        states: live.flights,
      },
    };
    const weather = live.weather;

    writeAuditLog({
      actorUserId: req.user?.id,
      actorEmail: req.user?.email || 'unknown',
      airportCode: code,
      action: 'EXTERNAL_FEEDS_REFRESHED',
      entityType: 'EXTERNAL_FEED',
      entityId: code,
      details: { openSky: openSky.dataSource, weather: weather.dataSource, airborne: live.airborneCount },
    });

    res.json({ openSky, weather });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Feed refresh failed.' });
  }
});

// Cross-hub analytics & CSV export
router.get('/analytics/overview', requireAuth, (_req, res) => {
  const db = getDb();
  const hubComparison = db.prepare(`
    SELECT
      a.iata_code,
      a.name,
      a.city,
      a.country,
      a.runway_status,
      a.weather_mode,
      COUNT(DISTINCT f.id) AS total_flights,
      SUM(CASE WHEN f.status = 'DELAYED' THEN 1 ELSE 0 END) AS delayed_flights,
      SUM(CASE WHEN f.status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled_flights,
      ROUND(AVG(CASE WHEN f.status = 'DELAYED' THEN f.delay_minutes END), 1) AS avg_delay_min
    FROM airports a
    LEFT JOIN flights f ON f.airport_code = a.iata_code
    GROUP BY a.iata_code
    ORDER BY total_flights DESC, a.iata_code ASC
  `).all();

  const disruptionByCategory = db.prepare(`
    SELECT category, COUNT(*) AS count, SUM(affected_passengers) AS pax
    FROM disruptions
    GROUP BY category
    ORDER BY count DESC
  `).all();

  const plansSummary = db.prepare(`
    SELECT approval_status, COUNT(*) AS count
    FROM recovery_plans
    GROUP BY approval_status
  `).all();

  res.json({ hubComparison, disruptionByCategory, plansSummary, dataProvenance: 'SIMULATED' });
});

router.get('/airports/:code/analytics/export.csv', requireAuth, (req, res) => {
  const code = normalizeAirportCode(req.params.code);
  if (!code) {
    res.status(400).json({ error: 'Invalid airport code.' });
    return;
  }

  const rows = getDb().prepare(`
    SELECT flight_number, airline, direction, origin_code, destination_code, aircraft_type, gate_code, scheduled_time, estimated_time, status, delay_minutes, passenger_count, data_source
    FROM flights WHERE airport_code = ? ORDER BY scheduled_hour ASC
  `).all(code) as Array<Record<string, unknown>>;

  const headers = ['flight_number', 'airline', 'direction', 'origin_code', 'destination_code', 'aircraft_type', 'gate_code', 'scheduled_time', 'estimated_time', 'status', 'delay_minutes', 'passenger_count', 'data_source'];
  const csvEscape = (v: unknown) => {
    const s = String(v ?? '');
    // Prevent CSV formula injection
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const csv = [
    headers.join(','),
    ...rows.map((r) => headers.map((h) => csvEscape(r[h])).join(',')),
  ].join('\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="aeronexus-${code}-flights.csv"`);
  res.send(csv);
});

const VALID_INSTRUCTION_TYPES = new Set([
  'WEATHER_AVOIDANCE',
  'ALTITUDE_CHANGE',
  'HEADING_VECTOR',
  'SPEED_ADJUST',
  'HOLD_PATTERN',
  'REROUTE',
  'DIVERT',
  'CLEAR_APPROACH',
]);
const VALID_INSTRUCTION_PRIORITIES = new Set(['ROUTINE', 'URGENT', 'EMERGENCY']);
const VALID_INSTRUCTION_STATUSES = new Set(['DISPATCHED', 'ACKNOWLEDGED', 'EXECUTING', 'COMPLETED']);

// Global recent flight & corridor instructions
router.get('/flight-instructions', requireAuth, (req, res) => {
  const code = req.query.airportCode ? normalizeAirportCode(String(req.query.airportCode)) : null;
  const db = getDb();
  const rows = code
    ? db.prepare(`
        SELECT * FROM flight_instructions
        WHERE airport_code = ?
        ORDER BY created_at DESC LIMIT 100
      `).all(code)
    : db.prepare(`
        SELECT * FROM flight_instructions
        ORDER BY created_at DESC LIMIT 120
      `).all();
  res.json({ instructions: rows });
});

// List flight instructions for an airport
router.get('/airports/:code/flight-instructions', requireAuth, (req, res) => {
  const code = normalizeAirportCode(req.params.code);
  if (!code) {
    res.status(400).json({ error: 'Invalid airport code.' });
    return;
  }
  const rows = getDb().prepare(`
    SELECT * FROM flight_instructions
    WHERE airport_code = ?
    ORDER BY created_at DESC LIMIT 120
  `).all(code);
  res.json({ instructions: rows });
});

// Dispatch an ATC / weather instruction to a single flight or globe corridor
router.post(
  '/airports/:code/flight-instructions',
  requireAuth,
  requireRole(['admin', 'duty_manager', 'operations_analyst']),
  (req: AuthedRequest, res) => {
    const code = normalizeAirportCode(req.params.code);
    if (!code) {
      res.status(400).json({ error: 'Invalid airport code.' });
      return;
    }
    const scopeErr = assertHubScope(req, code);
    if (scopeErr) {
      res.status(403).json({ error: scopeErr });
      return;
    }

    const flightId = req.body?.flightId ? sanitizeText(req.body.flightId, 64) : null;
    const corridorId = req.body?.corridorId ? sanitizeText(req.body.corridorId, 32).toUpperCase() : null;
    const flightNumber = sanitizeText(req.body?.flightNumber, 24).toUpperCase();
    const instructionType = sanitizeText(req.body?.instructionType, 32).toUpperCase();
    const priority = sanitizeText(req.body?.priority || 'ROUTINE', 16).toUpperCase();
    const message = sanitizeText(req.body?.message, 320);
    const weatherReason = sanitizeText(req.body?.weatherReason || '', 160);
    const altitudeFl = req.body?.altitudeFl ? sanitizeText(req.body.altitudeFl, 16).toUpperCase() : null;
    const headingDeg =
      req.body?.headingDeg !== undefined && req.body?.headingDeg !== null && req.body?.headingDeg !== ''
        ? Math.max(0, Math.min(360, Math.round(Number(req.body.headingDeg))))
        : null;
    const speedKts =
      req.body?.speedKts !== undefined && req.body?.speedKts !== null && req.body?.speedKts !== ''
        ? Math.max(120, Math.min(620, Math.round(Number(req.body.speedKts))))
        : null;

    if (!flightNumber || !message || !VALID_INSTRUCTION_TYPES.has(instructionType)) {
      res.status(400).json({ error: 'Flight number, instruction type, and clearance message are required.' });
      return;
    }
    const safePriority = VALID_INSTRUCTION_PRIORITIES.has(priority) ? priority : 'ROUTINE';
    const id = `INS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const now = new Date().toISOString();

    getDb().prepare(`
      INSERT INTO flight_instructions (
        id, airport_code, flight_id, corridor_id, flight_number,
        instruction_type, priority, heading_deg, altitude_fl, speed_kts,
        weather_reason, message, status, issued_by_email, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DISPATCHED', ?, ?)
    `).run(
      id,
      code,
      flightId,
      corridorId,
      flightNumber,
      instructionType,
      safePriority,
      Number.isFinite(headingDeg) ? headingDeg : null,
      altitudeFl,
      Number.isFinite(speedKts) ? speedKts : null,
      weatherReason,
      message,
      req.user?.email || 'unknown',
      now
    );

    const created = getDb().prepare('SELECT * FROM flight_instructions WHERE id = ?').get(id);

    writeAuditLog({
      actorUserId: req.user?.id,
      actorEmail: req.user?.email || 'unknown',
      airportCode: code,
      action: 'FLIGHT_INSTRUCTION_DISPATCHED',
      entityType: 'FLIGHT_INSTRUCTION',
      entityId: id,
      details: { flightNumber, corridorId, instructionType, priority: safePriority, altitudeFl, headingDeg, speedKts },
    });

    res.status(201).json({ instruction: created });
  }
);

// Broadcast an ATC / weather instruction to EVERY active flight at the hub (or a supplied list of corridor flights)
router.post(
  '/airports/:code/flight-instructions/broadcast',
  requireAuth,
  requireRole(['admin', 'duty_manager', 'operations_analyst']),
  (req: AuthedRequest, res) => {
    const code = normalizeAirportCode(req.params.code);
    if (!code) {
      res.status(400).json({ error: 'Invalid airport code.' });
      return;
    }
    const scopeErr = assertHubScope(req, code);
    if (scopeErr) {
      res.status(403).json({ error: scopeErr });
      return;
    }

    const instructionType = sanitizeText(req.body?.instructionType || 'WEATHER_AVOIDANCE', 32).toUpperCase();
    const priority = sanitizeText(req.body?.priority || 'URGENT', 16).toUpperCase();
    const message = sanitizeText(req.body?.message, 320);
    const weatherReason = sanitizeText(req.body?.weatherReason || '', 160);
    const altitudeFl = req.body?.altitudeFl ? sanitizeText(req.body.altitudeFl, 16).toUpperCase() : null;
    const speedKts =
      req.body?.speedKts !== undefined && req.body?.speedKts !== null && req.body?.speedKts !== ''
        ? Math.max(120, Math.min(620, Math.round(Number(req.body.speedKts))))
        : null;

    if (!message || !VALID_INSTRUCTION_TYPES.has(instructionType)) {
      res.status(400).json({ error: 'Instruction type and broadcast message are required.' });
      return;
    }

    const safePriority = VALID_INSTRUCTION_PRIORITIES.has(priority) ? priority : 'URGENT';
    const db = getDb();
    const now = new Date().toISOString();

    const customTargets = Array.isArray(req.body?.targets)
      ? (req.body.targets as Array<{ flightId?: string; corridorId?: string; flightNumber?: string; airportCode?: string }>)
      : null;

    const targets: Array<{ airportCode: string; flightId: string | null; corridorId: string | null; flightNumber: string }> =
      customTargets && customTargets.length > 0
        ? customTargets
            .slice(0, 60)
            .map((t) => ({
              airportCode: normalizeAirportCode(t.airportCode) || code,
              flightId: t.flightId ? sanitizeText(t.flightId, 64) : null,
              corridorId: t.corridorId ? sanitizeText(t.corridorId, 32).toUpperCase() : null,
              flightNumber: sanitizeText(t.flightNumber, 24).toUpperCase(),
            }))
            .filter((t) => Boolean(t.flightNumber))
        : (
            db.prepare(`
              SELECT id, flight_number
              FROM flights
              WHERE airport_code = ? AND status != 'CANCELLED'
              ORDER BY scheduled_hour ASC
            `).all(code) as Array<{ id: string; flight_number: string }>
          ).map((f) => ({
            airportCode: code,
            flightId: f.id,
            corridorId: null,
            flightNumber: f.flight_number,
          }));

    if (targets.length === 0) {
      res.status(400).json({ error: 'No active flights found to instruct.' });
      return;
    }

    const stmt = db.prepare(`
      INSERT INTO flight_instructions (
        id, airport_code, flight_id, corridor_id, flight_number,
        instruction_type, priority, heading_deg, altitude_fl, speed_kts,
        weather_reason, message, status, issued_by_email, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, 'DISPATCHED', ?, ?)
    `);

    const createdIds: string[] = [];
    for (const tgt of targets) {
      const id = `INS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      stmt.run(
        id,
        tgt.airportCode,
        tgt.flightId,
        tgt.corridorId,
        tgt.flightNumber,
        instructionType,
        safePriority,
        altitudeFl,
        Number.isFinite(speedKts) ? speedKts : null,
        weatherReason,
        message,
        req.user?.email || 'unknown',
        now
      );
      createdIds.push(id);
    }

    writeAuditLog({
      actorUserId: req.user?.id,
      actorEmail: req.user?.email || 'unknown',
      airportCode: code,
      action: 'FLIGHT_INSTRUCTION_BROADCAST',
      entityType: 'FLIGHT_INSTRUCTION',
      entityId: code,
      details: { count: createdIds.length, instructionType, priority: safePriority, weatherReason },
    });

    const created = db
      .prepare(`SELECT * FROM flight_instructions ORDER BY created_at DESC LIMIT ?`)
      .all(createdIds.length);
    res.status(201).json({ count: createdIds.length, instructions: created });
  }
);

// Acknowledge or mark a flight instruction executing/completed
router.patch(
  '/flight-instructions/:id',
  requireAuth,
  requireRole(['admin', 'duty_manager', 'operations_analyst']),
  (req: AuthedRequest, res) => {
    const id = sanitizeText(req.params.id, 64);
    const status = sanitizeText(req.body?.status, 24).toUpperCase();
    if (!id || !VALID_INSTRUCTION_STATUSES.has(status)) {
      res.status(400).json({ error: 'Invalid instruction ID or status.' });
      return;
    }

    const db = getDb();
    const existing = db.prepare('SELECT * FROM flight_instructions WHERE id = ?').get(id) as
      | { airport_code: string; flight_number: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Instruction not found.' });
      return;
    }

    const now = new Date().toISOString();
    const ackAt = status === 'ACKNOWLEDGED' || status === 'EXECUTING' || status === 'COMPLETED' ? now : null;
    db.prepare('UPDATE flight_instructions SET status = ?, acknowledged_at = COALESCE(acknowledged_at, ?) WHERE id = ?').run(
      status,
      ackAt,
      id
    );

    const updated = db.prepare('SELECT * FROM flight_instructions WHERE id = ?').get(id);
    res.json({ ok: true, instruction: updated });
  }
);

// Counterfactual Cascade Ripple Simulator
router.post('/airports/:code/cascade-simulation', requireAuth, (req, res) => {
  const code = normalizeAirportCode(req.params.code);
  if (!code) {
    res.status(400).json({ error: 'Invalid airport code.' });
    return;
  }

  try {
    const result = simulateCascadeRipple(code, {
      targetFlightId: req.body?.targetFlightId ? sanitizeText(req.body.targetFlightId, 64) : undefined,
      addedDelayMinutes: req.body?.addedDelayMinutes,
      runwayCapacityPct: req.body?.runwayCapacityPct,
      closedGatesCount: req.body?.closedGatesCount,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Cascade simulation failed.' });
  }
});

// Apply 1-click Cascade Mitigation directly to SQLite & Audit Log
router.post(
  '/airports/:code/cascade-apply',
  requireAuth,
  requireRole(['admin', 'duty_manager']),
  (req: AuthedRequest, res) => {
    const code = normalizeAirportCode(req.params.code);
    if (!code) {
      res.status(400).json({ error: 'Invalid airport code.' });
      return;
    }
    const scopeErr = assertHubScope(req, code);
    if (scopeErr) {
      res.status(403).json({ error: scopeErr });
      return;
    }

    const type = sanitizeText(req.body?.type, 24).toUpperCase();
    if (type !== 'GATE_SWAP' && type !== 'CREW_STANDBY' && type !== 'SLOT_RECOVERY') {
      res.status(400).json({ error: 'Invalid mitigation type.' });
      return;
    }

    try {
      const outcome = applyCascadeMitigation(code, req.user?.id, req.user?.email || 'unknown', {
        type,
        flightId: req.body?.flightId ? sanitizeText(req.body.flightId, 64) : undefined,
        newGateCode: req.body?.newGateCode ? sanitizeText(req.body.newGateCode, 12).toUpperCase() : undefined,
        crewId: req.body?.crewId ? sanitizeText(req.body.crewId, 64) : undefined,
        targetDelayMinutes: req.body?.targetDelayMinutes,
      });
      res.json(outcome);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to apply mitigation.' });
    }
  }
);

// Automated AOCC Shift Handover Brief & Turnaround Critical-Path Matrix
router.get('/airports/:code/shift-briefing', requireAuth, async (req, res) => {
  const code = normalizeAirportCode(req.params.code);
  if (!code) {
    res.status(400).json({ error: 'Invalid airport code.' });
    return;
  }

  try {
    const briefing = await buildShiftBriefing(code);
    res.json(briefing);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to compile shift briefing.' });
  }
});

// Sign off official AOCC Shift Handover Log
router.post(
  '/airports/:code/shift-handover',
  requireAuth,
  requireRole(['admin', 'duty_manager', 'operations_analyst']),
  (req: AuthedRequest, res) => {
    const code = normalizeAirportCode(req.params.code);
    if (!code) {
      res.status(400).json({ error: 'Invalid airport code.' });
      return;
    }
    const shiftLabel = sanitizeText(req.body?.shiftLabel, 48) || 'AOCC Watch Shift';
    const note = sanitizeText(req.body?.note, 400) || 'Handover brief reviewed and verified.';
    const now = new Date().toISOString();

    writeAuditLog({
      actorUserId: req.user?.id,
      actorEmail: req.user?.email || 'unknown',
      airportCode: code,
      action: 'SHIFT_HANDOVER_SIGNED',
      entityType: 'SHIFT_HANDOVER',
      entityId: `${code}-${now.slice(0, 13)}`,
      details: { shiftLabel, note },
    });

    res.status(201).json({
      ok: true,
      signedBy: req.user?.email || 'unknown',
      shiftLabel,
      note,
      signedAt: now,
    });
  }
);

export default router;
