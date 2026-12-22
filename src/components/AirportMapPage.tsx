import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AdvancedMarker,
  APILoadingStatus,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useApiLoadingStatus,
  type MapCameraChangedEvent,
  type MapCameraProps,
} from '@vis.gl/react-google-maps';
import { Crosshair, Globe2, MapPin, Search } from 'lucide-react';
import { api, ApiError, type DigitalTwinPayload } from '../lib/api.ts';
import type { AirportRecord, LiveAirspacePayload } from '../types.ts';
import { LeafletAirportMap } from './LeafletAirportMap.tsx';

interface AirportMapPageProps {
  airportCode: string;
  airports: AirportRecord[];
  onSelectAirport: (code: string) => void;
}

interface MarkerSelection {
  id: string;
  position: { lat: number; lng: number };
  title: string;
  subtitle: string;
  detail: string;
  sourceLabel: 'SIMULATED' | 'LIVE' | 'HUB' | 'INDIA' | 'INTERNATIONAL';
  airportCode?: string;
}

type RegionFilter = 'ALL' | 'INDIA' | 'INTERNATIONAL';
type CameraPreset = 'HUB' | 'INDIA' | 'WORLD';

const FALLBACK_HUB = { lat: 17.2403, lng: 78.4294, label: 'Rajiv Gandhi International Airport (HYD)' };
const INDIA_CENTER = { lat: 22.4, lng: 79.2 };
const WORLD_CENTER = { lat: 21.0, lng: 42.0 };
const PRIMARY_CODES = new Set(['HYD', 'BOM', 'VTZ']);

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';

function MapsStatusBanner() {
  const status = useApiLoadingStatus();
  if (status === APILoadingStatus.AUTH_FAILURE || status === APILoadingStatus.FAILED) {
    return (
      <div className="px-4 py-3 rounded-lg bg-rose-950/40 border border-rose-800/60 text-sm text-rose-200">
        Unable to load Google Maps. Check your network connection or API key quota in Settings.
      </div>
    );
  }
  return null;
}

function gateColors(status: string): { bg: string; border: string; glyph: string } {
  if (status === 'AVAILABLE') return { bg: '#10b981', border: '#065f46', glyph: '#022c22' };
  if (status === 'OCCUPIED') return { bg: '#0ea5e9', border: '#075985', glyph: '#082f49' };
  if (status === 'RESERVED') return { bg: '#818cf8', border: '#3730a3', glyph: '#1e1b4b' };
  return { bg: '#f59e0b', border: '#92400e', glyph: '#451a03' };
}

export function AirportMapPage({ airportCode, airports, onSelectAirport }: AirportMapPageProps) {
  const activeAirport = useMemo(
    () => airports.find((a) => a.iataCode === airportCode) || null,
    [airports, airportCode]
  );

  const hub = useMemo(
    () =>
      activeAirport
        ? {
            lat: activeAirport.latitude,
            lng: activeAirport.longitude,
            label: `${activeAirport.name} (${activeAirport.iataCode})`,
          }
        : FALLBACK_HUB,
    [activeAirport]
  );

  const [twin, setTwin] = useState<DigitalTwinPayload | null>(null);
  const [liveAirspace, setLiveAirspace] = useState<LiveAirspacePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mapTypeId, setMapTypeId] = useState<'hybrid' | 'satellite' | 'roadmap'>('roadmap');
  const [regionFilter, setRegionFilter] = useState<RegionFilter>('ALL');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('WORLD');
  const [search, setSearch] = useState('');
  const [selectedMarker, setSelectedMarker] = useState<MarkerSelection | null>(null);
  const [cameraProps, setCameraProps] = useState<MapCameraProps>({
    center: WORLD_CENTER,
    zoom: 2.6,
  });

  // Load gate & live radar tracks for the active hub
  useEffect(() => {
    let active = true;
    setError(null);
    api
      .getDigitalTwin(airportCode)
      .then((res) => {
        if (active) setTwin(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : 'Unable to load map data.');
      });

    const loadRadar = () => {
      api
        .getLiveAirspace(airportCode, { radiusNm: 150 })
        .then((res) => {
          if (active) setLiveAirspace(res);
        })
        .catch(() => {
          // keep previous radar snapshot on transient error
        });
    };

    loadRadar();
    const timer = window.setInterval(loadRadar, 20_000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [airportCode]);

  const focusPreset = useCallback(
    (preset: CameraPreset, targetAirport?: AirportRecord | null) => {
      setCameraPreset(preset);
      setSelectedMarker(null);
      if (preset === 'WORLD') {
        setCameraProps({ center: WORLD_CENTER, zoom: 2.5 });
      } else if (preset === 'INDIA') {
        setCameraProps({ center: INDIA_CENTER, zoom: 4.8 });
      } else {
        const dest = targetAirport || activeAirport;
        setCameraProps({
          center: dest ? { lat: dest.latitude, lng: dest.longitude } : { lat: hub.lat, lng: hub.lng },
          zoom: 14,
        });
      }
    },
    [activeAirport, hub]
  );

  // If the user switches active hub while in HUB focus mode, pan to the new hub
  useEffect(() => {
    if (cameraPreset === 'HUB' && activeAirport) {
      setCameraProps({
        center: { lat: activeAirport.latitude, lng: activeAirport.longitude },
        zoom: 14,
      });
    }
  }, [airportCode, activeAirport, cameraPreset]);

  const handleCameraChange = useCallback((ev: MapCameraChangedEvent) => {
    setCameraProps(ev.detail);
  }, []);

  const indiaCount = useMemo(
    () => airports.filter((a) => a.country === 'India').length,
    [airports]
  );
  const intlCount = useMemo(
    () => airports.filter((a) => a.country !== 'India').length,
    [airports]
  );

  const visibleAirports = useMemo(() => {
    const q = search.trim().toLowerCase();
    return airports.filter((a) => {
      if (regionFilter === 'INDIA' && a.country !== 'India') return false;
      if (regionFilter === 'INTERNATIONAL' && a.country === 'India') return false;
      if (!q) return true;
      return (
        a.iataCode.toLowerCase().includes(q) ||
        a.icaoCode.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.city.toLowerCase().includes(q) ||
        a.country.toLowerCase().includes(q)
      );
    });
  }, [airports, regionFilter, search]);

  const showDetailedHubLayers = cameraPreset === 'HUB' || (cameraProps.zoom ?? 0) >= 10;

  const gateMarkers: MarkerSelection[] = showDetailedHubLayers
    ? (twin?.gates || []).map((g, idx, arr) => {
        const angle = (idx / Math.max(1, arr.length)) * Math.PI * 2;
        const radius = 0.0038 + (idx % 2) * 0.0014;
        const lat = hub.lat + Math.sin(angle) * radius;
        const lng = hub.lng + Math.cos(angle) * radius * 1.1;
        const status = String(g.status);
        return {
          id: `gate-${String(g.id)}`,
          position: { lat, lng },
          title: `Gate ${String(g.gate_code)} (${String(g.terminal)})`,
          subtitle: `${status} · ${String(g.stand_type)}`,
          detail: `Compatibility: ${String(g.aircraft_compatibility)}`,
          sourceLabel: 'SIMULATED',
        };
      })
    : [];

  const rawSkyStates = Array.isArray(twin?.feeds.openSky?.payload?.states)
    ? (twin!.feeds.openSky!.payload.states as Array<Record<string, unknown>>)
    : [];

  const liveFlightsForMap = liveAirspace?.flights || [];

  const skyMarkers: MarkerSelection[] =
    liveFlightsForMap.length > 0
      ? liveFlightsForMap
          .filter((f) => typeof f.latitude === 'number' && typeof f.longitude === 'number')
          .map((f) => ({
            id: `live-${f.icao24}`,
            position: { lat: Number(f.latitude), lng: Number(f.longitude) },
            title: `${f.callsign}${f.aircraftType ? ` (${f.aircraftType})` : ''}`,
            subtitle: `${f.flightPhase.replace('_', ' ')} · ${
              f.altitudeFt !== null ? `${f.altitudeFt.toLocaleString()} ft` : 'Ground'
            } · ${f.groundSpeedKts ?? '—'} kt`,
            detail: `HDG ${f.headingDeg ?? '—'}° · Dist ${f.distanceNm ?? '—'} NM · SQK ${
              f.squawk || '----'
            } · ${f.sourceFeed}`,
            sourceLabel: 'LIVE',
          }))
      : rawSkyStates
          .filter((s) => typeof s.latitude === 'number' && typeof s.longitude === 'number')
          .map((s, idx) => ({
            id: `sky-${String(s.icao24 || idx)}`,
            position: { lat: Number(s.latitude), lng: Number(s.longitude) },
            title: `Track ${String(s.callsign || 'UNKNOWN')}`,
            subtitle: s.onGround ? 'On Ground' : 'Airborne',
            detail: `Altitude: ${String(s.altitudeM ?? '—')} m · Origin: ${String(s.originCountry || '—')}`,
            sourceLabel: 'LIVE',
          }));

  return (
    <div className="space-y-5">
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl lg:text-2xl font-display font-semibold text-[#F4F7FC] tracking-tight">
            Global &amp; India Airport Map — {airportCode}
          </h1>
          <p className="mt-1 text-sm text-[#91A0B5]">
            Showing {visibleAirports.length} airports across India ({indiaCount}) and international hubs ({intlCount}).
            Gate pins and schedules are SIMULATED for planning and demonstration only (not for live air traffic control or aviation navigation).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* View preset buttons */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D1422] border border-[#1D2B44]">
            <button
              type="button"
              onClick={() => focusPreset('WORLD')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                cameraPreset === 'WORLD' ? 'bg-[#2785FF] text-[#04101D]' : 'text-[#CBD6E6] hover:text-white'
              }`}
            >
              <Globe2 className="w-3.5 h-3.5" />
              <span>World</span>
            </button>
            <button
              type="button"
              onClick={() => focusPreset('INDIA')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                cameraPreset === 'INDIA' ? 'bg-[#22C98A] text-[#04101D]' : 'text-[#CBD6E6] hover:text-white'
              }`}
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>India</span>
            </button>
            <button
              type="button"
              onClick={() => focusPreset('HUB')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                cameraPreset === 'HUB' ? 'bg-[#00D9FF] text-[#04101D]' : 'text-[#CBD6E6] hover:text-white'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>Focus {airportCode}</span>
            </button>
          </div>

          {/* Map style selector */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D1422] border border-[#1D2B44]">
            {(
              [
                ['roadmap', 'Map'],
                ['hybrid', 'Hybrid'],
                ['satellite', 'Satellite'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setMapTypeId(id)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  mapTypeId === id ? 'bg-sky-500 text-[#04101D]' : 'text-[#CBD6E6] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Filter bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D1422] border border-[#1D2B44]">
            {(
              [
                ['ALL', `All (${airports.length})`],
                ['INDIA', `India (${indiaCount})`],
                ['INTERNATIONAL', `International (${intlCount})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setRegionFilter(id);
                  if (id === 'INDIA') focusPreset('INDIA');
                  else if (id === 'ALL' || id === 'INTERNATIONAL') focusPreset('WORLD');
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  regionFilter === id
                    ? 'bg-[#1A2B45] text-[#00D9FF]'
                    : 'text-[#91A0B5] hover:text-[#F4F7FC]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative min-w-[220px] flex-1 sm:flex-none">
            <Search className="w-3.5 h-3.5 text-[#91A0B5] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Find airport, city, country..."
              className="w-full h-8 pl-8 pr-3 rounded-lg bg-[#0D1422] border border-[#1D2B44] text-xs text-[#F4F7FC] placeholder:text-[#6B7E99] focus:outline-none focus:border-[#00D9FF]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#91A0B5]">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#00D9FF] inline-block" />
            Active Hub ({airportCode})
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#8665FF] inline-block" />
            Primary (HYD/BOM/VTZ)
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#22C98A] inline-block" />
            India
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#2785FF] inline-block" />
            International
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-cyan-300 inline-block" />
            Live Radar ({skyMarkers.length})
          </span>
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-lg bg-rose-950/30 border border-rose-800/60 text-sm text-rose-200">
          {error}
        </div>
      )}

      {!MAPS_API_KEY ? (
        <LeafletAirportMap
          center={cameraProps.center ?? WORLD_CENTER}
          zoom={cameraProps.zoom ?? 2.6}
          mapTypeId={mapTypeId}
          airportCode={airportCode}
          primaryCodes={PRIMARY_CODES}
          visibleAirports={visibleAirports}
          gateMarkers={gateMarkers}
          skyMarkers={skyMarkers}
          selectedMarker={selectedMarker}
          onSelectMarker={setSelectedMarker}
          onSelectAirport={onSelectAirport}
          onFocusAirport={(ap) => focusPreset('HUB', ap)}
        />
      ) : (
        <APIProvider apiKey={MAPS_API_KEY} language="en" region="IN" libraries={['marker']}>
          <MapsStatusBanner />
          <div className="rounded-xl overflow-hidden border border-[#1D2B44] bg-[#0D1422] w-full h-[560px]">
            <GoogleMap
              {...cameraProps}
              onCameraChanged={handleCameraChange}
              mapId="DEMO_MAP_ID"
              mapTypeId={mapTypeId}
              gestureHandling="greedy"
              streetViewControl={false}
              fullscreenControl
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              style={{ width: '100%', height: '100%' }}
            >
              {/* All visible India & international airports */}
              {visibleAirports.map((ap) => {
                const isActive = ap.iataCode === airportCode;
                const isPrimary = PRIMARY_CODES.has(ap.iataCode);
                const isIndia = ap.country === 'India';

                const bg = isActive
                  ? '#00D9FF'
                  : isPrimary
                  ? '#8665FF'
                  : isIndia
                  ? '#22C98A'
                  : '#2785FF';
                const border = isActive
                  ? '#F4F7FC'
                  : isPrimary
                  ? '#DDD6FE'
                  : isIndia
                  ? '#065F46'
                  : '#1E3A8A';
                const scale = isActive ? 1.15 : isPrimary ? 0.85 : 0.56;

                return (
                  <AdvancedMarker
                    key={ap.iataCode}
                    position={{ lat: ap.latitude, lng: ap.longitude }}
                    title={`${ap.iataCode} · ${ap.name} (${ap.city}, ${ap.country})`}
                    zIndex={isActive ? 50 : isPrimary ? 30 : 10}
                    onClick={() =>
                      setSelectedMarker({
                        id: `ap-${ap.iataCode}`,
                        position: { lat: ap.latitude, lng: ap.longitude },
                        title: `${ap.iataCode} — ${ap.name}`,
                        subtitle: `${ap.city}, ${ap.state}, ${ap.country}`,
                        detail: `ICAO: ${ap.icaoCode} · ${ap.runwaysCount} rwy · ${ap.terminalsCount} term · ${ap.slotCapacityPerHour}/hr · ${ap.runwayStatus.replace('_', ' ')}`,
                        sourceLabel: isActive ? 'HUB' : isIndia ? 'INDIA' : 'INTERNATIONAL',
                        airportCode: ap.iataCode,
                      })
                    }
                  >
                    <Pin
                      background={bg}
                      borderColor={border}
                      glyphColor="#070B14"
                      scale={scale}
                    />
                  </AdvancedMarker>
                );
              })}

              {/* Gate stand markers (SIMULATED) shown when zoomed into active hub */}
              {gateMarkers.map((gm) => {
                const status = gm.subtitle.split(' · ')[0];
                const colors = gateColors(status);
                return (
                  <AdvancedMarker
                    key={gm.id}
                    position={gm.position}
                    title={gm.title}
                    onClick={() => setSelectedMarker(gm)}
                  >
                    <Pin
                      background={colors.bg}
                      borderColor={colors.border}
                      glyphColor={colors.glyph}
                      scale={0.8}
                    />
                  </AdvancedMarker>
                );
              })}

              {/* Live OpenSky aircraft tracks */}
              {skyMarkers.map((sm) => (
                <AdvancedMarker
                  key={sm.id}
                  position={sm.position}
                  title={sm.title}
                  onClick={() => setSelectedMarker(sm)}
                >
                  <Pin background="#67E8F9" borderColor="#083344" glyphColor="#083344" scale={0.82} />
                </AdvancedMarker>
              ))}

              {selectedMarker && (
                <InfoWindow
                  position={selectedMarker.position}
                  onCloseClick={() => setSelectedMarker(null)}
                >
                  <div className="text-slate-900 p-0.5 max-w-[260px]">
                    <div className="text-[10px] font-mono font-semibold text-sky-700">
                      {selectedMarker.sourceLabel}
                    </div>
                    <div className="text-sm font-semibold mt-0.5">{selectedMarker.title}</div>
                    <div className="text-xs text-slate-700 mt-0.5">{selectedMarker.subtitle}</div>
                    <div className="text-[11px] text-slate-600 mt-1">{selectedMarker.detail}</div>
                    {selectedMarker.airportCode && (
                      <div className="mt-2.5 flex items-center gap-2">
                        {selectedMarker.airportCode !== airportCode && (
                          <button
                            type="button"
                            onClick={() => {
                              const code = selectedMarker.airportCode!;
                              const ap = airports.find((a) => a.iataCode === code);
                              onSelectAirport(code);
                              focusPreset('HUB', ap);
                            }}
                            className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Set Active Hub
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const ap = airports.find((a) => a.iataCode === selectedMarker.airportCode);
                            focusPreset('HUB', ap);
                          }}
                          className="px-2.5 py-1 rounded bg-slate-200 hover:bg-slate-300 text-slate-800 text-[11px] font-medium cursor-pointer"
                        >
                          Zoom In
                        </button>
                      </div>
                    )}
                  </div>
                </InfoWindow>
              )}
            </GoogleMap>
          </div>
        </APIProvider>
      )}
    </div>
  );
}
