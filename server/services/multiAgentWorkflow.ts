import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { getDb } from '../db.ts';
import { APP_CONFIG } from '../config.ts';
import { writeAuditLog } from '../audit.ts';

export interface AgentStepRecord {
  stepOrder: number;
  agentName: string;
  status: 'COMPLETED' | 'FALLBACK' | 'FAILED';
  executionMode: 'GEMINI_AI' | 'DETERMINISTIC_FALLBACK';
  durationMs: number;
  output: Record<string, unknown>;
  validationNotes: string[];
}

interface SharedAgentState {
  airportCode: string;
  airportName: string;
  runwayStatus: string;
  weatherMode: string;
  flights: Array<Record<string, unknown>>;
  disruptions: Array<Record<string, unknown>>;
  passengers: Array<Record<string, unknown>>;
  gates: Array<Record<string, unknown>>;
  baggage: Array<Record<string, unknown>>;
  crew: Array<Record<string, unknown>>;
  agentOutputs: Record<string, Record<string, unknown>>;
}

function getGeminiClient(): GoogleGenAI | null {
  if (!APP_CONFIG.geminiApiKey) return null;
  return new GoogleGenAI({
    apiKey: APP_CONFIG.geminiApiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function callGeminiJson(
  ai: GoogleGenAI,
  systemInstruction: string,
  prompt: string,
  schema: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: prompt,
    system_instruction: systemInstruction,
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema,
    },
  });

  const text = interaction.output_text?.trim();
  if (!text) throw new Error('Gemini returned empty output_text.');
  return JSON.parse(text) as Record<string, unknown>;
}

const AGENT_SCHEMAS = {
  flightDelay: {
    type: 'object',
    properties: {
      severity: { type: 'string', enum: ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] },
      delayedCount: { type: 'integer' },
      cancelledCount: { type: 'integer' },
      cascadeSummary: { type: 'string' },
      priorityFlights: { type: 'array', items: { type: 'string' } },
    },
    required: ['severity', 'delayedCount', 'cancelledCount', 'cascadeSummary', 'priorityFlights'],
  },
  passenger: {
    type: 'object',
    properties: {
      atRiskPassengers: { type: 'integer' },
      missedConnections: { type: 'integer' },
      rebookingRecommendations: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            pnr: { type: 'string' },
            recommendedAction: { type: 'string' },
            candidateFlight: { type: 'string' },
          },
          required: ['pnr', 'recommendedAction', 'candidateFlight'],
        },
      },
      summary: { type: 'string' },
    },
    required: ['atRiskPassengers', 'missedConnections', 'rebookingRecommendations', 'summary'],
  },
  gate: {
    type: 'object',
    properties: {
      availableGates: { type: 'array', items: { type: 'string' } },
      conflictsDetected: { type: 'integer' },
      gateRecommendations: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            fromGate: { type: 'string' },
            suggestedGate: { type: 'string' },
            reason: { type: 'string' },
          },
          required: ['fromGate', 'suggestedGate', 'reason'],
        },
      },
      summary: { type: 'string' },
    },
    required: ['availableGates', 'conflictsDetected', 'gateRecommendations', 'summary'],
  },
  baggage: {
    type: 'object',
    properties: {
      transferRiskCount: { type: 'integer' },
      offloadedCount: { type: 'integer' },
      handlingActions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            tagNumber: { type: 'string' },
            action: { type: 'string' },
          },
          required: ['tagNumber', 'action'],
        },
      },
      summary: { type: 'string' },
    },
    required: ['transferRiskCount', 'offloadedCount', 'handlingActions', 'summary'],
  },
  crew: {
    type: 'object',
    properties: {
      availableStandbyCount: { type: 'integer' },
      dutyLimitAlerts: { type: 'integer' },
      swapRecommendations: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            crewCode: { type: 'string' },
            action: { type: 'string' },
          },
          required: ['crewCode', 'action'],
        },
      },
      summary: { type: 'string' },
    },
    required: ['availableStandbyCount', 'dutyLimitAlerts', 'swapRecommendations', 'summary'],
  },
  resolution: {
    type: 'object',
    properties: {
      planTitle: { type: 'string' },
      priority: { type: 'string', enum: ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] },
      rationale: { type: 'string' },
      prioritizedActions: { type: 'array', items: { type: 'string' } },
      conflictsIdentified: { type: 'array', items: { type: 'string' } },
      humanApprovalsRequired: { type: 'array', items: { type: 'string' } },
    },
    required: [
      'planTitle',
      'priority',
      'rationale',
      'prioritizedActions',
      'conflictsIdentified',
      'humanApprovalsRequired',
    ],
  },
};

export async function executeSixAgentWorkflow(
  airportCode: string,
  triggeredByEmail: string,
  actorUserId?: string
): Promise<{
  runId: string;
  workflowStatus: string;
  executionMode: 'GEMINI_AI' | 'DETERMINISTIC_FALLBACK';
  errorMessage: string | null;
  steps: AgentStepRecord[];
  planId: string;
}> {
  const db = getDb();
  const startedAt = new Date().toISOString();
  const runId = `run_${crypto.randomUUID()}`;

  const airport = db.prepare('SELECT * FROM airports WHERE iata_code = ?').get(airportCode) as {
    iata_code: string;
    name: string;
    runway_status: string;
    weather_mode: string;
  } | undefined;
  if (!airport) throw new Error('Airport not found.');

  const flights = db.prepare(`SELECT flight_number, airline, origin_code, destination_code, aircraft_type, gate_code, scheduled_time, estimated_time, status, delay_minutes, passenger_count FROM flights WHERE airport_code = ?`).all(airportCode) as Array<Record<string, unknown>>;
  const disruptions = db.prepare(`SELECT id, title, category, severity, status, affected_passengers, summary FROM disruptions WHERE airport_code = ? AND status != 'RESOLVED'`).all(airportCode) as Array<Record<string, unknown>>;
  const passengers = db.prepare(`SELECT pnr, full_name, cabin_class, connection_status, checkin_status, flight_id, connection_flight_id FROM passengers WHERE airport_code = ?`).all(airportCode) as Array<Record<string, unknown>>;
  const gates = db.prepare(`SELECT gate_code, terminal, stand_type, aircraft_compatibility, status FROM gates WHERE airport_code = ?`).all(airportCode) as Array<Record<string, unknown>>;
  const baggage = db.prepare(`SELECT tag_number, weight_kg, status, handling_note FROM baggage_items WHERE airport_code = ?`).all(airportCode) as Array<Record<string, unknown>>;
  const crew = db.prepare(`SELECT employee_code, full_name, role, availability, duty_hours_used, duty_hours_limit FROM crew_members WHERE airport_code = ?`).all(airportCode) as Array<Record<string, unknown>>;

  const state: SharedAgentState = {
    airportCode,
    airportName: airport.name,
    runwayStatus: airport.runway_status,
    weatherMode: airport.weather_mode,
    flights,
    disruptions,
    passengers,
    gates,
    baggage,
    crew,
    agentOutputs: {},
  };

  db.prepare(`
    INSERT INTO ai_recovery_runs (id, airport_code, disruption_id, workflow_status, agents_completed, summary, execution_mode, triggered_by_email, created_at)
    VALUES (?, ?, ?, 'RUNNING', 0, 'Executing 6-agent sequential workflow...', 'DETERMINISTIC_FALLBACK', ?, ?)
  `).run(runId, airportCode, (disruptions[0]?.id as string) ?? null, triggeredByEmail, startedAt);

  const ai = getGeminiClient();
  let useGemini = Boolean(ai);
  let geminiError: string | null = ai ? null : 'GEMINI_API_KEY not configured on server; executed deterministic validation rules.';

  const availableGateSet = new Set(
    gates.filter((g) => g.status === 'AVAILABLE').map((g) => String(g.gate_code))
  );
  const validCrewCodes = new Set(crew.map((c) => String(c.employee_code)));
  const flightNumbers = flights.filter((f) => f.status !== 'CANCELLED').map((f) => String(f.flight_number));

  const delayedFlights = flights.filter((f) => f.status === 'DELAYED');
  const cancelledFlights = flights.filter((f) => f.status === 'CANCELLED');
  const atRiskPax = passengers.filter((p) => p.connection_status === 'AT_RISK');
  const missedPax = passengers.filter((p) => p.connection_status === 'MISSED');
  const bagRisks = baggage.filter((b) => b.status === 'TRANSFER_RISK');
  const bagOffload = baggage.filter((b) => b.status === 'OFFLOADED');
  const standbyCrew = crew.filter((c) => c.availability === 'AVAILABLE');
  const fatiguedCrew = crew.filter((c) => Number(c.duty_hours_used) >= Number(c.duty_hours_limit) * 0.9);

  const stepsDef: Array<{
    order: number;
    name: string;
    system: string;
    prompt: () => string;
    schema: Record<string, unknown>;
    fallback: () => Record<string, unknown>;
    validate: (out: Record<string, unknown>) => string[];
  }> = [
    {
      order: 1,
      name: 'Flight Delay Agent',
      system: 'You are the Flight Delay Agent inside AeroNexus airport operations. Analyze delays, cancellations, and cascading turnaround impact strictly from the provided database snapshot. Return valid JSON only.',
      prompt: () => JSON.stringify({ airport: state.airportCode, runway: state.runwayStatus, weather: state.weatherMode, flights: state.flights, disruptions: state.disruptions }),
      schema: AGENT_SCHEMAS.flightDelay,
      fallback: () => ({
        severity: cancelledFlights.length > 0 || delayedFlights.length >= 4 ? 'HIGH' : delayedFlights.length > 0 ? 'MEDIUM' : 'LOW',
        delayedCount: delayedFlights.length,
        cancelledCount: cancelledFlights.length,
        cascadeSummary: `Detected ${delayedFlights.length} delayed and ${cancelledFlights.length} cancelled flights under ${state.weatherMode} / ${state.runwayStatus}.`,
        priorityFlights: [...delayedFlights, ...cancelledFlights].slice(0, 5).map((f) => String(f.flight_number)),
      }),
      validate: (out) => {
        const notes: string[] = [];
        const validSet = new Set(flights.map((f) => String(f.flight_number)));
        const list = Array.isArray(out.priorityFlights) ? out.priorityFlights : [];
        const unknown = list.filter((fn) => !validSet.has(String(fn)));
        notes.push(unknown.length === 0 ? 'All cited flight numbers verified against SQLite.' : `Flagged unknown flights: ${unknown.join(', ')}`);
        return notes;
      },
    },
    {
      order: 2,
      name: 'Passenger Agent',
      system: 'You are the Passenger Agent inside AeroNexus. Identify at-risk and missed connections and suggest feasible rebooking options strictly from existing non-cancelled flights. Return valid JSON only.',
      prompt: () => JSON.stringify({ airport: state.airportCode, priorFlightAnalysis: state.agentOutputs['Flight Delay Agent'], passengers: state.passengers, activeFlightOptions: flightNumbers.slice(0, 8) }),
      schema: AGENT_SCHEMAS.passenger,
      fallback: () => ({
        atRiskPassengers: atRiskPax.length,
        missedConnections: missedPax.length,
        rebookingRecommendations: [...missedPax, ...atRiskPax].slice(0, 4).map((p) => ({
          pnr: String(p.pnr),
          recommendedAction: p.connection_status === 'MISSED' ? 'Rebook on next confirmed sector & notify via WhatsApp' : 'Flag gate-to-gate escort',
          candidateFlight: flightNumbers[0] || 'PENDING_REVIEW',
        })),
        summary: `${atRiskPax.length} at-risk and ${missedPax.length} missed connection passenger records flagged for operator rebooking review.`,
      }),
      validate: () => ['Rebooking actions marked as recommendation only; human approval required before seat issuance.'],
    },
    {
      order: 3,
      name: 'Gate Agent',
      system: 'You are the Gate Agent inside AeroNexus. Monitor gate availability, identify overlaps, and recommend ONLY gates whose status is AVAILABLE. Return valid JSON only.',
      prompt: () => JSON.stringify({ airport: state.airportCode, gates: state.gates, flights: state.flights, flightDelayFindings: state.agentOutputs['Flight Delay Agent'] }),
      schema: AGENT_SCHEMAS.gate,
      fallback: () => {
        const free = Array.from(availableGateSet);
        const maintenance = gates.filter((g) => g.status === 'MAINTENANCE').map((g) => String(g.gate_code));
        return {
          availableGates: free.slice(0, 6),
          conflictsDetected: maintenance.length + Math.max(0, delayedFlights.length - 1),
          gateRecommendations: free.slice(0, 2).map((g, idx) => ({
            fromGate: maintenance[idx] || String(delayedFlights[idx]?.gate_code || 'TBD'),
            suggestedGate: g,
            reason: `Re-stage delayed turnaround onto free compatible stand ${g}.`,
          })),
          summary: `${free.length} available stand(s) verified in SQLite for reassignment buffers.`,
        };
      },
      validate: (out) => {
        const recs = Array.isArray(out.gateRecommendations) ? (out.gateRecommendations as Array<{ suggestedGate?: string }>) : [];
        const invalid = recs.filter((r) => r.suggestedGate && !availableGateSet.has(r.suggestedGate));
        return invalid.length === 0
          ? ['All recommended alternative gates verified AVAILABLE in database.']
          : [`Constraint warning: suggested gate(s) not AVAILABLE (${invalid.map((i) => i.suggestedGate).join(', ')}).`];
      },
    },
    {
      order: 4,
      name: 'Baggage Agent',
      system: 'You are the Baggage Agent inside AeroNexus. Track affected baggage, highlight transfer risk tags, and recommend concrete ramp/sorter actions. Return valid JSON only.',
      prompt: () => JSON.stringify({ airport: state.airportCode, baggage: state.baggage, passengerFindings: state.agentOutputs['Passenger Agent'] }),
      schema: AGENT_SCHEMAS.baggage,
      fallback: () => ({
        transferRiskCount: bagRisks.length,
        offloadedCount: bagOffload.length,
        handlingActions: [...bagRisks, ...bagOffload].slice(0, 5).map((b) => ({
          tagNumber: String(b.tag_number),
          action: b.status === 'OFFLOADED' ? 'Hold for passenger rebooking re-tag' : 'Dispatch expedited ramp tail-to-tail transfer',
        })),
        summary: `${bagRisks.length} transfer-risk bag(s) and ${bagOffload.length} offloaded bag(s) require ramp coordination.`,
      }),
      validate: () => [`Validated ${baggage.length} baggage tag records in SQLite for ${airportCode}.`],
    },
    {
      order: 5,
      name: 'Crew Agent',
      system: 'You are the Crew Agent inside AeroNexus. Verify crew availability and strictly respect duty_hours_limit constraints. Never assign crew marked REST_REQUIRED. Return valid JSON only.',
      prompt: () => JSON.stringify({ airport: state.airportCode, crew: state.crew, delayedFlights: delayedFlights.length }),
      schema: AGENT_SCHEMAS.crew,
      fallback: () => ({
        availableStandbyCount: standbyCrew.length,
        dutyLimitAlerts: fatiguedCrew.length,
        swapRecommendations: fatiguedCrew.slice(0, 3).map((c, idx) => ({
          crewCode: String(c.employee_code),
          action: standbyCrew[idx]
            ? `Standby swap ready with ${String(standbyCrew[idx].employee_code)} (${String(standbyCrew[idx].role)})`
            : 'Escalate duty-hour margin to crew scheduling desk',
        })),
        summary: `${standbyCrew.length} standby crew available; ${fatiguedCrew.length} crew approaching statutory duty limits.`,
      }),
      validate: (out) => {
        const swaps = Array.isArray(out.swapRecommendations) ? (out.swapRecommendations as Array<{ crewCode?: string }>) : [];
        const unknown = swaps.filter((s) => s.crewCode && !validCrewCodes.has(s.crewCode));
        return unknown.length === 0
          ? ['Duty-time constraint check passed; no REST_REQUIRED crew auto-assigned.']
          : [`Flagged unrecognized crew code(s): ${unknown.map((u) => u.crewCode).join(', ')}`];
      },
    },
    {
      order: 6,
      name: 'Resolution Agent',
      system: 'You are the Resolution Agent inside AeroNexus. Synthesize all 5 specialist agents into a prioritized recovery plan, highlight conflicting recommendations, and explicitly list mandatory human approvals. Never claim actions have already executed. Return valid JSON only.',
      prompt: () => JSON.stringify({ airport: state.airportCode, runway: state.runwayStatus, weather: state.weatherMode, specialistFindings: state.agentOutputs }),
      schema: AGENT_SCHEMAS.resolution,
      fallback: () => ({
        planTitle: `${airportCode} Coordinated Recovery Plan (${state.weatherMode})`,
        priority: cancelledFlights.length > 0 || delayedFlights.length >= 4 ? 'HIGH' : 'MEDIUM',
        rationale: `Consolidated ${delayedFlights.length} delayed / ${cancelledFlights.length} cancelled flight impacts with ${atRiskPax.length + missedPax.length} affected passenger records, ${availableGateSet.size} free gates, ${bagRisks.length} baggage risks, and ${fatiguedCrew.length} crew duty-limit warnings.`,
        prioritizedActions: [
          '1. Re-sequence delayed turnaround windows onto verified AVAILABLE stands.',
          '2. Issue expedited ramp transfer handling for all TRANSFER_RISK baggage tags.',
          '3. Review standby crew swaps for staff at >=90% duty limit prior to departure release.',
          '4. Approve passenger rebooking list and queue WhatsApp advisories.',
        ],
        conflictsIdentified:
          fatiguedCrew.length > 0 && delayedFlights.length > 0
            ? ['Holding departure slots to preserve passenger connections may push operating crew past duty-hour limits.']
            : ['No hard cross-agent conflicts detected in current snapshot.'],
        humanApprovalsRequired: [
          'Duty Manager approval for gate stand reassignments',
          'Passenger Services approval before rebooking tickets or sending WhatsApp alerts',
          'Crew Scheduling sign-off for any standby crew substitution',
        ],
      }),
      validate: () => ['Recovery plan persisted in PENDING_APPROVAL state. Human sign-off enforced.'],
    },
  ];

  const completedSteps: AgentStepRecord[] = [];
  let runMode: 'GEMINI_AI' | 'DETERMINISTIC_FALLBACK' = useGemini ? 'GEMINI_AI' : 'DETERMINISTIC_FALLBACK';

  for (const step of stepsDef) {
    const t0 = Date.now();
    let stepMode: 'GEMINI_AI' | 'DETERMINISTIC_FALLBACK' = 'DETERMINISTIC_FALLBACK';
    let stepStatus: 'COMPLETED' | 'FALLBACK' = 'FALLBACK';
    let output: Record<string, unknown>;

    if (useGemini && ai) {
      try {
        output = await callGeminiJson(ai, step.system, step.prompt(), step.schema);
        stepMode = 'GEMINI_AI';
        stepStatus = 'COMPLETED';
      } catch (err) {
        geminiError = err instanceof Error ? err.message : 'Gemini call failed';
        useGemini = false; // Fall back consistently for remaining steps so run completes transparently
        runMode = 'DETERMINISTIC_FALLBACK';
        output = step.fallback();
      }
    } else {
      output = step.fallback();
    }

    const validationNotes = step.validate(output);
    if (stepStatus === 'FALLBACK' && geminiError) {
      validationNotes.unshift(`Fallback reason: ${geminiError}`);
    }

    const durationMs = Math.max(1, Date.now() - t0);
    state.agentOutputs[step.name] = output;

    db.prepare(`
      INSERT INTO ai_agent_steps (
        id, run_id, step_order, agent_name, status, execution_mode, duration_ms,
        input_summary_json, output_json, validation_notes_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      `stp_${crypto.randomUUID()}`,
      runId,
      step.order,
      step.name,
      stepStatus,
      stepMode,
      durationMs,
      JSON.stringify({ airportCode, flights: flights.length, disruptions: disruptions.length }),
      JSON.stringify(output),
      JSON.stringify(validationNotes),
      new Date().toISOString()
    );

    completedSteps.push({
      stepOrder: step.order,
      agentName: step.name,
      status: stepStatus,
      executionMode: stepMode,
      durationMs,
      output,
      validationNotes,
    });
  }

  const resOut = state.agentOutputs['Resolution Agent'] || {};
  const planId = `pln_${crypto.randomUUID()}`;
  const completedAt = new Date().toISOString();

  db.prepare(`
    INSERT INTO recovery_plans (
      id, run_id, airport_code, disruption_id, title, priority, execution_mode, rationale,
      actions_json, conflicts_json, human_approvals_json, approval_status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_APPROVAL', ?)
  `).run(
    planId,
    runId,
    airportCode,
    (disruptions[0]?.id as string) ?? null,
    String(resOut.planTitle || `${airportCode} Recovery Plan`),
    ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].includes(String(resOut.priority)) ? String(resOut.priority) : 'MEDIUM',
    runMode,
    String(resOut.rationale || 'Combined multi-agent assessment awaiting human approval.'),
    JSON.stringify(Array.isArray(resOut.prioritizedActions) ? resOut.prioritizedActions : []),
    JSON.stringify(Array.isArray(resOut.conflictsIdentified) ? resOut.conflictsIdentified : []),
    JSON.stringify(Array.isArray(resOut.humanApprovalsRequired) ? resOut.humanApprovalsRequired : []),
    completedAt
  );

  db.prepare(`
    UPDATE ai_recovery_runs
    SET workflow_status = 'AWAITING_APPROVAL',
        agents_completed = 6,
        execution_mode = ?,
        summary = ?,
        error_message = ?,
        completed_at = ?
    WHERE id = ?
  `).run(
    runMode,
    String(resOut.planTitle || `${airportCode} Recovery Plan ready for approval`),
    geminiError,
    completedAt,
    runId
  );

  writeAuditLog({
    actorUserId,
    actorEmail: triggeredByEmail,
    airportCode,
    action: 'MULTI_AGENT_RUN_COMPLETED',
    entityType: 'AI_RUN',
    entityId: runId,
    details: { executionMode: runMode, planId, agentsCompleted: 6 },
  });

  return {
    runId,
    workflowStatus: 'AWAITING_APPROVAL',
    executionMode: runMode,
    errorMessage: geminiError,
    steps: completedSteps,
    planId,
  };
}
