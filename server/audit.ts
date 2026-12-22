import { getDb } from './db.ts';

export interface AuditEntryInput {
  actorUserId?: string | null;
  actorEmail: string;
  airportCode?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
}

export function writeAuditLog(entry: AuditEntryInput): void {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO audit_logs (
      actor_user_id, actor_email, airport_code, action, entity_type, entity_id, details_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    entry.actorUserId ?? null,
    entry.actorEmail,
    entry.airportCode ?? null,
    entry.action,
    entry.entityType,
    entry.entityId ?? null,
    JSON.stringify(entry.details ?? {}),
    new Date().toISOString()
  );
}
