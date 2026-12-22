import { useMemo, useState } from 'react';
import { AlertTriangle, Crosshair, Navigation, Radio, ShieldAlert } from 'lucide-react';
import type { LiveAirspaceFlight } from '../../types.ts';

interface PolarRadarScopeProps {
  airportCode: string;
  icaoCode?: string;
  radiusNm: number;
  flights: LiveAirspaceFlight[];
  onInstruct: (flight: LiveAirspaceFlight) => void;
}

interface ProjectedTarget {
  flight: LiveAirspaceFlight;
  svgX: number;
  svgY: number;
  nmX: number;
  nmY: number;
  vxEndSvgX: number;
  vxEndSvgY: number;
  color: string;
}

interface SeparationConflict {
  id: string;
  a: ProjectedTarget;
  b: ProjectedTarget;
  horizontalNm: number;
  verticalFt: number;
  severity: 'CRITICAL' | 'ADVISORY';
}

const CENTER = 280;
const MAX_R = 232;

function phaseColor(phase: LiveAirspaceFlight['flightPhase']): string {
  switch (phase) {
    case 'CLIMBING':
      return '#00D9FF';
    case 'CRUISE':
      return '#22C98A';
    case 'DESCENDING':
      return '#FFB547';
    default:
      return '#91A0B5';
  }
}

function formatAltShort(ft: number | null): string {
  if (ft === null) return '---';
  if (ft >= 1000) return `FL${Math.round(ft / 100)}`;
  return `${ft}ft`;
}

export function PolarRadarScope({
  airportCode,
  icaoCode,
  radiusNm,
  flights,
  onInstruct,
}: PolarRadarScopeProps) {
  const [selectedIcao24, setSelectedIcao24] = useState<string | null>(null);
  const [showVectorLines, setShowVectorLines] = useState(true);
  const [showConflictsOnly, setShowConflictsOnly] = useState(false);

  const projected = useMemo<ProjectedTarget[]>(() => {
    const safeRadius = Math.max(25, radiusNm);
    return flights
      .filter((f) => typeof f.distanceNm === 'number' && typeof f.bearingDeg === 'number')
      .slice(0, 80)
      .map((f) => {
        const dist = Math.min(safeRadius, Math.max(0, f.distanceNm ?? 0));
        const brgRad = ((f.bearingDeg ?? 0) * Math.PI) / 180;
        const nmX = Math.sin(brgRad) * dist;
        const nmY = Math.cos(brgRad) * dist;
        const pxScale = MAX_R / safeRadius;
        const svgX = CENTER + nmX * pxScale;
        const svgY = CENTER - nmY * pxScale;

        const hdgRad = ((f.headingDeg ?? f.bearingDeg ?? 0) * Math.PI) / 180;
        const speedLen = f.onGround
          ? 6
          : Math.max(12, Math.min(34, ((f.groundSpeedKts ?? 250) / 500) * 32));
        const vxEndSvgX = svgX + Math.sin(hdgRad) * speedLen;
        const vxEndSvgY = svgY - Math.cos(hdgRad) * speedLen;

        return {
          flight: f,
          svgX,
          svgY,
          nmX,
          nmY,
          vxEndSvgX,
          vxEndSvgY,
          color: phaseColor(f.flightPhase),
        };
      });
  }, [flights, radiusNm]);

  const conflicts = useMemo<SeparationConflict[]>(() => {
    const airborne = projected.filter((p) => !p.flight.onGround && p.flight.altitudeFt !== null);
    const list: SeparationConflict[] = [];
    for (let i = 0; i < airborne.length; i++) {
      for (let j = i + 1; j < airborne.length; j++) {
        const a = airborne[i];
        const b = airborne[j];
        const dx = a.nmX - b.nmX;
        const dy = a.nmY - b.nmY;
        const hDist = Math.hypot(dx, dy);
        const vDist = Math.abs((a.flight.altitudeFt ?? 0) - (b.flight.altitudeFt ?? 0));
        if (hDist <= 8 && vDist <= 1800) {
          list.push({
            id: `${a.flight.icao24}-${b.flight.icao24}`,
            a,
            b,
            horizontalNm: Math.round(hDist * 10) / 10,
            verticalFt: Math.round(vDist),
            severity: hDist <= 5 && vDist <= 1000 ? 'CRITICAL' : 'ADVISORY',
          });
        }
      }
    }
    return list.sort((x, y) => x.horizontalNm - y.horizontalNm).slice(0, 8);
  }, [projected]);

  const conflictTargetIds = useMemo(() => {
    const set = new Set<string>();
    for (const c of conflicts) {
      set.add(c.a.flight.icao24);
      set.add(c.b.flight.icao24);
    }
    return set;
  }, [conflicts]);

  const selectedTarget = useMemo(() => {
    if (selectedIcao24) {
      const found = projected.find((p) => p.flight.icao24 === selectedIcao24);
      if (found) return found;
    }
    return (
      projected.find((p) => !p.flight.onGround) ||
      projected[0] ||
      null
    );
  }, [projected, selectedIcao24]);

  const visibleTargets = showConflictsOnly
    ? projected.filter((p) => conflictTargetIds.has(p.flight.icao24))
    : projected;

  const etaMinutes = useMemo(() => {
    if (!selectedTarget) return null;
    const f = selectedTarget.flight;
    if (f.onGround || !f.distanceNm || !f.groundSpeedKts || f.groundSpeedKts < 40) return null;
    return Math.max(1, Math.round((f.distanceNm / f.groundSpeedKts) * 60));
  }, [selectedTarget]);

  const rings = [0.25, 0.5, 0.75, 1];

  return (
    <section
      aria-label="Live Polar Airspace Radar Scope"
      className="anx-panel rounded-2xl p-5 grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch"
    >
      {/* Left: Polar PPI Radar Display */}
      <div className="xl:col-span-7 flex flex-col justify-between gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-display font-semibold text-[#F4F7FC] flex items-center gap-2">
              <Crosshair className="w-4 h-4 text-[#00D9FF]" />
              <span>Terminal Radar Scope · {icaoCode || airportCode} ({radiusNm} NM)</span>
            </h2>
            <p className="text-xs text-[#91A0B5] mt-0.5">
              Real-time polar projection &amp; pairwise separation monitor · {projected.length} tracked targets
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowVectorLines((v) => !v)}
              className={`h-8 px-2.5 rounded-lg border text-[11px] font-mono cursor-pointer transition-colors ${
                showVectorLines
                  ? 'bg-[#00D9FF]/12 border-[#00D9FF]/45 text-[#00D9FF]'
                  : 'bg-[#070B14] border-[#1D2B44] text-[#91A0B5]'
              }`}
            >
              Vectors {showVectorLines ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => setShowConflictsOnly((v) => !v)}
              className={`h-8 px-2.5 rounded-lg border text-[11px] font-mono cursor-pointer transition-colors ${
                showConflictsOnly
                  ? 'bg-[#FFB547]/15 border-[#FFB547]/55 text-[#FFB547]'
                  : 'bg-[#070B14] border-[#1D2B44] text-[#91A0B5]'
              }`}
            >
              Conflicts ({conflicts.length})
            </button>
          </div>
        </div>

        <div className="relative rounded-xl bg-[#050911] border border-[#1D2B44] p-3 flex items-center justify-center overflow-hidden">
          <svg
            viewBox="0 0 560 560"
            className="w-full max-w-[490px] aspect-square select-none"
            role="img"
            aria-label={`Airspace radar scope centered on ${airportCode}`}
          >
            <defs>
              <radialGradient id="anxRadarBg" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#0E1D34" stopOpacity="0.95" />
                <stop offset="70%" stopColor="#08111F" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#050911" stopOpacity="1" />
              </radialGradient>
              <linearGradient id="anxSweepBeam" x1="50%" y1="50%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#00D9FF" stopOpacity="0.26" />
                <stop offset="100%" stopColor="#00D9FF" stopOpacity="0" />
              </linearGradient>
            </defs>

            <circle cx={CENTER} cy={CENTER} r={MAX_R} fill="url(#anxRadarBg)" stroke="#1D2B44" strokeWidth="1.5" />

            {/* Crosshairs */}
            <line x1={CENTER} y1={CENTER - MAX_R} x2={CENTER} y2={CENTER + MAX_R} stroke="#192842" strokeWidth="1" />
            <line x1={CENTER - MAX_R} y1={CENTER} x2={CENTER + MAX_R} y2={CENTER} stroke="#192842" strokeWidth="1" />
            <line
              x1={CENTER - MAX_R * 0.707}
              y1={CENTER - MAX_R * 0.707}
              x2={CENTER + MAX_R * 0.707}
              y2={CENTER + MAX_R * 0.707}
              stroke="#142035"
              strokeDasharray="4 6"
            />
            <line
              x1={CENTER + MAX_R * 0.707}
              y1={CENTER - MAX_R * 0.707}
              x2={CENTER - MAX_R * 0.707}
              y2={CENTER + MAX_R * 0.707}
              stroke="#142035"
              strokeDasharray="4 6"
            />

            {/* Range rings */}
            {rings.map((frac) => {
              const r = MAX_R * frac;
              const labelNm = Math.round(radiusNm * frac);
              return (
                <g key={frac}>
                  <circle
                    cx={CENTER}
                    cy={CENTER}
                    r={r}
                    fill="none"
                    stroke={frac === 1 ? '#2B3F63' : '#182840'}
                    strokeDasharray={frac < 1 ? '3 5' : undefined}
                  />
                  <text
                    x={CENTER + 5}
                    y={CENTER - r + 13}
                    fill="#6B7E99"
                    fontSize="10"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {labelNm}NM
                  </text>
                </g>
              );
            })}

            {/* Rotating sweep sector */}
            <g className="anx-radar-sweep" style={{ transformOrigin: `${CENTER}px ${CENTER}px` }}>
              <path
                d={`M ${CENTER} ${CENTER} L ${CENTER} ${CENTER - MAX_R} A ${MAX_R} ${MAX_R} 0 0 1 ${
                  CENTER + MAX_R * 0.34
                } ${CENTER - MAX_R * 0.94} Z`}
                fill="url(#anxSweepBeam)"
              />
              <line
                x1={CENTER}
                y1={CENTER}
                x2={CENTER}
                y2={CENTER - MAX_R}
                stroke="#00D9FF"
                strokeOpacity="0.45"
                strokeWidth="1.2"
              />
            </g>

            {/* Cardinal markers */}
            <text x={CENTER} y={CENTER - MAX_R - 10} textAnchor="middle" fill="#91A0B5" fontSize="11" fontFamily="IBM Plex Mono, monospace">
              N 000°
            </text>
            <text x={CENTER + MAX_R + 8} y={CENTER + 4} textAnchor="start" fill="#91A0B5" fontSize="11" fontFamily="IBM Plex Mono, monospace">
              E
            </text>
            <text x={CENTER} y={CENTER + MAX_R + 18} textAnchor="middle" fill="#91A0B5" fontSize="11" fontFamily="IBM Plex Mono, monospace">
              S 180°
            </text>
            <text x={CENTER - MAX_R - 8} y={CENTER + 4} textAnchor="end" fill="#91A0B5" fontSize="11" fontFamily="IBM Plex Mono, monospace">
              W
            </text>

            {/* Pairwise separation conflict arcs */}
            {conflicts.map((c) => (
              <g key={c.id}>
                <line
                  x1={c.a.svgX}
                  y1={c.a.svgY}
                  x2={c.b.svgX}
                  y2={c.b.svgY}
                  stroke={c.severity === 'CRITICAL' ? '#FF5268' : '#FFB547'}
                  strokeWidth="1.5"
                  strokeDasharray="4 3"
                />
                <text
                  x={(c.a.svgX + c.b.svgX) / 2}
                  y={(c.a.svgY + c.b.svgY) / 2 - 4}
                  textAnchor="middle"
                  fill={c.severity === 'CRITICAL' ? '#FF98A5' : '#FFD796'}
                  fontSize="9"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {c.horizontalNm}NM / {c.verticalFt}ft
                </text>
              </g>
            ))}

            {/* Center Hub Airport */}
            <circle cx={CENTER} cy={CENTER} r="5" fill="#2785FF" stroke="#F4F7FC" strokeWidth="1.5" />
            <text
              x={CENTER + 9}
              y={CENTER + 4}
              fill="#F4F7FC"
              fontSize="11"
              fontWeight="600"
              fontFamily="IBM Plex Mono, monospace"
            >
              {airportCode}
            </text>

            {/* Live Aircraft Blips */}
            {visibleTargets.map((t) => {
              const isSelected = selectedTarget?.flight.icao24 === t.flight.icao24;
              const inConflict = conflictTargetIds.has(t.flight.icao24);
              return (
                <g
                  key={t.flight.icao24}
                  onClick={() => setSelectedIcao24(t.flight.icao24)}
                  className="cursor-pointer"
                >
                  {isSelected && (
                    <circle
                      cx={t.svgX}
                      cy={t.svgY}
                      r="12"
                      fill="none"
                      stroke="#00D9FF"
                      strokeWidth="1.4"
                      strokeDasharray="3 2"
                    />
                  )}
                  {inConflict && (
                    <circle
                      cx={t.svgX}
                      cy={t.svgY}
                      r="9"
                      fill="none"
                      stroke="#FF5268"
                      strokeWidth="1.2"
                    />
                  )}
                  {showVectorLines && !t.flight.onGround && (
                    <line
                      x1={t.svgX}
                      y1={t.svgY}
                      x2={t.vxEndSvgX}
                      y2={t.vxEndSvgY}
                      stroke={t.color}
                      strokeOpacity="0.75"
                      strokeWidth="1.4"
                    />
                  )}
                  <circle
                    cx={t.svgX}
                    cy={t.svgY}
                    r={isSelected ? 4.5 : 3.4}
                    fill={t.color}
                    stroke="#050911"
                    strokeWidth="1"
                  />
                  <text
                    x={t.svgX + 6}
                    y={t.svgY - 3}
                    fill={isSelected ? '#FFFFFF' : '#CBD6E6'}
                    fontSize="9.5"
                    fontWeight={isSelected ? '600' : '400'}
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {t.flight.callsign}
                  </text>
                  <text
                    x={t.svgX + 6}
                    y={t.svgY + 7}
                    fill="#6B7E99"
                    fontSize="8.5"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {formatAltShort(t.flight.altitudeFt)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] font-mono text-[#91A0B5]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#00D9FF]" /> Climbing
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#22C98A]" /> Cruise
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#FFB547]" /> Descending
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#91A0B5]" /> Ground
          </span>
        </div>
      </div>

      {/* Right: Target Lock Telemetry & Pairwise CPA Conflict Watch */}
      <div className="xl:col-span-5 flex flex-col gap-4">
        <div className="rounded-xl bg-[#070B14] border border-[#1D2B44] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#1D2B44]">
            <span className="text-xs font-display font-semibold text-[#F4F7FC]">
              Selected Radar Target
            </span>
            {selectedTarget && (
              <span className="text-[11px] font-mono text-[#00D9FF]">
                {selectedTarget.flight.sourceFeed} · {selectedTarget.flight.icao24.toUpperCase()}
              </span>
            )}
          </div>

          {selectedTarget ? (
            <>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-lg font-mono font-semibold text-[#F4F7FC]">
                    {selectedTarget.flight.callsign}
                  </div>
                  <div className="text-xs text-[#91A0B5]">
                    {selectedTarget.flight.aircraftType || 'Unknown Type'} ·{' '}
                    {selectedTarget.flight.registration || selectedTarget.flight.originCountry}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onInstruct(selectedTarget.flight)}
                  className="h-9 px-3.5 rounded-lg bg-[#00D9FF]/15 hover:bg-[#00D9FF]/25 border border-[#00D9FF]/50 text-xs font-semibold text-[#00D9FF] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Radio className="w-3.5 h-3.5" />
                  <span>Instruct</span>
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2.5 pt-2 text-xs font-mono tabular-nums">
                <div className="p-2.5 rounded-lg bg-[#0D1422] border border-[#1D2B44]">
                  <span className="block text-[10px] text-[#91A0B5]">Altitude</span>
                  <span className="text-[#F4F7FC] font-semibold">
                    {formatAltShort(selectedTarget.flight.altitudeFt)}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-[#0D1422] border border-[#1D2B44]">
                  <span className="block text-[10px] text-[#91A0B5]">Ground Speed</span>
                  <span className="text-[#00D9FF] font-semibold">
                    {selectedTarget.flight.groundSpeedKts ?? '—'} kt
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-[#0D1422] border border-[#1D2B44]">
                  <span className="block text-[10px] text-[#91A0B5]">Heading</span>
                  <span className="text-[#F4F7FC] font-semibold inline-flex items-center gap-1">
                    <Navigation
                      className="w-3 h-3 text-[#00D9FF]"
                      style={{ transform: `rotate(${selectedTarget.flight.headingDeg ?? 0}deg)` }}
                    />
                    {selectedTarget.flight.headingDeg ?? '—'}°
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-[#0D1422] border border-[#1D2B44]">
                  <span className="block text-[10px] text-[#91A0B5]">Range / Brg</span>
                  <span className="text-[#F4F7FC] font-semibold">
                    {selectedTarget.flight.distanceNm ?? '—'}NM · {selectedTarget.flight.bearingDeg ?? '—'}°
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-[#0D1422] border border-[#1D2B44]">
                  <span className="block text-[10px] text-[#91A0B5]">Est. Threshold</span>
                  <span className="text-[#22C98A] font-semibold">
                    {etaMinutes !== null ? `~${etaMinutes} min` : selectedTarget.flight.onGround ? 'GND' : '—'}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-[#0D1422] border border-[#1D2B44]">
                  <span className="block text-[10px] text-[#91A0B5]">Squawk / V/S</span>
                  <span className="text-[#CBD6E6] font-semibold">
                    {selectedTarget.flight.squawk || '----'} · {selectedTarget.flight.verticalRateFpm ?? 0}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <p className="text-xs text-[#91A0B5] py-4">
              Waiting for airborne transponder tracks within {radiusNm} NM...
            </p>
          )}
        </div>

        {/* Pairwise Separation Conflict Analyzer */}
        <div className="flex-1 rounded-xl bg-[#070B14] border border-[#1D2B44] p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#1D2B44]">
            <span className="text-xs font-display font-semibold text-[#F4F7FC] flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-[#FFB547]" />
              <span>Separation Proximity Monitor</span>
            </span>
            <span className="text-[11px] font-mono text-[#91A0B5] tabular-nums">
              {conflicts.length} alert{conflicts.length === 1 ? '' : 's'}
            </span>
          </div>

          {conflicts.length === 0 ? (
            <div className="text-xs text-[#91A0B5] py-4 leading-relaxed">
              All airborne pairs maintain ≥ 8 NM lateral or ≥ 1,800 ft vertical separation within {radiusNm} NM.
            </div>
          ) : (
            <ul className="space-y-2 max-h-[210px] overflow-y-auto pr-1">
              {conflicts.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedIcao24(c.a.flight.icao24)}
                    className="w-full text-left p-2.5 rounded-lg bg-[#0D1422] hover:bg-[#162338] border border-[#1D2B44] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          c.severity === 'CRITICAL' ? 'text-[#FF5268]' : 'text-[#FFB547]'
                        }`}
                      >
                        <AlertTriangle className="w-3 h-3" />
                        <span>{c.severity}</span>
                      </span>
                      <span className="text-[#CBD6E6] tabular-nums">
                        {c.horizontalNm} NM · {c.verticalFt} ft
                      </span>
                    </div>
                    <div className="mt-1 text-xs font-mono text-[#F4F7FC]">
                      {c.a.flight.callsign} ({formatAltShort(c.a.flight.altitudeFt)}) ↔{' '}
                      {c.b.flight.callsign} ({formatAltShort(c.b.flight.altitudeFt)})
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
