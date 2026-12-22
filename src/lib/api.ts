import type {
  AirportRecord,
  AuditLogRecord,
  AuthStatus,
  DashboardPayload,
  FlightInstructionPriority,
  FlightInstructionRecord,
  FlightInstructionStatus,
  FlightInstructionType,
  FlightRecord,
  UserProfile,
  UserRole,
} from '../types.ts';

// Session token held strictly in JS memory (never written to localStorage or sessionStorage)
let inMemoryToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setSessionToken(token: string | null): void {
  inMemoryToken = token;
}

export function getSessionToken(): string | null {
  return inMemoryToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export class ApiError extends Error {
  status: number;
  gmailTokenInvalid?: boolean;
  constructor(message: string, status: number, gmailTokenInvalid?: boolean) {
    super(message);
    this.status = status;
    this.gmailTokenInvalid = gmailTokenInvalid;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  const hasExplicitAuth = headers.has('Authorization');
  if (inMemoryToken && !hasExplicitAuth) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(`/api${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    if (res.status === 401 && inMemoryToken && !hasExplicitAuth && unauthorizedHandler) {
      unauthorizedHandler();
    }
    throw new ApiError(
      typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`,
      res.status,
      Boolean(data?.gmailTokenInvalid)
    );
  }

  return data as T;
}

export interface DigitalTwinPayload {
  airport: Record<string, unknown>;
  aircraft: Array<Record<string, unknown>>;
  gates: Array<Record<string, unknown>>;
  crew: Array<Record<string, unknown>>;
  baggage: Array<Record<string, unknown>>;
  flights: Array<Record<string, unknown>>;
  disruptions: Array<Record<string, unknown>>;
  feeds: {
    openSky: { dataSource: string; statusNote: string; fetchedAt: string; payload: Record<string, unknown> } | null;
    weather: { dataSource: string; statusNote: string; fetchedAt: string; payload: Record<string, unknown> } | null;
  };
}

export interface AgentRunRecord {
  id: string;
  airportCode: string;
  workflowStatus: string;
  agentsCompleted: number;
  executionMode: 'GEMINI_AI' | 'DETERMINISTIC_FALLBACK';
  summary: string;
  errorMessage: string | null;
  triggeredByEmail: string;
  createdAt: string;
  completedAt: string | null;
  steps: Array<{
    id: string;
    stepOrder: number;
    agentName: string;
    status: 'COMPLETED' | 'FALLBACK' | 'FAILED';
    executionMode: 'GEMINI_AI' | 'DETERMINISTIC_FALLBACK';
    durationMs: number;
    output: Record<string, unknown>;
    validationNotes: string[];
  }>;
}

export interface RecoveryPlanRecord {
  id: string;
  runId: string;
  airportCode: string;
  title: string;
  priority: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  executionMode: 'GEMINI_AI' | 'DETERMINISTIC_FALLBACK';
  rationale: string;
  actions: string[];
  conflicts: string[];
  humanApprovals: string[];
  approvalStatus: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
  approvedByEmail: string | null;
  approvedAt: string | null;
  approvalNote: string | null;
  createdAt: string;
}

export const api = {
  health: () =>
    request<{
      status: string;
      phase: number;
      phaseLabel: string;
      database: { engine: string; postgresReadySchema: boolean; airports: number; flights: number };
    }>('/health'),

  authStatus: () => request<AuthStatus>('/auth/status'),

  bootstrapAdmin: (payload: { email: string; fullName: string; password: string; passcode?: string }) =>
    request<{ token: string; expiresAt: string; user: UserProfile }>('/auth/bootstrap', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    request<{ token: string; expiresAt: string; user: UserProfile }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  requestForgotOtp: (payload: { email: string }, gmailAccessToken: string) =>
    request<{
      otpRequired: true;
      challengeId: string;
      expiresAt: string;
      maskedEmail: string;
      deliveryMode: 'GMAIL_SENT';
    }>('/auth/forgot-password/request', {
      method: 'POST',
      headers: { Authorization: `Bearer ${gmailAccessToken}` },
      body: JSON.stringify(payload),
    }),

  verifyOtp: (payload: { challengeId: string; otp: string; newPassword?: string }) =>
    request<{ token: string; expiresAt: string; passwordReset?: boolean; user: UserProfile }>(
      '/auth/otp/verify',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  resendOtp: (payload: { challengeId: string }, gmailAccessToken: string) =>
    request<{
      otpRequired: true;
      challengeId: string;
      expiresAt: string;
      maskedEmail: string;
      deliveryMode: 'GMAIL_SENT';
    }>('/auth/otp/resend', {
      method: 'POST',
      headers: { Authorization: `Bearer ${gmailAccessToken}` },
      body: JSON.stringify(payload),
    }),

  logout: () => request<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  me: () => request<{ user: UserProfile }>('/auth/me'),

  listUsers: () => request<{ users: UserProfile[] }>('/users'),
  createUser: (payload: {
    email: string;
    fullName: string;
    password: string;
    role: UserRole;
    assignedAirportCode: string | null;
  }) =>
    request<{ user: UserProfile }>('/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateUser: (
    id: string,
    payload: { role?: UserRole; assignedAirportCode?: string | null; isActive?: boolean }
  ) =>
    request<{ user: UserProfile }>(`/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  listAirports: () => request<{ airports: AirportRecord[] }>('/airports'),
  updateAirport: (
    code: string,
    payload: {
      runwayStatus?: AirportRecord['runwayStatus'];
      weatherMode?: AirportRecord['weatherMode'];
      slotCapacityPerHour?: number;
      operationalNotes?: string;
    }
  ) =>
    request<{ airport: AirportRecord }>(`/airports/${encodeURIComponent(code)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getDashboard: (code: string) =>
    request<DashboardPayload>(`/dashboard/${encodeURIComponent(code)}`),

  listFlights: (code: string, params?: { status?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params?.search) qs.set('search', params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ flights: FlightRecord[]; dataProvenance: string }>(
      `/airports/${encodeURIComponent(code)}/flights${suffix}`
    );
  },

  createFlight: (code: string, payload: Record<string, unknown>) =>
    request<{ id: string; flightNumber: string }>(`/airports/${encodeURIComponent(code)}/flights`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateFlight: (code: string, id: string, payload: Record<string, unknown>) =>
    request<{ ok: boolean }>(`/airports/${encodeURIComponent(code)}/flights/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getDigitalTwin: (code: string) =>
    request<DigitalTwinPayload>(`/airports/${encodeURIComponent(code)}/digital-twin`),

  updateGate: (code: string, id: string, status: string) =>
    request<{ ok: boolean }>(`/airports/${encodeURIComponent(code)}/gates/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  updateCrew: (code: string, id: string, payload: { availability?: string; dutyHoursUsed?: number }) =>
    request<{ ok: boolean }>(`/airports/${encodeURIComponent(code)}/crew/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  updateBaggage: (code: string, id: string, payload: { status: string; handlingNote?: string }) =>
    request<{ ok: boolean }>(`/airports/${encodeURIComponent(code)}/baggage/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  scanDisruptions: (code: string) =>
    request<{ airportCode: string; scannedAt: string; createdDisruptions: number; findings: Array<{ category: string; severity: string; title: string; detail: string }> }>(
      `/airports/${encodeURIComponent(code)}/disruptions/scan`,
      { method: 'POST' }
    ),

  simulateScenario: (code: string, scenario: 'WEATHER_IFR' | 'DELAY_WAVE' | 'GATE_OUTAGE' | 'RESOLVE_ACTIVE') =>
    request<{ summary: string; detection: { createdDisruptions: number } }>(
      `/airports/${encodeURIComponent(code)}/simulate`,
      { method: 'POST', body: JSON.stringify({ scenario }) }
    ),

  refreshFeeds: (code: string) =>
    request<{ openSky: Record<string, unknown>; weather: Record<string, unknown> }>(
      `/airports/${encodeURIComponent(code)}/feeds/refresh`,
      { method: 'POST' }
    ),

  listAgentRuns: (code: string) =>
    request<{ geminiConfigured: boolean; runs: AgentRunRecord[] }>(
      `/airports/${encodeURIComponent(code)}/agents/runs`
    ),

  runAgents: (code: string) =>
    request<{ runId: string; workflowStatus: string; executionMode: string; errorMessage: string | null }>(
      `/airports/${encodeURIComponent(code)}/agents/run`,
      { method: 'POST' }
    ),

  listRecoveryPlans: (code: string) =>
    request<{ plans: RecoveryPlanRecord[] }>(
      `/airports/${encodeURIComponent(code)}/recovery-plans`
    ),

  decideRecoveryPlan: (code: string, planId: string, decision: 'APPROVED' | 'REJECTED', note?: string) =>
    request<{ ok: boolean; approvalStatus: string }>(
      `/airports/${encodeURIComponent(code)}/recovery-plans/${encodeURIComponent(planId)}/decision`,
      { method: 'POST', body: JSON.stringify({ decision, note }) }
    ),

  listPassengers: (code: string) =>
    request<{
      passengers: Array<Record<string, unknown>>;
      candidateFlights: Array<Record<string, unknown>>;
      dataProvenance: string;
    }>(`/airports/${encodeURIComponent(code)}/passengers`),

  rebookPassenger: (code: string, id: string, newFlightId: string) =>
    request<{ ok: boolean; flightNumber: string; qrToken: string }>(
      `/airports/${encodeURIComponent(code)}/passengers/${encodeURIComponent(id)}/rebook`,
      { method: 'POST', body: JSON.stringify({ newFlightId }) }
    ),

  checkinQr: (code: string, qrToken: string) =>
    request<{ ok: boolean; passenger: { id: string; fullName: string; pnr: string; flightNumber: string; checkinStatus: string } }>(
      `/airports/${encodeURIComponent(code)}/passengers/checkin-qr`,
      { method: 'POST', body: JSON.stringify({ qrToken }) }
    ),

  listWhatsApp: (code: string) =>
    request<{ configured: boolean; logs: Array<Record<string, unknown>> }>(
      `/airports/${encodeURIComponent(code)}/whatsapp`
    ),

  sendWhatsApp: (code: string, payload: { passengerId?: string; recipientPhone: string; messageBody: string }) =>
    request<{ id: string; deliveryStatus: string; errorMessage: string | null }>(
      `/airports/${encodeURIComponent(code)}/whatsapp/send`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  analyticsOverview: () =>
    request<{
      hubComparison: Array<Record<string, unknown>>;
      disruptionByCategory: Array<Record<string, unknown>>;
      plansSummary: Array<Record<string, unknown>>;
      dataProvenance: string;
    }>('/analytics/overview'),

  downloadFlightsCsv: async (code: string) => {
    const headers = new Headers();
    if (inMemoryToken) headers.set('Authorization', `Bearer ${inMemoryToken}`);
    const res = await fetch(`/api/airports/${encodeURIComponent(code)}/analytics/export.csv`, { headers });
    if (!res.ok) throw new ApiError('Failed to export CSV.', res.status);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aeronexus-${code}-flights.csv`;
    a.click();
    URL.revokeObjectURL(url);
  },

  listAirportAuditLogs: (code: string) =>
    request<{ logs: AuditLogRecord[] }>(`/airports/${encodeURIComponent(code)}/audit-logs`),

  listAllAuditLogs: () => request<{ logs: AuditLogRecord[] }>('/audit-logs'),

  listGlobalFlightInstructions: (airportCode?: string) =>
    request<{ instructions: FlightInstructionRecord[] }>(
      airportCode ? `/flight-instructions?airportCode=${encodeURIComponent(airportCode)}` : '/flight-instructions'
    ),

  listFlightInstructions: (code: string) =>
    request<{ instructions: FlightInstructionRecord[] }>(
      `/airports/${encodeURIComponent(code)}/flight-instructions`
    ),

  createFlightInstruction: (
    code: string,
    payload: {
      flightId?: string | null;
      corridorId?: string | null;
      flightNumber: string;
      instructionType: FlightInstructionType;
      priority: FlightInstructionPriority;
      headingDeg?: number | null;
      altitudeFl?: string | null;
      speedKts?: number | null;
      weatherReason?: string;
      message: string;
    }
  ) =>
    request<{ instruction: FlightInstructionRecord }>(
      `/airports/${encodeURIComponent(code)}/flight-instructions`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  broadcastFlightInstructions: (
    code: string,
    payload: {
      instructionType: FlightInstructionType;
      priority: FlightInstructionPriority;
      altitudeFl?: string | null;
      speedKts?: number | null;
      weatherReason?: string;
      message: string;
      targets?: Array<{
        flightId?: string | null;
        corridorId?: string | null;
        flightNumber: string;
        airportCode?: string;
      }>;
    }
  ) =>
    request<{ count: number; instructions: FlightInstructionRecord[] }>(
      `/airports/${encodeURIComponent(code)}/flight-instructions/broadcast`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  updateFlightInstructionStatus: (id: string, status: FlightInstructionStatus) =>
    request<{ ok: boolean; instruction: FlightInstructionRecord }>(
      `/flight-instructions/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify({ status }) }
    ),
};
