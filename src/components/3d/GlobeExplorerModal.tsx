import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  CloudLightning,
  Crosshair,
  Globe2,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Navigation,
  Pause,
  Plane,
  Play,
  Radar,
  Radio,
  RotateCcw,
  Route,
  Satellite,
  Search,
  Tag,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { api } from '../../lib/api.ts';
import type { AirportRecord, FlightInstructionRecord } from '../../types.ts';
import type { GlobeCameraCommand } from './OrbitalHeroScene.tsx';
import { SatelliteArchitectureOverlay } from './SatelliteArchitectureOverlay.tsx';
import {
  estimateFlightDuration,
  formatLatLng,
  GLOBAL_CORRIDORS,
  GLOBAL_WEATHER_CELLS,
  haversineDistanceKm,
  type FlightCorridorDef,
  type FlightTelemetrySnapshot,
  type SatelliteTelemetry,
} from './flightCorridors.ts';
import { ErrorBoundary } from '../common/ErrorBoundary.tsx';
import {
  FlightInstructionModal,
  type FlightInstructionTarget,
} from '../common/FlightInstructionModal.tsx';

const OrbitalHeroScene = lazy(() => import('./OrbitalHeroScene.tsx'));

interface GlobeExplorerModalProps {
  open: boolean;
  onClose: () => void;
  airports: AirportRecord[];
  activeAirportCode: string;
  onSelectAirport: (code: string) => void;
  onOpenGoogleMap: (code: string) => void;
}

type GlobeViewMode =
  | 'SATELLITE'
  | 'HYBRID'
  | 'TERRAIN'
  | 'AIRPLANE_WAY'
  | 'WEATHER'
  | 'NIGHT'
  | 'MAP'
  | 'WIREFRAME';

const GLOBE_VIEW_MODES: ReadonlyArray<{
  id: GlobeViewMode;
  label: string;
  title: string;
}> = [
  { id: 'SATELLITE', label: 'Satellite', title: 'High-resolution Satellite Earth view' },
  { id: 'HYBRID', label: 'Hybrid', title: 'Satellite imagery with aeronautical grid & flight lanes' },
  { id: 'TERRAIN', label: 'Terrain', title: 'Physical elevation relief & topography' },
  { id: 'AIRPLANE_WAY', label: 'Airplane Way', title: 'Aviation airways, FIR sectors & live jet routes' },
  { id: 'WEATHER', label: 'Weather Map', title: 'Live aviation Doppler radar, SIGMET storm cells & wind streams' },
  { id: 'NIGHT', label: 'Night', title: 'Black Marble nocturnal city-lights globe' },
  { id: 'MAP', label: 'Map', title: 'Clean cartographic vector map' },
  { id: 'WIREFRAME', label: 'Mesh', title: '3D wireframe geodesic sphere' },
];

export function GlobeExplorerModal({
  open,
  onClose,
  airports,
  activeAirportCode,
  onSelectAirport,
  onOpenGoogleMap,
}: GlobeExplorerModalProps) {
  const [regionFilter, setRegionFilter] = useState<'ALL' | 'INDIA' | 'INTERNATIONAL'>('ALL');
  const [panelTab, setPanelTab] = useState<'AIRPORTS' | 'CORRIDORS'>('AIRPORTS');
  const [search, setSearch] = useState('');
  const [focusedCode, setFocusedCode] = useState<string>(activeAirportCode);
  const [selectedCorridorId, setSelectedCorridorId] = useState<string | null>(null);
  const [showCorridors, setShowCorridors] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [showSatellites, setShowSatellites] = useState(true);
  const [showArchOverlay, setShowArchOverlay] = useState(false);
  const [globeMode, setGlobeMode] = useState<GlobeViewMode>('SATELLITE');
  const [isolatedAirportCode, setIsolatedAirportCode] = useState<string | null>(null);
  const [flightPlaying, setFlightPlaying] = useState(true);
  const [scrubRequest, setScrubRequest] = useState<{ id: number; progress: number } | null>(null);
  const [telemetry, setTelemetry] = useState<FlightTelemetrySnapshot | null>(null);
  const [satellites, setSatellites] = useState<SatelliteTelemetry[]>([]);
  const [instructions, setInstructions] = useState<FlightInstructionRecord[]>([]);
  const [instructTarget, setInstructTarget] = useState<FlightInstructionTarget | null>(null);
  const [cameraCommand, setCameraCommand] = useState<GlobeCameraCommand | null>(null);
  const cmdSeqRef = useRef(0);
  const scrubSeqRef = useRef(0);

  useEffect(() => {
    if (open) {
      setFocusedCode(activeAirportCode);
      setSelectedCorridorId(null);
      setIsolatedAirportCode(null);
      setTelemetry(null);
      setFlightPlaying(true);
      setScrubRequest(null);
      setSearch('');
      api
        .listGlobalFlightInstructions()
        .then((res) => setInstructions(res.instructions))
        .catch(() => {});
    } else {
      setTelemetry(null);
    }
  }, [open, activeAirportCode]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === '+' || e.key === '=') {
        cmdSeqRef.current += 1;
        setCameraCommand({ id: cmdSeqRef.current, type: 'ZOOM_IN' });
      } else if (e.key === '-') {
        cmdSeqRef.current += 1;
        setCameraCommand({ id: cmdSeqRef.current, type: 'ZOOM_OUT' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const sendCamera = useCallback((cmd: Omit<GlobeCameraCommand, 'id'>) => {
    cmdSeqRef.current += 1;
    setCameraCommand({ id: cmdSeqRef.current, ...cmd });
  }, []);

  const airportByCode = useMemo(() => {
    const map = new Map<string, AirportRecord>();
    airports.forEach((a) => map.set(a.iataCode, a));
    return map;
  }, [airports]);

  const focusedAirport = useMemo(
    () => airportByCode.get(focusedCode) || airports[0] || null,
    [airportByCode, focusedCode, airports]
  );

  const selectedCorridor: FlightCorridorDef | null = useMemo(
    () => GLOBAL_CORRIDORS.find((c) => c.id === selectedCorridorId) || null,
    [selectedCorridorId]
  );

  const selectedCorridorMetrics = useMemo(() => {
    if (!selectedCorridor) return null;
    const fromAp = airportByCode.get(selectedCorridor.from);
    const toAp = airportByCode.get(selectedCorridor.to);
    if (!fromAp || !toAp) return null;
    const km = haversineDistanceKm(fromAp.latitude, fromAp.longitude, toAp.latitude, toAp.longitude);
    const nm = Math.round(km * 0.539957);
    return { fromAp, toAp, km, nm, duration: estimateFlightDuration(km) };
  }, [selectedCorridor, airportByCode]);

  const connectedCorridors = useMemo(() => {
    if (!focusedAirport) return [];
    return GLOBAL_CORRIDORS.filter(
      (c) => c.from === focusedAirport.iataCode || c.to === focusedAirport.iataCode
    );
  }, [focusedAirport]);

  const indiaCount = useMemo(() => airports.filter((a) => a.country === 'India').length, [airports]);
  const intlCount = useMemo(() => airports.filter((a) => a.country !== 'India').length, [airports]);

  const airportResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = airports.filter((a) => {
      if (regionFilter === 'INDIA' && a.country !== 'India') return false;
      if (regionFilter === 'INTERNATIONAL' && a.country === 'India') return false;
      if (!q) return a.country !== 'India' || a.iataCode === 'HYD' || a.iataCode === 'BOM' || a.iataCode === 'DEL' || a.iataCode === 'BLR' || a.iataCode === 'VTZ';
      return (
        a.iataCode.toLowerCase().includes(q) ||
        a.icaoCode.toLowerCase().includes(q) ||
        a.city.toLowerCase().includes(q) ||
        a.country.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q)
      );
    });
    return q ? list.slice(0, 10) : list.slice(0, 12);
  }, [airports, regionFilter, search]);

  const corridorResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    return GLOBAL_CORRIDORS.filter((c) => {
      if (regionFilter === 'INDIA' && c.tier !== 'DOMESTIC') return false;
      if (regionFilter === 'INTERNATIONAL' && c.tier === 'DOMESTIC') return false;
      if (!q) return true;
      const fromAp = airportByCode.get(c.from);
      const toAp = airportByCode.get(c.to);
      return (
        c.id.toLowerCase().includes(q) ||
        c.label.toLowerCase().includes(q) ||
        c.tier.toLowerCase().includes(q) ||
        fromAp?.city.toLowerCase().includes(q) ||
        toAp?.city.toLowerCase().includes(q) ||
        fromAp?.country.toLowerCase().includes(q) ||
        toAp?.country.toLowerCase().includes(q)
      );
    });
  }, [regionFilter, search, airportByCode]);

  const handleShowAll = useCallback(() => {
    setSelectedCorridorId(null);
    setIsolatedAirportCode(null);
    setTelemetry(null);
    setFlightPlaying(true);
    setScrubRequest(null);
    setShowCorridors(true);
    sendCamera({ type: 'RESET_WORLD' });
  }, [sendCamera]);

  const handleShowAllCorridors = handleShowAll;

  const handleAirportTap = useCallback(
    (code: string) => {
      setSelectedCorridorId(null);
      setIsolatedAirportCode(code);
      setTelemetry(null);
      setFlightPlaying(true);
      setScrubRequest(null);
      setFocusedCode(code);
      const ap = airportByCode.get(code);
      if (ap) {
        sendCamera({ type: 'FOCUS_AIRPORT', lat: ap.latitude, lng: ap.longitude, distance: 3.22 });
      }
    },
    [airportByCode, sendCamera]
  );

  const selectGlobeMode = useCallback((mode: GlobeViewMode) => {
    setGlobeMode(mode);
    if (mode === 'AIRPLANE_WAY' || mode === 'HYBRID' || mode === 'WEATHER') {
      setShowCorridors(true);
    }
    if (mode === 'WEATHER') {
      setShowLabels(true);
    }
  }, []);

  const latestInstructionByCorridor = useMemo(() => {
    const map = new Map<string, FlightInstructionRecord>();
    for (const ins of instructions) {
      if (ins.corridor_id && !map.has(ins.corridor_id)) {
        map.set(ins.corridor_id, ins);
      }
    }
    return map;
  }, [instructions]);

  const openCorridorInstruct = useCallback(
    (c: FlightCorridorDef, wxSummary?: string, wxSuggested?: string) => {
      setInstructTarget({
        mode: 'SINGLE',
        airportCode: c.from,
        corridorId: c.id,
        flightNumber: c.id,
        routeLabel: `${c.label} (${c.from} → ${c.to})`,
        suggestedWeather: wxSummary,
        suggestedMessage: wxSuggested,
      });
    },
    []
  );

  const openBroadcastAllCorridors = useCallback(() => {
    setInstructTarget({
      mode: 'BROADCAST',
      airportCode: activeAirportCode || 'HYD',
      flightNumber: 'ALL-CORRIDORS',
      routeLabel: `All ${GLOBAL_CORRIDORS.length} global flight corridors`,
      suggestedWeather:
        globeMode === 'WEATHER'
          ? `${GLOBAL_WEATHER_CELLS.length} Active Global SIGMET / Jet Stream Zones`
          : undefined,
      suggestedMessage:
        globeMode === 'WEATHER'
          ? 'Global SIGMET Advisory: Exercise weather radar avoidance around convective cores; maintain turbulence penetration speed.'
          : undefined,
      broadcastTargets: GLOBAL_CORRIDORS.map((c) => ({
        corridorId: c.id,
        flightNumber: c.id,
        airportCode: c.from,
      })),
    });
  }, [activeAirportCode, globeMode]);

  const handleAckInstruction = useCallback(async (ins: FlightInstructionRecord) => {
    const nextStatus = ins.status === 'DISPATCHED' ? 'ACKNOWLEDGED' : 'COMPLETED';
    try {
      const res = await api.updateFlightInstructionStatus(ins.id, nextStatus);
      setInstructions((prev) =>
        prev.map((item) => (item.id === ins.id ? res.instruction : item))
      );
    } catch {
      // ignore transient error
    }
  }, []);

  const handleCorridorTap = useCallback(
    (corridorId: string) => {
      const corridor = GLOBAL_CORRIDORS.find((c) => c.id === corridorId);
      if (!corridor) return;
      setIsolatedAirportCode(null);
      setSelectedCorridorId(corridor.id);
      setShowCorridors(true);
      setFlightPlaying(true);
      setScrubRequest(null);
      setTelemetry(null);
      const fromAp = airportByCode.get(corridor.from);
      const toAp = airportByCode.get(corridor.to);
      if (fromAp && toAp) {
        sendCamera({
          type: 'FOCUS_CORRIDOR',
          lat: fromAp.latitude,
          lng: fromAp.longitude,
          lat2: toAp.latitude,
          lng2: toAp.longitude,
        });
      }
    },
    [airportByCode, sendCamera]
  );

  const handleScrub = useCallback((progress: number) => {
    scrubSeqRef.current += 1;
    setScrubRequest({ id: scrubSeqRef.current, progress });
  }, []);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-[80] bg-[#050912] flex flex-col"
          role="dialog"
          aria-modal="true"
          aria-label="Interactive 3D Global Airport Globe"
        >
          {/* Top solid HUD bar */}
          <div className="shrink-0 h-16 px-4 sm:px-6 border-b border-[#1D2B44] bg-[#070B14] flex items-center justify-between gap-3 z-20">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#00D9FF]/15 border border-[#00D9FF]/40 flex items-center justify-center text-[#00D9FF] shrink-0">
                <Globe2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-display font-semibold text-[#F4F7FC] truncate">
                  AeroNexus 3D Global Globe
                </h2>
                <p className="text-[11px] text-[#91A0B5] truncate">
                  Satellite Earth architecture · Click a corridor to isolate &amp; track its live flight position · Drag to orbit · Scroll to zoom
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {(selectedCorridorId || isolatedAirportCode) && (
                <button
                  type="button"
                  onClick={handleShowAll}
                  className="h-9 px-3 rounded-lg bg-[#00D9FF]/15 hover:bg-[#00D9FF]/25 border border-[#00D9FF]/50 text-xs font-semibold text-[#00D9FF] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Show All ({isolatedAirportCode ? 'Airports' : 'Corridors'})</span>
                </button>
              )}

              <button
                type="button"
                onClick={openBroadcastAllCorridors}
                title="Transmit ATC or Weather instruction to all flights"
                className="h-9 px-3 rounded-lg bg-[#0D1422] hover:bg-[#162338] border border-[#00D9FF]/45 text-xs font-semibold text-[#00D9FF] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
              >
                <Radio className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Instruct All</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowArchOverlay((v) => {
                    const next = !v;
                    if (next) setShowSatellites(true);
                    return next;
                  });
                }}
                aria-pressed={showArchOverlay}
                className={`hidden md:inline-flex h-9 px-3 rounded-lg border text-xs font-semibold items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                  showArchOverlay
                    ? 'bg-[#8665FF]/25 border-[#8665FF]/65 text-[#E9D5FF]'
                    : 'bg-[#0D1422] hover:bg-[#162338] border-[#1D2B44] text-[#CBD6E6] hover:text-[#F4F7FC]'
                }`}
              >
                <Radar className="w-3.5 h-3.5 text-[#00D9FF]" />
                <span>Sat Overlay</span>
              </button>

              <div className="hidden md:flex items-center gap-1 p-1 rounded-lg bg-[#0D1422] border border-[#1D2B44]">
                {(
                  [
                    ['ALL', `All (${airports.length})`],
                    ['INDIA', `India (${indiaCount})`],
                    ['INTERNATIONAL', `Global (${intlCount})`],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setRegionFilter(id);
                      setSelectedCorridorId(null);
                      setIsolatedAirportCode(null);
                      setTelemetry(null);
                      if (id === 'INDIA') sendCamera({ type: 'FOCUS_INDIA' });
                      else sendCamera({ type: 'RESET_WORLD' });
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                      regionFilter === id
                        ? 'bg-[#1D2E49] text-[#00D9FF]'
                        : 'text-[#91A0B5] hover:text-[#F4F7FC]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close 3D Globe"
                className="h-9 px-3 rounded-lg bg-[#0D1422] hover:bg-[#162338] border border-[#1D2B44] text-xs font-medium text-[#CBD6E6] hover:text-[#F4F7FC] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span className="hidden sm:inline">Close</span>
              </button>
            </div>
          </div>

          {/* Main 3D canvas area (no backdrop-blur over WebGL) */}
          <div className="relative flex-1 min-h-0 overflow-hidden bg-[#050912]">
            <ErrorBoundary fallbackTitle="3D Globe Unavailable">
              <Suspense
                fallback={
                  <div className="w-full h-full flex items-center justify-center text-xs font-mono text-[#91A0B5]">
                    Initializing interactive 3D Earth...
                  </div>
                }
              >
                <OrbitalHeroScene
                  activeAirportCode={focusedCode}
                  airports={airports}
                  interactive
                  regionFilter={regionFilter}
                  globeMode={globeMode}
                  showCorridors={showCorridors}
                  showLabels={showLabels}
                  showSatellites={showSatellites}
                  showArchOverlay={showArchOverlay}
                  selectedCorridorId={selectedCorridorId}
                  isolatedAirportCode={isolatedAirportCode}
                  flightPlaying={flightPlaying}
                  scrubRequest={scrubRequest}
                  cameraCommand={cameraCommand}
                  onSelectAirportNode={handleAirportTap}
                  onSelectCorridor={handleCorridorTap}
                  onFlightTelemetry={setTelemetry}
                  onSatelliteTelemetry={setSatellites}
                  className="w-full h-full"
                />
              </Suspense>
            </ErrorBoundary>

            {/* Top-center Weather Map live radar & SIGMET broadcast strip */}
            {globeMode === 'WEATHER' && !selectedCorridor && (
              <div className="hidden md:flex items-center gap-3 absolute top-4 left-1/2 -translate-x-1/2 z-10 px-3.5 py-2 rounded-xl bg-[#0A111F] border border-[#FFB547]/55 shadow-2xl">
                <CloudLightning className="w-4 h-4 text-[#FFB547] shrink-0" />
                <div className="text-[11px] font-mono">
                  <span className="text-[#F4F7FC] font-semibold">WEATHER RADAR</span>
                  <span className="text-[#3C5070] mx-1.5">·</span>
                  <span className="text-[#CBD6E6]">
                    {GLOBAL_WEATHER_CELLS.length} Active SIGMET Cells &amp; 250hPa Jet Streams
                  </span>
                </div>
                <button
                  type="button"
                  onClick={openBroadcastAllCorridors}
                  className="h-7 px-2.5 rounded-md bg-[#FFB547]/15 hover:bg-[#FFB547]/25 border border-[#FFB547]/55 text-[11px] font-semibold text-[#FFB547] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Radio className="w-3 h-3" />
                  <span>Broadcast Advisory</span>
                </button>
              </div>
            )}

            {/* Top-left clickable Airports & Flight Corridors explorer panel */}
            <div
              className={`hidden sm:flex flex-col absolute top-4 left-4 w-[290px] z-10 rounded-xl bg-[#0A111F] border border-[#243652] overflow-hidden shadow-2xl ${
                selectedCorridor ? 'max-h-[210px] xl:max-h-[250px]' : 'max-h-[calc(100vh-27rem)]'
              }`}
            >
              <div className="p-2.5 border-b border-[#1D2B44] space-y-2">
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#070B14] border border-[#1D2B44]">
                  <button
                    type="button"
                    onClick={() => setPanelTab('AIRPORTS')}
                    className={`flex-1 py-1.5 rounded-md text-[11px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      panelTab === 'AIRPORTS'
                        ? 'bg-[#1D2E49] text-[#00D9FF]'
                        : 'text-[#91A0B5] hover:text-[#F4F7FC]'
                    }`}
                  >
                    <Plane className="w-3 h-3" />
                    <span>Airports</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPanelTab('CORRIDORS')}
                    className={`flex-1 py-1.5 rounded-md text-[11px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      panelTab === 'CORRIDORS'
                        ? 'bg-[#1D2E49] text-[#00D9FF]'
                        : 'text-[#91A0B5] hover:text-[#F4F7FC]'
                    }`}
                  >
                    <Route className="w-3 h-3" />
                    <span>Corridors ({GLOBAL_CORRIDORS.length})</span>
                  </button>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#91A0B5] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={
                      panelTab === 'AIRPORTS'
                        ? 'Find airport, city, country...'
                        : 'Find corridor (DEL, LHR, JFK)...'
                    }
                    className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#070B14] border border-[#1D2B44] text-xs text-[#F4F7FC] placeholder:text-[#6B7E99] focus:outline-none focus:border-[#00D9FF]"
                  />
                </div>

                {(selectedCorridorId || isolatedAirportCode) && (
                  <button
                    type="button"
                    onClick={handleShowAll}
                    className="w-full h-7 px-2.5 rounded-md bg-[#00D9FF]/12 hover:bg-[#00D9FF]/22 border border-[#00D9FF]/40 text-[11px] font-medium text-[#00D9FF] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>
                      {isolatedAirportCode && !selectedCorridorId
                        ? `Show All ${airports.length} Airports`
                        : `Show All ${GLOBAL_CORRIDORS.length} Corridors`}
                    </span>
                  </button>
                )}
              </div>

              <div className="overflow-y-auto divide-y divide-[#1D2B44]/60">
                {panelTab === 'AIRPORTS' ? (
                  airportResults.length === 0 ? (
                    <div className="px-4 py-6 text-center text-xs text-[#91A0B5]">
                      No airports match &ldquo;{search}&rdquo;.
                    </div>
                  ) : (
                    airportResults.map((ap) => {
                      const isFocused = ap.iataCode === (isolatedAirportCode || focusedCode) && !selectedCorridorId;
                      return (
                        <button
                          key={ap.iataCode}
                          type="button"
                          onClick={() => handleAirportTap(ap.iataCode)}
                          className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            isFocused ? 'bg-[#00D9FF]/15' : 'hover:bg-[#162338]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`font-mono text-xs font-semibold ${
                                  isFocused ? 'text-[#00D9FF]' : 'text-[#F4F7FC]'
                                }`}
                              >
                                {ap.iataCode}
                              </span>
                              <span className="text-[11px] text-[#CBD6E6] truncate">{ap.city}</span>
                            </div>
                            <div className="text-[10px] text-[#91A0B5] truncate">{ap.name}</div>
                          </div>
                          <span
                            className={`text-[10px] font-mono shrink-0 ${
                              ap.country === 'India' ? 'text-[#22C98A]' : 'text-[#7AAEFF]'
                            }`}
                          >
                            {ap.country === 'India' ? 'IN' : ap.country.slice(0, 10)}
                          </span>
                        </button>
                      );
                    })
                  )
                ) : corridorResults.length === 0 ? (
                  <div className="px-4 py-6 text-center text-xs text-[#91A0B5]">
                    No flight corridors match &ldquo;{search}&rdquo;.
                  </div>
                ) : (
                  corridorResults.map((c) => {
                    const isSelected = c.id === selectedCorridorId;
                    const cIns = latestInstructionByCorridor.get(c.id);
                    return (
                      <div
                        key={c.id}
                        className={`px-3 py-2 flex items-center justify-between gap-2 transition-colors ${
                          isSelected ? 'bg-[#00D9FF]/15' : 'hover:bg-[#162338]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleCorridorTap(c.id)}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5 font-mono text-xs font-semibold">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: c.hex }}
                            />
                            <span className={isSelected ? 'text-[#00D9FF]' : 'text-[#F4F7FC]'}>
                              {c.from}
                            </span>
                            <ArrowRight className="w-3 h-3 text-[#6B7E99]" />
                            <span className={isSelected ? 'text-[#00D9FF]' : 'text-[#F4F7FC]'}>
                              {c.to}
                            </span>
                            {cIns && (
                              <span className="ml-1 text-[9px] text-[#FFB547]">ATC</span>
                            )}
                          </div>
                          <div className="text-[10px] text-[#91A0B5] truncate mt-0.5">{c.label}</div>
                        </button>
                        <button
                          type="button"
                          title={`Instruct ${c.from} → ${c.to}`}
                          aria-label={`Instruct corridor ${c.id}`}
                          onClick={() => openCorridorInstruct(c)}
                          className="h-6 px-2 rounded bg-[#0D1422] hover:bg-[#1B2C47] border border-[#243652] text-[10px] font-mono text-[#00D9FF] inline-flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <Radio className="w-2.5 h-2.5" />
                          <span>ATC</span>
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right vertical zoom, layers & camera preset controls */}
            <div className="absolute top-4 right-4 z-10 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => sendCamera({ type: 'ZOOM_IN' })}
                title="Zoom in (+)"
                aria-label="Zoom in"
                className="w-10 h-10 rounded-lg bg-[#0A111F] hover:bg-[#162338] border border-[#243652] text-[#F4F7FC] flex items-center justify-center cursor-pointer"
              >
                <ZoomIn className="w-4 h-4 text-[#00D9FF]" />
              </button>
              <button
                type="button"
                onClick={() => sendCamera({ type: 'ZOOM_OUT' })}
                title="Zoom out (-)"
                aria-label="Zoom out"
                className="w-10 h-10 rounded-lg bg-[#0A111F] hover:bg-[#162338] border border-[#243652] text-[#F4F7FC] flex items-center justify-center cursor-pointer"
              >
                <ZoomOut className="w-4 h-4 text-[#CBD6E6]" />
              </button>
              <button
                type="button"
                onClick={() => sendCamera({ type: 'FOCUS_INDIA' })}
                title="Focus India"
                aria-label="Focus India"
                className="w-10 h-10 rounded-lg bg-[#0A111F] hover:bg-[#162338] border border-[#243652] text-[#22C98A] flex items-center justify-center cursor-pointer text-[10px] font-mono font-semibold"
              >
                IN
              </button>
              <button
                type="button"
                onClick={handleShowAllCorridors}
                title="Reset world view"
                aria-label="Reset world view"
                className="w-10 h-10 rounded-lg bg-[#0A111F] hover:bg-[#162338] border border-[#243652] text-[#2785FF] flex items-center justify-center cursor-pointer"
              >
                <Globe2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowCorridors((v) => !v)}
                title={showCorridors ? 'Hide flight corridors' : 'Show flight corridors'}
                aria-label="Toggle flight corridors"
                className={`w-10 h-10 rounded-lg border flex items-center justify-center cursor-pointer ${
                  showCorridors
                    ? 'bg-[#00D9FF]/15 border-[#00D9FF]/50 text-[#00D9FF]'
                    : 'bg-[#0A111F] border-[#243652] text-[#91A0B5]'
                }`}
              >
                <Route className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowSatellites((v) => !v)}
                title={showSatellites ? 'Hide satellite constellation' : 'Show satellite constellation'}
                aria-label="Toggle satellites"
                className={`w-10 h-10 rounded-lg border flex items-center justify-center cursor-pointer ${
                  showSatellites
                    ? 'bg-[#8665FF]/20 border-[#8665FF]/55 text-[#C4B5FD]'
                    : 'bg-[#0A111F] border-[#243652] text-[#91A0B5]'
                }`}
              >
                <Satellite className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowArchOverlay((v) => {
                    const next = !v;
                    if (next) setShowSatellites(true);
                    return next;
                  });
                }}
                title={showArchOverlay ? 'Hide satellite architecture overlay' : 'Show satellite architecture overlay'}
                aria-label="Toggle satellite architecture overlay"
                aria-pressed={showArchOverlay}
                className={`hidden md:flex w-10 h-10 rounded-lg border items-center justify-center cursor-pointer ${
                  showArchOverlay
                    ? 'bg-[#00D9FF]/20 border-[#00D9FF]/60 text-[#00D9FF]'
                    : 'bg-[#0A111F] border-[#243652] text-[#91A0B5]'
                }`}
              >
                <Radar className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowLabels((v) => !v)}
                title={showLabels ? 'Hide hub labels' : 'Show hub labels'}
                aria-label="Toggle hub labels"
                className={`w-10 h-10 rounded-lg border flex items-center justify-center cursor-pointer ${
                  showLabels
                    ? 'bg-[#22C98A]/15 border-[#22C98A]/50 text-[#6EE7B7]'
                    : 'bg-[#0A111F] border-[#243652] text-[#91A0B5]'
                }`}
              >
                <Tag className="w-4 h-4" />
              </button>
              {focusedAirport && (
                <button
                  type="button"
                  onClick={() => handleAirportTap(focusedAirport.iataCode)}
                  title={`Zoom to ${focusedAirport.iataCode}`}
                  aria-label={`Zoom to ${focusedAirport.iataCode}`}
                  className="w-10 h-10 rounded-lg bg-[#0A111F] hover:bg-[#162338] border border-[#243652] text-[#00D9FF] flex items-center justify-center cursor-pointer"
                >
                  <Crosshair className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Bottom-left inspector card: Flight Corridor OR Airport Node */}
            {selectedCorridor && selectedCorridorMetrics ? (
              <div className="absolute bottom-[68px] left-4 right-4 sm:right-auto sm:w-[408px] z-10 rounded-xl bg-[#0A111F] border border-[#00D9FF]/60 p-4 shadow-2xl">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[10px] font-mono">
                      <Route className="w-3.5 h-3.5 text-[#00D9FF]" />
                      <span className="text-[#00D9FF] font-semibold">
                        ISOLATED CORRIDOR
                      </span>
                      <span className="text-[#3C5070]">·</span>
                      <span className="text-[#FFB547]">SIMULATED</span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 font-display font-semibold text-base text-[#F4F7FC]">
                      <span className="text-[#22C98A]">{selectedCorridorMetrics.fromAp.iataCode}</span>
                      <ArrowRight className="w-4 h-4 text-[#00D9FF]" />
                      <span className="text-[#00D9FF]">{selectedCorridorMetrics.toAp.iataCode}</span>
                    </div>
                    <p className="text-[11px] text-[#91A0B5] truncate">{selectedCorridor.label}</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleShowAllCorridors}
                    title="Show all corridors"
                    aria-label="Show all corridors"
                    className="h-7 px-2 rounded-md text-[11px] font-medium text-[#CBD6E6] hover:text-[#F4F7FC] bg-[#111C2D] hover:bg-[#162338] border border-[#243652] inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Show All</span>
                  </button>
                </div>

                {/* Live Flight Location Banner */}
                <div className="mt-3 rounded-lg bg-[#070B14] border border-[#1D2B44] p-2.5">
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                    <span className="inline-flex items-center gap-1 text-[#00D9FF] font-semibold">
                      <Navigation className="w-3 h-3" />
                      <span>
                        {telemetry ? telemetry.phase : 'TRACKING'}
                      </span>
                    </span>
                    {telemetry?.nearestSatelliteName && showSatellites && (
                      <span className="inline-flex items-center gap-1 text-[#C4B5FD] truncate">
                        <Satellite className="w-3 h-3 shrink-0" />
                        <span>{telemetry.nearestSatelliteName}</span>
                      </span>
                    )}
                  </div>

                  <div className="mt-1.5 text-xs font-medium text-[#F4F7FC] truncate">
                    {telemetry && telemetry.nearestAirportCity
                      ? `Over ${telemetry.nearestAirportCity}, ${telemetry.nearestAirportCountry} (${telemetry.nearestAirportCode} · ${telemetry.nearestAirportDistKm?.toLocaleString()} km)`
                      : 'Locking satellite position telemetry...'}
                  </div>

                  <div className="mt-1 flex items-center justify-between gap-2 text-[11px] font-mono text-[#91A0B5]">
                    <span className="tabular-nums text-[#CBD6E6]">
                      {telemetry
                        ? formatLatLng(telemetry.latitude, telemetry.longitude)
                        : '—'}
                    </span>
                    <span className="tabular-nums text-[#00D9FF] font-semibold">
                      {telemetry ? `${Math.round(telemetry.progress * 100)}%` : '0%'}
                    </span>
                  </div>

                  {/* Play/Pause & Great-Circle Progress Scrubber */}
                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setFlightPlaying((p) => !p)}
                      aria-label={flightPlaying ? 'Pause flight simulation' : 'Resume flight simulation'}
                      className="w-7 h-7 rounded-md bg-[#111C2D] hover:bg-[#1B2C47] border border-[#243652] text-[#00D9FF] flex items-center justify-center cursor-pointer shrink-0"
                    >
                      {flightPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={0.5}
                      value={telemetry ? Math.round(telemetry.progress * 1000) / 10 : 0}
                      onChange={(e) => {
                        setFlightPlaying(false);
                        handleScrub(Number(e.target.value) / 100);
                      }}
                      aria-label="Flight route progress"
                      className="flex-1 h-1.5 accent-[#00D9FF] cursor-pointer"
                    />
                  </div>
                </div>

                {/* Flight Telemetry Metrics Grid */}
                <div className="mt-3 grid grid-cols-3 gap-x-2 gap-y-2 text-[11px] font-mono">
                  <div>
                    <div className="text-[9px] text-[#6B7E99] uppercase">Altitude</div>
                    <div className="text-[#F4F7FC] font-semibold tabular-nums">
                      {telemetry ? `${telemetry.altitudeFt.toLocaleString()} ft` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] text-[#6B7E99] uppercase">Ground Speed</div>
                    <div className="text-[#F4F7FC] font-semibold tabular-nums">
                      {telemetry ? `${telemetry.speedKmh} km/h` : '—'}
                    </div>
                    {telemetry && (
                      <div className="text-[9px] text-[#6B7E99] tabular-nums">
                        {telemetry.speedKts} kts
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="text-[9px] text-[#6B7E99] uppercase">Heading</div>
                    <div className="text-[#CBD6E6] font-semibold tabular-nums">
                      {telemetry ? `${String(telemetry.headingDeg).padStart(3, '0')}°` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] text-[#6B7E99] uppercase">Flown</div>
                    <div className="text-[#22C98A] font-semibold tabular-nums">
                      {telemetry ? `${telemetry.distanceFlownKm.toLocaleString()} km` : '0 km'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] text-[#6B7E99] uppercase">Remaining</div>
                    <div className="text-[#CBD6E6] font-semibold tabular-nums">
                      {telemetry
                        ? `${telemetry.distanceRemainingKm.toLocaleString()} km`
                        : `${selectedCorridorMetrics.km.toLocaleString()} km`}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] text-[#6B7E99] uppercase">ETA</div>
                    <div className="text-[#00D9FF] font-semibold tabular-nums">
                      {telemetry ? telemetry.etaText : selectedCorridorMetrics.duration}
                    </div>
                  </div>
                </div>

                {/* Live Route Weather & Latest Dispatched ATC Instruction */}
                {telemetry && (
                  <div className="mt-2.5 rounded-lg bg-[#070B14] border border-[#1D2B44] px-2.5 py-2 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          telemetry.weather.severity === 'SEVERE'
                            ? 'text-[#FF5268]'
                            : telemetry.weather.severity === 'MODERATE'
                            ? 'text-[#FFB547]'
                            : telemetry.weather.severity === 'ADVISORY'
                            ? 'text-[#38BDF8]'
                            : 'text-[#22C98A]'
                        }`}
                      >
                        <CloudLightning className="w-3 h-3" />
                        <span>WX: {telemetry.weather.severity}</span>
                      </span>
                      <span className="text-[#91A0B5] tabular-nums">
                        {telemetry.weather.windDirDeg}°/{telemetry.weather.windKts}kt · TURB {telemetry.weather.turbulence}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#CBD6E6] truncate">
                      {telemetry.weather.condition}
                    </div>
                    {(() => {
                      const activeIns = latestInstructionByCorridor.get(selectedCorridor.id);
                      if (!activeIns) return null;
                      return (
                        <div className="pt-1 mt-1 border-t border-[#1D2B44] flex items-center justify-between gap-2 text-[10px]">
                          <div className="min-w-0 truncate">
                            <span className="font-mono text-[#00D9FF] font-semibold mr-1">
                              ATC ({activeIns.status}):
                            </span>
                            <span className="text-[#F4F7FC]">{activeIns.message}</span>
                          </div>
                          {activeIns.status !== 'COMPLETED' && (
                            <button
                              type="button"
                              onClick={() => handleAckInstruction(activeIns)}
                              className="px-1.5 py-0.5 rounded bg-[#0D1422] hover:bg-[#1B2C47] border border-[#243652] font-mono text-[9px] text-[#22C98A] inline-flex items-center gap-0.5 cursor-pointer shrink-0"
                            >
                              <Check className="w-2.5 h-2.5" />
                              <span>{activeIns.status === 'DISPATCHED' ? 'Ack' : 'Done'}</span>
                            </button>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Action Buttons */}
                <div className="mt-3 pt-3 border-t border-[#1D2B44] flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => sendCamera({ type: 'FOLLOW_FLIGHT' })}
                    className="flex-1 h-8 px-2.5 rounded-lg bg-gradient-to-r from-[#2785FF] to-[#00D9FF] hover:brightness-110 text-xs font-semibold text-[#050C17] inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <LocateFixed className="w-3.5 h-3.5" />
                    <span>Follow</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openCorridorInstruct(
                        selectedCorridor,
                        telemetry ? `${telemetry.weather.condition} (${telemetry.weather.windKts}kt)` : undefined,
                        telemetry?.weather.recommendedAtc
                      )
                    }
                    className="h-8 px-2.5 rounded-lg bg-[#00D9FF]/15 hover:bg-[#00D9FF]/25 border border-[#00D9FF]/50 text-xs font-semibold text-[#00D9FF] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Radio className="w-3.5 h-3.5" />
                    <span>Instruct</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowArchOverlay((v) => {
                        const next = !v;
                        if (next) setShowSatellites(true);
                        return next;
                      });
                    }}
                    className={`hidden md:inline-flex h-8 px-2.5 rounded-lg border text-xs font-medium items-center gap-1 cursor-pointer whitespace-nowrap ${
                      showArchOverlay
                        ? 'bg-[#8665FF]/25 border-[#8665FF]/60 text-[#E9D5FF]'
                        : 'bg-[#111C2D] hover:bg-[#18273E] border-[#2B3F63] text-[#C4B5FD]'
                    }`}
                  >
                    <Radar className="w-3.5 h-3.5" />
                    <span>Vectors</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAirportTap(selectedCorridorMetrics.fromAp.iataCode)}
                    className="h-8 px-2 rounded-lg bg-[#111C2D] hover:bg-[#18273E] border border-[#2B3F63] text-xs font-medium text-[#22C98A] cursor-pointer whitespace-nowrap"
                  >
                    {selectedCorridorMetrics.fromAp.iataCode}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAirportTap(selectedCorridorMetrics.toAp.iataCode)}
                    className="h-8 px-2 rounded-lg bg-[#111C2D] hover:bg-[#18273E] border border-[#2B3F63] text-xs font-medium text-[#00D9FF] cursor-pointer whitespace-nowrap"
                  >
                    {selectedCorridorMetrics.toAp.iataCode}
                  </button>
                </div>
              </div>
            ) : (
              focusedAirport && (
                <div
                  className={`absolute bottom-[68px] left-4 right-4 sm:right-auto sm:w-[372px] z-10 rounded-xl bg-[#0A111F] p-4 shadow-2xl border ${
                    isolatedAirportCode === focusedAirport.iataCode
                      ? 'border-[#00D9FF]/60'
                      : 'border-[#243652]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[11px] font-mono flex-wrap">
                        <span className="text-[#00D9FF] font-semibold">
                          {focusedAirport.iataCode} / {focusedAirport.icaoCode}
                        </span>
                        <span className="text-[#3C5070]">·</span>
                        <span
                          className={
                            focusedAirport.country === 'India' ? 'text-[#22C98A]' : 'text-[#7AAEFF]'
                          }
                        >
                          {focusedAirport.country}
                        </span>
                        {isolatedAirportCode === focusedAirport.iataCode && (
                          <>
                            <span className="text-[#3C5070]">·</span>
                            <span className="text-[#00D9FF] font-semibold">ISOLATED</span>
                          </>
                        )}
                      </div>
                      <h3 className="mt-1 text-sm font-display font-semibold text-[#F4F7FC] truncate">
                        {focusedAirport.name}
                      </h3>
                      <p className="mt-0.5 text-xs text-[#91A0B5] flex items-center gap-1 truncate">
                        <MapPin className="w-3 h-3 shrink-0" />
                        <span>
                          {focusedAirport.city}, {focusedAirport.state}
                        </span>
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <span
                        className={`text-[10px] font-mono font-semibold ${
                          focusedAirport.runwayStatus === 'OPERATIONAL'
                            ? 'text-[#22C98A]'
                            : focusedAirport.runwayStatus === 'REDUCED_CAPACITY'
                            ? 'text-[#FFB547]'
                            : 'text-[#FF5268]'
                        }`}
                      >
                        {focusedAirport.weatherMode}
                      </span>
                      {isolatedAirportCode && (
                        <button
                          type="button"
                          onClick={handleShowAll}
                          title="Show all airports"
                          aria-label="Show all airports"
                          className="h-6 px-2 rounded-md text-[10px] font-medium text-[#00D9FF] bg-[#00D9FF]/12 hover:bg-[#00D9FF]/22 border border-[#00D9FF]/40 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-2.5 h-2.5" />
                          <span>Show All</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 pt-3 border-t border-[#1D2B44] flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-[#CBD6E6]">
                    <span>{focusedAirport.runwaysCount} rwy</span>
                    <span>{focusedAirport.terminalsCount} term</span>
                    <span>{focusedAirport.slotCapacityPerHour}/hr</span>
                    <span>{focusedAirport.metrics?.totalFlights ?? 0} flights</span>
                  </div>

                  {/* Quick-click connected flight corridors from this airport */}
                  {connectedCorridors.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      {connectedCorridors.slice(0, 4).map((c) => {
                        const peer = c.from === focusedAirport.iataCode ? c.to : c.from;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => handleCorridorTap(c.id)}
                            className="px-2 py-0.5 rounded bg-[#111C2D] hover:bg-[#1B2C47] border border-[#243652] text-[10px] font-mono text-[#00D9FF] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Route className="w-2.5 h-2.5" />
                            <span>{focusedAirport.iataCode} ↔ {peer}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="mt-3.5 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={focusedAirport.iataCode === activeAirportCode}
                      onClick={() => onSelectAirport(focusedAirport.iataCode)}
                      className={`flex-1 h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer disabled:cursor-default transition-colors ${
                        focusedAirport.iataCode === activeAirportCode
                          ? 'bg-[#111C2D] text-[#00D9FF] border border-[#00D9FF]/30'
                          : 'bg-gradient-to-r from-[#2785FF] to-[#00D9FF] hover:brightness-110 text-[#050C17]'
                      }`}
                    >
                      {focusedAirport.iataCode === activeAirportCode
                        ? 'Active Command Hub'
                        : `Set ${focusedAirport.iataCode} Active`}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectAirport(focusedAirport.iataCode);
                        onOpenGoogleMap(focusedAirport.iataCode);
                        onClose();
                      }}
                      className="h-8 px-3 rounded-lg bg-[#111C2D] hover:bg-[#18273E] border border-[#2B3F63] text-xs font-medium text-[#F4F7FC] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <MapIcon className="w-3.5 h-3.5 text-[#00D9FF]" />
                      <span>Open Map</span>
                    </button>
                  </div>
                </div>
              )
            )}

            {/* Toggleable Satellite Architecture Viewport Overlay */}
            <SatelliteArchitectureOverlay
              open={showArchOverlay}
              onClose={() => setShowArchOverlay(false)}
              telemetry={telemetry}
              satellites={satellites}
              showSatellites={showSatellites}
              onEnableSatellites={() => setShowSatellites(true)}
              onSelectCorridor={handleCorridorTap}
            />

            {/* Always-visible Google Maps Style Globe View Switcher Dock */}
            <nav
              aria-label="Globe Map Views"
              className="absolute bottom-3 left-1/2 -translate-x-1/2 max-w-[calc(100vw-2rem)] z-20 flex items-center gap-1 p-1 rounded-xl bg-[#0A111F] border border-[#243652] shadow-2xl overflow-x-auto"
            >
              {GLOBE_VIEW_MODES.map((m) => {
                const active = globeMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    title={m.title}
                    aria-pressed={active}
                    onClick={() => selectGlobeMode(m.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[#00D9FF]/20 border border-[#00D9FF]/60 text-[#00D9FF] font-semibold'
                        : 'border border-transparent text-[#91A0B5] hover:text-[#F4F7FC] hover:bg-[#162338]'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </nav>

            {/* Bottom-right legend (hidden on narrow screens or when satellite architecture overlay occupies right edge) */}
            {!showArchOverlay && (
              <div className="hidden xl:flex absolute bottom-3 right-4 z-10 items-center gap-3.5 px-3 py-2 rounded-lg bg-[#0A111F] border border-[#243652] text-[11px] text-[#91A0B5]">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#22C98A]" /> India
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#38BDF8]" /> Intl
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#8665FF]" /> Sat
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 rounded bg-[#00F0FF]" /> Route
                </span>
              </div>
            )}
          </div>

          <FlightInstructionModal
            target={instructTarget}
            onClose={() => setInstructTarget(null)}
            onDispatched={(created) => {
              setInstructions((prev) => [...created, ...prev]);
            }}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
