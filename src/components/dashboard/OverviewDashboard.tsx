import { lazy, Suspense, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  BarChart,
  Bar,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  Box,
  Clock,
  CloudSun,
  GitBranch,
  Map as MapIcon,
  Maximize2,
  Navigation,
  Plane,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { api, type AgentRunRecord, type RecoveryPlanRecord } from '../../lib/api.ts';
import { formatIstShortTime } from '../../lib/time.ts';
import type {
  AirportRecord,
  AppView,
  AuditLogRecord,
  DashboardPayload,
  LiveAirspacePayload,
} from '../../types.ts';
import { MetricCard } from '../common/MetricCard.tsx';
import { ErrorBoundary } from '../common/ErrorBoundary.tsx';
import { flightStatusClass, severityTextClass } from '../common/StatusText.tsx';
import { TurnaroundAndHandoverPanel } from './TurnaroundAndHandoverPanel.tsx';

const OrbitalHeroScene = lazy(() => import('../3d/OrbitalHeroScene.tsx'));

interface OverviewDashboardProps {
  data: DashboardPayload | null;
  airports: AirportRecord[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onNavigate: (view: AppView) => void;
  onOpenGlobe: () => void;
}

export function OverviewDashboard({
  data,
  airports,
  loading,
  error,
  onRetry,
  onNavigate,
  onOpenGlobe,
}: OverviewDashboardProps) {
  const airportCode = data?.airport.iataCode || '';
  const [recentRun, setRecentRun] = useState<AgentRunRecord | null>(null);
  const [recentPlans, setRecentPlans] = useState<RecoveryPlanRecord[]>([]);
  const [activityLogs, setActivityLogs] = useState<AuditLogRecord[]>([]);
  const [liveAirspace, setLiveAirspace] = useState<LiveAirspacePayload | null>(null);
  const [liveRadarLoading, setLiveRadarLoading] = useState(false);

  const fetchLiveAirspace = async (code: string, force = false) => {
    if (!code) return;
    if (force) setLiveRadarLoading(true);
    try {
      const res = await api.getLiveAirspace(code, { force, radiusNm: 150 });
      setLiveAirspace(res);
    } catch {
      // keep previous snapshot on transient upstream hiccup
    } finally {
      setLiveRadarLoading(false);
    }
  };

  useEffect(() => {
    if (!airportCode) return;
    let active = true;
    Promise.allSettled([
      api.listAgentRuns(airportCode),
      api.listRecoveryPlans(airportCode),
      api.listAirportAuditLogs(airportCode),
    ]).then(([runsRes, plansRes, logsRes]) => {
      if (!active) return;
      if (runsRes.status === 'fulfilled') setRecentRun(runsRes.value.runs[0] || null);
      else setRecentRun(null);
      if (plansRes.status === 'fulfilled') setRecentPlans(plansRes.value.plans.slice(0, 3));
      else setRecentPlans([]);
      if (logsRes.status === 'fulfilled') setActivityLogs(logsRes.value.logs.slice(0, 6));
      else setActivityLogs([]);
    });
    return () => {
      active = false;
    };
  }, [airportCode, data?.generatedAt]);

  useEffect(() => {
    if (!airportCode) return;
    setLiveRadarLoading(true);
    void fetchLiveAirspace(airportCode, false);
    const timer = window.setInterval(() => {
      void fetchLiveAirspace(airportCode, false);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [airportCode]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="h-[260px] rounded-2xl anx-skeleton border border-[#1D2B44]" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="h-[112px] rounded-xl anx-skeleton border border-[#1D2B44]" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 h-80 rounded-xl anx-skeleton border border-[#1D2B44]" />
          <div className="h-80 rounded-xl anx-skeleton border border-[#1D2B44]" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="anx-panel rounded-xl border-[#FF5268]/40 p-8 flex flex-col items-start gap-4">
        <div className="flex items-center gap-2.5 text-[#FF5268]">
          <AlertTriangle className="w-5 h-5" />
          <h2 className="text-base font-display font-semibold">Unable to load airport dashboard</h2>
        </div>
        <p className="text-sm text-[#91A0B5]">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2785FF] hover:bg-[#3B92FF] text-[#050C17] text-xs font-semibold cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  if (!data) return null;

  const { airport, kpis, charts, disruptions, flights } = data;
  const onTimeRate =
    kpis.totalFlights > 0 ? Math.round((kpis.onTimeFlights / kpis.totalFlights) * 100) : 0;

  // Build real disruption severity chart data directly from backend disruptions array
  const severityBuckets = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((sev) => ({
    name: sev,
    count: disruptions.filter((d) => d.severity === sev).length,
    color:
      sev === 'CRITICAL'
        ? '#FF5268'
        : sev === 'HIGH'
        ? '#FFB547'
        : sev === 'MEDIUM'
        ? '#00D9FF'
        : '#91A0B5',
  }));

  const statusDonutData = charts.statusDistribution.map((s) => ({
    ...s,
    color:
      s.name.toLowerCase().includes('time') || s.name.toLowerCase().includes('board') || s.name.toLowerCase().includes('depart')
        ? '#22C98A'
        : s.name.toLowerCase().includes('delay')
        ? '#FFB547'
        : s.name.toLowerCase().includes('cancel')
        ? '#FF5268'
        : '#2785FF',
  }));

  return (
    <div className="space-y-6">
      {/* Cinematic 3D Orbital Hero */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
        className="relative overflow-hidden rounded-2xl anx-panel anx-grid-pattern"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 w-96 h-96 rounded-full bg-[#00D9FF]/12 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 left-12 w-80 h-80 rounded-full bg-[#8665FF]/10 blur-3xl"
        />

        <div className="relative grid grid-cols-1 lg:grid-cols-12 items-stretch min-h-[268px]">
          <div className="lg:col-span-7 p-6 lg:p-8 flex flex-col justify-between gap-6 z-10">
            <div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono text-[#91A0B5]">
                <span className="text-[#00D9FF] font-semibold">
                  {airport.iataCode} / {airport.icaoCode}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {airport.city}, {airport.state} ({airport.country})
                </span>
                <span aria-hidden="true">·</span>
                <span>Source: {data.dataProvenance}</span>
              </div>

              <h1 className="mt-2.5 text-2xl sm:text-3xl lg:text-[34px] font-display font-semibold text-[#F4F7FC] tracking-tight leading-[1.12] [text-wrap:balance]">
                {airport.name}
              </h1>

              <p className="mt-2.5 text-sm text-[#91A0B5] max-w-2xl leading-relaxed">
                {airport.operationalNotes}
              </p>
            </div>

            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-x-7 gap-y-3 text-xs pt-4 border-t border-[#1D2B44]/80">
                <div>
                  <span className="text-[#91A0B5]">Runway Status</span>
                  <div
                    className={`mt-0.5 font-mono font-semibold ${
                      airport.runwayStatus === 'OPERATIONAL'
                        ? 'text-[#22C98A]'
                        : airport.runwayStatus === 'REDUCED_CAPACITY'
                        ? 'text-[#FFB547]'
                        : 'text-[#FF5268]'
                    }`}
                  >
                    {airport.runwayStatus.replace('_', ' ')}
                  </div>
                </div>
                <div>
                  <span className="text-[#91A0B5]">Weather Mode</span>
                  <div className="mt-0.5 font-mono font-semibold text-[#F4F7FC]">
                    {airport.weatherMode}
                  </div>
                </div>
                <div>
                  <span className="text-[#91A0B5]">Slot Capacity</span>
                  <div className="mt-0.5 font-mono font-semibold tabular-nums text-[#F4F7FC]">
                    {airport.slotCapacityPerHour}/hr
                  </div>
                </div>
                <div>
                  <span className="text-[#91A0B5]">AI Recovery Engine</span>
                  <div className="mt-0.5 font-mono font-semibold text-[#A288FF]">
                    {kpis.aiRecoveryStatus === 'STANDBY' ? 'Ready (6 Agents)' : kpis.aiRecoveryStatus}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onNavigate('roadmap-twin')}
                  className="h-9 px-4 rounded-lg bg-gradient-to-r from-[#2785FF] to-[#00D9FF] hover:brightness-110 text-[#050C17] text-xs font-semibold inline-flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap"
                >
                  <Box className="w-3.5 h-3.5" />
                  <span>Open 3D Digital Twin</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('roadmap-agents')}
                  className="h-9 px-4 rounded-lg bg-[#111C2D] hover:bg-[#18273E] border border-[#2B3F63] text-[#F4F7FC] text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Bot className="w-3.5 h-3.5 text-[#A288FF]" />
                  <span>AI Command Centre</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('roadmap-map')}
                  className="h-9 px-3.5 rounded-lg bg-[#0D1422] hover:bg-[#162338] border border-[#1D2B44] text-[#CBD6E6] text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <MapIcon className="w-3.5 h-3.5 text-[#00D9FF]" />
                  <span>Airport Map</span>
                </button>
              </div>
            </div>
          </div>

          <div
            role="button"
            tabIndex={0}
            onClick={onOpenGlobe}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onOpenGlobe();
              }
            }}
            aria-label="Tap to open interactive zoomable 3D globe"
            className="lg:col-span-5 relative min-h-[240px] lg:min-h-[268px] flex items-center justify-center cursor-zoom-in group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00D9FF]/60"
          >
            <ErrorBoundary fallbackTitle="3D Globe Unavailable">
              <Suspense
                fallback={
                  <div className="w-full h-full flex items-center justify-center text-xs font-mono text-[#91A0B5]">
                    Initializing orbital view...
                  </div>
                }
              >
                <OrbitalHeroScene activeAirportCode={airport.iataCode} airports={airports} compact />
              </Suspense>
            </ErrorBoundary>
            <div className="pointer-events-none absolute bottom-3 right-3 px-2.5 py-1.5 rounded-lg bg-[#0A111F] border border-[#243652] group-hover:border-[#00D9FF]/60 transition-colors inline-flex items-center gap-1.5 text-[10px] font-mono text-[#CBD6E6] group-hover:text-[#00D9FF]">
              <Maximize2 className="w-3 h-3" />
              <span>Tap to zoom · {airports.length || 3} hubs</span>
            </div>
          </div>
        </div>
      </motion.section>

      {/* AOCC Live METAR & Real-Time Present Airborne Radar Strip */}
      <section aria-label="Live METAR and real-time airspace radar" className="anx-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#1D2B44]">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              <CloudSun className="w-4 h-4 text-[#00D9FF] shrink-0" />
              <span className="text-[#F4F7FC] font-semibold">
                {airport.icaoCode} Live METAR &amp; Radar
              </span>
              <span aria-hidden="true" className="text-[#6B7E99]">·</span>
              <span
                className={`font-semibold ${
                  liveAirspace?.weather.flightCategory === 'VFR'
                    ? 'text-[#22C98A]'
                    : liveAirspace?.weather.flightCategory === 'IFR' ||
                      liveAirspace?.weather.flightCategory === 'LIFR'
                    ? 'text-[#FF98A5]'
                    : 'text-[#00D9FF]'
                }`}
              >
                {liveAirspace?.weather.flightCategory || liveAirspace?.weather.condition || 'CHECKING'}
              </span>
              <span aria-hidden="true" className="text-[#6B7E99]">·</span>
              <span className="text-[#91A0B5]">
                {liveAirspace?.provider ? `${liveAirspace.provider} · 150 NM` : 'ADS-B Radar'}
              </span>
            </div>
            <p className="text-xs font-mono text-[#CBD6E6] truncate">
              {liveAirspace?.weather.rawMetar ||
                liveAirspace?.weather.statusNote ||
                'Fetching live official aviation weather & transponder tracks...'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-mono shrink-0">
            <div>
              <span className="text-[#91A0B5] block text-[10px]">WIND</span>
              <span className="text-[#F4F7FC]">
                {liveAirspace?.weather.windDeg ?? 'VRB'}° / {liveAirspace?.weather.windSpeedKts ?? '—'} kt
              </span>
            </div>
            <div>
              <span className="text-[#91A0B5] block text-[10px]">TEMP / DEW</span>
              <span className="text-[#F4F7FC]">
                {liveAirspace?.weather.tempC ?? '—'}°C / {liveAirspace?.weather.dewpointC ?? '—'}°C
              </span>
            </div>
            <div>
              <span className="text-[#91A0B5] block text-[10px]">VISIBILITY</span>
              <span className="text-[#F4F7FC]">
                {liveAirspace?.weather.visibilityKm ?? '—'} km
              </span>
            </div>
            <div>
              <span className="text-[#91A0B5] block text-[10px]">QNH</span>
              <span className="text-[#F4F7FC]">
                {liveAirspace?.weather.pressureHpa ?? '—'} hPa
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void fetchLiveAirspace(airport.iataCode, true)}
                disabled={liveRadarLoading}
                className="h-8 px-2.5 rounded-lg bg-[#0D1422] hover:bg-[#162338] border border-[#1D2B44] text-[#00D9FF] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${liveRadarLoading ? 'animate-spin' : ''}`} />
                <span>Sync</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('flights')}
                className="h-8 px-3 rounded-lg bg-[#22C98A]/15 hover:bg-[#22C98A]/25 border border-[#22C98A]/45 text-[#22C98A] font-sans font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Live Radar ({liveAirspace?.airborneCount ?? 0})</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>

        {liveAirspace && liveAirspace.flights.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5">
            {liveAirspace.flights
              .filter((f) => !f.onGround)
              .slice(0, 6)
              .map((f) => (
                <button
                  key={f.icao24}
                  type="button"
                  onClick={() => onNavigate('flights')}
                  className="text-left rounded-xl bg-[#070B14] hover:bg-[#111C2D] border border-[#1D2B44] hover:border-[#00D9FF]/50 p-3 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-xs">
                    <span className="font-semibold text-[#F4F7FC] truncate">{f.callsign}</span>
                    <span className="text-[10px] text-[#22C98A] shrink-0">
                      {f.distanceNm !== null ? `${f.distanceNm} NM` : f.flightPhase}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] font-mono text-[#91A0B5] truncate">
                    {f.aircraftType || f.registration || f.icao24.toUpperCase()} · {f.flightPhase}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-[#CBD6E6]">
                    <span>
                      {f.altitudeFt !== null
                        ? f.altitudeFt >= 18000
                          ? `FL${Math.round(f.altitudeFt / 100)}`
                          : `${f.altitudeFt.toLocaleString()} ft`
                        : '—'}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#00D9FF]">
                      <Navigation
                        className="w-2.5 h-2.5"
                        style={{ transform: `rotate(${f.headingDeg ?? 0}deg)` }}
                      />
                      <span>{f.groundSpeedKts ?? '—'} kt</span>
                    </span>
                  </div>
                </button>
              ))}
          </div>
        ) : (
          <div className="text-xs font-mono text-[#91A0B5]">
            {liveRadarLoading
              ? `Scanning real-time transponders within 150 NM of ${airport.iataCode}...`
              : liveAirspace?.statusNote || `No real-time airborne tracks reported in range right now.`}
          </div>
        )}
      </section>

      {/* Row 1 KPI Cards (4) */}
      <section aria-label="Flight movement metrics" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          index={0}
          label="Total Flights"
          value={String(kpis.totalFlights)}
          detail={`${airport.iataCode} active schedule · ${data.dataProvenance}`}
          tone="blue"
          icon={<Plane className="w-4 h-4 text-[#2785FF]" />}
          onClick={() => onNavigate('flights')}
        />
        <MetricCard
          index={1}
          label="On-Time Flights"
          value={String(kpis.onTimeFlights)}
          detail={`${onTimeRate}% punctuality · ${data.dataProvenance}`}
          tone="success"
          icon={<ShieldCheck className="w-4 h-4 text-[#22C98A]" />}
          onClick={() => onNavigate('flights')}
        />
        <MetricCard
          index={2}
          label="Delayed Flights"
          value={String(kpis.delayedFlights)}
          detail={
            kpis.avgDelayMinutes > 0
              ? `Avg ${kpis.avgDelayMinutes} min delay · ${data.dataProvenance}`
              : `No active delay · ${data.dataProvenance}`
          }
          tone="warning"
          icon={<Clock className="w-4 h-4 text-[#FFB547]" />}
          onClick={() => onNavigate('flights')}
        />
        <MetricCard
          index={3}
          label="Cancelled Flights"
          value={String(kpis.cancelledFlights)}
          detail={`Schedule cancellations · ${data.dataProvenance}`}
          tone={kpis.cancelledFlights > 0 ? 'danger' : 'default'}
          icon={<AlertTriangle className={`w-4 h-4 ${kpis.cancelledFlights > 0 ? 'text-[#FF5268]' : 'text-[#91A0B5]'}`} />}
          onClick={() => onNavigate('flights')}
        />
      </section>

      {/* Row 2 KPI Cards (4) */}
      <section aria-label="Impact and resource metrics" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          index={4}
          label="Active Disruptions"
          value={String(kpis.activeDisruptions)}
          detail={`${kpis.monitoringDisruptions} monitoring · ${data.dataProvenance}`}
          tone={kpis.activeDisruptions > 0 ? 'warning' : 'success'}
          icon={<Activity className="w-4 h-4 text-[#FFB547]" />}
          onClick={() => onNavigate('disruptions')}
        />
        <MetricCard
          index={5}
          label="Affected Passengers"
          value={kpis.passengerImpact.toLocaleString()}
          detail={`On delayed/cancelled legs · ${data.dataProvenance}`}
          tone="cyan"
          icon={<Users className="w-4 h-4 text-[#00D9FF]" />}
          onClick={() => onNavigate('roadmap-passengers')}
        />
        <MetricCard
          index={6}
          label="Available Gates"
          value={`${kpis.availableGates} / ${kpis.totalGates}`}
          detail={`${kpis.occupiedGates} occupied · ${kpis.maintenanceGates} maint.`}
          tone="purple"
          icon={<GitBranch className="w-4 h-4 text-[#8665FF]" />}
          onClick={() => onNavigate('roadmap-gates')}
        />
        <MetricCard
          index={7}
          label="Crew Availability"
          value={`${kpis.availableCrew} / ${kpis.totalCrew}`}
          detail={`${kpis.onDutyCrew} on duty · ${kpis.restRequiredCrew} rest req.`}
          tone="default"
          icon={<Users className="w-4 h-4 text-[#91A0B5]" />}
          onClick={() => onNavigate('roadmap-crew')}
        />
      </section>

      {/* Turnaround Critical-Path Butterfly & Official Shift Watch */}
      <TurnaroundAndHandoverPanel
        airportCode={airport.iataCode}
        refreshTrigger={data.generatedAt}
      />

      {/* Charts Row: Hourly Operations Area/Bar + Status Distribution + Severity Breakdown */}
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.15 }}
        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        className="grid grid-cols-1 lg:grid-cols-12 gap-5"
      >
        <div className="lg:col-span-6 anx-panel rounded-xl p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-display font-semibold text-[#F4F7FC]">
                Hourly Flight Operations
              </h2>
              <p className="text-xs text-[#91A0B5] mt-0.5">
                On-time, delayed, and cancelled movements · {data.dataProvenance}
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-[#91A0B5]">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-xs bg-[#22C98A]" /> On Time
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-xs bg-[#FFB547]" /> Delayed
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-xs bg-[#FF5268]" /> Cancelled
              </span>
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={charts.hourlyOperations} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="anxOnTimeGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#22C98A" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#22C98A" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="anxDelayGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#FFB547" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#FFB547" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="anxCancelGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#FF5268" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#FF5268" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1D2B44" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#91A0B5', fontSize: 11 }}
                  axisLine={{ stroke: '#1D2B44' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#91A0B5', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0A101D',
                    border: '1px solid #2B3F63',
                    borderRadius: '10px',
                    fontSize: '12px',
                    color: '#F4F7FC',
                  }}
                />
                <Area type="monotone" dataKey="onTime" name="On Time" stroke="#22C98A" strokeWidth={2} fill="url(#anxOnTimeGrad)" />
                <Area type="monotone" dataKey="delayed" name="Delayed" stroke="#FFB547" strokeWidth={2} fill="url(#anxDelayGrad)" />
                <Area type="monotone" dataKey="cancelled" name="Cancelled" stroke="#FF5268" strokeWidth={2} fill="url(#anxCancelGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-3 anx-panel rounded-xl p-5 flex flex-col">
          <h2 className="text-base font-display font-semibold text-[#F4F7FC]">Status Distribution</h2>
          <p className="text-xs text-[#91A0B5] mt-0.5 mb-2">Flight state share</p>
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={statusDonutData}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={44}
                  outerRadius={68}
                  paddingAngle={2}
                  stroke="none"
                >
                  {statusDonutData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0A101D',
                    border: '1px solid #2B3F63',
                    borderRadius: '10px',
                    fontSize: '12px',
                    color: '#F4F7FC',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="mt-auto space-y-1.5 text-xs pt-2 border-t border-[#1D2B44]">
            {statusDonutData.map((item) => (
              <li key={item.name} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[#CBD6E6] truncate">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                  <span className="truncate">{item.name}</span>
                </span>
                <span className="font-mono tabular-nums text-[#F4F7FC]">{item.value}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="lg:col-span-3 anx-panel rounded-xl p-5 flex flex-col">
          <h2 className="text-base font-display font-semibold text-[#F4F7FC]">Disruption Severity</h2>
          <p className="text-xs text-[#91A0B5] mt-0.5 mb-3">Active & monitored queue</p>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={severityBuckets} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1D2B44" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: '#91A0B5', fontSize: 10 }} axisLine={{ stroke: '#1D2B44' }} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: '#91A0B5', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: 'rgba(39, 133, 255, 0.08)' }}
                  contentStyle={{
                    backgroundColor: '#0A101D',
                    border: '1px solid #2B3F63',
                    borderRadius: '10px',
                    fontSize: '12px',
                    color: '#F4F7FC',
                  }}
                />
                <Bar dataKey="count" name="Alerts" radius={[4, 4, 0, 0]} barSize={28}>
                  {severityBuckets.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-auto pt-3 border-t border-[#1D2B44] flex items-center justify-between text-xs text-[#91A0B5]">
            <span>Total recorded</span>
            <span className="font-mono text-[#F4F7FC] tabular-nums">{disruptions.length}</span>
          </div>
        </div>
      </motion.section>

      {/* AI Recommendations + Agent Execution Timeline + Activity Feed */}
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.12 }}
        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        className="grid grid-cols-1 xl:grid-cols-3 gap-5"
      >
        <div className="anx-panel rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-[#1D2B44] flex items-center justify-between">
            <div>
              <h2 className="text-sm font-display font-semibold text-[#F4F7FC]">Recent AI Recommendations</h2>
              <p className="text-[11px] text-[#91A0B5] mt-0.5">Approval-gated recovery plans</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('roadmap-recovery')}
              className="text-xs font-medium text-[#00D9FF] hover:text-[#66E7FF] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>Review</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          {recentPlans.length === 0 ? (
            <div className="p-6 text-xs text-[#91A0B5] space-y-3">
              <p>No recovery plans generated yet for {airport.iataCode}.</p>
              <button
                type="button"
                onClick={() => onNavigate('roadmap-agents')}
                className="text-xs font-medium text-[#00D9FF] hover:text-[#66E7FF] cursor-pointer"
              >
                Run 6-Agent Workflow →
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-[#1D2B44]">
              {recentPlans.map((plan) => (
                <li key={plan.id} className="px-5 py-3.5 hover:bg-[#162338]/50 transition-colors">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                    <span className={severityTextClass(plan.priority)}>
                      {plan.priority} · {plan.approvalStatus.replace('_', ' ')}
                    </span>
                    <span className="text-[#91A0B5]">{plan.executionMode === 'GEMINI_AI' ? 'GEMINI' : 'FALLBACK'}</span>
                  </div>
                  <p className="mt-1 text-xs font-semibold text-[#F4F7FC]">{plan.title}</p>
                  <p className="mt-0.5 text-[11px] text-[#91A0B5] line-clamp-2">{plan.rationale}</p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="anx-panel rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-[#1D2B44] flex items-center justify-between">
            <div>
              <h2 className="text-sm font-display font-semibold text-[#F4F7FC]">Agent Execution Timeline</h2>
              <p className="text-[11px] text-[#91A0B5] mt-0.5">
                {recentRun ? `Latest run · ${recentRun.executionMode}` : 'No runs executed yet'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('roadmap-agents')}
              className="text-xs font-medium text-[#A288FF] hover:text-[#C5B3FF] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>Pipeline</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          {!recentRun ? (
            <div className="p-6 text-xs text-[#91A0B5]">
              Execute the 6-agent pipeline in AI Command Centre to inspect live step timings and validation notes.
            </div>
          ) : (
            <ol className="divide-y divide-[#1D2B44]">
              {recentRun.steps.map((step) => (
                <li key={step.id} className="px-5 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-5 h-5 rounded-md bg-[#2785FF]/15 text-[#00D9FF] font-mono text-[10px] flex items-center justify-center shrink-0">
                      {step.stepOrder}
                    </span>
                    <span className="text-[#F4F7FC] truncate">{step.agentName}</span>
                  </div>
                  <span className="font-mono text-[11px] text-[#91A0B5] tabular-nums shrink-0">
                    {step.executionMode === 'GEMINI_AI' ? 'AI' : 'Rules'} · {step.durationMs}ms
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="anx-panel rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-[#1D2B44] flex items-center justify-between">
            <div>
              <h2 className="text-sm font-display font-semibold text-[#F4F7FC]">Airport Activity Feed</h2>
              <p className="text-[11px] text-[#91A0B5] mt-0.5">Recorded audit events</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('audit')}
              className="text-xs font-medium text-[#00D9FF] hover:text-[#66E7FF] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>All logs</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          {activityLogs.length === 0 ? (
            <div className="p-6 text-xs text-[#91A0B5]">No recent activity recorded for {airport.iataCode}.</div>
          ) : (
            <ul className="divide-y divide-[#1D2B44]">
              {activityLogs.map((log) => (
                <li key={log.id} className="px-5 py-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[#00D9FF] truncate">{log.action}</span>
                    <span className="font-mono text-[10px] text-[#91A0B5] tabular-nums shrink-0">
                      {formatIstShortTime(log.createdAt)} IST
                    </span>
                  </div>
                  <div className="text-[11px] text-[#91A0B5] truncate mt-0.5">
                    {log.actorEmail} · {log.entityType}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </motion.section>

      {/* Active Disruptions & Flight Schedule Snapshot */}
      <section className="grid grid-cols-1 xl:grid-cols-5 gap-5">
        <div className="xl:col-span-2 anx-panel rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-[#1D2B44] flex items-center justify-between">
            <div>
              <h2 className="text-base font-display font-semibold text-[#F4F7FC]">Disruption Queue</h2>
              <p className="text-xs text-[#91A0B5] mt-0.5">Recorded alerts · {data.dataProvenance}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('disruptions')}
              className="text-xs font-medium text-[#00D9FF] hover:text-[#66E7FF] cursor-pointer whitespace-nowrap"
            >
              Manage
            </button>
          </div>

          {disruptions.length === 0 ? (
            <div className="p-8 text-sm text-[#91A0B5]">
              No active disruptions recorded for {airport.iataCode}.
            </div>
          ) : (
            <ul className="divide-y divide-[#1D2B44]">
              {disruptions.slice(0, 5).map((item) => (
                <li key={item.id} className="px-5 py-3.5 hover:bg-[#162338]/40 transition-colors">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                    <span className={`font-semibold ${severityTextClass(item.severity)}`}>
                      {item.severity} · {item.status}
                    </span>
                    <span className="text-[#91A0B5] tabular-nums">
                      {item.flight_number ? `${item.flight_number} · ` : ''}
                      {item.affected_passengers} pax
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-medium text-[#F4F7FC]">{item.title}</p>
                  <p className="mt-1 text-xs text-[#91A0B5] leading-relaxed line-clamp-2">{item.summary}</p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="xl:col-span-3 anx-panel rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-[#1D2B44] flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-display font-semibold text-[#F4F7FC]">
                Live Flight Operations Snapshot
              </h2>
              <p className="text-xs text-[#91A0B5] mt-0.5">
                {airport.iataCode} schedule stored in SQLite · {data.dataProvenance}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('flights')}
              className="text-xs font-medium text-[#00D9FF] hover:text-[#66E7FF] transition-colors cursor-pointer whitespace-nowrap"
            >
              View all flights
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1D2B44] text-[11px] font-medium text-[#91A0B5] bg-[#0A101D]">
                  <th className="py-2.5 px-4">Flight</th>
                  <th className="py-2.5 px-4">Route</th>
                  <th className="py-2.5 px-4">Gate</th>
                  <th className="py-2.5 px-4 text-right">STD</th>
                  <th className="py-2.5 px-4 text-right">ETD</th>
                  <th className="py-2.5 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D2B44] text-xs">
                {flights.slice(0, 8).map((f) => (
                  <tr key={f.id} className="hover:bg-[#162338]/55 transition-colors">
                    <td className="py-2.5 px-4 font-mono font-medium text-[#F4F7FC] whitespace-nowrap">
                      {f.flight_number}
                      <span className="block text-[11px] font-sans font-normal text-[#91A0B5]">
                        {f.airline}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#CBD6E6] whitespace-nowrap">
                      {f.origin_code} → {f.destination_code}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#91A0B5] whitespace-nowrap">
                      {f.gate_code || '—'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#91A0B5] text-right tabular-nums whitespace-nowrap">
                      {f.scheduled_time}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#F4F7FC] text-right tabular-nums whitespace-nowrap">
                      {f.estimated_time}
                    </td>
                    <td
                      className={`py-2.5 px-4 font-mono text-right whitespace-nowrap ${flightStatusClass(
                        f.status
                      )}`}
                    >
                      {f.status.replace('_', ' ')}
                      {f.delay_minutes > 0 ? ` (+${f.delay_minutes}m)` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
