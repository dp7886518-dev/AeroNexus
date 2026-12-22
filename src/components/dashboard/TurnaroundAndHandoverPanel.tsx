import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  FileSignature,
  RefreshCw,
  X,
} from 'lucide-react';
import { api, ApiError } from '../../lib/api.ts';
import { formatIstDateTime } from '../../lib/time.ts';
import type { ShiftBriefingPayload, UserProfile } from '../../types.ts';
import { useToast } from '../common/ToastProvider.tsx';

interface TurnaroundAndHandoverPanelProps {
  airportCode: string;
  user?: UserProfile;
  refreshTrigger?: string;
}

function slackClass(state: 'NOMINAL' | 'TIGHT' | 'CRITICAL'): string {
  if (state === 'CRITICAL') return 'text-[#FF5268]';
  if (state === 'TIGHT') return 'text-[#FFB547]';
  return 'text-[#22C98A]';
}

function stageBarColor(status: 'DONE' | 'ACTIVE' | 'DELAYED' | 'QUEUED'): string {
  if (status === 'DONE') return 'bg-[#22C98A]';
  if (status === 'ACTIVE') return 'bg-[#00D9FF]';
  if (status === 'DELAYED') return 'bg-[#FF5268]';
  return 'bg-[#2B3F63]';
}

export function TurnaroundAndHandoverPanel({
  airportCode,
  refreshTrigger,
}: TurnaroundAndHandoverPanelProps) {
  const { notify } = useToast();
  const [briefing, setBriefing] = useState<ShiftBriefingPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [handoverOpen, setHandoverOpen] = useState(false);
  const [shiftLabel, setShiftLabel] = useState('Day Watch -> Evening Watch');
  const [note, setNote] = useState('');
  const [signing, setSigning] = useState(false);

  const loadBriefing = useCallback(async () => {
    if (!airportCode) return;
    setLoading(true);
    try {
      const res = await api.getShiftBriefing(airportCode);
      setBriefing(res);
    } catch {
      // non-fatal
    } finally {
      setLoading(false);
    }
  }, [airportCode]);

  useEffect(() => {
    void loadBriefing();
  }, [loadBriefing, refreshTrigger]);

  function copyBriefText() {
    if (!briefing) return;
    const lines = [
      `AERONEXUS AOCC SHIFT BRIEFING · ${briefing.airportCode} (${briefing.icaoCode})`,
      `Compiled IST: ${formatIstDateTime(briefing.generatedAt)}`,
      `Weather: ${briefing.weatherSummary.flightCategory} · ${briefing.weatherSummary.rawMetar || briefing.weatherSummary.windLabel}`,
      `Flights: ${briefing.watchMetrics.totalFlights} total / ${briefing.watchMetrics.delayedFlights} delayed`,
      `Disruptions: ${briefing.watchMetrics.activeDisruptions} open (${briefing.watchMetrics.criticalDisruptions} critical)`,
      `Pending AI Approvals: ${briefing.watchMetrics.pendingRecoveryPlans} · Unacked ATC Clearances: ${briefing.watchMetrics.unackedInstructions}`,
      `Transfer-Risk Bags: ${briefing.watchMetrics.transferRiskBags} · Crew FDTL Tight: ${briefing.watchMetrics.fdtlNearLimitCrew}`,
      note ? `Supervisor Note: ${note}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    void navigator.clipboard.writeText(lines).then(() => {
      notify('Shift briefing copied to clipboard.', 'success');
    });
  }

  async function handleSignHandover() {
    if (!briefing) return;
    setSigning(true);
    try {
      const res = await api.signShiftHandover(airportCode, {
        shiftLabel: shiftLabel.trim() || 'AOCC Watch Shift',
        note: note.trim() || 'All active disruptions and turnaround risks verified on handover.',
      });
      notify(`Shift handover signed by ${res.signedBy}`, 'success');
      setHandoverOpen(false);
      setNote('');
      await loadBriefing();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Unable to sign handover log.', 'error');
    } finally {
      setSigning(false);
    }
  }

  return (
    <>
      <section
        aria-label="Turnaround critical-path and AOCC shift watch"
        className="anx-panel rounded-2xl p-5 lg:p-6 space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-[#1D2B44]">
          <div>
            <div className="text-[11px] font-mono text-[#00D9FF]">
              Turnaround Critical Path &amp; Watch Handover · {airportCode}
            </div>
            <h2 className="mt-1 text-base font-display font-semibold text-[#F4F7FC] flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#00D9FF]" />
              <span>Gate Turnaround Butterfly Matrix</span>
            </h2>
            <p className="mt-0.5 text-xs text-[#91A0B5]">
              Live turn-time slack across Deplane, Fuel &amp; Clean, Baggage, and Boarding stages with watch-supervisor briefing sign-off.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadBriefing()}
              disabled={loading}
              className="h-9 px-3 rounded-lg bg-[#0D1422] hover:bg-[#162338] border border-[#1D2B44] text-xs font-medium text-[#CBD6E6] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#00D9FF]' : ''}`} />
              <span>Refresh Watch</span>
            </button>
            <button
              type="button"
              onClick={() => setHandoverOpen(true)}
              className="h-9 px-3.5 rounded-lg bg-[#2785FF]/15 hover:bg-[#2785FF]/25 border border-[#2785FF]/50 text-xs font-semibold text-[#7AAEFF] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FileSignature className="w-3.5 h-3.5" />
              <span>Shift Handover Brief</span>
            </button>
          </div>
        </div>

        {loading && !briefing ? (
          <div className="h-44 rounded-xl anx-skeleton border border-[#1D2B44]" />
        ) : briefing ? (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Turnaround Stage Bars */}
            <div className="xl:col-span-8 space-y-2.5">
              {briefing.turnarounds.length === 0 ? (
                <div className="p-6 rounded-xl bg-[#070B14] border border-[#1D2B44] text-xs text-[#91A0B5]">
                  No active turnaround movements scheduled for {airportCode}.
                </div>
              ) : (
                briefing.turnarounds.slice(0, 6).map((t) => {
                  const totalDur = Math.max(
                    1,
                    t.stages.reduce((acc, s) => acc + s.durationMin, 0)
                  );
                  return (
                    <div
                      key={t.flightId}
                      className="rounded-xl bg-[#070B14] border border-[#1D2B44] px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3"
                    >
                      <div className="sm:w-44 shrink-0">
                        <div className="flex items-center gap-2 font-mono text-xs">
                          <span className="font-semibold text-[#F4F7FC]">{t.flightNumber}</span>
                          <span className="text-[#91A0B5]">{t.gateCode || 'TBD'}</span>
                        </div>
                        <div className="text-[11px] font-mono text-[#6B7E99] truncate">
                          {t.route} · {t.scheduledTime}
                        </div>
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#0D1422] gap-0.5">
                          {t.stages.map((st) => (
                            <div
                              key={st.name}
                              title={`${st.name}: ${st.durationMin}m (${st.status})`}
                              style={{ width: `${(st.durationMin / totalDur) * 100}%` }}
                              className={`h-full ${stageBarColor(st.status)} transition-all`}
                            />
                          ))}
                        </div>
                        <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono text-[#91A0B5]">
                          <span>Deplane → Fuel → Bags → Board</span>
                          <span className="tabular-nums">
                            {t.projectedTurnaroundMin}m / {t.turnaroundTargetMin}m std
                          </span>
                        </div>
                      </div>

                      <div className="sm:w-28 text-left sm:text-right font-mono text-xs tabular-nums shrink-0">
                        <span className={`font-semibold ${slackClass(t.slackState)}`}>
                          {t.slackMinutes >= 0 ? `+${t.slackMinutes}m slack` : `${t.slackMinutes}m deficit`}
                        </span>
                        <span className="block text-[10px] text-[#6B7E99]">{t.slackState}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Watch Readiness Digest */}
            <div className="xl:col-span-4 rounded-xl bg-[#070B14] border border-[#1D2B44] p-4 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs pb-2 border-b border-[#1D2B44]">
                  <span className="font-display font-semibold text-[#F4F7FC] flex items-center gap-1.5">
                    <ClipboardCheck className="w-4 h-4 text-[#22C98A]" />
                    <span>AOCC Watch Checkpoints</span>
                  </span>
                  <span className="font-mono text-[11px] text-[#00D9FF]">
                    {briefing.weatherSummary.flightCategory}
                  </span>
                </div>

                <dl className="space-y-2 text-xs font-mono tabular-nums">
                  <div className="flex items-center justify-between">
                    <dt className="text-[#91A0B5]">Pending AI Plans</dt>
                    <dd className={briefing.watchMetrics.pendingRecoveryPlans > 0 ? 'text-[#FFB547] font-semibold' : 'text-[#22C98A]'}>
                      {briefing.watchMetrics.pendingRecoveryPlans} awaiting sign-off
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[#91A0B5]">Unacked ATC Clearances</dt>
                    <dd className={briefing.watchMetrics.unackedInstructions > 0 ? 'text-[#00D9FF] font-semibold' : 'text-[#91A0B5]'}>
                      {briefing.watchMetrics.unackedInstructions} open
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[#91A0B5]">Transfer-Risk Bags</dt>
                    <dd className={briefing.watchMetrics.transferRiskBags > 0 ? 'text-[#FF5268] font-semibold' : 'text-[#22C98A]'}>
                      {briefing.watchMetrics.transferRiskBags} bags
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[#91A0B5]">Crew FDTL Tight (&le;2h)</dt>
                    <dd className={briefing.watchMetrics.fdtlNearLimitCrew > 0 ? 'text-[#FFB547] font-semibold' : 'text-[#22C98A]'}>
                      {briefing.watchMetrics.fdtlNearLimitCrew} crew
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="pt-3 border-t border-[#1D2B44] text-[11px] space-y-1">
                <div className="text-[#91A0B5] font-mono">Last Watch Sign-Off</div>
                {briefing.lastHandover ? (
                  <div className="text-[#CBD6E6]">
                    <span className="font-mono text-[#22C98A]">{briefing.lastHandover.actorEmail}</span>{' '}
                    · {formatIstDateTime(briefing.lastHandover.createdAt)}
                  </div>
                ) : (
                  <div className="text-[#6B7E99]">No shift handover logged for {airportCode} yet.</div>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {/* Official Shift Handover Sign-Off Modal */}
      {handoverOpen && briefing && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Official AOCC Shift Handover Briefing"
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-2xl rounded-2xl anx-overlay-surface overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-[#1D2B44] flex items-center justify-between">
              <div>
                <div className="text-[11px] font-mono text-[#00D9FF]">
                  {briefing.airportCode} / {briefing.icaoCode} · Watch Supervisor Log
                </div>
                <h3 className="text-base font-display font-semibold text-[#F4F7FC]">
                  AOCC Shift Handover Briefing
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setHandoverOpen(false)}
                aria-label="Close handover briefing"
                className="w-8 h-8 rounded-lg border border-[#1D2B44] flex items-center justify-center text-[#91A0B5] hover:text-[#F4F7FC] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-[#070B14] border border-[#1D2B44] font-mono space-y-1">
                <div className="text-[#91A0B5]">LIVE METAR / WEATHER</div>
                <div className="text-[#F4F7FC]">
                  {briefing.weatherSummary.flightCategory} ·{' '}
                  {briefing.weatherSummary.rawMetar || briefing.weatherSummary.windLabel}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
                <div className="p-3 rounded-lg bg-[#070B14] border border-[#1D2B44]">
                  <span className="text-[10px] text-[#91A0B5] block">Delayed</span>
                  <span className="text-sm font-semibold text-[#FFB547]">
                    {briefing.watchMetrics.delayedFlights} / {briefing.watchMetrics.totalFlights}
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-[#070B14] border border-[#1D2B44]">
                  <span className="text-[10px] text-[#91A0B5] block">Disruptions</span>
                  <span className="text-sm font-semibold text-[#FF5268]">
                    {briefing.watchMetrics.activeDisruptions} open
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-[#070B14] border border-[#1D2B44]">
                  <span className="text-[10px] text-[#91A0B5] block">Pending Plans</span>
                  <span className="text-sm font-semibold text-[#00D9FF]">
                    {briefing.watchMetrics.pendingRecoveryPlans}
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-[#070B14] border border-[#1D2B44]">
                  <span className="text-[10px] text-[#91A0B5] block">Open Stands</span>
                  <span className="text-sm font-semibold text-[#22C98A]">
                    {briefing.watchMetrics.availableGates} / {briefing.watchMetrics.totalGates}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <label htmlFor="shift-label-input" className="block text-[#91A0B5] font-mono">
                  Watch Transition
                </label>
                <input
                  id="shift-label-input"
                  type="text"
                  value={shiftLabel}
                  onChange={(e) => setShiftLabel(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-[#070B14] border border-[#1D2B44] text-xs text-[#F4F7FC] focus:outline-none focus:border-[#00D9FF]"
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="shift-note-input" className="block text-[#91A0B5] font-mono">
                  Outgoing Supervisor Remarks
                </label>
                <textarea
                  id="shift-note-input"
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Note runway restrictions, deferred stand swaps, VIP/medical legs, or pending approvals..."
                  className="w-full p-3 rounded-lg bg-[#070B14] border border-[#1D2B44] text-xs text-[#F4F7FC] focus:outline-none focus:border-[#00D9FF]"
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-[#1D2B44] flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={copyBriefText}
                className="h-9 px-3.5 rounded-lg bg-[#0D1422] hover:bg-[#162338] border border-[#1D2B44] text-xs font-medium text-[#CBD6E6] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Briefing</span>
              </button>
              <button
                type="button"
                disabled={signing}
                onClick={() => void handleSignHandover()}
                className="h-9 px-4 rounded-lg bg-[#22C98A] hover:brightness-110 disabled:opacity-60 text-xs font-semibold text-[#051A11] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{signing ? 'Recording Sign-Off...' : 'Sign & Record Handover'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
