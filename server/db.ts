import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { APP_CONFIG } from './config.ts';
import { applyExtendedSchemaAndSeed } from './dbExtensions.ts';
import { ensureGlobalAirportsSeeded } from './globalAirportsSeed.ts';

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  const dbDir = path.dirname(APP_CONFIG.databasePath);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }

  const db = new DatabaseSync(APP_CONFIG.databasePath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  initializeSchema(db);
  seedAirportsAndSnapshot(db);
  ensureGlobalAirportsSeeded(db);
  applyExtendedSchemaAndSeed(db);
  ensureRootOwnerAccessLockdown(db);

  dbInstance = db;
  return db;
}

function initializeSchema(db: DatabaseSync): void {
  // PostgreSQL-ready ANSI SQL schema using TEXT ISO-8601 timestamps and explicit FK constraints
  db.exec(`
    CREATE TABLE IF NOT EXISTS airports (
      iata_code TEXT PRIMARY KEY,
      icao_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      country TEXT NOT NULL DEFAULT 'India',
      timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      terminals_count INTEGER NOT NULL DEFAULT 1,
      runways_count INTEGER NOT NULL DEFAULT 1,
      runway_status TEXT NOT NULL DEFAULT 'OPERATIONAL',
      weather_mode TEXT NOT NULL DEFAULT 'VFR',
      slot_capacity_per_hour INTEGER NOT NULL DEFAULT 20,
      operational_notes TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'duty_manager', 'operations_analyst')),
      assigned_airport_code TEXT REFERENCES airports(iata_code) ON DELETE SET NULL,
      can_manage_access INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS revoked_sessions (
      token_hash TEXT PRIMARY KEY,
      expires_at TEXT NOT NULL,
      revoked_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_revoked_sessions_expires_at ON revoked_sessions(expires_at);

    CREATE TABLE IF NOT EXISTS server_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS login_otp_challenges (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      otp_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      consumed_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_otp_user_id ON login_otp_challenges(user_id);

    CREATE TABLE IF NOT EXISTS gates (
      id TEXT PRIMARY KEY,
      airport_code TEXT NOT NULL REFERENCES airports(iata_code) ON DELETE CASCADE,
      terminal TEXT NOT NULL,
      gate_code TEXT NOT NULL,
      stand_type TEXT NOT NULL DEFAULT 'CONTACT',
      aircraft_compatibility TEXT NOT NULL DEFAULT 'A320/B737',
      status TEXT NOT NULL CHECK (status IN ('AVAILABLE', 'OCCUPIED', 'MAINTENANCE', 'RESERVED')),
      data_source TEXT NOT NULL DEFAULT 'SIMULATED' CHECK (data_source IN ('LIVE', 'SIMULATED', 'ESTIMATED')),
      updated_at TEXT NOT NULL,
      UNIQUE(airport_code, gate_code)
    );

    CREATE TABLE IF NOT EXISTS flights (
      id TEXT PRIMARY KEY,
      airport_code TEXT NOT NULL REFERENCES airports(iata_code) ON DELETE CASCADE,
      flight_number TEXT NOT NULL,
      airline TEXT NOT NULL,
      direction TEXT NOT NULL CHECK (direction IN ('ARRIVAL', 'DEPARTURE')),
      origin_code TEXT NOT NULL,
      destination_code TEXT NOT NULL,
      aircraft_type TEXT NOT NULL,
      gate_code TEXT,
      scheduled_hour INTEGER NOT NULL CHECK (scheduled_hour BETWEEN 0 AND 23),
      scheduled_time TEXT NOT NULL,
      estimated_time TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('ON_TIME', 'DELAYED', 'CANCELLED', 'BOARDING', 'DEPARTED')),
      delay_minutes INTEGER NOT NULL DEFAULT 0,
      passenger_count INTEGER NOT NULL DEFAULT 0,
      data_source TEXT NOT NULL DEFAULT 'SIMULATED' CHECK (data_source IN ('LIVE', 'SIMULATED', 'ESTIMATED')),
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_flights_airport_code ON flights(airport_code);
    CREATE INDEX IF NOT EXISTS idx_flights_status ON flights(status);

    CREATE TABLE IF NOT EXISTS disruptions (
      id TEXT PRIMARY KEY,
      airport_code TEXT NOT NULL REFERENCES airports(iata_code) ON DELETE CASCADE,
      flight_id TEXT REFERENCES flights(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('WEATHER', 'ATC_HOLD', 'TURNAROUND', 'TECHNICAL', 'CREW_SHORTAGE', 'GATE_CONFLICT', 'BAGGAGE')),
      severity TEXT NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
      status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'MONITORING', 'RESOLVED')),
      affected_passengers INTEGER NOT NULL DEFAULT 0,
      summary TEXT NOT NULL,
      data_source TEXT NOT NULL DEFAULT 'SIMULATED' CHECK (data_source IN ('LIVE', 'SIMULATED', 'ESTIMATED')),
      detected_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_disruptions_airport_code ON disruptions(airport_code);

    CREATE TABLE IF NOT EXISTS crew_members (
      id TEXT PRIMARY KEY,
      airport_code TEXT NOT NULL REFERENCES airports(iata_code) ON DELETE CASCADE,
      employee_code TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('CAPTAIN', 'FIRST_OFFICER', 'CABIN_CREW', 'GROUND_CREW')),
      availability TEXT NOT NULL CHECK (availability IN ('AVAILABLE', 'ON_DUTY', 'REST_REQUIRED', 'UNAVAILABLE')),
      duty_hours_used REAL NOT NULL DEFAULT 0,
      duty_hours_limit REAL NOT NULL DEFAULT 10,
      data_source TEXT NOT NULL DEFAULT 'SIMULATED' CHECK (data_source IN ('LIVE', 'SIMULATED', 'ESTIMATED')),
      updated_at TEXT NOT NULL,
      UNIQUE(airport_code, employee_code)
    );

    CREATE TABLE IF NOT EXISTS ai_recovery_runs (
      id TEXT PRIMARY KEY,
      airport_code TEXT NOT NULL REFERENCES airports(iata_code) ON DELETE CASCADE,
      disruption_id TEXT REFERENCES disruptions(id) ON DELETE SET NULL,
      workflow_status TEXT NOT NULL CHECK (workflow_status IN ('STANDBY', 'RUNNING', 'AWAITING_APPROVAL', 'APPROVED', 'REJECTED', 'FAILED')),
      agents_completed INTEGER NOT NULL DEFAULT 0,
      summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      actor_email TEXT NOT NULL,
      airport_code TEXT,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_audit_logs_airport_code ON audit_logs(airport_code);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
  `);
}

function seedAirportsAndSnapshot(db: DatabaseSync): void {
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM airports').get() as { cnt: number };
  if (existing.cnt > 0) return;

  const now = new Date().toISOString();

  const insertAirport = db.prepare(`
    INSERT INTO airports (
      iata_code, icao_code, name, city, state, country, timezone,
      latitude, longitude, terminals_count, runways_count, runway_status,
      weather_mode, slot_capacity_per_hour, operational_notes, is_active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'India', 'Asia/Kolkata', ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `);

  const airports = [
    [
      'HYD', 'VOHS', 'Rajiv Gandhi International Airport', 'Hyderabad', 'Telangana',
      17.2403, 78.4294, 1, 2, 'OPERATIONAL', 'VFR', 42,
      'Parallel runways 09L/27R and 09R/27L active. Crosswind monitoring enabled for afternoon bank.',
      now, now,
    ],
    [
      'BOM', 'VABB', 'Chhatrapati Shivaji Maharaj International Airport', 'Mumbai', 'Maharashtra',
      19.0896, 72.8656, 2, 2, 'REDUCED_CAPACITY', 'IFR', 46,
      'High-density monsoon holding pattern on approach. Cross-runway operations coordinated with ATC.',
      now, now,
    ],
    [
      'VTZ', 'VOVZ', 'Visakhapatnam International Airport', 'Visakhapatnam', 'Andhra Pradesh',
      17.7212, 83.2245, 1, 1, 'OPERATIONAL', 'VFR', 16,
      'Single runway 10/28 operational. Joint civil-naval slot coordination active during peak hours.',
      now, now,
    ],
  ];

  for (const row of airports) {
    insertAirport.run(...row);
  }

  // Seed gates independently per airport
  const insertGate = db.prepare(`
    INSERT INTO gates (id, airport_code, terminal, gate_code, stand_type, aircraft_compatibility, status, data_source, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'SIMULATED', ?)
  `);

  const gateSeeds: Array<[string, string, string, string, string, string]> = [
    // HYD gates (18 representative stands)
    ['HYD', 'T1', 'G01', 'CONTACT', 'A320/B737', 'OCCUPIED'],
    ['HYD', 'T1', 'G02', 'CONTACT', 'A320/B737', 'AVAILABLE'],
    ['HYD', 'T1', 'G03', 'CONTACT', 'A320/B737', 'OCCUPIED'],
    ['HYD', 'T1', 'G04', 'CONTACT', 'B787/A350', 'AVAILABLE'],
    ['HYD', 'T1', 'G05', 'CONTACT', 'A320/B737', 'OCCUPIED'],
    ['HYD', 'T1', 'G06', 'CONTACT', 'A320/B737', 'AVAILABLE'],
    ['HYD', 'T1', 'G07', 'CONTACT', 'A320/B737', 'MAINTENANCE'],
    ['HYD', 'T1', 'G08', 'CONTACT', 'B787/A350', 'OCCUPIED'],
    ['HYD', 'T1', 'G09', 'CONTACT', 'A320/B737', 'AVAILABLE'],
    ['HYD', 'T1', 'G10', 'CONTACT', 'A320/B737', 'OCCUPIED'],
    ['HYD', 'T1', 'G11', 'REMOTE', 'A320/ATR72', 'AVAILABLE'],
    ['HYD', 'T1', 'G12', 'REMOTE', 'A320/ATR72', 'AVAILABLE'],
    ['HYD', 'T1', 'G14', 'CONTACT', 'A321neo', 'OCCUPIED'],
    ['HYD', 'T1', 'G15', 'CONTACT', 'A320/B737', 'RESERVED'],
    ['HYD', 'T1', 'G16', 'REMOTE', 'ATR72', 'AVAILABLE'],
    ['HYD', 'T1', 'G17', 'REMOTE', 'A320/B737', 'AVAILABLE'],
    // BOM gates (20 representative stands across T1 & T2)
    ['BOM', 'T2', 'G41', 'CONTACT', 'B777/A350', 'OCCUPIED'],
    ['BOM', 'T2', 'G42', 'CONTACT', 'B787/A330', 'OCCUPIED'],
    ['BOM', 'T2', 'G43', 'CONTACT', 'A320/B737', 'OCCUPIED'],
    ['BOM', 'T2', 'G44', 'CONTACT', 'A320/B737', 'AVAILABLE'],
    ['BOM', 'T2', 'G45', 'CONTACT', 'B777/A380', 'OCCUPIED'],
    ['BOM', 'T2', 'G46', 'CONTACT', 'A320/B737', 'MAINTENANCE'],
    ['BOM', 'T2', 'G47', 'CONTACT', 'A320/B737', 'OCCUPIED'],
    ['BOM', 'T2', 'G48', 'CONTACT', 'B787/A350', 'RESERVED'],
    ['BOM', 'T2', 'G49', 'CONTACT', 'A320/B737', 'AVAILABLE'],
    ['BOM', 'T2', 'G50', 'CONTACT', 'A320/B737', 'OCCUPIED'],
    ['BOM', 'T1', 'G01A', 'CONTACT', 'A320/B737', 'OCCUPIED'],
    ['BOM', 'T1', 'G02A', 'CONTACT', 'A320/B737', 'AVAILABLE'],
    ['BOM', 'T1', 'G03A', 'CONTACT', 'A320/B737', 'OCCUPIED'],
    ['BOM', 'T1', 'G04A', 'CONTACT', 'A320/B737', 'AVAILABLE'],
    ['BOM', 'T1', 'G05A', 'REMOTE', 'A320/B737', 'OCCUPIED'],
    ['BOM', 'T1', 'G06A', 'REMOTE', 'A320/B737', 'AVAILABLE'],
    ['BOM', 'T1', 'G07A', 'REMOTE', 'ATR72/A320', 'AVAILABLE'],
    ['BOM', 'T2', 'G65', 'REMOTE', 'B787/A320', 'OCCUPIED'],
    // VTZ gates (10 stands)
    ['VTZ', 'T1', 'G01', 'CONTACT', 'A320/B737', 'OCCUPIED'],
    ['VTZ', 'T1', 'G02', 'CONTACT', 'A320/B737', 'AVAILABLE'],
    ['VTZ', 'T1', 'G03', 'CONTACT', 'A320/B737', 'OCCUPIED'],
    ['VTZ', 'T1', 'G04', 'CONTACT', 'A320/B737', 'AVAILABLE'],
    ['VTZ', 'T1', 'G05', 'REMOTE', 'ATR72/Q400', 'OCCUPIED'],
    ['VTZ', 'T1', 'G06', 'REMOTE', 'ATR72/Q400', 'AVAILABLE'],
    ['VTZ', 'T1', 'G07', 'REMOTE', 'A320/B737', 'AVAILABLE'],
    ['VTZ', 'T1', 'G08', 'REMOTE', 'A320/B737', 'MAINTENANCE'],
  ];

  for (const [airport, terminal, gateCode, standType, compat, status] of gateSeeds) {
    insertGate.run(`${airport}-${gateCode}`, airport, terminal, gateCode, standType, compat, status, now);
  }

  // Seed flights independently per airport (realistic Indian aviation routes, labelled SIMULATED)
  const insertFlight = db.prepare(`
    INSERT INTO flights (
      id, airport_code, flight_number, airline, direction, origin_code, destination_code,
      aircraft_type, gate_code, scheduled_hour, scheduled_time, estimated_time, status,
      delay_minutes, passenger_count, data_source, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SIMULATED', ?)
  `);

  const flightSeeds: Array<[string, string, string, string, string, string, string, string, number, string, string, string, number, number]> = [
    // HYD
    ['HYD', '6E-512', 'IndiGo', 'DEPARTURE', 'HYD', 'DEL', 'A321neo', 'G01', 8, '08:15', '08:15', 'DEPARTED', 0, 214],
    ['HYD', 'AI-542', 'Air India', 'ARRIVAL', 'BOM', 'HYD', 'A320neo', 'G03', 9, '09:05', '09:50', 'DELAYED', 45, 162],
    ['HYD', 'QP-1308', 'Akasa Air', 'DEPARTURE', 'HYD', 'BLR', 'B737 MAX 8', 'G05', 10, '10:20', '10:20', 'ON_TIME', 0, 178],
    ['HYD', '6E-7214', 'IndiGo', 'ARRIVAL', 'VTZ', 'HYD', 'ATR 72-600', 'G11', 10, '10:45', '10:45', 'ON_TIME', 0, 68],
    ['HYD', 'EK-527', 'Emirates', 'DEPARTURE', 'HYD', 'DXB', 'B777-300ER', 'G08', 11, '11:10', '11:35', 'DELAYED', 25, 341],
    ['HYD', 'AI-840', 'Air India', 'DEPARTURE', 'HYD', 'CCU', 'A320neo', 'G10', 12, '12:00', '12:00', 'BOARDING', 0, 154],
    ['HYD', '6E-408', 'IndiGo', 'ARRIVAL', 'MAA', 'HYD', 'A320neo', 'G14', 12, '12:30', '13:30', 'DELAYED', 60, 172],
    ['HYD', 'IX-2711', 'Air India Express', 'DEPARTURE', 'HYD', 'COK', 'B737-800', 'G02', 13, '13:15', '13:15', 'ON_TIME', 0, 164],
    ['HYD', '6E-6319', 'IndiGo', 'DEPARTURE', 'HYD', 'PNQ', 'A320neo', 'G04', 14, '14:05', '14:05', 'CANCELLED', 0, 148],
    ['HYD', 'QR-501', 'Qatar Airways', 'ARRIVAL', 'DOH', 'HYD', 'B787-9', 'G08', 15, '15:20', '15:20', 'ON_TIME', 0, 268],
    ['HYD', '6E-914', 'IndiGo', 'DEPARTURE', 'HYD', 'GOI', 'A320neo', 'G06', 16, '16:10', '16:10', 'ON_TIME', 0, 169],
    ['HYD', 'AI-559', 'Air India', 'ARRIVAL', 'DEL', 'HYD', 'A321neo', 'G15', 17, '17:40', '18:00', 'DELAYED', 20, 198],
    ['HYD', 'SG-442', 'SpiceJet', 'DEPARTURE', 'HYD', 'VGA', 'Q400', 'G16', 18, '18:25', '18:25', 'ON_TIME', 0, 72],
    ['HYD', '6E-147', 'IndiGo', 'ARRIVAL', 'DXB', 'HYD', 'A321neo', 'G01', 19, '19:50', '19:50', 'ON_TIME', 0, 205],
    // BOM
    ['BOM', 'AI-101', 'Air India', 'DEPARTURE', 'BOM', 'JFK', 'A350-900', 'G41', 8, '08:05', '09:15', 'DELAYED', 70, 308],
    ['BOM', '6E-172', 'IndiGo', 'ARRIVAL', 'DEL', 'BOM', 'A321neo', 'G43', 9, '09:10', '10:05', 'DELAYED', 55, 212],
    ['BOM', 'BA-138', 'British Airways', 'ARRIVAL', 'LHR', 'BOM', 'B777-200ER', 'G45', 9, '09:40', '10:25', 'DELAYED', 45, 289],
    ['BOM', 'QP-1102', 'Akasa Air', 'DEPARTURE', 'BOM', 'BLR', 'B737 MAX 8', 'G01A', 10, '10:15', '10:15', 'ON_TIME', 0, 181],
    ['BOM', '6E-5311', 'IndiGo', 'DEPARTURE', 'BOM', 'HYD', 'A320neo', 'G03A', 11, '11:00', '11:45', 'DELAYED', 45, 174],
    ['BOM', 'EK-505', 'Emirates', 'DEPARTURE', 'BOM', 'DXB', 'A380-800', 'G45', 11, '11:45', '11:45', 'BOARDING', 0, 462],
    ['BOM', 'AI-651', 'Air India', 'ARRIVAL', 'AMD', 'BOM', 'A320neo', 'G47', 12, '12:20', '12:20', 'CANCELLED', 0, 158],
    ['BOM', '6E-619', 'IndiGo', 'ARRIVAL', 'CCU', 'BOM', 'A321neo', 'G50', 13, '13:10', '13:40', 'DELAYED', 30, 206],
    ['BOM', 'LH-757', 'Lufthansa', 'DEPARTURE', 'BOM', 'FRA', 'B747-8', 'G42', 14, '14:00', '14:00', 'ON_TIME', 0, 334],
    ['BOM', 'SQ-423', 'Singapore Airlines', 'DEPARTURE', 'BOM', 'SIN', 'A350-900', 'G48', 15, '15:25', '15:55', 'DELAYED', 30, 246],
    ['BOM', '6E-209', 'IndiGo', 'DEPARTURE', 'BOM', 'GOX', 'A320neo', 'G05A', 16, '16:10', '16:10', 'ON_TIME', 0, 166],
    ['BOM', 'AI-687', 'Air India', 'ARRIVAL', 'MAA', 'BOM', 'A320neo', 'G65', 17, '17:05', '17:05', 'ON_TIME', 0, 170],
    ['BOM', 'QP-1420', 'Akasa Air', 'DEPARTURE', 'BOM', 'DEL', 'B737 MAX 8', 'G02A', 18, '18:20', '18:20', 'ON_TIME', 0, 179],
    ['BOM', '6E-803', 'IndiGo', 'ARRIVAL', 'COK', 'BOM', 'A320neo', 'G04A', 19, '19:15', '20:05', 'DELAYED', 50, 176],
    ['BOM', 'AI-640', 'Air India', 'DEPARTURE', 'BOM', 'VTZ', 'A320neo', 'G44', 20, '20:30', '20:30', 'ON_TIME', 0, 152],
    // VTZ
    ['VTZ', '6E-741', 'IndiGo', 'DEPARTURE', 'VTZ', 'HYD', 'A320neo', 'G01', 8, '08:30', '08:30', 'DEPARTED', 0, 161],
    ['VTZ', 'AI-452', 'Air India', 'ARRIVAL', 'DEL', 'VTZ', 'A320neo', 'G03', 10, '10:15', '10:50', 'DELAYED', 35, 149],
    ['VTZ', '6E-7213', 'IndiGo', 'ARRIVAL', 'MAA', 'VTZ', 'ATR 72-600', 'G05', 11, '11:20', '11:20', 'ON_TIME', 0, 64],
    ['VTZ', 'QP-1604', 'Akasa Air', 'DEPARTURE', 'VTZ', 'BLR', 'B737 MAX 8', 'G02', 13, '13:05', '13:05', 'ON_TIME', 0, 158],
    ['VTZ', '6E-642', 'IndiGo', 'DEPARTURE', 'VTZ', 'BOM', 'A320neo', 'G01', 15, '15:10', '15:35', 'DELAYED', 25, 166],
    ['VTZ', 'IX-1988', 'Air India Express', 'ARRIVAL', 'SIN', 'VTZ', 'B737-800', 'G03', 16, '16:40', '16:40', 'ON_TIME', 0, 142],
    ['VTZ', '6E-7119', 'IndiGo', 'DEPARTURE', 'VTZ', 'TIR', 'ATR 72-600', 'G05', 18, '18:00', '18:00', 'ON_TIME', 0, 58],
    ['VTZ', 'AI-451', 'Air India', 'DEPARTURE', 'VTZ', 'DEL', 'A320neo', 'G04', 19, '19:20', '19:20', 'ON_TIME', 0, 155],
  ];

  flightSeeds.forEach((f, idx) => {
    const [airport, flightNo, airline, dir, orig, dest, aircraft, gate, hour, sched, est, status, delay, pax] = f;
    insertFlight.run(
      `${airport}-FLT-${String(idx + 1).padStart(3, '0')}`,
      airport, flightNo, airline, dir, orig, dest, aircraft, gate, hour, sched, est, status, delay, pax, now
    );
  });

  // Seed active disruptions independently per airport
  const insertDisruption = db.prepare(`
    INSERT INTO disruptions (
      id, airport_code, flight_id, title, category, severity, status,
      affected_passengers, summary, data_source, detected_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'SIMULATED', ?, ?)
  `);

  const disruptionSeeds: Array<[string, string, string | null, string, string, string, string, number, string]> = [
    ['HYD-DSP-01', 'HYD', 'HYD-FLT-002', 'Inbound turnaround slip from BOM', 'TURNAROUND', 'HIGH', 'ACTIVE', 162, 'AI-542 delayed 45 minutes due to Mumbai approach congestion; connecting departures under review.'],
    ['HYD-DSP-02', 'HYD', 'HYD-FLT-007', 'Late arriving aircraft from Chennai', 'ATC_HOLD', 'MEDIUM', 'ACTIVE', 172, '6E-408 held 60 minutes on southern arrival corridor; gate G14 turnaround buffer compressed.'],
    ['HYD-DSP-03', 'HYD', 'HYD-FLT-009', 'PNQ sector cancellation', 'TECHNICAL', 'HIGH', 'MONITORING', 148, '6E-6319 cancelled following hydraulic inspection advisory. Rebooking workflow queued for Phase 2/3.'],
    ['BOM-DSP-01', 'BOM', 'BOM-FLT-015', 'Long-haul slot delay for AI-101', 'WEATHER', 'CRITICAL', 'ACTIVE', 308, 'Reduced IFR departure rate impacting widebody stand G41 release for westbound bank.'],
    ['BOM-DSP-02', 'BOM', 'BOM-FLT-016', 'Holding stack congestion — DEL corridor', 'ATC_HOLD', 'HIGH', 'ACTIVE', 212, 'Arrival delays averaging 45–55 minutes across T2 domestic piers during peak wave.'],
    ['BOM-DSP-03', 'BOM', 'BOM-FLT-021', 'Ahmedabad inbound cancelled', 'WEATHER', 'MEDIUM', 'ACTIVE', 158, 'AI-651 cancelled due to severe crosswind limit at origin; connecting pax require manual tracking.'],
    ['BOM-DSP-04', 'BOM', 'BOM-FLT-019', 'Stand G03A turnaround conflict', 'GATE_CONFLICT', 'MEDIUM', 'MONITORING', 174, 'Delayed 6E-5311 overlaps scheduled pushback window on T1 contact stand G03A.'],
    ['VTZ-DSP-01', 'VTZ', 'VTZ-FLT-031', 'Delhi inbound late release', 'ATC_HOLD', 'MEDIUM', 'ACTIVE', 149, 'AI-452 running 35 minutes behind schedule; single-runway arrival slot re-sequenced.'],
    ['VTZ-DSP-02', 'VTZ', 'VTZ-FLT-034', 'Crew turnaround margin alert', 'CREW_SHORTAGE', 'LOW', 'MONITORING', 166, '6E-642 operating crew approaching soft duty buffer if outbound departure slips past 16:00 IST.'],
  ];

  for (const [id, airport, flightId, title, cat, sev, status, pax, summary] of disruptionSeeds) {
    insertDisruption.run(id, airport, flightId, title, cat, sev, status, pax, summary, now, now);
  }

  // Seed crew rosters per airport
  const insertCrew = db.prepare(`
    INSERT INTO crew_members (
      id, airport_code, employee_code, full_name, role, availability,
      duty_hours_used, duty_hours_limit, data_source, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'SIMULATED', ?)
  `);

  const crewSeeds: Array<[string, string, string, string, string, number, number]> = [
    // HYD
    ['HYD', 'HYD-C101', 'Capt. Arvind Rao', 'CAPTAIN', 'AVAILABLE', 3.5, 10],
    ['HYD', 'HYD-C102', 'Capt. Meera Nair', 'CAPTAIN', 'ON_DUTY', 6.8, 10],
    ['HYD', 'HYD-F201', 'FO Karthik Reddy', 'FIRST_OFFICER', 'AVAILABLE', 2.0, 10],
    ['HYD', 'HYD-F202', 'FO Ananya Verma', 'FIRST_OFFICER', 'REST_REQUIRED', 9.4, 10],
    ['HYD', 'HYD-B301', 'Priya Deshmukh', 'CABIN_CREW', 'AVAILABLE', 4.0, 12],
    ['HYD', 'HYD-B302', 'Siddharth Kulkarni', 'CABIN_CREW', 'ON_DUTY', 7.2, 12],
    ['HYD', 'HYD-G401', 'Ramesh Goud', 'GROUND_CREW', 'AVAILABLE', 3.0, 8],
    ['HYD', 'HYD-G402', 'Farhan Ali', 'GROUND_CREW', 'AVAILABLE', 4.5, 8],
    ['HYD', 'HYD-G403', 'Lakshmi Devi', 'GROUND_CREW', 'ON_DUTY', 6.0, 8],
    ['HYD', 'HYD-B303', 'Nikhil Sharma', 'CABIN_CREW', 'AVAILABLE', 1.5, 12],
    // BOM
    ['BOM', 'BOM-C101', 'Capt. Rohan Joshi', 'CAPTAIN', 'ON_DUTY', 7.8, 10],
    ['BOM', 'BOM-C102', 'Capt. Neha Patwardhan', 'CAPTAIN', 'AVAILABLE', 2.5, 10],
    ['BOM', 'BOM-C103', 'Capt. Vikram Malhotra', 'CAPTAIN', 'REST_REQUIRED', 9.7, 10],
    ['BOM', 'BOM-F201', 'FO Devansh Shah', 'FIRST_OFFICER', 'AVAILABLE', 3.2, 10],
    ['BOM', 'BOM-F202', 'FO Ishita Banerjee', 'FIRST_OFFICER', 'ON_DUTY', 6.4, 10],
    ['BOM', 'BOM-B301', 'Kavita Menon', 'CABIN_CREW', 'AVAILABLE', 4.1, 12],
    ['BOM', 'BOM-B302', 'Tanvi Sawant', 'CABIN_CREW', 'ON_DUTY', 8.0, 12],
    ['BOM', 'BOM-B303', 'Arjun Mehta', 'CABIN_CREW', 'AVAILABLE', 2.0, 12],
    ['BOM', 'BOM-G401', 'Suresh More', 'GROUND_CREW', 'ON_DUTY', 5.5, 8],
    ['BOM', 'BOM-G402', 'Imran Shaikh', 'GROUND_CREW', 'AVAILABLE', 2.2, 8],
    ['BOM', 'BOM-G403', 'Deepak Tiwari', 'GROUND_CREW', 'REST_REQUIRED', 8.0, 8],
    ['BOM', 'BOM-G404', 'Pooja Iyer', 'GROUND_CREW', 'AVAILABLE', 3.6, 8],
    // VTZ
    ['VTZ', 'VTZ-C101', 'Capt. Srinivas Murthy', 'CAPTAIN', 'AVAILABLE', 2.8, 10],
    ['VTZ', 'VTZ-C102', 'Capt. Aparna Rao', 'CAPTAIN', 'ON_DUTY', 7.5, 10],
    ['VTZ', 'VTZ-F201', 'FO Teja Varma', 'FIRST_OFFICER', 'AVAILABLE', 3.0, 10],
    ['VTZ', 'VTZ-B301', 'Swathi Naidu', 'CABIN_CREW', 'AVAILABLE', 4.2, 12],
    ['VTZ', 'VTZ-B302', 'Kiran Kumar', 'CABIN_CREW', 'ON_DUTY', 6.9, 12],
    ['VTZ', 'VTZ-G401', 'Mahesh Babu P.', 'GROUND_CREW', 'AVAILABLE', 2.5, 8],
    ['VTZ', 'VTZ-G402', 'Ravi Prasad', 'GROUND_CREW', 'AVAILABLE', 3.8, 8],
  ];

  for (const [airport, empCode, fullName, role, avail, used, limit] of crewSeeds) {
    insertCrew.run(`${airport}-${empCode}`, airport, empCode, fullName, role, avail, used, limit, now);
  }

  // Initial system audit log entry documenting DB initialization
  db.prepare(`
    INSERT INTO audit_logs (actor_user_id, actor_email, airport_code, action, entity_type, entity_id, details_json, created_at)
    VALUES (NULL, 'system@aeronexus.local', NULL, 'DATABASE_INITIALIZED', 'SYSTEM', 'sqlite-schema-v1', ?, ?)
  `).run(
    JSON.stringify({ phase: 1, airports: ['HYD', 'BOM', 'VTZ'], dataProvenance: 'SIMULATED' }),
    now
  );
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

function ensureRootOwnerAccessLockdown(db: DatabaseSync): void {
  const cols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === 'can_manage_access')) {
    db.exec('ALTER TABLE users ADD COLUMN can_manage_access INTEGER NOT NULL DEFAULT 0;');
  }

  const ownerEmail = APP_CONFIG.primaryOwnerEmail;
  const now = new Date().toISOString();

  // Guarantee the root owner always retains active full administrator & delegation powers
  db.prepare(`
    UPDATE users
    SET role = 'admin', can_manage_access = 1, is_active = 1, updated_at = ?
    WHERE LOWER(email) = ?
  `).run(now, ownerEmail);

  const marker = db
    .prepare('SELECT value FROM server_meta WHERE key = ?')
    .get('owner_only_lockdown_v1') as { value: string } | undefined;

  if (!marker) {
    db.prepare(`
      DELETE FROM sessions
      WHERE user_id IN (SELECT id FROM users WHERE LOWER(email) != ?)
    `).run(ownerEmail);
    db.prepare(`
      UPDATE users
      SET is_active = 0, can_manage_access = 0, updated_at = ?
      WHERE LOWER(email) != ?
    `).run(now, ownerEmail);
    db.prepare(`
      INSERT OR REPLACE INTO server_meta (key, value, updated_at)
      VALUES ('owner_only_lockdown_v1', ?, ?)
    `).run(ownerEmail, now);
  }
}
