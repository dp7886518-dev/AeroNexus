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
  let actorUserId: string | null = entry.actorUserId ?? null;
  if (actorUserId) {
    const exists = db.prepare('SELECT 1 FROM users WHERE id = ?').get(actorUserId);
    if (!exists) {
      actorUserId = null;
    }
  }

  const stmt = db.prepare(`
    INSERT INTO audit_logs (
      actor_user_id, actor_email, airport_code, action, entity_type, entity_id, details_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    actorUserId,
    entry.actorEmail,
    entry.airportCode ?? null,
    entry.action,
    entry.entityType,
    entry.entityId ?? null,
    JSON.stringify(entry.details ?? {}),
    new Date().toISOString()
  );
}
