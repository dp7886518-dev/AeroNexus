import { useCallback, useEffect, useState } from 'react';
import { Bot, CheckCircle2, Play, XCircle } from 'lucide-react';
import { api, ApiError, type AgentRunRecord, type RecoveryPlanRecord } from '../lib/api.ts';
import type { UserProfile } from '../types.ts';
import { AgentPipelineGraph, PIPELINE_META } from './agents/AgentPipelineGraph.tsx';
import { PageHeader, severityTextClass } from './common/StatusText.tsx';
import { useToast } from './common/ToastProvider.tsx';

interface AgentsAndRecoveryPageProps {
  airportCode: string;
  user: UserProfile;
  mode: 'agents' | 'recovery';
  onDataChanged: () => void;
}

export function AgentsAndRecoveryPage({
  airportCode,
  user,
  mode,
  onDataChanged,
}: AgentsAndRecoveryPageProps) {
  const { notify } = useToast();
  const [runs, setRuns] = useState<AgentRunRecord[]>([]);
  const [plans, setPlans] = useState<RecoveryPlanRecord[]>([]);
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [selectedStepName, setSelectedStepName] = useState<string>(PIPELINE_META[0].name);
  const [decisionNote, setDecisionNote] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; message: string } | null>(null);

  const canManage = user.role === 'admin' || user.role === 'duty_manager';

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [runsRes, plansRes] = await Promise.all([
        api.listAgentRuns(airportCode),
        api.listRecoveryPlans(airportCode),
      ]);
      setGeminiConfigured(runsRes.geminiConfigured);
      setRuns(runsRes.runs);
      setPlans(plansRes.plans);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : 'Unable to load multi-agent history.',
      });
    } finally {
      setLoading(false);
    }
  }, [airportCode]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleRunPipeline() {
    setRunning(true);
    setFeedback(null);
    try {
      const res = await api.runAgents(airportCode);
      const msg = `Completed 6-agent workflow via ${res.executionMode}. Recovery plan queued for human approval.${
        res.errorMessage ? ` (${res.errorMessage})` : ''
      }`;
      setFeedback({ type: 'ok', message: msg });
      notify(`6-agent pipeline finished (${res.executionMode})`, 'success');
      await loadAll();
      onDataChanged();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Multi-agent execution failed.';
      setFeedback({ type: 'error', message: msg });
      notify(msg, 'error');
    } finally {
      setRunning(false);
    }
  }

  async function handleDecision(planId: string, decision: 'APPROVED' | 'REJECTED') {
    setFeedback(null);
    try {
      await api.decideRecoveryPlan(airportCode, planId, decision, decisionNote.trim() || undefined);
      setDecisionNote('');
      const msg = `Recovery plan ${decision.toLowerCase()} and recorded in audit trail.`;
      setFeedback({ type: 'ok', message: msg });
      notify(msg, decision === 'APPROVED' ? 'success' : 'info');
      await loadAll();
      onDataChanged();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Failed to save approval decision.';
      setFeedback({ type: 'error', message: msg });
      notify(msg, 'error');
    }
  }

  const latestRun = runs[0] || null;
  const focusedStep = latestRun?.steps.find((s) => s.agentName === selectedStepName) || null;
  const focusedMeta = PIPELINE_META.find((m) => m.name === selectedStepName) || PIPELINE_META[0];

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={`Gemini Server: ${geminiConfigured ? 'GEMINI_API_KEY configured' : 'Deterministic fallback mode'}`}
        title={
          mode === 'agents'
            ? `AI Command Centre — ${airportCode}`
            : `Recovery Plans & Approvals — ${airportCode}`
        }
        description="Sequential six-agent shared-state workflow combining deterministic constraint validation and mandatory human approval before operational changes take effect."
        actions={
          canManage ? (
            <button
              type="button"
              onClick={() => void handleRunPipeline()}
              disabled={running}
              className="h-10 px-4 rounded-lg bg-gradient-to-r from-[#2785FF] to-[#00D9FF] hover:brightness-110 disabled:opacity-60 text-[#050C17] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{running ? 'Executing 6 Agents...' : 'Run 6-Agent Recovery'}</span>
            </button>
          ) : undefined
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

      {/* Interactive 6-node connected execution graph */}
      <AgentPipelineGraph
        latestRun={latestRun}
        running={running}
        selectedStepName={selectedStepName}
        onSelectStep={setSelectedStepName}
      />

      {loading ? (
        <div className="h-64 rounded-xl anx-skeleton border border-[#1D2B44]" />
      ) : mode === 'agents' ? (
        latestRun ? (
          <div className="space-y-5">
            {/* Focused inspector for selected node */}
            <section className="anx-panel rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-mono text-[#00D9FF]">
                    Node 0{focusedMeta.order} · {focusedMeta.role}
                  </p>
                  <h2 className="mt-1 text-lg font-display font-semibold text-[#F4F7FC]">
                    {focusedMeta.name}
                  </h2>
                </div>
                {focusedStep && (
                  <span className="text-xs font-mono text-[#91A0B5] tabular-nums">
                    {focusedStep.executionMode} · {focusedStep.durationMs}ms · {new Date(latestRun.createdAt).toLocaleString()}
                  </span>
                )}
              </div>

              {focusedStep ? (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  <div className="lg:col-span-2">
                    <h3 className="text-xs font-medium text-[#91A0B5] mb-2">Structured Output Preview</h3>
                    <pre className="p-4 rounded-xl bg-[#070B14] border border-[#1D2B44] text-[11px] font-mono text-[#CBD6E6] overflow-x-auto max-h-64">
                      {JSON.stringify(focusedStep.output, null, 2)}
                    </pre>
                  </div>
                  <div>
                    <h3 className="text-xs font-medium text-[#91A0B5] mb-2">Constraint Validation Notes</h3>
                    <ul className="space-y-2 text-xs text-[#CBD6E6] bg-[#070B14] border border-[#1D2B44] rounded-xl p-4">
                      {focusedStep.validationNotes.map((note, idx) => (
                        <li key={idx} className="leading-relaxed">
                          • {note}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#91A0B5]">No execution data recorded for this node yet.</p>
              )}
            </section>

            {/* All 6 agent cards */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {latestRun.steps.map((step) => (
                <article
                  key={step.id}
                  onClick={() => setSelectedStepName(step.agentName)}
                  className={`anx-panel-interactive rounded-xl p-5 flex flex-col gap-3 cursor-pointer ${
                    selectedStepName === step.agentName ? 'border-[#00D9FF]/55' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Bot className="w-4 h-4 text-[#00D9FF]" />
                      <h2 className="text-sm font-display font-semibold text-[#F4F7FC]">
                        {step.stepOrder}. {step.agentName}
                      </h2>
                    </div>
                    <span className="font-mono text-[11px] text-[#91A0B5] tabular-nums">
                      {step.executionMode} · {step.durationMs}ms
                    </span>
                  </div>

                  <p className="text-xs text-[#CBD6E6] leading-relaxed">
                    {String(step.output.summary || step.output.cascadeSummary || step.output.rationale || '')}
                  </p>

                  <div className="pt-2 border-t border-[#1D2B44] text-[11px] text-[#91A0B5] space-y-1">
                    {step.validationNotes.slice(0, 2).map((note, idx) => (
                      <div key={idx}>• {note}</div>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </div>
        ) : (
          <div className="anx-panel rounded-xl p-10 text-center text-sm text-[#91A0B5]">
            No multi-agent runs executed for {airportCode} yet. Click “Run 6-Agent Recovery” to coordinate all six specialists.
          </div>
        )
      ) : plans.length === 0 ? (
        <div className="anx-panel rounded-xl p-10 text-center text-sm text-[#91A0B5]">
          No recovery plans generated for {airportCode} yet. Run the 6-agent workflow to generate an approval-gated plan.
        </div>
      ) : (
        <div className="space-y-4">
          {plans.map((plan) => (
            <article key={plan.id} className="anx-panel rounded-2xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className={`text-[11px] font-mono ${severityTextClass(plan.priority)}`}>
                    {plan.priority} · {plan.executionMode} · {plan.approvalStatus.replace('_', ' ')}
                  </div>
                  <h2 className="mt-1 text-lg font-display font-semibold text-[#F4F7FC]">{plan.title}</h2>
                </div>
                <span className="text-xs font-mono text-[#91A0B5] tabular-nums">
                  {new Date(plan.createdAt).toLocaleString()}
                </span>
              </div>

              <p className="text-sm text-[#CBD6E6] leading-relaxed">{plan.rationale}</p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-[#1D2B44] text-xs">
                <div>
                  <h3 className="font-display font-semibold text-[#F4F7FC] mb-2">Prioritized Actions</h3>
                  <ul className="space-y-1.5 text-[#CBD6E6]">
                    {plan.actions.map((a, idx) => (
                      <li key={idx}>• {a}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="font-display font-semibold text-[#FFB547] mb-2">Conflicts Identified</h3>
                  <ul className="space-y-1.5 text-[#CBD6E6]">
                    {plan.conflicts.map((c, idx) => (
                      <li key={idx}>• {c}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="font-display font-semibold text-[#00D9FF] mb-2">Mandatory Approvals</h3>
                  <ul className="space-y-1.5 text-[#CBD6E6]">
                    {plan.humanApprovals.map((h, idx) => (
                      <li key={idx}>• {h}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {plan.approvalStatus === 'PENDING_APPROVAL' && canManage ? (
                <div className="pt-4 border-t border-[#1D2B44] flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    value={decisionNote}
                    onChange={(e) => setDecisionNote(e.target.value)}
                    placeholder="Optional manager sign-off note..."
                    className="flex-1 h-10 px-3 rounded-lg bg-[#070B14] border border-[#1D2B44] text-sm text-[#F4F7FC] focus:outline-none focus:border-[#00D9FF]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleDecision(plan.id, 'APPROVED')}
                    className="h-10 px-4 rounded-lg bg-[#22C98A] hover:brightness-110 text-[#051A11] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Approve Plan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDecision(plan.id, 'REJECTED')}
                    className="h-10 px-4 rounded-lg bg-[#162338] hover:bg-[#FF5268]/20 border border-[#2B3F63] text-[#FF98A5] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>Reject</span>
                  </button>
                </div>
              ) : (
                plan.approvedByEmail && (
                  <div className="pt-3 border-t border-[#1D2B44] text-xs font-mono text-[#91A0B5]">
                    Decision: {plan.approvalStatus} by {plan.approvedByEmail}
                    {plan.approvedAt ? ` at ${new Date(plan.approvedAt).toLocaleString()}` : ''}
                    {plan.approvalNote ? ` · "${plan.approvalNote}"` : ''}
                  </div>
                )
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
