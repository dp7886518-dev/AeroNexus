import { Router } from 'express';
import { getDb } from '../db.ts';
import { writeAuditLog } from '../audit.ts';
import { requireAuth, requireRole, type AuthedRequest } from '../auth.ts';
import { normalizeAirportCode, sanitizeText } from '../security.ts';

const router = Router();

const VALID_RUNWAY_STATUS = new Set(['OPERATIONAL', 'REDUCED_CAPACITY', 'CLOSED']);
const VALID_WEATHER_MODE = new Set(['VFR', 'MVFR', 'IFR', 'LIFR']);
const VALID_FLIGHT_STATUS = new Set(['ON_TIME', 'DELAYED', 'CANCELLED', 'BOARDING', 'DEPARTED']);

interface AirportRow {
  iata_code: string;
  icao_code: string;
  name: string;
  city: string;
  state: string;
  country: string;
  timezone: string;
  latitude: number;
  longitude: number;
  terminals_count: number;
  runways_count: number;
  runway_status: string;
  weather_mode: string;
  slot_capacity_per_hour: number;
  operational_notes: string;
  is_active: number;
  updated_at: string;
}

function mapAirport(row: AirportRow) {
  return {
    iataCode: row.iata_code,
    icaoCode: row.icao_code,
    name: row.name,
    city: row.city,
    state: row.state,
    country: row.country,
    timezone: row.timezone,
    latitude: row.latitude,
    longitude: row.longitude,
    terminalsCount: row.terminals_count,
    runwaysCount: row.runways_count,
    runwayStatus: row.runway_status,
    weatherMode: row.weather_mode,
    slotCapacityPerHour: row.slot_capacity_per_hour,
    operationalNotes: row.operational_notes,
    isActive: row.is_active === 1,
    updatedAt: row.updated_at,
  };
}

// List all independent airports with aggregated database counts (grouped queries, no N+1)
router.get('/airports', requireAuth, (req, res) => {
  const db = getDb();
  const countryFilter = sanitizeText(req.query.country, 64);
  const search = sanitizeText(req.query.search, 64).toUpperCase();

  const conditions: string[] = ['is_active = 1'];
  const params: string[] = [];

  if (countryFilter && countryFilter.toUpperCase() !== 'ALL') {
    conditions.push('UPPER(country) = UPPER(?)');
    params.push(countryFilter);
  }
  if (search) {
    const pattern = `%${search}%`;
    conditions.push('(UPPER(iata_code) LIKE ? OR UPPER(icao_code) LIKE ? OR UPPER(name) LIKE ? OR UPPER(city) LIKE ? OR UPPER(state) LIKE ? OR UPPER(country) LIKE ?)');
    params.push(pattern, pattern, pattern, pattern, pattern, pattern);
  }

  const rows = db.prepare(`
    SELECT * FROM airports
    WHERE ${conditions.join(' AND ')}
    ORDER BY
      CASE iata_code WHEN 'HYD' THEN 1 WHEN 'BOM' THEN 2 WHEN 'VTZ' THEN 3 ELSE 4 END,
      CASE WHEN country = 'India' THEN 0 ELSE 1 END,
      iata_code ASC
  `).all(...params) as unknown as AirportRow[];

  const flightRows = db.prepare(`
    SELECT
      airport_code,
      COUNT(*) AS total,
      SUM(CASE WHEN status = 'DELAYED' THEN 1 ELSE 0 END) AS delayed,
      SUM(CASE WHEN status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled
    FROM flights
    GROUP BY airport_code
  `).all() as Array<{ airport_code: string; total: number; delayed: number | null; cancelled: number | null }>;
  const flightMap = new Map(flightRows.map((r) => [r.airport_code, r]));

  const gateRows = db.prepare(`
    SELECT
      airport_code,
      COUNT(*) AS total,
      SUM(CASE WHEN status = 'AVAILABLE' THEN 1 ELSE 0 END) AS available
    FROM gates
    GROUP BY airport_code
  `).all() as Array<{ airport_code: string; total: number; available: number | null }>;
  const gateMap = new Map(gateRows.map((r) => [r.airport_code, r]));

  const dspRows = db.prepare(`
    SELECT airport_code, COUNT(*) AS active_count
    FROM disruptions
    WHERE status = 'ACTIVE'
    GROUP BY airport_code
  `).all() as Array<{ airport_code: string; active_count: number }>;
  const dspMap = new Map(dspRows.map((r) => [r.airport_code, r.active_count]));

  const airports = rows.map((row) => {
    const code = row.iata_code;
    const flightAgg = flightMap.get(code);
    const gateAgg = gateMap.get(code);
    const activeDisruptions = dspMap.get(code) || 0;

    return {
      ...mapAirport(row),
      metrics: {
        totalFlights: flightAgg?.total || 0,
        delayedFlights: flightAgg?.delayed || 0,
        cancelledFlights: flightAgg?.cancelled || 0,
        totalGates: gateAgg?.total || 0,
        availableGates: gateAgg?.available || 0,
        activeDisruptions,
        dataSource: 'SIMULATED' as const,
      },
    };
  });

  res.json({ airports });
});

// Single airport details
router.get('/airports/:code', requireAuth, (req, res) => {
  const code = normalizeAirportCode(req.params.code);
  if (!code) {
    res.status(400).json({ error: 'Invalid IATA airport code.' });
    return;
  }

  const db = getDb();
  const row = db.prepare('SELECT * FROM airports WHERE iata_code = ?').get(code) as unknown as AirportRow | undefined;
  if (!row) {
    res.status(404).json({ error: 'Airport not found.' });
    return;
  }

  res.json({ airport: mapAirport(row) });
});

// Update airport operational status (admin or assigned duty_manager)
router.patch('/airports/:code', requireAuth, requireRole(['admin', 'duty_manager']), (req: AuthedRequest, res) => {
  const code = normalizeAirportCode(req.params.code);
  if (!code) {
    res.status(400).json({ error: 'Invalid IATA airport code.' });
    return;
  }

  if (
    req.user?.role === 'duty_manager' &&
    req.user.assignedAirportCode &&
    req.user.assignedAirportCode !== code
  ) {
    res.status(403).json({ error: `You are assigned to ${req.user.assignedAirportCode} and cannot modify ${code}.` });
    return;
  }

  const db = getDb();
  const existing = db.prepare('SELECT * FROM airports WHERE iata_code = ?').get(code) as unknown as AirportRow | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Airport not found.' });
    return;
  }

  const nextRunwayStatus =
    req.body?.runwayStatus !== undefined
      ? sanitizeText(req.body.runwayStatus, 32).toUpperCase()
      : existing.runway_status;
  if (!VALID_RUNWAY_STATUS.has(nextRunwayStatus)) {
    res.status(400).json({ error: 'Invalid runway status.' });
    return;
  }

  const nextWeatherMode =
    req.body?.weatherMode !== undefined
      ? sanitizeText(req.body.weatherMode, 16).toUpperCase()
      : existing.weather_mode;
  if (!VALID_WEATHER_MODE.has(nextWeatherMode)) {
    res.status(400).json({ error: 'Invalid weather mode.' });
    return;
  }

  let nextSlotCap = existing.slot_capacity_per_hour;
  if (req.body?.slotCapacityPerHour !== undefined) {
    const num = Number(req.body.slotCapacityPerHour);
    if (!Number.isInteger(num) || num < 4 || num > 120) {
      res.status(400).json({ error: 'Slot capacity per hour must be an integer between 4 and 120.' });
      return;
    }
    nextSlotCap = num;
  }

  const nextNotes =
    req.body?.operationalNotes !== undefined
      ? sanitizeText(req.body.operationalNotes, 600)
      : existing.operational_notes;

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE airports
    SET runway_status = ?, weather_mode = ?, slot_capacity_per_hour = ?, operational_notes = ?, updated_at = ?
    WHERE iata_code = ?
  `).run(nextRunwayStatus, nextWeatherMode, nextSlotCap, nextNotes, now, code);

  writeAuditLog({
    actorUserId: req.user?.id,
    actorEmail: req.user?.email || 'unknown',
    airportCode: code,
    action: 'AIRPORT_CONFIG_UPDATED',
    entityType: 'AIRPORT',
    entityId: code,
    details: {
      runwayStatus: nextRunwayStatus,
      weatherMode: nextWeatherMode,
      slotCapacityPerHour: nextSlotCap,
    },
  });

  const updated = db.prepare('SELECT * FROM airports WHERE iata_code = ?').get(code) as unknown as AirportRow;
  res.json({ airport: mapAirport(updated) });
});

// Phase 1 Dashboard aggregation strictly scoped to one airport
router.get('/dashboard/:code', requireAuth, (req, res) => {
  const code = normalizeAirportCode(req.params.code);
  if (!code) {
    res.status(400).json({ error: 'Invalid IATA airport code.' });
    return;
  }

  const db = getDb();
  const airport = db.prepare('SELECT * FROM airports WHERE iata_code = ?').get(code) as unknown as AirportRow | undefined;
  if (!airport) {
    res.status(404).json({ error: 'Airport not found.' });
    return;
  }

  const flightStats = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status IN ('ON_TIME', 'BOARDING', 'DEPARTED') THEN 1 ELSE 0 END) AS on_time,
      SUM(CASE WHEN status = 'DELAYED' THEN 1 ELSE 0 END) AS delayed,
      SUM(CASE WHEN status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled,
      SUM(CASE WHEN status = 'BOARDING' THEN 1 ELSE 0 END) AS boarding,
      SUM(CASE WHEN status = 'DEPARTED' THEN 1 ELSE 0 END) AS departed,
      SUM(CASE WHEN status IN ('DELAYED', 'CANCELLED') THEN passenger_count ELSE 0 END) AS impacted_pax_flights,
      ROUND(AVG(CASE WHEN status = 'DELAYED' THEN delay_minutes END), 1) AS avg_delay_minutes
    FROM flights WHERE airport_code = ?
  `).get(code) as {
    total: number;
    on_time: number | null;
    delayed: number | null;
    cancelled: number | null;
    boarding: number | null;
    departed: number | null;
    impacted_pax_flights: number | null;
    avg_delay_minutes: number | null;
  };

  const disruptionStats = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END) AS active,
      SUM(CASE WHEN status = 'MONITORING' THEN 1 ELSE 0 END) AS monitoring,
      SUM(CASE WHEN status IN ('ACTIVE', 'MONITORING') THEN affected_passengers ELSE 0 END) AS affected_pax
    FROM disruptions WHERE airport_code = ?
  `).get(code) as {
    total: number;
    active: number | null;
    monitoring: number | null;
    affected_pax: number | null;
  };

  const gateStats = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status = 'AVAILABLE' THEN 1 ELSE 0 END) AS available,
      SUM(CASE WHEN status = 'OCCUPIED' THEN 1 ELSE 0 END) AS occupied,
      SUM(CASE WHEN status = 'RESERVED' THEN 1 ELSE 0 END) AS reserved,
      SUM(CASE WHEN status = 'MAINTENANCE' THEN 1 ELSE 0 END) AS maintenance
    FROM gates WHERE airport_code = ?
  `).get(code) as {
    total: number;
    available: number | null;
    occupied: number | null;
    reserved: number | null;
    maintenance: number | null;
  };

  const crewStats = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN availability = 'AVAILABLE' THEN 1 ELSE 0 END) AS available,
      SUM(CASE WHEN availability = 'ON_DUTY' THEN 1 ELSE 0 END) AS on_duty,
      SUM(CASE WHEN availability = 'REST_REQUIRED' THEN 1 ELSE 0 END) AS rest_required
    FROM crew_members WHERE airport_code = ?
  `).get(code) as {
    total: number;
    available: number | null;
    on_duty: number | null;
    rest_required: number | null;
  };

  const latestRun = db.prepare(`
    SELECT id, workflow_status, agents_completed, summary, created_at
    FROM ai_recovery_runs
    WHERE airport_code = ?
    ORDER BY created_at DESC
    LIMIT 1
  `).get(code) as {
    id: string;
    workflow_status: string;
    agents_completed: number;
    summary: string;
    created_at: string;
  } | undefined;

  const hourlySeries = db.prepare(`
    SELECT
      scheduled_hour AS hour,
      COUNT(*) AS flights,
      SUM(CASE WHEN status = 'DELAYED' THEN 1 ELSE 0 END) AS delayed,
      SUM(CASE WHEN status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled,
      SUM(CASE WHEN status IN ('ON_TIME', 'BOARDING', 'DEPARTED') THEN 1 ELSE 0 END) AS on_time,
      MAX(delay_minutes) AS max_delay
    FROM flights
    WHERE airport_code = ?
    GROUP BY scheduled_hour
    ORDER BY scheduled_hour ASC
  `).all(code) as Array<{
    hour: number;
    flights: number;
    delayed: number;
    cancelled: number;
    on_time: number;
    max_delay: number;
  }>;

  const activeDisruptions = db.prepare(`
    SELECT d.id, d.title, d.category, d.severity, d.status, d.affected_passengers, d.summary, d.data_source, d.detected_at,
           f.flight_number
    FROM disruptions d
    LEFT JOIN flights f ON f.id = d.flight_id
    WHERE d.airport_code = ?
    ORDER BY
      CASE d.severity WHEN 'CRITICAL' THEN 1 WHEN 'HIGH' THEN 2 WHEN 'MEDIUM' THEN 3 ELSE 4 END,
      d.detected_at DESC
    LIMIT 8
  `).all(code);

  const recentFlights = db.prepare(`
    SELECT id, flight_number, airline, direction, origin_code, destination_code,
           aircraft_type, gate_code, scheduled_time, estimated_time, status, delay_minutes,
           passenger_count, data_source
    FROM flights
    WHERE airport_code = ?
    ORDER BY scheduled_hour ASC, scheduled_time ASC
    LIMIT 10
  `).all(code);

  res.json({
    airport: mapAirport(airport),
    generatedAt: new Date().toISOString(),
    dataProvenance: 'SIMULATED',
    kpis: {
      totalFlights: flightStats.total || 0,
      onTimeFlights: flightStats.on_time || 0,
      delayedFlights: flightStats.delayed || 0,
      cancelledFlights: flightStats.cancelled || 0,
      avgDelayMinutes: flightStats.avg_delay_minutes || 0,
      activeDisruptions: disruptionStats.active || 0,
      monitoringDisruptions: disruptionStats.monitoring || 0,
      passengerImpact: flightStats.impacted_pax_flights || disruptionStats.affected_pax || 0,
      availableGates: gateStats.available || 0,
      totalGates: gateStats.total || 0,
      occupiedGates: gateStats.occupied || 0,
      maintenanceGates: gateStats.maintenance || 0,
      availableCrew: crewStats.available || 0,
      onDutyCrew: crewStats.on_duty || 0,
      restRequiredCrew: crewStats.rest_required || 0,
      totalCrew: crewStats.total || 0,
      aiRecoveryStatus: latestRun ? latestRun.workflow_status : 'STANDBY',
      aiAgentsReady: latestRun ? latestRun.agents_completed : 0,
      aiNote: latestRun ? latestRun.summary : 'Multi-agent workflow scheduled for Phase 3',
    },
    charts: {
      statusDistribution: [
        { name: 'On Time', value: flightStats.on_time || 0, color: '#10b981' },
        { name: 'Delayed', value: flightStats.delayed || 0, color: '#f59e0b' },
        { name: 'Cancelled', value: flightStats.cancelled || 0, color: '#ef4444' },
      ],
      gateDistribution: [
        { name: 'Available', value: gateStats.available || 0, color: '#22d3ee' },
        { name: 'Occupied', value: gateStats.occupied || 0, color: '#0ea5e9' },
        { name: 'Reserved', value: gateStats.reserved || 0, color: '#6366f1' },
        { name: 'Maintenance', value: gateStats.maintenance || 0, color: '#f59e0b' },
      ],
      hourlyOperations: hourlySeries.map((h) => ({
        label: `${String(h.hour).padStart(2, '0')}:00`,
        onTime: h.on_time || 0,
        delayed: h.delayed || 0,
        cancelled: h.cancelled || 0,
        maxDelay: h.max_delay || 0,
      })),
    },
    disruptions: activeDisruptions,
    flights: recentFlights,
  });
});

// Filterable flights list per airport
router.get('/airports/:code/flights', requireAuth, (req, res) => {
  const code = normalizeAirportCode(req.params.code);
  if (!code) {
    res.status(400).json({ error: 'Invalid IATA airport code.' });
    return;
  }

  const statusFilter = sanitizeText(req.query.status, 24).toUpperCase();
  const search = sanitizeText(req.query.search, 64).toUpperCase();
  const db = getDb();

  const conditions: string[] = ['airport_code = ?'];
  const params: Array<string | number> = [code];

  if (statusFilter && statusFilter !== 'ALL') {
    if (!VALID_FLIGHT_STATUS.has(statusFilter)) {
      res.status(400).json({ error: 'Invalid flight status filter.' });
      return;
    }
    conditions.push('status = ?');
    params.push(statusFilter);
  }

  if (search) {
    const pattern = `%${search}%`;
    conditions.push('(UPPER(flight_number) LIKE ? OR UPPER(airline) LIKE ? OR UPPER(origin_code) LIKE ? OR UPPER(destination_code) LIKE ?)');
    params.push(pattern, pattern, pattern, pattern);
  }

  const rows = db.prepare(`
    SELECT id, airport_code, flight_number, airline, direction, origin_code, destination_code,
           aircraft_type, gate_code, scheduled_time, estimated_time, status, delay_minutes,
           passenger_count, data_source, updated_at
    FROM flights
    WHERE ${conditions.join(' AND ')}
    ORDER BY scheduled_hour ASC, scheduled_time ASC
  `).all(...params);

  res.json({ flights: rows, dataProvenance: 'SIMULATED' });
});

// Airport-scoped audit logs
router.get('/airports/:code/audit-logs', requireAuth, (req, res) => {
  const code = normalizeAirportCode(req.params.code);
  if (!code) {
    res.status(400).json({ error: 'Invalid IATA airport code.' });
    return;
  }

  const db = getDb();
  const rows = db.prepare(`
    SELECT id, actor_email, airport_code, action, entity_type, entity_id, details_json, created_at
    FROM audit_logs
    WHERE airport_code = ? OR airport_code IS NULL
    ORDER BY id DESC
    LIMIT 100
  `).all(code) as Array<{
    id: number;
    actor_email: string;
    airport_code: string | null;
    action: string;
    entity_type: string;
    entity_id: string | null;
    details_json: string;
    created_at: string;
  }>;

  res.json({
    logs: rows.map((r) => ({
      id: r.id,
      actorEmail: r.actor_email,
      airportCode: r.airport_code,
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id,
      details: safeParseJson(r.details_json),
      createdAt: r.created_at,
    })),
  });
});

// Global audit logs (admin)
router.get('/audit-logs', requireAuth, requireRole(['admin']), (_req, res) => {
  const db = getDb();
  const rows = db.prepare(`
    SELECT id, actor_email, airport_code, action, entity_type, entity_id, details_json, created_at
    FROM audit_logs
    ORDER BY id DESC
    LIMIT 150
  `).all() as Array<{
    id: number;
    actor_email: string;
    airport_code: string | null;
    action: string;
    entity_type: string;
    entity_id: string | null;
    details_json: string;
    created_at: string;
  }>;

  res.json({
    logs: rows.map((r) => ({
      id: r.id,
      actorEmail: r.actor_email,
      airportCode: r.airport_code,
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id,
      details: safeParseJson(r.details_json),
      createdAt: r.created_at,
    })),
  });
});

function safeParseJson(raw: string): Record<string, unknown> {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export default router;
