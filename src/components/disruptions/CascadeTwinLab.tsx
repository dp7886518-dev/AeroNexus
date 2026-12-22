import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  GitBranch,
  IndianRupee,
  Plane,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Users,
  Zap,
} from 'lucide-react';
import { api, ApiError } from '../../lib/api.ts';
import type {
  CascadeMitigationOption,
  CascadeRippleNode,
  CascadeSimulationResult,
  FlightRecord,
} from '../../types.ts';
import { useToast } from '../common/ToastProvider.tsx';

interface CascadeTwinLabProps {
  airportCode: string;
  flights: FlightRecord[];
  canMutate: boolean;
  onDataChanged: () => void;
}

function nodeToneClass(sev: CascadeRippleNode['severity']): string {
  if (sev === 'CRITICAL') return 'border-[#FF5268]/55 bg-[#FF5268]/10 text-[#FF98A5]';
  if (sev === 'WARNING') return 'border-[#FFB547]/55 bg-[#FFB547]/10 text-[#FFD796]';
  return 'border-[#22C98A]/45 bg-[#22C98A]/8 text-[#96F0CA]';
}

function nodeKindIcon(kind: CascadeRippleNode['kind']) {
  switch (kind) {
    case 'FLIGHT':
    case 'TAIL':
      return <Plane className="w-3.5 h-3.5 shrink-0" />;
    case 'GATE':
      return <GitBranch className="w-3.5 h-3.5 shrink-0" />;
    case 'CREW':
    case 'PAX':
      return <Users className="w-3.5 h-3.5 shrink-0" />;
    case 'BAGGAGE':
    default:
      return <ShieldAlert className="w-3.5 h-3.5 shrink-0" />;
  }
}

export function CascadeTwinLab({
  airportCode,
  flights,
  canMutate,
  onDataChanged,
}: CascadeTwinLabProps) {
  const { notify } = useToast();
  const activeFlights = flights.filter((f) => f.status !== 'CANCELLED');

  const [targetFlightId, setTargetFlightId] = useState<string>('');
  const [addedDelayMinutes, setAddedDelayMinutes] = useState<number>(45);
  const [runwayCapacityPct, setRunwayCapacityPct] = useState<number>(100);
  const [closedGatesCount, setClosedGatesCount] = useState<number>(0);

  const [result, setResult] = useState<CascadeSimulationResult | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);

  useEffect(() => {
    if (activeFlights.length > 0 && !activeFlights.some((f) => f.id === targetFlightId)) {
      const delayed = [...activeFlights].sort((a, b) => b.delay_minutes - a.delay_minutes)[0];
      setTargetFlightId(delayed?.id || activeFlights[0].id);
    }
  }, [airportCode, activeFlights, targetFlightId]);

  const runCounterfactual = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.simulateCascade(airportCode, {
        targetFlightId: targetFlightId || undefined,
        addedDelayMinutes,
        runwayCapacityPct,
        closedGatesCount,
      });
      setResult(res);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Unable to compute cascade propagation.', 'error');
    } finally {
      setLoading(false);
    }
  }, [airportCode, targetFlightId, addedDelayMinutes, runwayCapacityPct, closedGatesCount, notify]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void runCounterfactual();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [runCounterfactual]);

  async function handleApplyMitigation(opt: CascadeMitigationOption) {
    setApplyingId(opt.id);
    try {
      const res = await api.applyCascadeMitigation(airportCode, {
        type: opt.type,
        flightId: opt.payload.flightId,
        newGateCode: opt.payload.newGateCode,
        crewId: opt.payload.crewId,
        targetDelayMinutes: opt.payload.targetDelayMinutes,
      });
      notify(res.summary, 'success');
      onDataChanged();
      await runCounterfactual();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to apply mitigation.', 'error');
    } finally {
      setApplyingId(null);
    }
  }

  return (
    <section
      aria-label="Counterfactual Cascade Ripple Lab"
      className="anx-panel rounded-2xl p-6 space-y-5"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-[#1D2B44]">
        <div>
          <div className="text-[11px] font-mono text-[#00D9FF]">
            Counterfactual Ripple Engine · {airportCode}
          </div>
          <h2 className="mt-1 text-lg font-display font-semibold text-[#F4F7FC] flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[#00D9FF]" />
            <span>Propagation Ripple &amp; Financial Exposure Simulator</span>
          </h2>
          <p className="mt-0.5 text-xs text-[#91A0B5]">
            Test flight delays, runway throttling, or gate closures before they happen—and apply surgical mitigations directly to operations.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void runCounterfactual()}
          disabled={loading}
          className="h-9 px-3.5 rounded-lg bg-[#0D1422] hover:bg-[#162338] border border-[#2B3F63] text-xs font-medium text-[#00D9FF] inline-flex items-center gap-1.5 cursor-pointer shrink-0 self-start lg:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Recompute Graph</span>
        </button>
      </div>

      {/* Controls Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="p-3.5 rounded-xl bg-[#070B14] border border-[#1D2B44] space-y-2">
          <label htmlFor="cascade-flight-select" className="block text-[11px] font-mono text-[#91A0B5]">
            Trigger Flight
          </label>
          <select
            id="cascade-flight-select"
            value={targetFlightId}
            onChange={(e) => setTargetFlightId(e.target.value)}
            className="w-full h-9 px-2.5 rounded-lg bg-[#0D1422] border border-[#1D2B44] text-xs font-mono text-[#F4F7FC] focus:outline-none focus:border-[#00D9FF]"
          >
            {activeFlights.map((f) => (
              <option key={f.id} value={f.id}>
                {f.flight_number} · {f.origin_code}→{f.destination_code} ({f.delay_minutes > 0 ? `+${f.delay_minutes}m` : f.status})
              </option>
            ))}
          </select>
        </div>

        <div className="p-3.5 rounded-xl bg-[#070B14] border border-[#1D2B44] space-y-2">
          <div className="flex items-center justify-between text-[11px] font-mono">
            <span className="text-[#91A0B5]">Added Inbound Delay</span>
            <span className="text-[#FFB547] font-semibold tabular-nums">+{addedDelayMinutes} min</span>
          </div>
          <input
            type="range"
            min={0}
            max={180}
            step={5}
            value={addedDelayMinutes}
            aria-label="Added inbound delay minutes"
            onChange={(e) => setAddedDelayMinutes(Number(e.target.value))}
            className="w-full accent-[#FFB547] cursor-pointer"
          />
        </div>

        <div className="p-3.5 rounded-xl bg-[#070B14] border border-[#1D2B44] space-y-2">
          <div className="flex items-center justify-between text-[11px] font-mono">
            <span className="text-[#91A0B5]">Runway Acceptance</span>
            <span className="text-[#00D9FF] font-semibold tabular-nums">{runwayCapacityPct}%</span>
          </div>
          <input
            type="range"
            min={40}
            max={100}
            step={10}
            value={runwayCapacityPct}
            aria-label="Runway acceptance percentage"
            onChange={(e) => setRunwayCapacityPct(Number(e.target.value))}
            className="w-full accent-[#00D9FF] cursor-pointer"
          />
        </div>

        <div className="p-3.5 rounded-xl bg-[#070B14] border border-[#1D2B44] space-y-2">
          <div className="flex items-center justify-between text-[11px] font-mono">
            <span className="text-[#91A0B5]">Gates Out of Service</span>
            <span className="text-[#FF5268] font-semibold tabular-nums">{closedGatesCount} stands</span>
          </div>
          <input
            type="range"
            min={0}
            max={5}
            step={1}
            value={closedGatesCount}
            aria-label="Closed gates count"
            onChange={(e) => setClosedGatesCount(Number(e.target.value))}
            className="w-full accent-[#FF5268] cursor-pointer"
          />
        </div>
      </div>

      {result && result.baselineFlight && (
        <>
          {/* Exposure Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs font-mono tabular-nums">
            <div className="p-3 rounded-xl bg-[#070B14] border border-[#1D2B44]">
              <span className="text-[10px] text-[#91A0B5] block">Projected Delay</span>
              <span className="mt-1 block text-base font-semibold text-[#FFB547]">
                +{result.baselineFlight.simulatedTotalDelayMinutes}m
              </span>
            </div>
            <div className="p-3 rounded-xl bg-[#070B14] border border-[#1D2B44]">
              <span className="text-[10px] text-[#91A0B5] block">Downstream Hits</span>
              <span className="mt-1 block text-base font-semibold text-[#F4F7FC]">
                {result.metrics.downstreamFlightsHit} legs
              </span>
            </div>
            <div className="p-3 rounded-xl bg-[#070B14] border border-[#1D2B44]">
              <span className="text-[10px] text-[#91A0B5] block">Misconnect Risk</span>
              <span className="mt-1 block text-base font-semibold text-[#00D9FF]">
                {result.metrics.missedConnectionsCount} pax
              </span>
            </div>
            <div className="p-3 rounded-xl bg-[#070B14] border border-[#1D2B44]">
              <span className="text-[10px] text-[#91A0B5] block">FDTL Crew Breaches</span>
              <span
                className={`mt-1 block text-base font-semibold ${
                  result.metrics.fdtlCrewBreachesCount > 0 ? 'text-[#FF5268]' : 'text-[#22C98A]'
                }`}
              >
                {result.metrics.fdtlCrewBreachesCount}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-[#070B14] border border-[#1D2B44]">
              <span className="text-[10px] text-[#91A0B5] block">Care Exposure</span>
              <span className="mt-1 inline-flex items-center text-base font-semibold text-[#FF5268]">
                <IndianRupee className="w-3.5 h-3.5 mr-0.5" />
                {(result.metrics.estimatedExposureInr / 1000).toFixed(0)}k
              </span>
            </div>
            <div className="p-3 rounded-xl bg-[#070B14] border border-[#1D2B44]">
              <span className="text-[10px] text-[#91A0B5] block">Recoverable</span>
              <span className="mt-1 inline-flex items-center text-base font-semibold text-[#22C98A]">
                <IndianRupee className="w-3.5 h-3.5 mr-0.5" />
                {(result.metrics.recoverableInr / 1000).toFixed(0)}k
              </span>
            </div>
          </div>

          {/* Propagation Ripple Nodes + One-Click Actionable Mitigations */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            <div className="xl:col-span-7 rounded-xl bg-[#070B14] border border-[#1D2B44] p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-display font-semibold text-[#F4F7FC]">
                  Dependency Ripple Chain
                </span>
                <span className="font-mono text-[11px] text-[#91A0B5]">
                  {result.nodes.length} entities · {result.edges.length} causal links
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {result.nodes.map((node) => (
                  <div
                    key={node.id}
                    className={`rounded-lg border p-3 ${nodeToneClass(node.severity)}`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono opacity-85">
                      <span className="inline-flex items-center gap-1">
                        {nodeKindIcon(node.kind)}
                        <span>{node.kind}</span>
                      </span>
                      <span>{node.severity}</span>
                    </div>
                    <div className="mt-1.5 font-mono text-xs font-semibold text-[#F4F7FC] truncate">
                      {node.label}
                    </div>
                    <div className="mt-0.5 text-[11px] opacity-90 truncate">{node.sublabel}</div>
                  </div>
                ))}
              </div>

              {result.edges.length > 0 && (
                <div className="pt-2 border-t border-[#1D2B44] flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] font-mono text-[#91A0B5]">
                  {result.edges.slice(0, 6).map((edge, idx) => {
                    const fromNode = result.nodes.find((n) => n.id === edge.from);
                    const toNode = result.nodes.find((n) => n.id === edge.to);
                    return (
                      <span key={idx} className="inline-flex items-center gap-1">
                        <span className="text-[#CBD6E6]">{fromNode?.label || edge.from}</span>
                        <ArrowRight className="w-3 h-3 text-[#00D9FF]" />
                        <span className="text-[#CBD6E6]">{toNode?.label || edge.to}</span>
                        <span className="text-[#6B7E99]">({edge.reason})</span>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="xl:col-span-5 rounded-xl bg-[#070B14] border border-[#1D2B44] p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-display font-semibold text-[#F4F7FC] flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-[#22C98A]" />
                  <span>Surgical Mitigation Actions</span>
                </span>
                <span className="font-mono text-[11px] text-[#22C98A]">
                  {result.mitigations.length} ready
                </span>
              </div>

              {result.mitigations.length === 0 ? (
                <div className="text-xs text-[#91A0B5] py-4 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#FFB547]" />
                  <span>No automated stand/crew swaps required under current parameters.</span>
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {result.mitigations.map((opt) => (
                    <li
                      key={opt.id}
                      className="rounded-lg bg-[#0D1422] border border-[#1D2B44] p-3 flex flex-col gap-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#F4F7FC]">{opt.title}</div>
                          <div className="text-[11px] text-[#91A0B5] mt-0.5 leading-relaxed">
                            {opt.detail}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#1D2B44]/80 text-[11px] font-mono">
                        <span className="text-[#22C98A] tabular-nums">
                          -{opt.estimatedMinutesSaved}m · Saves ₹{(opt.estimatedCostSavedInr / 1000).toFixed(0)}k
                        </span>
                        {canMutate && (
                          <button
                            type="button"
                            disabled={applyingId !== null}
                            onClick={() => void handleApplyMitigation(opt)}
                            className="h-7 px-2.5 rounded-md bg-[#22C98A]/15 hover:bg-[#22C98A]/25 border border-[#22C98A]/45 text-[#22C98A] font-sans font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>{applyingId === opt.id ? 'Applying...' : 'Apply Now'}</span>
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
