import crypto from 'node:crypto';
import { Router } from 'express';
import { getDb } from '../db.ts';
import { APP_CONFIG } from '../config.ts';
import { writeAuditLog } from '../audit.ts';
import { requireAuth, requireRole, type AuthedRequest } from '../auth.ts';
import { normalizeAirportCode, sanitizeText } from '../security.ts';
import { executeSixAgentWorkflow } from '../services/multiAgentWorkflow.ts';

const router = Router();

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

function safeJsonArray(raw: string): unknown[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function safeJsonObj(raw: string): Record<string, unknown> {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

// List AI runs with nested 6-agent steps
router.get('/airports/:code/agents/runs', requireAuth, (req, res) => {
  const code = normalizeAirportCode(req.params.code);
  if (!code) {
    res.status(400).json({ error: 'Invalid airport code.' });
    return;
  }

  const db = getDb();
  const runs = db.prepare(`
    SELECT * FROM ai_recovery_runs WHERE airport_code = ? ORDER BY created_at DESC LIMIT 10
  `).all(code) as Array<Record<string, unknown>>;

  const enriched = runs.map((run) => {
    const steps = db.prepare(`
      SELECT * FROM ai_agent_steps WHERE run_id = ? ORDER BY step_order ASC
    `).all(String(run.id)) as Array<Record<string, unknown>>;
    return {
      id: run.id,
      airportCode: run.airport_code,
      workflowStatus: run.workflow_status,
      agentsCompleted: run.agents_completed,
      executionMode: run.execution_mode,
      summary: run.summary,
      errorMessage: run.error_message,
      triggeredByEmail: run.triggered_by_email,
      createdAt: run.created_at,
      completedAt: run.completed_at,
      steps: steps.map((s) => ({
        id: s.id,
        stepOrder: s.step_order,
        agentName: s.agent_name,
        status: s.status,
        executionMode: s.execution_mode,
        durationMs: s.duration_ms,
        output: safeJsonObj(String(s.output_json || '{}')),
        validationNotes: safeJsonArray(String(s.validation_notes_json || '[]')),
      })),
    };
  });

  res.json({
    geminiConfigured: Boolean(APP_CONFIG.geminiApiKey),
    runs: enriched,
  });
});

// Execute sequential 6-agent recovery pipeline
router.post('/airports/:code/agents/run', requireAuth, requireRole(['admin', 'duty_manager']), async (req: AuthedRequest, res) => {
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

  const airport = getDb().prepare('SELECT iata_code FROM airports WHERE iata_code = ?').get(code);
  if (!airport) {
    res.status(404).json({ error: 'Airport not found.' });
    return;
  }

  try {
    const result = await executeSixAgentWorkflow(code, req.user?.email || 'unknown', req.user?.id);
    res.status(201).json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Multi-agent workflow failed.' });
  }
});

// Recovery plans list
router.get('/airports/:code/recovery-plans', requireAuth, (req, res) => {
  const code = normalizeAirportCode(req.params.code);
  if (!code) {
    res.status(400).json({ error: 'Invalid airport code.' });
    return;
  }

  const rows = getDb().prepare(`
    SELECT * FROM recovery_plans WHERE airport_code = ? ORDER BY created_at DESC LIMIT 20
  `).all(code) as Array<Record<string, unknown>>;

  res.json({
    plans: rows.map((p) => ({
      id: p.id,
      runId: p.run_id,
      airportCode: p.airport_code,
      title: p.title,
      priority: p.priority,
      executionMode: p.execution_mode,
      rationale: p.rationale,
      actions: safeJsonArray(String(p.actions_json || '[]')),
      conflicts: safeJsonArray(String(p.conflicts_json || '[]')),
      humanApprovals: safeJsonArray(String(p.human_approvals_json || '[]')),
      approvalStatus: p.approval_status,
      approvedByEmail: p.approved_by_email,
      approvedAt: p.approved_at,
      approvalNote: p.approval_note,
      createdAt: p.created_at,
    })),
  });
});

// Mandatory human approval / rejection decision on recovery plan
router.post('/airports/:code/recovery-plans/:planId/decision', requireAuth, requireRole(['admin', 'duty_manager']), (req: AuthedRequest, res) => {
  const code = normalizeAirportCode(req.params.code);
  const planId = sanitizeText(req.params.planId, 80);
  const decision = sanitizeText(req.body?.decision, 16).toUpperCase();
  const note = sanitizeText(req.body?.note, 400);

  if (!code || !planId || (decision !== 'APPROVED' && decision !== 'REJECTED')) {
    res.status(400).json({ error: 'Decision must be APPROVED or REJECTED.' });
    return;
  }

  const scopeErr = assertHubScope(req, code);
  if (scopeErr) {
    res.status(403).json({ error: scopeErr });
    return;
  }

  const db = getDb();
  const plan = db.prepare(`SELECT id, run_id, approval_status FROM recovery_plans WHERE id = ? AND airport_code = ?`).get(planId, code) as {
    id: string;
    run_id: string;
    approval_status: string;
  } | undefined;
  if (!plan) {
    res.status(404).json({ error: 'Recovery plan not found.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE recovery_plans
    SET approval_status = ?, approved_by_email = ?, approved_at = ?, approval_note = ?
    WHERE id = ?
  `).run(decision, req.user?.email || 'unknown', now, note || null, planId);

  db.prepare(`UPDATE ai_recovery_runs SET workflow_status = ? WHERE id = ?`).run(decision, plan.run_id);

  writeAuditLog({
    actorUserId: req.user?.id,
    actorEmail: req.user?.email || 'unknown',
    airportCode: code,
    action: `RECOVERY_PLAN_${decision}`,
    entityType: 'RECOVERY_PLAN',
    entityId: planId,
    details: { note },
  });

  res.json({ ok: true, planId, approvalStatus: decision, approvedAt: now, approvedByEmail: req.user?.email });
});

// Phase 4 WhatsApp notification logs & Twilio dispatch (with transparent DRY_RUN mode when credentials unset)
router.get('/airports/:code/whatsapp', requireAuth, (req, res) => {
  const code = normalizeAirportCode(req.params.code);
  if (!code) {
    res.status(400).json({ error: 'Invalid airport code.' });
    return;
  }

  const configured = Boolean(
    APP_CONFIG.twilioAccountSid && APP_CONFIG.twilioAuthToken && APP_CONFIG.twilioWhatsAppFrom
  );

  const logs = getDb().prepare(`
    SELECT w.*, p.full_name AS passenger_name, p.pnr
    FROM whatsapp_notifications w
    LEFT JOIN passengers p ON p.id = w.passenger_id
    WHERE w.airport_code = ?
    ORDER BY w.created_at DESC
    LIMIT 40
  `).all(code);

  res.json({ configured, logs });
});

router.post('/airports/:code/whatsapp/send', requireAuth, requireRole(['admin', 'duty_manager']), async (req: AuthedRequest, res) => {
  const code = normalizeAirportCode(req.params.code);
  const passengerId = sanitizeText(req.body?.passengerId, 64) || null;
  const recipientPhone = sanitizeText(req.body?.recipientPhone, 24);
  const messageBody = sanitizeText(req.body?.messageBody, 600);

  if (!code || !recipientPhone || !messageBody) {
    res.status(400).json({ error: 'Recipient phone and message body are required.' });
    return;
  }

  const scopeErr = assertHubScope(req, code);
  if (scopeErr) {
    res.status(403).json({ error: scopeErr });
    return;
  }

  if (!/^\+[1-9]\d{6,14}$/.test(recipientPhone)) {
    res.status(400).json({ error: 'Phone number must use E.164 format (e.g., +919000010101).' });
    return;
  }

  const db = getDb();
  const airportExists = db.prepare('SELECT iata_code FROM airports WHERE iata_code = ?').get(code);
  if (!airportExists) {
    res.status(404).json({ error: 'Airport not found.' });
    return;
  }

  if (passengerId) {
    const paxExists = db
      .prepare('SELECT id FROM passengers WHERE id = ? AND airport_code = ?')
      .get(passengerId, code);
    if (!paxExists) {
      res.status(400).json({ error: 'Selected passenger was not found for this airport.' });
      return;
    }
  }

  const configured = Boolean(
    APP_CONFIG.twilioAccountSid && APP_CONFIG.twilioAuthToken && APP_CONFIG.twilioWhatsAppFrom
  );

  let deliveryStatus: 'SENT' | 'DRY_RUN_NO_TWILIO' | 'FAILED' = 'DRY_RUN_NO_TWILIO';
  let providerSid: string | null = null;
  let errorMessage: string | null = null;

  if (configured) {
    const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(APP_CONFIG.twilioAccountSid)}/Messages.json`;
    const auth = Buffer.from(`${APP_CONFIG.twilioAccountSid}:${APP_CONFIG.twilioAuthToken}`).toString('base64');
    const body = new URLSearchParams({
      From: APP_CONFIG.twilioWhatsAppFrom.startsWith('whatsapp:')
        ? APP_CONFIG.twilioWhatsAppFrom
        : `whatsapp:${APP_CONFIG.twilioWhatsAppFrom}`,
      To: `whatsapp:${recipientPhone}`,
      Body: messageBody,
    });

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body,
        signal: AbortSignal.timeout(12000),
      });
      const json = (await response.json().catch(() => ({}))) as { sid?: string; message?: string };
      if (response.ok && json.sid) {
        deliveryStatus = 'SENT';
        providerSid = json.sid;
      } else {
        deliveryStatus = 'FAILED';
        errorMessage = json.message || `Twilio returned HTTP ${response.status}`;
      }
    } catch (err) {
      deliveryStatus = 'FAILED';
      errorMessage = err instanceof Error ? err.message : 'Twilio request failed.';
    }
  } else {
    errorMessage = 'Twilio credentials not configured on server; recorded as dry-run preview only.';
  }

  const id = `wa_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  try {
    db.prepare(`
      INSERT INTO whatsapp_notifications (
        id, airport_code, passenger_id, recipient_phone, message_body,
        delivery_status, provider_sid, error_message, sent_by_email, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, code, passengerId, recipientPhone, messageBody, deliveryStatus, providerSid, errorMessage, req.user?.email || 'unknown', now);
  } catch {
    res.status(500).json({ error: 'Failed to record WhatsApp notification log.' });
    return;
  }

  writeAuditLog({
    actorUserId: req.user?.id,
    actorEmail: req.user?.email || 'unknown',
    airportCode: code,
    action: `WHATSAPP_${deliveryStatus}`,
    entityType: 'NOTIFICATION',
    entityId: id,
    details: { recipientPhone, providerSid },
  });

  res.status(deliveryStatus === 'FAILED' ? 502 : 201).json({
    id,
    deliveryStatus,
    providerSid,
    errorMessage,
    createdAt: now,
  });
});

export default router;
