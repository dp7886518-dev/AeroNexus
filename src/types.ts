export type UserRole = 'admin' | 'duty_manager' | 'operations_analyst';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  assignedAirportCode: string | null;
  canManageAccess?: boolean;
  isRootOwner?: boolean;
  isActive: boolean;
  hasPassword?: boolean;
  gmailOtpEligible?: boolean;
  lastLoginAt?: string | null;
  createdAt?: string;
}

export interface AuthStatus {
  needsBootstrap: boolean;
  passcodeRequired: boolean;
  primaryOwnerEmail?: string;
  phase: number;
  phaseLabel: string;
}

export interface AirportRecord {
  iataCode: string;
  icaoCode: string;
  name: string;
  city: string;
  state: string;
  country: string;
  timezone: string;
  latitude: number;
  longitude: number;
  terminalsCount: number;
  runwaysCount: number;
  runwayStatus: 'OPERATIONAL' | 'REDUCED_CAPACITY' | 'CLOSED';
  weatherMode: 'VFR' | 'MVFR' | 'IFR' | 'LIFR';
  slotCapacityPerHour: number;
  operationalNotes: string;
  isActive: boolean;
  updatedAt: string;
  metrics?: {
    totalFlights: number;
    delayedFlights: number;
    cancelledFlights: number;
    totalGates: number;
    availableGates: number;
    activeDisruptions: number;
    dataSource: 'LIVE' | 'SIMULATED' | 'ESTIMATED';
  };
}

export interface FlightRecord {
  id: string;
  airport_code?: string;
  flight_number: string;
  airline: string;
  direction: 'ARRIVAL' | 'DEPARTURE';
  origin_code: string;
  destination_code: string;
  aircraft_type: string;
  gate_code: string | null;
  scheduled_time: string;
  estimated_time: string;
  status: 'ON_TIME' | 'DELAYED' | 'CANCELLED' | 'BOARDING' | 'DEPARTED';
  delay_minutes: number;
  passenger_count: number;
  data_source: 'LIVE' | 'SIMULATED' | 'ESTIMATED';
  updated_at?: string;
}

export interface DisruptionRecord {
  id: string;
  title: string;
  category: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: 'ACTIVE' | 'MONITORING' | 'RESOLVED';
  affected_passengers: number;
  summary: string;
  flight_number: string | null;
  data_source: 'LIVE' | 'SIMULATED' | 'ESTIMATED';
  detected_at: string;
}

export interface DashboardPayload {
  airport: AirportRecord;
  generatedAt: string;
  dataProvenance: 'LIVE' | 'SIMULATED' | 'ESTIMATED';
  kpis: {
    totalFlights: number;
    onTimeFlights: number;
    delayedFlights: number;
    cancelledFlights: number;
    avgDelayMinutes: number;
    activeDisruptions: number;
    monitoringDisruptions: number;
    passengerImpact: number;
    availableGates: number;
    totalGates: number;
    occupiedGates: number;
    maintenanceGates: number;
    availableCrew: number;
    onDutyCrew: number;
    restRequiredCrew: number;
    totalCrew: number;
    aiRecoveryStatus: string;
    aiAgentsReady: number;
    aiNote: string;
  };
  charts: {
    statusDistribution: Array<{ name: string; value: number; color: string }>;
    gateDistribution: Array<{ name: string; value: number; color: string }>;
    hourlyOperations: Array<{
      label: string;
      onTime: number;
      delayed: number;
      cancelled: number;
      maxDelay: number;
    }>;
  };
  disruptions: DisruptionRecord[];
  flights: FlightRecord[];
}

export interface AuditLogRecord {
  id: number;
  actorEmail: string;
  airportCode: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export type FlightInstructionType =
  | 'WEATHER_AVOIDANCE'
  | 'ALTITUDE_CHANGE'
  | 'HEADING_VECTOR'
  | 'SPEED_ADJUST'
  | 'HOLD_PATTERN'
  | 'REROUTE'
  | 'DIVERT'
  | 'CLEAR_APPROACH';

export type FlightInstructionPriority = 'ROUTINE' | 'URGENT' | 'EMERGENCY';
export type FlightInstructionStatus = 'DISPATCHED' | 'ACKNOWLEDGED' | 'EXECUTING' | 'COMPLETED';

export interface FlightInstructionRecord {
  id: string;
  airport_code: string;
  flight_id: string | null;
  corridor_id: string | null;
  flight_number: string;
  instruction_type: FlightInstructionType;
  priority: FlightInstructionPriority;
  heading_deg: number | null;
  altitude_fl: string | null;
  speed_kts: number | null;
  weather_reason: string;
  message: string;
  status: FlightInstructionStatus;
  issued_by_email: string;
  created_at: string;
  acknowledged_at: string | null;
}

export type LiveFlightPhase = 'CLIMBING' | 'CRUISE' | 'DESCENDING' | 'ON_GROUND';

export interface LiveAirspaceFlight {
  icao24: string;
  callsign: string;
  registration: string | null;
  aircraftType: string | null;
  originCountry: string;
  latitude: number | null;
  longitude: number | null;
  altitudeFt: number | null;
  altitudeM: number | null;
  groundSpeedKts: number | null;
  velocityMs: number | null;
  headingDeg: number | null;
  verticalRateFpm: number | null;
  squawk: string | null;
  distanceNm: number | null;
  bearingDeg: number | null;
  onGround: boolean;
  flightPhase: LiveFlightPhase;
  sourceFeed: 'ADS-B.lol' | 'OpenSky';
  seenSecondsAgo: number | null;
}

export interface LiveWeatherTelemetry {
  dataSource: 'LIVE' | 'UNAVAILABLE';
  provider: string;
  statusNote: string;
  fetchedAt: string;
  rawMetar: string | null;
  flightCategory: string | null;
  condition: string | null;
  description: string | null;
  tempC: number | null;
  dewpointC: number | null;
  humidityPct: number | null;
  windSpeedKts: number | null;
  windSpeedMs: number | null;
  windDeg: number | null;
  visibilityKm: number | null;
  visibilityM: number | null;
  pressureHpa: number | null;
  cloudsSummary: string | null;
}

export interface LiveAirspacePayload {
  airportCode: string;
  icaoCode: string;
  city: string;
  radiusNm: number;
  dataSource: 'LIVE' | 'UNAVAILABLE';
  provider: string;
  statusNote: string;
  fetchedAt: string;
  aircraftCount: number;
  airborneCount: number;
  groundCount: number;
  flights: LiveAirspaceFlight[];
  weather: LiveWeatherTelemetry;
}

export type AppView =
  | 'overview'
  | 'airports'
  | 'flights'
  | 'disruptions'
  | 'users'
  | 'audit'
  | 'settings'
  | 'roadmap-twin'
  | 'roadmap-map'
  | 'roadmap-agents'
  | 'roadmap-recovery'
  | 'roadmap-passengers'
  | 'roadmap-gates'
  | 'roadmap-baggage'
  | 'roadmap-crew'
  | 'roadmap-whatsapp'
  | 'roadmap-qr'
  | 'roadmap-analytics';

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
