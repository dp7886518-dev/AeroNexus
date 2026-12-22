import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, CloudRain, MapPin, Play, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import { api, ApiError, type DigitalTwinPayload } from '../lib/api.ts';
import type { AirportRecord, UserProfile } from '../types.ts';
import { PageHeader } from './common/StatusText.tsx';
import { ErrorBoundary } from './common/ErrorBoundary.tsx';
import { useToast } from './common/ToastProvider.tsx';

const AirportDigitalTwin3D = lazy(() => import('./3d/AirportDigitalTwin3D.tsx'));

const QUICK_TWIN_HUBS = ['HYD', 'BOM', 'DEL', 'BLR', 'VTZ', 'DXB', 'LHR', 'SIN', 'JFK'] as const;

interface DigitalTwinPageProps {
  airportCode: string;
  airports?: AirportRecord[];
  onSelectAirport?: (code: string) => void;
  user: UserProfile;
  initialTab?: 'overview' | 'gates' | 'baggage' | 'crew';
  onDataChanged: () => void;
}

export function DigitalTwinPage({
  airportCode,
  airports = [],
  onSelectAirport,
  user,
  initialTab = 'overview',
  onDataChanged,
}: DigitalTwinPageProps) {
  const { notify } = useToast();
  const [tab, setTab] = useState<'overview' | 'gates' | 'baggage' | 'crew'>(initialTab);
  const [twin, setTwin] = useState<DigitalTwinPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; message: string } | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [hubQuery, setHubQuery] = useState('');
  const [hubRegion, setHubRegion] = useState<'ALL' | 'INDIA' | 'INTERNATIONAL'>('ALL');
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    if (pickerOpen) {
      setHubQuery('');
      window.setTimeout(() => searchInputRef.current?.focus(), 20);
    }
  }, [pickerOpen]);

  const activeHubMeta = useMemo(
    () => airports.find((a) => a.iataCode === airportCode) || null,
    [airports, airportCode]
  );

  const quickHubList = useMemo(() => {
    const list: string[] = [...QUICK_TWIN_HUBS];
    if (airportCode && !list.includes(airportCode)) {
      list.unshift(airportCode);
    }
    return list;
  }, [airportCode]);

  const filteredAirports = useMemo(() => {
    const q = hubQuery.trim().toLowerCase();
    return airports
      .filter((a) => {
        if (hubRegion === 'INDIA' && a.country !== 'India') return false;
        if (hubRegion === 'INTERNATIONAL' && a.country === 'India') return false;
        if (!q) return true;
        return (
          a.iataCode.toLowerCase().includes(q) ||
          a.icaoCode.toLowerCase().includes(q) ||
          a.city.toLowerCase().includes(q) ||
          a.country.toLowerCase().includes(q) ||
          a.name.toLowerCase().includes(q)
        );
      })
      .slice(0, 80);
  }, [airports, hubRegion, hubQuery]);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const canMutate = user.role === 'admin' || user.role === 'duty_manager';

  const loadTwin = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getDigitalTwin(airportCode);
      setTwin(res);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : 'Unable to load digital twin.',
      });
    } finally {
      setLoading(false);
    }
  }, [airportCode]);

  useEffect(() => {
    void loadTwin();
  }, [loadTwin]);

  async function handleAction(label: string, fn: () => Promise<string>) {
    setBusyAction(label);
    setFeedback(null);
    try {
      const msg = await fn();
      setFeedback({ type: 'ok', message: msg });
      notify(msg, 'success');
      await loadTwin();
      onDataChanged();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Action failed.';
      setFeedback({ type: 'error', message: msg });
      notify(msg, 'error');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={`${airportCode} Spatial Operations · SIMULATED 3D + Live Feeds`}
        title={`Airport Digital Twin — ${airportCode}`}
        description="Interactive 3D representation of terminals, runways, stands, parked aircraft, baggage facilities, and service vehicles driven directly by SQLite operational records."
        actions={
          <>
            <button
              type="button"
              onClick={() =>
                void handleAction('scan', async () => {
                  const res = await api.scanDisruptions(airportCode);
                  return `Scan finished: ${res.findings.length} checks flagged, ${res.createdDisruptions} new alert(s) recorded.`;
                })
              }
              disabled={busyAction !== null}
              className="h-9 px-3.5 rounded-lg bg-[#111C2D] hover:bg-[#18273E] border border-[#2B3F63] text-xs font-medium text-[#F4F7FC] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-[#FFB547]" />
              <span>{busyAction === 'scan' ? 'Scanning...' : 'Scan Disruptions'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                void handleAction('feeds', async () => {
                  const res = await api.refreshFeeds(airportCode);
                  const skySrc = String((res.openSky as { dataSource?: string }).dataSource || 'UNAVAILABLE');
                  const wxSrc = String((res.weather as { dataSource?: string }).dataSource || 'UNAVAILABLE');
                  return `Feeds checked — OpenSky: ${skySrc} · Weather: ${wxSrc}.`;
                })
              }
              disabled={busyAction !== null}
              className="h-9 px-3.5 rounded-lg bg-gradient-to-r from-[#2785FF] to-[#00D9FF] hover:brightness-110 text-xs font-semibold text-[#050C17] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'feeds' ? 'animate-spin' : ''}`} />
              <span>Refresh Live Feeds</span>
            </button>
          </>
        }
      />

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs ${
            feedback.type === 'ok'
              ? 'bg-[#22C98A]/10 border-[#22C98A]/40 text-[#96F0CA]'
              : 'bg-[#FF5268]/10 border-[#FF5268]/40 text-[#FF98A5]'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* Direct Digital Twin Airport Switcher (works across all 128 global & India hubs) */}
      {onSelectAirport && (
        <div className="anx-panel rounded-xl p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="text-[11px] font-mono text-[#91A0B5] mr-1 inline-flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-[#00D9FF]" />
              Hub:
            </span>
            {quickHubList.map((code) => {
              const selected = code === airportCode;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => onSelectAirport(code)}
                  className={`px-2.5 py-1 rounded-md text-xs font-mono font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    selected
                      ? 'bg-[#2785FF] text-[#050C17] font-semibold'
                      : 'bg-[#070B14] border border-[#1D2B44] text-[#CBD6E6] hover:text-[#F4F7FC] hover:border-[#2B3F63]'
                  }`}
                >
                  {code}
                </button>
              );
            })}

            {airports.length > 0 && (
              <div className="relative" ref={pickerRef}>
                <button
                  type="button"
                  onClick={() => setPickerOpen((v) => !v)}
                  className="px-2.5 py-1 rounded-md bg-[#00D9FF]/12 hover:bg-[#00D9FF]/20 border border-[#00D9FF]/45 text-xs font-mono text-[#00D9FF] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <span>All {airports.length} Hubs</span>
                  <ChevronDown className="w-3 h-3" />
                </button>

                {pickerOpen && (
                  <div className="absolute left-0 mt-2 w-[340px] max-w-[calc(100vw-2rem)] rounded-xl anx-overlay-surface overflow-hidden z-40">
                    <div className="p-3 border-b border-[#1D2B44] space-y-2">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-[#91A0B5] absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          ref={searchInputRef}
                          type="text"
                          value={hubQuery}
                          onChange={(e) => setHubQuery(e.target.value)}
                          placeholder="Search IATA, ICAO, city, country..."
                          className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#070B14] border border-[#1D2B44] text-xs text-[#F4F7FC] placeholder:text-[#6B7E99] focus:outline-none focus:border-[#00D9FF]"
                        />
                      </div>
                      <div className="flex items-center gap-1 p-0.5 rounded-md bg-[#070B14] border border-[#1D2B44]">
                        {(
                          [
                            ['ALL', 'All'],
                            ['INDIA', 'India'],
                            ['INTERNATIONAL', 'International'],
                          ] as const
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setHubRegion(id)}
                            className={`flex-1 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                              hubRegion === id
                                ? 'bg-[#1D2E49] text-[#00D9FF]'
                                : 'text-[#91A0B5] hover:text-[#F4F7FC]'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <ul className="max-h-72 overflow-y-auto divide-y divide-[#1D2B44]/60">
                      {filteredAirports.length === 0 ? (
                        <li className="px-4 py-6 text-center text-xs text-[#91A0B5]">
                          No airports match &ldquo;{hubQuery}&rdquo;.
                        </li>
                      ) : (
                        filteredAirports.map((ap) => {
                          const selected = ap.iataCode === airportCode;
                          return (
                            <li key={ap.iataCode}>
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectAirport(ap.iataCode);
                                  setPickerOpen(false);
                                }}
                                className={`w-full px-3.5 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                  selected ? 'bg-[#00D9FF]/12' : 'hover:bg-[#111C2D]'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className={`font-mono text-xs font-semibold ${selected ? 'text-[#00D9FF]' : 'text-[#F4F7FC]'}`}>
                                      {ap.iataCode}
                                    </span>
                                    <span className="text-[11px] text-[#91A0B5] truncate">{ap.city}</span>
                                  </div>
                                  <div className="text-[10px] text-[#6B7E99] truncate">{ap.name}</div>
                                </div>
                                <span className="text-[10px] font-mono text-[#7AAEFF] shrink-0">
                                  {ap.runwaysCount} RWY · {ap.terminalsCount}T
                                </span>
                              </button>
                            </li>
                          );
                        })
                      )}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>

          {activeHubMeta && (
            <div className="text-xs font-mono text-[#CBD6E6] truncate">
              <span className="text-[#F4F7FC] font-semibold">{activeHubMeta.name}</span>
              <span className="text-[#4E6485]"> · </span>
              <span className="text-[#91A0B5]">
                {activeHubMeta.city}, {activeHubMeta.country}
              </span>
              <span className="text-[#4E6485]"> · </span>
              <span className="text-[#22C98A]">
                {activeHubMeta.runwaysCount} RWY · {activeHubMeta.terminalsCount} TERM
              </span>
            </div>
          )}
        </div>
      )}

      {/* Interactive 3D Airport Digital Twin Viewport */}
      <ErrorBoundary fallbackTitle="3D Digital Twin Unavailable">
        <Suspense
          fallback={
            <div className="h-[520px] rounded-2xl anx-skeleton border border-[#1D2B44] flex items-center justify-center text-xs font-mono text-[#91A0B5]">
              Initializing {airportCode} 3D airport scene...
            </div>
          }
        >
          <AirportDigitalTwin3D airportCode={airportCode} twin={twin} />
        </Suspense>
      </ErrorBoundary>

      {/* Scenario simulator strip (clearly labelled SIMULATED) */}
      {canMutate && (
        <div className="anx-panel rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-[#CBD6E6]">
            <CloudRain className="w-4 h-4 text-[#00D9FF] shrink-0" />
            <span>
              <strong className="text-[#F4F7FC]">Scenario Simulator</strong> · Updates SQLite test records and refreshes the 3D scene (SIMULATED)
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['WEATHER_IFR', 'IFR Weather'],
                ['DELAY_WAVE', 'Delay Wave'],
                ['GATE_OUTAGE', 'Gate Outage'],
                ['RESOLVE_ACTIVE', 'Resolve Active'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                disabled={busyAction !== null}
                onClick={() =>
                  void handleAction(key, async () => {
                    const res = await api.simulateScenario(airportCode, key);
                    return res.summary;
                  })
                }
                className="h-8 px-3 rounded-lg bg-[#0D1422] hover:bg-[#18273E] border border-[#2B3F63] text-[11px] font-medium text-[#E4ECF7] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
              >
                <Play className="w-3 h-3 text-[#00D9FF]" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0D1422] border border-[#1D2B44] w-fit overflow-x-auto max-w-full">
        {(
          [
            ['overview', 'Aircraft & Feeds'],
            ['gates', `Gates (${twin?.gates.length ?? 0})`],
            ['baggage', `Baggage (${twin?.baggage.length ?? 0})`],
            ['crew', `Crew (${twin?.crew.length ?? 0})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
              tab === id
                ? 'bg-[#2785FF] text-[#050C17] font-semibold'
                : 'text-[#91A0B5] hover:text-[#F4F7FC]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading && !twin ? (
        <div className="h-64 rounded-xl anx-skeleton border border-[#1D2B44]" />
      ) : twin ? (
        <>
          {tab === 'overview' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="lg:col-span-2 anx-panel rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#1D2B44] flex items-center justify-between">
                  <h2 className="text-base font-display font-semibold text-[#F4F7FC]">Aircraft Fleet Snapshot</h2>
                  <span className="text-xs font-mono text-[#91A0B5]">SIMULATED</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#1D2B44] bg-[#0A101D] text-[11px] font-medium text-[#91A0B5]">
                        <th className="py-2.5 px-4">Registration</th>
                        <th className="py-2.5 px-4">Model</th>
                        <th className="py-2.5 px-4">Flight</th>
                        <th className="py-2.5 px-4 text-right">Seats</th>
                        <th className="py-2.5 px-4 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1D2B44]">
                      {twin.aircraft.map((a) => (
                        <tr key={String(a.id)} className="hover:bg-[#162338]/55 transition-colors">
                          <td className="py-2.5 px-4 font-mono text-[#F4F7FC] font-medium">{String(a.registration)}</td>
                          <td className="py-2.5 px-4 text-[#CBD6E6]">{String(a.model)}</td>
                          <td className="py-2.5 px-4 font-mono text-[#00D9FF]">{String(a.flight_number || '—')}</td>
                          <td className="py-2.5 px-4 font-mono text-right tabular-nums text-[#F4F7FC]">{String(a.seat_capacity)}</td>
                          <td className="py-2.5 px-4 font-mono text-right text-[#CBD6E6]">{String(a.status)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-4">
                <div className="anx-panel rounded-xl p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-display font-semibold text-[#F4F7FC]">Live ADS-B Radar</h3>
                    <span className="text-[11px] font-mono text-[#00D9FF]">
                      {twin.feeds.openSky?.dataSource || 'NOT_FETCHED'}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-[#91A0B5] leading-relaxed">
                    {twin.feeds.openSky?.statusNote || 'Click "Refresh Live Feeds" to query live aircraft transponders around this airport.'}
                  </p>
                  {twin.feeds.openSky?.dataSource === 'LIVE' && (
                    <p className="mt-2 text-xs font-mono text-[#22C98A] tabular-nums">
                      {String(twin.feeds.openSky.payload.airborneCount ?? twin.feeds.openSky.payload.aircraftCount ?? 0)} airborne tracks in sector
                    </p>
                  )}
                </div>

                <div className="anx-panel rounded-xl p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-display font-semibold text-[#F4F7FC]">Aviation METAR &amp; Weather</h3>
                    <span className="text-[11px] font-mono text-[#00D9FF]">
                      {twin.feeds.weather?.dataSource || 'NOT_FETCHED'}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-[#91A0B5] leading-relaxed">
                    {twin.feeds.weather?.statusNote || 'Click "Refresh Live Feeds" to pull official METAR and surface weather.'}
                  </p>
                  {twin.feeds.weather?.dataSource === 'LIVE' && (
                    <div className="mt-2 space-y-1 text-xs font-mono text-[#22C98A] tabular-nums">
                      <p>
                        {String(twin.feeds.weather.payload.flightCategory || twin.feeds.weather.payload.condition || 'LIVE')} ·{' '}
                        {String(twin.feeds.weather.payload.tempC ?? '—')}°C · Wind{' '}
                        {String(twin.feeds.weather.payload.windSpeedKts ?? '—')} kt
                      </p>
                      {Boolean(twin.feeds.weather.payload.rawMetar) && (
                        <p className="text-[11px] text-[#CBD6E6] break-all">
                          {String(twin.feeds.weather.payload.rawMetar)}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'gates' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {twin.gates.map((g) => {
                const status = String(g.status);
                const statusColor =
                  status === 'AVAILABLE'
                    ? 'text-[#22C98A]'
                    : status === 'OCCUPIED'
                    ? 'text-[#4D9DFF]'
                    : status === 'RESERVED'
                    ? 'text-[#A288FF]'
                    : 'text-[#FFB547]';

                return (
                  <div key={String(g.id)} className="anx-panel-interactive rounded-xl p-4 flex flex-col gap-3">
                    <div className="flex items-baseline justify-between">
                      <span className="font-mono text-base font-semibold text-[#F4F7FC]">{String(g.gate_code)}</span>
                      <span className="text-[11px] font-mono text-[#91A0B5]">
                        {String(g.terminal)} · {String(g.stand_type)}
                      </span>
                    </div>
                    <div className="text-xs text-[#91A0B5]">{String(g.aircraft_compatibility)}</div>
                    <div className="mt-auto flex items-center justify-between gap-2 pt-2 border-t border-[#1D2B44]">
                      <span className={`font-mono text-[11px] font-medium ${statusColor}`}>{status}</span>
                      {canMutate && (
                        <select
                          value={status}
                          aria-label={`Change status for gate ${String(g.gate_code)}`}
                          onChange={(e) =>
                            void handleAction(`gate-${String(g.id)}`, async () => {
                              await api.updateGate(airportCode, String(g.id), e.target.value);
                              return `Updated gate ${String(g.gate_code)} to ${e.target.value}.`;
                            })
                          }
                          className="h-7 px-2 rounded-md bg-[#0A101D] border border-[#2B3F63] text-[11px] text-[#F4F7FC] focus:outline-none focus:border-[#00D9FF]"
                        >
                          <option value="AVAILABLE">AVAILABLE</option>
                          <option value="OCCUPIED">OCCUPIED</option>
                          <option value="RESERVED">RESERVED</option>
                          <option value="MAINTENANCE">MAINTENANCE</option>
                        </select>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'baggage' && (
            <div className="anx-panel rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#1D2B44] bg-[#0A101D] text-[11px] font-medium text-[#91A0B5]">
                      <th className="py-3 px-4">Tag Number</th>
                      <th className="py-3 px-4">Passenger / PNR</th>
                      <th className="py-3 px-4">Flight</th>
                      <th className="py-3 px-4 text-right">Weight</th>
                      <th className="py-3 px-4">Note</th>
                      <th className="py-3 px-4 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1D2B44]">
                    {twin.baggage.map((b) => {
                      const status = String(b.status);
                      return (
                        <tr key={String(b.id)} className="hover:bg-[#162338]/55">
                          <td className="py-3 px-4 font-mono text-[#F4F7FC] font-medium whitespace-nowrap">{String(b.tag_number)}</td>
                          <td className="py-3 px-4 text-[#CBD6E6] whitespace-nowrap">
                            {String(b.passenger_name || '—')}
                            <span className="block text-[11px] font-mono text-[#91A0B5]">{String(b.pnr || '')}</span>
                          </td>
                          <td className="py-3 px-4 font-mono text-[#00D9FF] whitespace-nowrap">
                            {String(b.flight_number || '—')}
                            {b.transfer_flight_number ? ` → ${String(b.transfer_flight_number)}` : ''}
                          </td>
                          <td className="py-3 px-4 font-mono text-right tabular-nums text-[#F4F7FC] whitespace-nowrap">
                            {String(b.weight_kg)} kg
                          </td>
                          <td className="py-3 px-4 text-[#91A0B5] max-w-xs">{String(b.handling_note || '—')}</td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {canMutate ? (
                              <select
                                value={status}
                                onChange={(e) =>
                                  void handleAction(`bag-${String(b.id)}`, async () => {
                                    await api.updateBaggage(airportCode, String(b.id), { status: e.target.value });
                                    return `Baggage ${String(b.tag_number)} updated to ${e.target.value}.`;
                                  })
                                }
                                className="h-7 px-2 rounded-md bg-[#0A101D] border border-[#2B3F63] text-[11px] font-mono text-[#F4F7FC]"
                              >
                                <option value="CHECKED_IN">CHECKED_IN</option>
                                <option value="SORTING">SORTING</option>
                                <option value="LOADED">LOADED</option>
                                <option value="TRANSFER_RISK">TRANSFER_RISK</option>
                                <option value="OFFLOADED">OFFLOADED</option>
                                <option value="REROUTED">REROUTED</option>
                              </select>
                            ) : (
                              <span className="font-mono text-[#F4F7FC]">{status}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'crew' && (
            <div className="anx-panel rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#1D2B44] bg-[#0A101D] text-[11px] font-medium text-[#91A0B5]">
                      <th className="py-3 px-4">Crew ID</th>
                      <th className="py-3 px-4">Name</th>
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4 text-right">Duty Hours</th>
                      <th className="py-3 px-4 text-right">Availability</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1D2B44]">
                    {twin.crew.map((c) => {
                      const used = Number(c.duty_hours_used);
                      const limit = Number(c.duty_hours_limit);
                      const nearLimit = used >= limit * 0.9;
                      return (
                        <tr key={String(c.id)} className="hover:bg-[#162338]/55">
                          <td className="py-3 px-4 font-mono text-[#F4F7FC]">{String(c.employee_code)}</td>
                          <td className="py-3 px-4 text-[#CBD6E6]">{String(c.full_name)}</td>
                          <td className="py-3 px-4 text-[#91A0B5]">{String(c.role).replace('_', ' ')}</td>
                          <td className={`py-3 px-4 font-mono text-right tabular-nums ${nearLimit ? 'text-[#FFB547]' : 'text-[#F4F7FC]'}`}>
                            {used.toFixed(1)} / {limit.toFixed(1)} h
                          </td>
                          <td className="py-3 px-4 text-right">
                            {canMutate ? (
                              <select
                                value={String(c.availability)}
                                onChange={(e) =>
                                  void handleAction(`crew-${String(c.id)}`, async () => {
                                    await api.updateCrew(airportCode, String(c.id), { availability: e.target.value });
                                    return `Crew ${String(c.employee_code)} set to ${e.target.value}.`;
                                  })
                                }
                                className="h-7 px-2 rounded-md bg-[#0A101D] border border-[#2B3F63] text-[11px] font-mono text-[#F4F7FC]"
                              >
                                <option value="AVAILABLE">AVAILABLE</option>
                                <option value="ON_DUTY">ON_DUTY</option>
                                <option value="REST_REQUIRED">REST_REQUIRED</option>
                                <option value="UNAVAILABLE">UNAVAILABLE</option>
                              </select>
                            ) : (
                              <span className="font-mono text-[#F4F7FC]">{String(c.availability)}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
