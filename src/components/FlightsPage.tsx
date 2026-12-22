import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  CloudSun,
  Navigation,
  Plane,
  Radio,
  RefreshCw,
  Search,
} from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { formatIstClock } from '../lib/time.ts';
import type {
  FlightInstructionRecord,
  FlightRecord,
  LiveAirspaceFlight,
  LiveAirspacePayload,
  LiveFlightPhase,
} from '../types.ts';
import { PageHeader, flightStatusClass } from './common/StatusText.tsx';
import {
  FlightInstructionModal,
  type FlightInstructionTarget,
} from './common/FlightInstructionModal.tsx';
import { PolarRadarScope } from './radar/PolarRadarScope.tsx';

interface FlightsPageProps {
  airportCode: string;
}

const STATUS_TABS = [
  { id: 'ALL', label: 'All' },
  { id: 'ON_TIME', label: 'On Time' },
  { id: 'DELAYED', label: 'Delayed' },
  { id: 'CANCELLED', label: 'Cancelled' },
  { id: 'BOARDING', label: 'Boarding' },
  { id: 'DEPARTED', label: 'Departed' },
];

type SortKey = 'flight_number' | 'scheduled_time' | 'delay_minutes' | 'passenger_count';
type ViewMode = 'LIVE' | 'SCHEDULE';

function phaseBadgeClass(phase: LiveFlightPhase): string {
  switch (phase) {
    case 'CLIMBING':
      return 'text-[#00D9FF]';
    case 'CRUISE':
      return 'text-[#22C98A]';
    case 'DESCENDING':
      return 'text-[#FFB547]';
    case 'ON_GROUND':
    default:
      return 'text-[#91A0B5]';
  }
}

function formatAltitude(ft: number | null): string {
  if (ft === null) return '—';
  if (ft >= 18000) return `FL${Math.round(ft / 100)}`;
  return `${ft.toLocaleString()} ft`;
}

export function FlightsPage({ airportCode }: FlightsPageProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('LIVE');
  const [radiusNm, setRadiusNm] = useState<number>(150);
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [showRadarScope, setShowRadarScope] = useState<boolean>(true);
  const [phaseFilter, setPhaseFilter] = useState<'ALL' | LiveFlightPhase>('ALL');

  const [liveAirspace, setLiveAirspace] = useState<LiveAirspacePayload | null>(null);
  const [liveLoading, setLiveLoading] = useState<boolean>(true);
  const [liveError, setLiveError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [directionFilter, setDirectionFilter] = useState<'ALL' | 'ARRIVAL' | 'DEPARTURE'>('ALL');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('scheduled_time');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const [flights, setFlights] = useState<FlightRecord[]>([]);
  const [instructions, setInstructions] = useState<FlightInstructionRecord[]>([]);
  const [instructTarget, setInstructTarget] = useState<FlightInstructionTarget | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLiveRadar = useCallback(
    async (force = false) => {
      if (force) setLiveLoading(true);
      setLiveError(null);
      try {
        const res = await api.getLiveAirspace(airportCode, { force, radiusNm });
        setLiveAirspace(res);
      } catch (err) {
        setLiveError(err instanceof ApiError ? err.message : 'Unable to reach live ADS-B radar feed.');
      } finally {
        setLiveLoading(false);
      }
    },
    [airportCode, radiusNm]
  );

  useEffect(() => {
    setLiveLoading(true);
    void loadLiveRadar(false);
  }, [loadLiveRadar]);

  useEffect(() => {
    if (!autoRefresh || viewMode !== 'LIVE') return;
    const timer = window.setInterval(() => {
      void loadLiveRadar(false);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, viewMode, loadLiveRadar]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    const timer = window.setTimeout(async () => {
      try {
        const [flightRes, instrRes] = await Promise.all([
          api.listFlights(airportCode, { status: statusFilter, search }),
          api.listFlightInstructions(airportCode).catch(() => ({ instructions: [] })),
        ]);
        if (!cancelled) {
          setFlights(flightRes.flights);
          setInstructions(instrRes.instructions);
          setPage(1);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Unable to fetch flights.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [airportCode, statusFilter, search]);

  const filteredLiveFlights = useMemo(() => {
    const base = liveAirspace?.flights || [];
    const q = search.trim().toLowerCase();
    return base.filter((f) => {
      if (phaseFilter !== 'ALL' && f.flightPhase !== phaseFilter) return false;
      if (!q) return true;
      return (
        f.callsign.toLowerCase().includes(q) ||
        (f.registration || '').toLowerCase().includes(q) ||
        (f.aircraftType || '').toLowerCase().includes(q) ||
        (f.squawk || '').toLowerCase().includes(q) ||
        f.icao24.toLowerCase().includes(q)
      );
    });
  }, [liveAirspace, phaseFilter, search]);

  const sortedFiltered = useMemo(() => {
    const base =
      directionFilter === 'ALL'
        ? flights
        : flights.filter((f) => f.direction === directionFilter);
    return [...base].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'delay_minutes' || sortKey === 'passenger_count') {
        cmp = a[sortKey] - b[sortKey];
      } else {
        cmp = String(a[sortKey]).localeCompare(String(b[sortKey]));
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [flights, directionFilter, sortKey, sortDir]);

  const latestInstructionByFlight = useMemo(() => {
    const map = new Map<string, FlightInstructionRecord>();
    for (const ins of instructions) {
      if (ins.flight_id && !map.has(ins.flight_id)) {
        map.set(ins.flight_id, ins);
      }
      if (!map.has(ins.flight_number)) {
        map.set(ins.flight_number, ins);
      }
    }
    return map;
  }, [instructions]);

  const activeListLength =
    viewMode === 'LIVE' ? filteredLiveFlights.length : sortedFiltered.length;
  const totalPages = Math.max(1, Math.ceil(activeListLength / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginatedLive = filteredLiveFlights.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );
  const paginatedSchedule = sortedFiltered.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir('asc');
    }
  }

  async function handleAckInstruction(ins: FlightInstructionRecord) {
    const nextStatus = ins.status === 'DISPATCHED' ? 'ACKNOWLEDGED' : 'COMPLETED';
    try {
      const res = await api.updateFlightInstructionStatus(ins.id, nextStatus);
      setInstructions((prev) =>
        prev.map((item) => (item.id === ins.id ? res.instruction : item))
      );
    } catch {
      // ignore transient errors
    }
  }

  function handleInstructLive(f: LiveAirspaceFlight) {
    setInstructTarget({
      mode: 'SINGLE',
      airportCode,
      flightId: null,
      flightNumber: f.callsign,
      routeLabel: `${f.aircraftType || 'Aircraft'} · ${f.registration || f.icao24.toUpperCase()} · ${
        f.distanceNm !== null ? `${f.distanceNm} NM (${f.bearingDeg ?? '—'}°)` : 'Sector Traffic'
      }`,
      suggestedWeather: liveAirspace?.weather.rawMetar
        ? `METAR: ${liveAirspace.weather.rawMetar}`
        : `${airportCode} Live Sector Traffic Advisory`,
    });
  }

  return (
    <div className="space-y-5">
      <PageHeader
        kicker={`${airportCode} Radar & Schedule · Real-Time ADS-B + Official METAR`}
        title={`Live Flight Operations — ${airportCode}`}
        description="Track real-time aircraft currently airborne near the airport alongside airport slot schedules and dispatch direct ATC clearances."
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D1422] border border-[#1D2B44]">
              <button
                type="button"
                onClick={() => {
                  setViewMode('LIVE');
                  setPage(1);
                }}
                className={`px-3 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                  viewMode === 'LIVE'
                    ? 'bg-[#22C98A] text-[#050C17] font-semibold'
                    : 'text-[#91A0B5] hover:text-[#F4F7FC]'
                }`}
              >
                <Plane className="w-3.5 h-3.5" />
                <span>Live Present Radar ({liveAirspace?.airborneCount ?? 0})</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode('SCHEDULE');
                  setPage(1);
                }}
                className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  viewMode === 'SCHEDULE'
                    ? 'bg-[#2785FF] text-[#050C17] font-semibold'
                    : 'text-[#91A0B5] hover:text-[#F4F7FC]'
                }`}
              >
                <span>Airport Schedule ({flights.length})</span>
              </button>
            </div>

            <button
              type="button"
              disabled={
                viewMode === 'LIVE'
                  ? filteredLiveFlights.length === 0
                  : sortedFiltered.length === 0
              }
              onClick={() => {
                if (viewMode === 'LIVE') {
                  setInstructTarget({
                    mode: 'BROADCAST',
                    airportCode,
                    flightNumber: `SECTOR-${airportCode}`,
                    routeLabel: `All ${filteredLiveFlights.length} live aircraft within ${radiusNm} NM of ${airportCode}`,
                    suggestedWeather: liveAirspace?.weather.rawMetar || `${airportCode} Sector Advisory`,
                    broadcastTargets: filteredLiveFlights.slice(0, 30).map((f) => ({
                      flightId: null,
                      flightNumber: f.callsign,
                      airportCode,
                    })),
                  });
                } else {
                  setInstructTarget({
                    mode: 'BROADCAST',
                    airportCode,
                    flightNumber: `ALL-${airportCode}`,
                    routeLabel: `All ${sortedFiltered.length} active flights at ${airportCode}`,
                    suggestedWeather: 'Hub Weather / Flow Advisory',
                    broadcastTargets: sortedFiltered
                      .filter((f) => f.status !== 'CANCELLED')
                      .map((f) => ({
                        flightId: f.id,
                        flightNumber: f.flight_number,
                        airportCode,
                      })),
                  });
                }
              }}
              className="h-9 px-3.5 rounded-lg bg-gradient-to-r from-[#2785FF] to-[#00D9FF] hover:brightness-110 disabled:opacity-50 text-xs font-semibold text-[#050C17] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Radio className="w-3.5 h-3.5" />
              <span>{viewMode === 'LIVE' ? 'Broadcast Sector' : 'Instruct All Flights'}</span>
            </button>
          </div>
        }
      />

      {/* Live Radar & METAR Telemetry Strip */}
      <div className="anx-panel rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
          <div>
            <span className="text-[#91A0B5]">Live Radar Feed</span>
            <div className="mt-0.5 font-mono font-semibold flex items-center gap-2">
              <span
                className={
                  liveAirspace?.dataSource === 'LIVE' ? 'text-[#22C98A]' : 'text-[#FFB547]'
                }
              >
                {liveAirspace?.dataSource === 'LIVE' ? 'LIVE' : 'STANDBY'} ·{' '}
                {liveAirspace?.provider || 'ADS-B'}
              </span>
              <span className="text-[#6B7E99]">|</span>
              <span className="text-[#F4F7FC] tabular-nums">
                {liveAirspace?.airborneCount ?? 0} airborne · {liveAirspace?.groundCount ?? 0} ground
              </span>
            </div>
          </div>

          <div>
            <span className="text-[#91A0B5] inline-flex items-center gap-1">
              <CloudSun className="w-3.5 h-3.5 text-[#00D9FF]" />
              <span>{liveAirspace?.icaoCode || airportCode} Surface Weather</span>
            </span>
            <div className="mt-0.5 font-mono text-[#F4F7FC]">
              {liveAirspace?.weather.dataSource === 'LIVE' ? (
                <>
                  <span className="text-[#22C98A] font-semibold">
                    {liveAirspace.weather.flightCategory || 'LIVE'}
                  </span>{' '}
                  · {liveAirspace.weather.tempC ?? '—'}°C · Wind{' '}
                  {liveAirspace.weather.windDeg ?? 'VRB'}°/{liveAirspace.weather.windSpeedKts ?? '—'}kt ·
                  QNH {liveAirspace.weather.pressureHpa ?? '—'}
                </>
              ) : (
                <span className="text-[#91A0B5]">Fetching METAR / atmospheric feed...</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {viewMode === 'LIVE' && (
            <>
              <select
                value={radiusNm}
                aria-label="Radar search radius"
                onChange={(e) => {
                  setRadiusNm(Number(e.target.value));
                  setPage(1);
                }}
                className="h-8 px-2.5 rounded-lg bg-[#070B14] border border-[#1D2B44] text-xs font-mono text-[#F4F7FC] focus:outline-none focus:border-[#00D9FF]"
              >
                <option value={80}>Radius 80 NM</option>
                <option value={150}>Radius 150 NM</option>
                <option value={250}>Radius 250 NM</option>
              </select>

              <button
                type="button"
                onClick={() => setAutoRefresh((v) => !v)}
                className={`h-8 px-2.5 rounded-lg border text-xs font-mono cursor-pointer transition-colors ${
                  autoRefresh
                    ? 'bg-[#22C98A]/12 border-[#22C98A]/50 text-[#22C98A]'
                    : 'bg-[#070B14] border-[#1D2B44] text-[#91A0B5]'
                }`}
              >
                {autoRefresh ? 'Auto 15s ON' : 'Auto 15s OFF'}
              </button>

              <button
                type="button"
                onClick={() => setShowRadarScope((v) => !v)}
                className={`h-8 px-2.5 rounded-lg border text-xs font-mono cursor-pointer transition-colors ${
                  showRadarScope
                    ? 'bg-[#00D9FF]/12 border-[#00D9FF]/50 text-[#00D9FF]'
                    : 'bg-[#070B14] border-[#1D2B44] text-[#91A0B5]'
                }`}
              >
                {showRadarScope ? 'Radar Scope ON' : 'Radar Scope OFF'}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => void loadLiveRadar(true)}
            disabled={liveLoading}
            className="h-8 px-3 rounded-lg bg-[#0D1422] hover:bg-[#162338] border border-[#2B3F63] text-xs font-medium text-[#00D9FF] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${liveLoading ? 'animate-spin' : ''}`} />
            <span>Refresh Radar</span>
          </button>
        </div>
      </div>

      {/* Filter toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        {viewMode === 'LIVE' ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0D1422] border border-[#1D2B44] overflow-x-auto">
              {(
                [
                  ['ALL', 'All Phases'],
                  ['CLIMBING', 'Climbing'],
                  ['CRUISE', 'Cruise'],
                  ['DESCENDING', 'Descending'],
                  ['ON_GROUND', 'On Ground'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setPhaseFilter(id);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    phaseFilter === id
                      ? 'bg-[#22C98A] text-[#050C17] font-semibold'
                      : 'text-[#91A0B5] hover:text-[#F4F7FC] hover:bg-[#162338]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {liveAirspace?.fetchedAt && (
              <span className="text-[11px] font-mono text-[#91A0B5]">
                Updated {formatIstClock(liveAirspace.fetchedAt)} IST
              </span>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0D1422] border border-[#1D2B44] overflow-x-auto">
              {STATUS_TABS.map((tab) => {
                const active = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#2785FF] text-[#050C17] font-semibold'
                        : 'text-[#91A0B5] hover:text-[#F4F7FC] hover:bg-[#162338]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <select
              value={directionFilter}
              aria-label="Filter by flight direction"
              onChange={(e) => {
                setDirectionFilter(e.target.value as 'ALL' | 'ARRIVAL' | 'DEPARTURE');
                setPage(1);
              }}
              className="h-9 px-3 rounded-lg bg-[#0D1422] border border-[#1D2B44] text-xs text-[#F4F7FC] focus:outline-none focus:border-[#00D9FF]"
            >
              <option value="ALL">All Directions</option>
              <option value="ARRIVAL">Arrivals</option>
              <option value="DEPARTURE">Departures</option>
            </select>
          </div>
        )}

        <div className="relative w-full xl:w-72">
          <Search className="w-4 h-4 text-[#6B7E99] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder={
              viewMode === 'LIVE'
                ? 'Search callsign, reg, type, squawk...'
                : 'Search flight, airline, route...'
            }
            className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#0D1422] border border-[#1D2B44] text-sm text-[#F4F7FC] placeholder:text-[#6B7E99] focus:outline-none focus:border-[#00D9FF]"
          />
        </div>
      </div>

      {(viewMode === 'LIVE' ? liveError : error) && (
        <div className="px-4 py-3 rounded-xl bg-[#FF5268]/10 border border-[#FF5268]/40 text-xs text-[#FF98A5]">
          {viewMode === 'LIVE' ? liveError : error}
        </div>
      )}

      {viewMode === 'LIVE' ? (
        <div className="space-y-5">
          {showRadarScope && (
            <PolarRadarScope
              airportCode={airportCode}
              icaoCode={liveAirspace?.icaoCode}
              radiusNm={radiusNm}
              flights={filteredLiveFlights}
              onInstruct={handleInstructLive}
            />
          )}

          <div className="anx-panel rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1D2B44] bg-[#0A101D] text-[11px] font-medium text-[#91A0B5]">
                  <th className="py-3 px-4">Callsign / Reg</th>
                  <th className="py-3 px-4">Aircraft</th>
                  <th className="py-3 px-4">Phase</th>
                  <th className="py-3 px-4 text-right">Altitude</th>
                  <th className="py-3 px-4 text-right">Speed</th>
                  <th className="py-3 px-4 text-right">Heading / V/S</th>
                  <th className="py-3 px-4 text-right">Dist / Bearing</th>
                  <th className="py-3 px-4">Squawk / Clearance</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D2B44] text-xs">
                {liveLoading && !liveAirspace ? (
                  Array.from({ length: 6 }).map((_, idx) => (
                    <tr key={idx}>
                      <td colSpan={9} className="py-3.5 px-4">
                        <div className="h-4 rounded anx-skeleton" />
                      </td>
                    </tr>
                  ))
                ) : paginatedLive.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 px-4 text-center text-[#91A0B5]">
                      {liveAirspace?.statusNote || `No real-time aircraft detected within ${radiusNm} NM of ${airportCode}.`}
                    </td>
                  </tr>
                ) : (
                  paginatedLive.map((f) => {
                    const latestIns = latestInstructionByFlight.get(f.callsign) || null;
                    return (
                      <tr key={f.icao24} className="hover:bg-[#162338]/55 transition-colors">
                        <td className="py-3 px-4 font-mono font-medium text-[#F4F7FC] whitespace-nowrap">
                          {f.callsign}
                          <span className="block text-[11px] font-normal text-[#91A0B5]">
                            {f.registration || f.icao24.toUpperCase()} · {f.sourceFeed}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-[#CBD6E6] whitespace-nowrap">
                          {f.aircraftType || '—'}
                          <span className="block text-[10px] text-[#6B7E99] font-sans">
                            {f.originCountry}
                          </span>
                        </td>
                        <td className={`py-3 px-4 font-mono font-semibold whitespace-nowrap ${phaseBadgeClass(f.flightPhase)}`}>
                          {f.flightPhase.replace('_', ' ')}
                        </td>
                        <td className="py-3 px-4 font-mono text-right tabular-nums text-[#F4F7FC] whitespace-nowrap">
                          {formatAltitude(f.altitudeFt)}
                        </td>
                        <td className="py-3 px-4 font-mono text-right tabular-nums text-[#00D9FF] whitespace-nowrap">
                          {f.groundSpeedKts !== null ? `${f.groundSpeedKts} kt` : '—'}
                        </td>
                        <td className="py-3 px-4 font-mono text-right tabular-nums whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 text-[#CBD6E6]">
                            <Navigation
                              className="w-3 h-3 text-[#00D9FF]"
                              style={{ transform: `rotate(${f.headingDeg ?? 0}deg)` }}
                            />
                            <span>{f.headingDeg !== null ? `${f.headingDeg}°` : '—'}</span>
                          </span>
                          <span className="block text-[11px] text-[#91A0B5]">
                            {f.verticalRateFpm !== null
                              ? `${f.verticalRateFpm > 0 ? '+' : ''}${f.verticalRateFpm} fpm`
                              : '0 fpm'}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-right tabular-nums text-[#CBD6E6] whitespace-nowrap">
                          {f.distanceNm !== null ? `${f.distanceNm} NM` : '—'}
                          <span className="block text-[11px] text-[#91A0B5]">
                            {f.bearingDeg !== null ? `BRG ${f.bearingDeg}°` : ''}
                          </span>
                        </td>
                        <td className="py-3 px-4 max-w-[230px]">
                          <div className="font-mono text-[11px] text-[#CBD6E6]">
                            SQK {f.squawk || '----'}
                            {f.seenSecondsAgo !== null ? (
                              <span className="text-[#6B7E99]"> · {f.seenSecondsAgo}s ago</span>
                            ) : null}
                          </div>
                          {latestIns && (
                            <div className="text-[11px] text-[#00D9FF] truncate mt-0.5" title={latestIns.message}>
                              {latestIns.instruction_type.replace('_', ' ')}: {latestIns.message}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleInstructLive(f)}
                            className="h-7 px-2.5 rounded-md bg-[#00D9FF]/15 hover:bg-[#00D9FF]/25 border border-[#00D9FF]/45 text-[11px] font-semibold text-[#00D9FF] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Radio className="w-3 h-3" />
                            <span>Instruct</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {activeListLength > pageSize && (
            <div className="px-4 py-3 border-t border-[#1D2B44] bg-[#0A101D] flex items-center justify-between text-xs text-[#91A0B5]">
              <span className="font-mono tabular-nums">
                Page {currentPage} of {totalPages} · {activeListLength} aircraft
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={currentPage === 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-8 w-8 rounded-md border border-[#1D2B44] flex items-center justify-center hover:bg-[#162338] disabled:opacity-40 cursor-pointer"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={currentPage === totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="h-8 w-8 rounded-md border border-[#1D2B44] flex items-center justify-center hover:bg-[#162338] disabled:opacity-40 cursor-pointer"
                  aria-label="Next page"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
        </div>
      ) : (
        <div className="anx-panel rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1D2B44] bg-[#0A101D] text-[11px] font-medium text-[#91A0B5]">
                  <th className="py-3 px-4">
                    <button type="button" onClick={() => toggleSort('flight_number')} className="inline-flex items-center gap-1 hover:text-[#F4F7FC] cursor-pointer">
                      <span>Flight</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Route</th>
                  <th className="py-3 px-4">Gate</th>
                  <th className="py-3 px-4 text-right">
                    <button type="button" onClick={() => toggleSort('scheduled_time')} className="inline-flex items-center gap-1 hover:text-[#F4F7FC] cursor-pointer">
                      <span>STD / ETD</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right">
                    <button type="button" onClick={() => toggleSort('passenger_count')} className="inline-flex items-center gap-1 hover:text-[#F4F7FC] cursor-pointer">
                      <span>Pax</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right">
                    <button type="button" onClick={() => toggleSort('delay_minutes')} className="inline-flex items-center gap-1 hover:text-[#F4F7FC] cursor-pointer">
                      <span>Status</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4">Latest ATC Instruction</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D2B44] text-xs">
                {loading ? (
                  Array.from({ length: 6 }).map((_, idx) => (
                    <tr key={idx}>
                      <td colSpan={9} className="py-3.5 px-4">
                        <div className="h-4 rounded anx-skeleton" />
                      </td>
                    </tr>
                  ))
                ) : paginatedSchedule.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 px-4 text-center text-[#91A0B5]">
                      No flights match the current filter for {airportCode}.
                    </td>
                  </tr>
                ) : (
                  paginatedSchedule.map((f) => {
                    const latestIns =
                      latestInstructionByFlight.get(f.id) ||
                      latestInstructionByFlight.get(f.flight_number) ||
                      null;

                    return (
                      <tr key={f.id} className="hover:bg-[#162338]/55 transition-colors">
                        <td className="py-3 px-4 font-mono font-medium text-[#F4F7FC] whitespace-nowrap">
                          {f.flight_number}
                          <span className="block text-[11px] font-sans font-normal text-[#91A0B5]">
                            {f.airline} · {f.aircraft_type}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-[#CBD6E6] whitespace-nowrap">{f.direction}</td>
                        <td className="py-3 px-4 font-mono text-[#E4ECF7] whitespace-nowrap">
                          {f.origin_code} → {f.destination_code}
                        </td>
                        <td className="py-3 px-4 font-mono text-[#00D9FF] whitespace-nowrap">
                          {f.gate_code || '—'}
                        </td>
                        <td className="py-3 px-4 font-mono text-right tabular-nums whitespace-nowrap">
                          <span className="text-[#91A0B5]">{f.scheduled_time}</span>
                          <span className="block text-[#F4F7FC]">{f.estimated_time}</span>
                        </td>
                        <td className="py-3 px-4 font-mono text-[#CBD6E6] text-right tabular-nums whitespace-nowrap">
                          {f.passenger_count}
                        </td>
                        <td className={`py-3 px-4 font-mono text-right whitespace-nowrap ${flightStatusClass(f.status)}`}>
                          {f.status.replace('_', ' ')}
                          {f.delay_minutes > 0 ? ` (+${f.delay_minutes}m)` : ''}
                        </td>
                        <td className="py-3 px-4 max-w-[260px]">
                          {latestIns ? (
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-1.5 text-[10px] font-mono">
                                <span
                                  className={`font-semibold ${
                                    latestIns.status === 'COMPLETED'
                                      ? 'text-[#22C98A]'
                                      : latestIns.status === 'ACKNOWLEDGED'
                                      ? 'text-[#00D9FF]'
                                      : 'text-[#FFB547]'
                                  }`}
                                >
                                  {latestIns.instruction_type.replace('_', ' ')}
                                </span>
                                <span className="text-[#6B7E99]">· {latestIns.status}</span>
                                {latestIns.status !== 'COMPLETED' && (
                                  <button
                                    type="button"
                                    onClick={() => handleAckInstruction(latestIns)}
                                    className="px-1.5 py-0.5 rounded bg-[#0D1422] hover:bg-[#1B2C47] border border-[#243652] text-[9px] text-[#00D9FF] inline-flex items-center gap-0.5 cursor-pointer"
                                  >
                                    <Check className="w-2.5 h-2.5" />
                                    <span>{latestIns.status === 'DISPATCHED' ? 'Ack' : 'Done'}</span>
                                  </button>
                                )}
                              </div>
                              <div className="text-[11px] text-[#CBD6E6] truncate" title={latestIns.message}>
                                {latestIns.message}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[11px] text-[#6B7E99] font-mono">No active clearance</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              setInstructTarget({
                                mode: 'SINGLE',
                                airportCode,
                                flightId: f.id,
                                flightNumber: f.flight_number,
                                routeLabel: `${f.airline} · ${f.origin_code} → ${f.destination_code} (${f.aircraft_type})`,
                                suggestedWeather:
                                  f.status === 'DELAYED'
                                    ? `Delayed +${f.delay_minutes}m at ${airportCode}`
                                    : undefined,
                              })
                            }
                            className="h-7 px-2.5 rounded-md bg-[#00D9FF]/15 hover:bg-[#00D9FF]/25 border border-[#00D9FF]/45 text-[11px] font-semibold text-[#00D9FF] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Radio className="w-3 h-3" />
                            <span>Instruct</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {activeListLength > pageSize && (
            <div className="px-4 py-3 border-t border-[#1D2B44] bg-[#0A101D] flex items-center justify-between text-xs text-[#91A0B5]">
              <span className="font-mono tabular-nums">
                Page {currentPage} of {totalPages}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={currentPage === 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-8 w-8 rounded-md border border-[#1D2B44] flex items-center justify-center hover:bg-[#162338] disabled:opacity-40 cursor-pointer"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={currentPage === totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="h-8 w-8 rounded-md border border-[#1D2B44] flex items-center justify-center hover:bg-[#162338] disabled:opacity-40 cursor-pointer"
                  aria-label="Next page"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <FlightInstructionModal
        target={instructTarget}
        onClose={() => setInstructTarget(null)}
        onDispatched={(created) => {
          setInstructions((prev) => [...created, ...prev]);
        }}
      />
    </div>
  );
}
