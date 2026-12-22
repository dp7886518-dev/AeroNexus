import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export function applyExtendedSchemaAndSeed(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS aircraft (
      id TEXT PRIMARY KEY,
      airport_code TEXT NOT NULL REFERENCES airports(iata_code) ON DELETE CASCADE,
      registration TEXT NOT NULL UNIQUE,
      model TEXT NOT NULL,
      seat_capacity INTEGER NOT NULL DEFAULT 180,
      status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'TURNAROUND', 'MAINTENANCE', 'GROUNDED')),
      assigned_flight_id TEXT REFERENCES flights(id) ON DELETE SET NULL,
      data_source TEXT NOT NULL DEFAULT 'SIMULATED' CHECK (data_source IN ('LIVE', 'SIMULATED', 'ESTIMATED')),
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_aircraft_airport ON aircraft(airport_code);

    CREATE TABLE IF NOT EXISTS passengers (
      id TEXT PRIMARY KEY,
      airport_code TEXT NOT NULL REFERENCES airports(iata_code) ON DELETE CASCADE,
      flight_id TEXT REFERENCES flights(id) ON DELETE SET NULL,
      pnr TEXT NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      seat_number TEXT NOT NULL,
      cabin_class TEXT NOT NULL DEFAULT 'ECONOMY' CHECK (cabin_class IN ('ECONOMY', 'PREMIUM_ECONOMY', 'BUSINESS')),
      connection_flight_id TEXT REFERENCES flights(id) ON DELETE SET NULL,
      connection_status TEXT NOT NULL DEFAULT 'OK' CHECK (connection_status IN ('OK', 'AT_RISK', 'MISSED', 'REBOOKED')),
      checkin_status TEXT NOT NULL DEFAULT 'NOT_CHECKED_IN' CHECK (checkin_status IN ('NOT_CHECKED_IN', 'CHECKED_IN', 'BOARDED')),
      qr_token TEXT NOT NULL UNIQUE,
      data_source TEXT NOT NULL DEFAULT 'SIMULATED' CHECK (data_source IN ('LIVE', 'SIMULATED', 'ESTIMATED')),
      updated_at TEXT NOT NULL,
      UNIQUE(airport_code, pnr, full_name)
    );

    CREATE INDEX IF NOT EXISTS idx_passengers_airport ON passengers(airport_code);
    CREATE INDEX IF NOT EXISTS idx_passengers_flight ON passengers(flight_id);

    CREATE TABLE IF NOT EXISTS baggage_items (
      id TEXT PRIMARY KEY,
      airport_code TEXT NOT NULL REFERENCES airports(iata_code) ON DELETE CASCADE,
      tag_number TEXT NOT NULL UNIQUE,
      passenger_id TEXT REFERENCES passengers(id) ON DELETE SET NULL,
      flight_id TEXT REFERENCES flights(id) ON DELETE SET NULL,
      transfer_flight_id TEXT REFERENCES flights(id) ON DELETE SET NULL,
      weight_kg REAL NOT NULL DEFAULT 15,
      status TEXT NOT NULL CHECK (status IN ('CHECKED_IN', 'SORTING', 'LOADED', 'TRANSFER_RISK', 'OFFLOADED', 'REROUTED')),
      handling_note TEXT NOT NULL DEFAULT '',
      data_source TEXT NOT NULL DEFAULT 'SIMULATED' CHECK (data_source IN ('LIVE', 'SIMULATED', 'ESTIMATED')),
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_baggage_airport ON baggage_items(airport_code);

    CREATE TABLE IF NOT EXISTS ai_agent_steps (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES ai_recovery_runs(id) ON DELETE CASCADE,
      step_order INTEGER NOT NULL,
      agent_name TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('COMPLETED', 'FALLBACK', 'FAILED')),
      execution_mode TEXT NOT NULL CHECK (execution_mode IN ('GEMINI_AI', 'DETERMINISTIC_FALLBACK')),
      duration_ms INTEGER NOT NULL DEFAULT 0,
      input_summary_json TEXT NOT NULL DEFAULT '{}',
      output_json TEXT NOT NULL DEFAULT '{}',
      validation_notes_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_agent_steps_run ON ai_agent_steps(run_id, step_order);

    CREATE TABLE IF NOT EXISTS recovery_plans (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES ai_recovery_runs(id) ON DELETE CASCADE,
      airport_code TEXT NOT NULL REFERENCES airports(iata_code) ON DELETE CASCADE,
      disruption_id TEXT REFERENCES disruptions(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      priority TEXT NOT NULL CHECK (priority IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW')),
      execution_mode TEXT NOT NULL CHECK (execution_mode IN ('GEMINI_AI', 'DETERMINISTIC_FALLBACK')),
      rationale TEXT NOT NULL,
      actions_json TEXT NOT NULL DEFAULT '[]',
      conflicts_json TEXT NOT NULL DEFAULT '[]',
      human_approvals_json TEXT NOT NULL DEFAULT '[]',
      approval_status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (approval_status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')),
      approved_by_email TEXT,
      approved_at TEXT,
      approval_note TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_recovery_plans_airport ON recovery_plans(airport_code);

    CREATE TABLE IF NOT EXISTS whatsapp_notifications (
      id TEXT PRIMARY KEY,
      airport_code TEXT NOT NULL REFERENCES airports(iata_code) ON DELETE CASCADE,
      passenger_id TEXT REFERENCES passengers(id) ON DELETE SET NULL,
      recipient_phone TEXT NOT NULL,
      message_body TEXT NOT NULL,
      delivery_status TEXT NOT NULL CHECK (delivery_status IN ('SENT', 'DRY_RUN_NO_TWILIO', 'FAILED')),
      provider_sid TEXT,
      error_message TEXT,
      sent_by_email TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_whatsapp_airport ON whatsapp_notifications(airport_code);

    CREATE TABLE IF NOT EXISTS external_feed_snapshots (
      id TEXT PRIMARY KEY,
      airport_code TEXT NOT NULL REFERENCES airports(iata_code) ON DELETE CASCADE,
      feed_type TEXT NOT NULL CHECK (feed_type IN ('OPENSKY', 'WEATHER')),
      data_source TEXT NOT NULL CHECK (data_source IN ('LIVE', 'SIMULATED', 'UNAVAILABLE')),
      payload_json TEXT NOT NULL,
      status_note TEXT NOT NULL DEFAULT '',
      fetched_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS flight_instructions (
      id TEXT PRIMARY KEY,
      airport_code TEXT NOT NULL,
      flight_id TEXT REFERENCES flights(id) ON DELETE SET NULL,
      corridor_id TEXT,
      flight_number TEXT NOT NULL,
      instruction_type TEXT NOT NULL CHECK (
        instruction_type IN (
          'WEATHER_AVOIDANCE',
          'ALTITUDE_CHANGE',
          'HEADING_VECTOR',
          'SPEED_ADJUST',
          'HOLD_PATTERN',
          'REROUTE',
          'DIVERT',
          'CLEAR_APPROACH'
        )
      ),
      priority TEXT NOT NULL DEFAULT 'ROUTINE' CHECK (priority IN ('ROUTINE', 'URGENT', 'EMERGENCY')),
      heading_deg INTEGER,
      altitude_fl TEXT,
      speed_kts INTEGER,
      weather_reason TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'DISPATCHED' CHECK (
        status IN ('DISPATCHED', 'ACKNOWLEDGED', 'EXECUTING', 'COMPLETED')
      ),
      issued_by_email TEXT NOT NULL,
      created_at TEXT NOT NULL,
      acknowledged_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_flight_instructions_airport ON flight_instructions(airport_code, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_flight_instructions_flight ON flight_instructions(flight_id, created_at DESC);
  `);

  // Safe idempotent column additions to existing Phase 1 ai_recovery_runs table
  const runCols = db.prepare(`PRAGMA table_info(ai_recovery_runs)`).all() as Array<{ name: string }>;
  const existingNames = new Set(runCols.map((c) => c.name));
  if (!existingNames.has('execution_mode')) {
    db.exec(`ALTER TABLE ai_recovery_runs ADD COLUMN execution_mode TEXT NOT NULL DEFAULT 'DETERMINISTIC_FALLBACK';`);
  }
  if (!existingNames.has('triggered_by_email')) {
    db.exec(`ALTER TABLE ai_recovery_runs ADD COLUMN triggered_by_email TEXT NOT NULL DEFAULT 'system@aeronexus.local';`);
  }
  if (!existingNames.has('error_message')) {
    db.exec(`ALTER TABLE ai_recovery_runs ADD COLUMN error_message TEXT;`);
  }
  if (!existingNames.has('completed_at')) {
    db.exec(`ALTER TABLE ai_recovery_runs ADD COLUMN completed_at TEXT;`);
  }

  seedDigitalTwinRecords(db);
}

function seedDigitalTwinRecords(db: DatabaseSync): void {
  const paxCount = db.prepare('SELECT COUNT(*) AS cnt FROM passengers').get() as { cnt: number };
  if (paxCount.cnt > 0) return;

  const now = new Date().toISOString();

  // Seed aircraft per airport
  const insertAircraft = db.prepare(`
    INSERT INTO aircraft (id, airport_code, registration, model, seat_capacity, status, assigned_flight_id, data_source, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'SIMULATED', ?)
  `);

  const aircraftSeeds: Array<[string, string, string, string, number, string, string | null]> = [
    ['HYD-AC-01', 'HYD', 'VT-IXL', 'A321neo', 222, 'ACTIVE', 'HYD-FLT-001'],
    ['HYD-AC-02', 'HYD', 'VT-CID', 'A320neo', 180, 'TURNAROUND', 'HYD-FLT-002'],
    ['HYD-AC-03', 'HYD', 'VT-YAC', 'B737 MAX 8', 189, 'ACTIVE', 'HYD-FLT-003'],
    ['HYD-AC-04', 'HYD', 'VT-IMN', 'ATR 72-600', 78, 'TURNAROUND', 'HYD-FLT-004'],
    ['HYD-AC-05', 'HYD', 'A6-ENB', 'B777-300ER', 360, 'TURNAROUND', 'HYD-FLT-005'],
    ['HYD-AC-06', 'HYD', 'VT-EXO', 'A320neo', 180, 'MAINTENANCE', 'HYD-FLT-009'],
    ['BOM-AC-01', 'BOM', 'VT-JRA', 'A350-900', 316, 'TURNAROUND', 'BOM-FLT-015'],
    ['BOM-AC-02', 'BOM', 'VT-IKQ', 'A321neo', 222, 'TURNAROUND', 'BOM-FLT-016'],
    ['BOM-AC-03', 'BOM', 'G-YMMC', 'B777-200ER', 336, 'ACTIVE', 'BOM-FLT-017'],
    ['BOM-AC-04', 'BOM', 'A6-EUZ', 'A380-800', 484, 'ACTIVE', 'BOM-FLT-020'],
    ['BOM-AC-05', 'BOM', 'VT-EXR', 'A320neo', 180, 'GROUNDED', 'BOM-FLT-021'],
    ['BOM-AC-06', 'BOM', 'VT-YBM', 'B737 MAX 8', 189, 'ACTIVE', 'BOM-FLT-018'],
    ['VTZ-AC-01', 'VTZ', 'VT-IVZ', 'A320neo', 180, 'ACTIVE', 'VTZ-FLT-030'],
    ['VTZ-AC-02', 'VTZ', 'VT-EXV', 'A320neo', 180, 'TURNAROUND', 'VTZ-FLT-031'],
    ['VTZ-AC-03', 'VTZ', 'VT-IAR', 'ATR 72-600', 78, 'TURNAROUND', 'VTZ-FLT-032'],
    ['VTZ-AC-04', 'VTZ', 'VT-YVZ', 'B737 MAX 8', 189, 'ACTIVE', 'VTZ-FLT-033'],
  ];

  for (const row of aircraftSeeds) {
    insertAircraft.run(...row, now);
  }

  // Seed passengers independently per airport with realistic connecting flight exposures
  const insertPax = db.prepare(`
    INSERT INTO passengers (
      id, airport_code, flight_id, pnr, full_name, phone, seat_number, cabin_class,
      connection_flight_id, connection_status, checkin_status, qr_token, data_source, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SIMULATED', ?)
  `);

  const paxSeeds: Array<[string, string, string, string, string, string, string, string, string | null, string, string]> = [
    // HYD
    ['HYD-PAX-01', 'HYD', 'HYD-FLT-002', 'PNRHYD1', 'Aarav Kulkarni', '+919000010101', '12A', 'ECONOMY', 'HYD-FLT-005', 'AT_RISK', 'CHECKED_IN'],
    ['HYD-PAX-02', 'HYD', 'HYD-FLT-002', 'PNRHYD2', 'Sneha Reddy', '+919000010102', '4C', 'BUSINESS', 'HYD-FLT-005', 'AT_RISK', 'CHECKED_IN'],
    ['HYD-PAX-03', 'HYD', 'HYD-FLT-007', 'PNRHYD3', 'Vikramaditya Rao', '+919000010103', '19F', 'ECONOMY', 'HYD-FLT-008', 'MISSED', 'CHECKED_IN'],
    ['HYD-PAX-04', 'HYD', 'HYD-FLT-007', 'PNRHYD4', 'Meghana Nair', '+919000010104', '8B', 'PREMIUM_ECONOMY', 'HYD-FLT-008', 'AT_RISK', 'NOT_CHECKED_IN'],
    ['HYD-PAX-05', 'HYD', 'HYD-FLT-009', 'PNRHYD5', 'Rohan Deshpande', '+919000010105', '15D', 'ECONOMY', null, 'MISSED', 'NOT_CHECKED_IN'],
    ['HYD-PAX-06', 'HYD', 'HYD-FLT-009', 'PNRHYD6', 'Harika Prasad', '+919000010106', '2A', 'BUSINESS', null, 'MISSED', 'CHECKED_IN'],
    ['HYD-PAX-07', 'HYD', 'HYD-FLT-003', 'PNRHYD7', 'Karan Mehta', '+919000010107', '22C', 'ECONOMY', null, 'OK', 'BOARDED'],
    ['HYD-PAX-08', 'HYD', 'HYD-FLT-006', 'PNRHYD8', 'Divya Menon', '+919000010108', '10E', 'ECONOMY', null, 'OK', 'CHECKED_IN'],
    // BOM
    ['BOM-PAX-01', 'BOM', 'BOM-FLT-016', 'PNRBOM1', 'Aditya Joshi', '+919000020201', '14A', 'ECONOMY', 'BOM-FLT-015', 'AT_RISK', 'CHECKED_IN'],
    ['BOM-PAX-02', 'BOM', 'BOM-FLT-016', 'PNRBOM2', 'Pooja Sawant', '+919000020202', '3B', 'BUSINESS', 'BOM-FLT-020', 'MISSED', 'CHECKED_IN'],
    ['BOM-PAX-03', 'BOM', 'BOM-FLT-017', 'PNRBOM3', 'Siddharth Kapoor', '+919000020203', '21F', 'PREMIUM_ECONOMY', 'BOM-FLT-019', 'AT_RISK', 'NOT_CHECKED_IN'],
    ['BOM-PAX-04', 'BOM', 'BOM-FLT-021', 'PNRBOM4', 'Neha Shah', '+919000020204', '9C', 'ECONOMY', 'BOM-FLT-024', 'MISSED', 'CHECKED_IN'],
    ['BOM-PAX-05', 'BOM', 'BOM-FLT-021', 'PNRBOM5', 'Zoya Mirza', '+919000020205', '17D', 'ECONOMY', null, 'MISSED', 'NOT_CHECKED_IN'],
    ['BOM-PAX-06', 'BOM', 'BOM-FLT-015', 'PNRBOM6', 'Rajeshwar Iyer', '+919000020206', '5A', 'BUSINESS', null, 'AT_RISK', 'CHECKED_IN'],
    ['BOM-PAX-07', 'BOM', 'BOM-FLT-020', 'PNRBOM7', 'Anjali Patwardhan', '+919000020207', '28C', 'ECONOMY', null, 'OK', 'BOARDED'],
    ['BOM-PAX-08', 'BOM', 'BOM-FLT-018', 'PNRBOM8', 'Farid Merchant', '+919000020208', '11B', 'ECONOMY', null, 'OK', 'CHECKED_IN'],
    // VTZ
    ['VTZ-PAX-01', 'VTZ', 'VTZ-FLT-031', 'PNRVTZ1', 'Suresh Naidu', '+919000030301', '7A', 'ECONOMY', 'VTZ-FLT-034', 'AT_RISK', 'CHECKED_IN'],
    ['VTZ-PAX-02', 'VTZ', 'VTZ-FLT-031', 'PNRVTZ2', 'Bhavana Varma', '+919000030302', '12C', 'ECONOMY', null, 'OK', 'CHECKED_IN'],
    ['VTZ-PAX-03', 'VTZ', 'VTZ-FLT-034', 'PNRVTZ3', 'Sai Krishna', '+919000030303', '4D', 'PREMIUM_ECONOMY', null, 'AT_RISK', 'NOT_CHECKED_IN'],
    ['VTZ-PAX-04', 'VTZ', 'VTZ-FLT-032', 'PNRVTZ4', 'Swetha Murthy', '+919000030304', '16B', 'ECONOMY', 'VTZ-FLT-033', 'OK', 'CHECKED_IN'],
    ['VTZ-PAX-05', 'VTZ', 'VTZ-FLT-035', 'PNRVTZ5', 'Prakash Rao', '+919000030305', '18E', 'ECONOMY', null, 'OK', 'NOT_CHECKED_IN'],
  ];

  for (const [id, ap, flt, pnr, name, phone, seat, cabin, conn, connStatus, checkin] of paxSeeds) {
    const token = `ANX-${ap}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    insertPax.run(id, ap, flt, pnr, name, phone, seat, cabin, conn, connStatus, checkin, token, now);
  }

  // Seed baggage records linked to passengers and flights
  const insertBag = db.prepare(`
    INSERT INTO baggage_items (
      id, airport_code, tag_number, passenger_id, flight_id, transfer_flight_id,
      weight_kg, status, handling_note, data_source, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'SIMULATED', ?)
  `);

  const bagSeeds: Array<[string, string, string, string, string, string | null, number, string, string]> = [
    ['HYD-BAG-01', 'HYD', '098-HYD-44101', 'HYD-PAX-01', 'HYD-FLT-002', 'HYD-FLT-005', 22.4, 'TRANSFER_RISK', 'Minimum connect time compressed to 32 min due to AI-542 slip.'],
    ['HYD-BAG-02', 'HYD', '098-HYD-44102', 'HYD-PAX-02', 'HYD-FLT-002', 'HYD-FLT-005', 18.0, 'TRANSFER_RISK', 'Priority business tag — expedite ramp transfer to G08.'],
    ['HYD-BAG-03', 'HYD', '098-HYD-44103', 'HYD-PAX-03', 'HYD-FLT-007', 'HYD-FLT-008', 14.8, 'OFFLOADED', 'Missed connecting leg IX-2711; hold at Domestic Pier B belt.'],
    ['HYD-BAG-04', 'HYD', '098-HYD-44104', 'HYD-PAX-05', 'HYD-FLT-009', null, 19.2, 'OFFLOADED', 'Flight 6E-6319 cancelled; stage for rebooking carousel.'],
    ['HYD-BAG-05', 'HYD', '098-HYD-44105', 'HYD-PAX-07', 'HYD-FLT-003', null, 12.5, 'LOADED', 'Container AKH-224 closed on stand G05.'],
    ['BOM-BAG-01', 'BOM', '098-BOM-78201', 'BOM-PAX-01', 'BOM-FLT-016', 'BOM-FLT-015', 23.0, 'TRANSFER_RISK', 'T2 domestic-to-international customs re-screen required.'],
    ['BOM-BAG-02', 'BOM', '098-BOM-78202', 'BOM-PAX-02', 'BOM-FLT-016', 'BOM-FLT-020', 26.5, 'TRANSFER_RISK', 'Tight A380 baggage cutoff on stand G45.'],
    ['BOM-BAG-03', 'BOM', '098-BOM-78203', 'BOM-PAX-04', 'BOM-FLT-021', 'BOM-FLT-024', 17.4, 'OFFLOADED', 'Origin flight cancelled; transfer routing suspended pending rebooking.'],
    ['BOM-BAG-04', 'BOM', '098-BOM-78204', 'BOM-PAX-06', 'BOM-FLT-015', null, 28.0, 'SORTING', 'Hold in T2 Pier West sorter until slot release confirmed.'],
    ['BOM-BAG-05', 'BOM', '098-BOM-78205', 'BOM-PAX-07', 'BOM-FLT-020', null, 20.1, 'LOADED', 'Loaded into widebody forward hold.'],
    ['VTZ-BAG-01', 'VTZ', '098-VTZ-31901', 'VTZ-PAX-01', 'VTZ-FLT-031', 'VTZ-FLT-034', 16.0, 'TRANSFER_RISK', 'Arrival delay narrows transfer buffer on apron stand G03 to G01.'],
    ['VTZ-BAG-02', 'VTZ', '098-VTZ-31902', 'VTZ-PAX-02', 'VTZ-FLT-031', null, 11.4, 'SORTING', 'Standard domestic carousel 1 discharge queued.'],
    ['VTZ-BAG-03', 'VTZ', '098-VTZ-31903', 'VTZ-PAX-04', 'VTZ-FLT-032', 'VTZ-FLT-033', 13.8, 'CHECKED_IN', 'Tagged through to BLR; nominal turnaround window.'],
  ];

  for (const row of bagSeeds) {
    insertBag.run(...row, now);
  }
}
