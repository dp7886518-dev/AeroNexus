import { ArrowRight, Compass, Radio, Satellite, X } from 'lucide-react';
import {
  formatLatLng,
  GLOBAL_CORRIDORS,
  type FlightTelemetrySnapshot,
  type SatelliteTelemetry,
} from './flightCorridors.ts';

interface SatelliteArchitectureOverlayProps {
  open: boolean;
  onClose: () => void;
  telemetry: FlightTelemetrySnapshot | null;
  satellites: SatelliteTelemetry[];
  showSatellites: boolean;
  onEnableSatellites: () => void;
  onSelectCorridor: (corridorId: string) => void;
}

const FEATURED_INTL_IDS = ['DEL-LHR', 'DEL-JFK', 'BOM-SFO', 'HYD-SIN', 'BOM-DXB', 'LHR-JFK'];

export function SatelliteArchitectureOverlay({
  open,
  onClose,
  telemetry,
  satellites,
  showSatellites,
  onEnableSatellites,
  onSelectCorridor,
}: SatelliteArchitectureOverlayProps) {
  if (!open) return null;

  const featuredIntl = GLOBAL_CORRIDORS.filter((c) => FEATURED_INTL_IDS.includes(c.id));

  // SVG altitude profile curve geometry (viewBox 292 x 108)
  const w = 292;
  const h = 108;
  const startX = 22;
  const endX = w - 22;
  const groundY = 88;
  const cruisePeakY = 38;
  const t = telemetry ? Math.max(0, Math.min(1, telemetry.progress)) : 0.45;
  const planeX = startX + (endX - startX) * t;
  const altRatio = telemetry
    ? Math.max(0.05, Math.min(1, telemetry.altitudeFt / Math.max(1, telemetry.cruiseAltFt)))
    : 0.7;
  const planeY = groundY - altRatio * (groundY - cruisePeakY);
  const satX = Math.max(46, Math.min(w - 46, planeX + (t > 0.5 ? -36 : 36)));
  const satY = 14;

  const profilePath = `M ${startX} ${groundY} Q ${startX + (endX - startX) * 0.14} ${cruisePeakY} ${startX + (endX - startX) * 0.22} ${cruisePeakY} L ${startX + (endX - startX) * 0.78} ${cruisePeakY} Q ${startX + (endX - startX) * 0.86} ${cruisePeakY} ${endX} ${groundY}`;

  const vRateStr = telemetry
    ? `${telemetry.verticalRateFpm > 0 ? '+' : ''}${telemetry.verticalRateFpm} fpm`
    : '0 fpm';
  const pitchStr = telemetry
    ? `${telemetry.pitchDeg > 0 ? '+' : ''}${telemetry.pitchDeg.toFixed(1)}°`
    : '0.0°';

  return (
    <aside
      aria-label="Satellite architecture viewport overlay"
      className="hidden md:flex flex-col absolute top-4 right-16 z-10 w-[328px] max-h-[calc(100%-2rem)] rounded-xl bg-[#070C18] border border-[#243652] shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="shrink-0 px-3.5 py-2.5 border-b border-[#1D2B44] bg-[#0A111F] flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] font-mono">
            <Satellite className="w-3.5 h-3.5 text-[#00D9FF] shrink-0" />
            <span className="text-[#F4F7FC] font-semibold tracking-wide truncate">
              SAT ARCHITECTURE VIEWPORT
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[10px] font-mono">
            <span className="text-[#FFB547]">SIMULATED</span>
            <span className="text-[#3C5070]">·</span>
            <span className="text-[#91A0B5]">WGS-84 ECEF · ENU LINK</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close satellite architecture overlay"
          className="w-7 h-7 rounded-md text-[#91A0B5] hover:text-[#F4F7FC] hover:bg-[#162338] flex items-center justify-center cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Scrollable body */}
      <div className="overflow-y-auto p-3 space-y-3">
        {!showSatellites && (
          <div className="rounded-lg bg-[#161229] border border-[#8665FF]/40 px-2.5 py-2 flex items-center justify-between gap-2 text-[11px]">
            <span className="text-[#C4B5FD]">Satellite layer is hidden.</span>
            <button
              type="button"
              onClick={onEnableSatellites}
              className="px-2 py-0.5 rounded bg-[#8665FF]/25 hover:bg-[#8665FF]/35 text-[#E9D5FF] font-medium cursor-pointer shrink-0"
            >
              Show
            </button>
          </div>
        )}

        {/* Selected flight spatial coordinates & altitude vectors */}
        {telemetry ? (
          <div className="rounded-lg bg-[#0B1220] border border-[#1E2E48] p-2.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-[#F4F7FC]">
                <span className="text-[#22C98A]">{telemetry.from}</span>
                <ArrowRight className="w-3 h-3 text-[#00D9FF]" />
                <span className="text-[#00D9FF]">{telemetry.to}</span>
              </div>
              <span className="px-1.5 py-0.5 rounded bg-[#111C2D] border border-[#243652] font-mono text-[9px] text-[#93C5FD]">
                {telemetry.tier === 'INTERCONTINENTAL'
                  ? 'INTL LONG-HAUL'
                  : telemetry.tier === 'REGIONAL'
                  ? 'INTL REGIONAL'
                  : 'DOMESTIC'}
              </span>
            </div>

            {/* Geodetic & Flight Level */}
            <div className="grid grid-cols-2 gap-2 text-[10px] font-mono">
              <div className="rounded bg-[#070B14] border border-[#1A2740] px-2 py-1.5">
                <div className="text-[9px] text-[#6B7E99] uppercase">Geodetic Pos</div>
                <div className="mt-0.5 text-[#CBD6E6] tabular-nums leading-tight">
                  {formatLatLng(telemetry.latitude, telemetry.longitude)}
                </div>
              </div>
              <div className="rounded bg-[#070B14] border border-[#1A2740] px-2 py-1.5">
                <div className="text-[9px] text-[#6B7E99] uppercase">Altitude Vector</div>
                <div className="mt-0.5 text-[#00D9FF] font-semibold tabular-nums leading-tight">
                  {telemetry.flightLevel} · {telemetry.altitudeKm.toFixed(2)} km
                </div>
              </div>
            </div>

            {/* ECEF Spatial Coordinates (X, Y, Z) */}
            <div className="rounded bg-[#070B14] border border-[#1A2740] px-2 py-1.5 font-mono">
              <div className="text-[9px] text-[#6B7E99] uppercase">ECEF Spatial Vector (km)</div>
              <div className="mt-1 grid grid-cols-3 gap-1 text-[10px] tabular-nums">
                <div>
                  <span className="text-[#6B7E99]">X </span>
                  <span className="text-[#F4F7FC]">{telemetry.ecefKm.x.toFixed(0)}</span>
                </div>
                <div>
                  <span className="text-[#6B7E99]">Y </span>
                  <span className="text-[#F4F7FC]">{telemetry.ecefKm.y.toFixed(0)}</span>
                </div>
                <div>
                  <span className="text-[#6B7E99]">Z </span>
                  <span className="text-[#F4F7FC]">{telemetry.ecefKm.z.toFixed(0)}</span>
                </div>
              </div>
            </div>

            {/* SVG Altitude Profile & Satellite Uplink Vector Schematic */}
            <div className="rounded bg-[#050912] border border-[#1A2740] p-1.5">
              <svg
                viewBox={`0 0 ${w} ${h}`}
                className="w-full h-auto block"
                role="img"
                aria-label="Flight altitude vector and satellite uplink diagram"
              >
                {/* Reference grid lines */}
                <line x1={startX} y1={cruisePeakY} x2={endX} y2={cruisePeakY} stroke="#1D2B44" strokeDasharray="3 3" strokeWidth={1} />
                <line x1={startX} y1={(groundY + cruisePeakY) / 2} x2={endX} y2={(groundY + cruisePeakY) / 2} stroke="#152036" strokeDasharray="2 4" strokeWidth={1} />

                {/* Curved Earth surface baseline */}
                <path
                  d={`M 8 ${groundY + 4} Q ${w / 2} ${groundY - 5} ${w - 8} ${groundY + 4}`}
                  fill="none"
                  stroke="#2785FF"
                  strokeOpacity={0.45}
                  strokeWidth={1.5}
                />

                {/* Flight profile corridor */}
                <path d={profilePath} fill="none" stroke="#2D68A8" strokeOpacity={0.55} strokeWidth={1.6} strokeDasharray="4 3" />

                {/* Vertical altitude vector line (surface -> aircraft) */}
                <line x1={planeX} y1={groundY} x2={planeX} y2={planeY} stroke="#00D9FF" strokeWidth={1.5} />
                <circle cx={planeX} cy={groundY} r={2.5} fill="#22C98A" />

                {/* Uplink vector line (aircraft -> nearest satellite) */}
                {showSatellites && telemetry.nearestSatelliteName && (
                  <>
                    <line
                      x1={planeX}
                      y1={planeY}
                      x2={satX}
                      y2={satY}
                      stroke="#8665FF"
                      strokeWidth={1.4}
                      strokeDasharray="3 2"
                    />
                    <rect x={satX - 4} y={satY - 4} width={8} height={8} rx={1.5} fill="#8665FF" stroke="#E9D5FF" strokeWidth={0.8} />
                    <text
                      x={satX + (satX > w / 2 ? -8 : 8)}
                      y={satY + 3}
                      textAnchor={satX > w / 2 ? 'end' : 'start'}
                      fill="#C4B5FD"
                      fontSize={8}
                      fontFamily="monospace"
                    >
                      {telemetry.nearestSatelliteName}
                    </text>
                  </>
                )}

                {/* Heading vector tangent */}
                <line
                  x1={planeX}
                  y1={planeY}
                  x2={Math.min(endX, planeX + 20)}
                  y2={planeY - Math.sin((telemetry.pitchDeg * Math.PI) / 180) * 26}
                  stroke="#FFB547"
                  strokeWidth={1.8}
                />

                {/* Aircraft marker */}
                <circle cx={planeX} cy={planeY} r={4} fill="#00F0FF" stroke="#050912" strokeWidth={1.2} />

                {/* Labels */}
                <text x={startX} y={groundY + 13} textAnchor="middle" fill="#22C98A" fontSize={8.5} fontFamily="monospace">
                  {telemetry.from}
                </text>
                <text x={endX} y={groundY + 13} textAnchor="middle" fill="#00D9FF" fontSize={8.5} fontFamily="monospace">
                  {telemetry.to}
                </text>
                <text x={planeX + (planeX > w - 64 ? -6 : 6)} y={Math.max(cruisePeakY - 6, planeY - 8)} textAnchor={planeX > w - 64 ? 'end' : 'start'} fill="#00F0FF" fontSize={8} fontFamily="monospace">
                  Δh {telemetry.altitudeFt.toLocaleString()} ft
                </text>
              </svg>
            </div>

            {/* Vector metrics row */}
            <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono">
              <div className="flex items-center justify-between rounded bg-[#070B14] border border-[#1A2740] px-2 py-1">
                <span className="text-[#6B7E99]">V-Rate</span>
                <span
                  className={`tabular-nums font-semibold ${
                    telemetry.verticalRateFpm > 0
                      ? 'text-[#22C98A]'
                      : telemetry.verticalRateFpm < 0
                      ? 'text-[#FFB547]'
                      : 'text-[#CBD6E6]'
                  }`}
                >
                  {vRateStr}
                </span>
              </div>
              <div className="flex items-center justify-between rounded bg-[#070B14] border border-[#1A2740] px-2 py-1">
                <span className="text-[#6B7E99]">Pitch</span>
                <span className="text-[#FFB547] tabular-nums font-semibold">{pitchStr}</span>
              </div>
              <div className="flex items-center justify-between rounded bg-[#070B14] border border-[#1A2740] px-2 py-1">
                <span className="text-[#6B7E99] inline-flex items-center gap-0.5">
                  <Compass className="w-2.5 h-2.5" /> Hdg
                </span>
                <span className="text-[#CBD6E6] tabular-nums font-semibold">
                  {String(telemetry.headingDeg).padStart(3, '0')}°
                </span>
              </div>
              <div className="flex items-center justify-between rounded bg-[#070B14] border border-[#1A2740] px-2 py-1">
                <span className="text-[#6B7E99] inline-flex items-center gap-0.5">
                  <Radio className="w-2.5 h-2.5" /> Slant
                </span>
                <span className="text-[#C4B5FD] tabular-nums font-semibold">
                  {telemetry.satelliteSlantRangeKm != null
                    ? `${telemetry.satelliteSlantRangeKm.toLocaleString()} km`
                    : '—'}
                </span>
              </div>
            </div>

            {telemetry.satelliteElevationDeg != null && telemetry.satelliteAzimuthDeg != null && (
              <div className="flex items-center justify-between text-[10px] font-mono text-[#91A0B5] pt-1 border-t border-[#1A2740]">
                <span>Uplink Vector ({telemetry.nearestSatelliteShell})</span>
                <span className="text-[#C4B5FD] tabular-nums">
                  El {telemetry.satelliteElevationDeg.toFixed(1)}° · Az {String(telemetry.satelliteAzimuthDeg).padStart(3, '0')}°
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-lg bg-[#0B1220] border border-[#1E2E48] p-2.5 space-y-2">
            <div className="text-[11px] font-medium text-[#F4F7FC]">
              Select an international flight corridor to lock spatial coordinates &amp; altitude vectors:
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {featuredIntl.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onSelectCorridor(c.id)}
                  className="px-2 py-1.5 rounded-md bg-[#070B14] hover:bg-[#132038] border border-[#243652] hover:border-[#00D9FF]/60 font-mono text-[10px] text-[#CBD6E6] hover:text-[#00D9FF] flex items-center justify-between cursor-pointer transition-colors"
                >
                  <span className="inline-flex items-center gap-1 font-semibold">
                    {c.from}
                    <ArrowRight className="w-2.5 h-2.5 text-[#6B7E99]" />
                    {c.to}
                  </span>
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: c.hex }}
                  />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Orbital constellation telemetry table */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-mono text-[#91A0B5]">
            <span className="uppercase tracking-wider">Constellation Nodes ({satellites.length})</span>
            <span>LEO · MEO · GEO</span>
          </div>
          <div className="divide-y divide-[#1A2740] rounded-lg border border-[#1E2E48] bg-[#0B1220] overflow-hidden">
            {satellites.length === 0 ? (
              <div className="px-2.5 py-3 text-[10px] font-mono text-[#6B7E99] text-center">
                Awaiting orbital telemetry...
              </div>
            ) : (
              satellites.map((sat) => (
                <div
                  key={sat.name}
                  className={`px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10px] font-mono ${
                    sat.isLinked ? 'bg-[#00D9FF]/10' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-sm shrink-0"
                        style={{ backgroundColor: sat.colorHex }}
                      />
                      <span className={sat.isLinked ? 'text-[#00F0FF] font-semibold' : 'text-[#F4F7FC]'}>
                        {sat.name}
                      </span>
                      {sat.isLinked && (
                        <span className="px-1 rounded bg-[#00D9FF]/20 text-[#00F0FF] text-[8px] font-semibold">
                          LINK
                        </span>
                      )}
                    </div>
                    <div className="text-[9px] text-[#6B7E99] tabular-nums pl-3.5">
                      {formatLatLng(sat.lat, sat.lng)}
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="text-[#CBD6E6]">{sat.altKm.toLocaleString()} km</div>
                    <div className="text-[9px] text-[#6B7E99]">
                      {sat.slantRangeKm != null ? `${sat.slantRangeKm.toLocaleString()} km rng` : sat.shell}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
