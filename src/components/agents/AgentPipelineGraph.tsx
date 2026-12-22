import { motion } from 'framer-motion';
import {
  Briefcase,
  CheckCircle2,
  Clock,
  GitBranch,
  Loader2,
  Plane,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { AgentRunRecord } from '../../lib/api.ts';

export const PIPELINE_META = [
  {
    order: 1,
    name: 'Flight Delay Agent',
    short: 'Delay Analysis',
    role: 'Detects delays, cancellations, and cascading rotation risk.',
    icon: Plane,
    accent: '#2785FF',
  },
  {
    order: 2,
    name: 'Passenger Agent',
    short: 'Pax Impact',
    role: 'Flags missed connections and ranks feasible rebooking legs.',
    icon: Users,
    accent: '#00D9FF',
  },
  {
    order: 3,
    name: 'Gate Agent',
    short: 'Stand Allocation',
    role: 'Resolves apron conflicts and proposes compatible gates.',
    icon: GitBranch,
    accent: '#22C98A',
  },
  {
    order: 4,
    name: 'Baggage Agent',
    short: 'Transfer Routing',
    role: 'Tracks luggage legs at transfer risk and offload actions.',
    icon: Briefcase,
    accent: '#FFB547',
  },
  {
    order: 5,
    name: 'Crew Agent',
    short: 'Duty Legality',
    role: 'Validates crew availability and flight-time duty limits.',
    icon: Clock,
    accent: '#8665FF',
  },
  {
    order: 6,
    name: 'Resolution Agent',
    short: 'Recovery Plan',
    role: 'Synthesizes findings, conflicts, and human approval gates.',
    icon: ShieldCheck,
    accent: '#00D9FF',
  },
] as const;

interface AgentPipelineGraphProps {
  latestRun: AgentRunRecord | null;
  running: boolean;
  selectedStepName: string | null;
  onSelectStep: (name: string) => void;
}

export function AgentPipelineGraph({
  latestRun,
  running,
  selectedStepName,
  onSelectStep,
}: AgentPipelineGraphProps) {
  return (
    <section className="anx-panel rounded-2xl p-5 lg:p-6 overflow-x-auto">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
        <div>
          <h2 className="text-sm font-display font-semibold text-[#F4F7FC]">
            Sequential Multi-Agent Workflow Graph
          </h2>
          <p className="text-[11px] text-[#91A0B5] mt-0.5">
            START → Flight Delay → Passenger → Gate → Baggage → Crew → Resolution → END · Click any node to inspect input/output state
          </p>
        </div>
        <span className="text-[11px] font-mono text-[#00D9FF]">
          {running
            ? 'EXECUTING ON SERVER...'
            : latestRun
            ? `LAST RUN: ${latestRun.executionMode}`
            : 'STANDBY'}
        </span>
      </div>

      {/* Connected node grid with animated SVG data conduit */}
      <div className="relative min-w-[780px] lg:min-w-0">
        <div
          aria-hidden="true"
          className="hidden lg:block absolute top-1/2 left-8 right-8 -translate-y-1/2 h-[2px] pointer-events-none"
        >
          <svg className="w-full h-4 -mt-[7px]" preserveAspectRatio="none">
            <line
              x1="0"
              y1="8"
              x2="100%"
              y2="8"
              stroke="rgba(39, 133, 255, 0.28)"
              strokeWidth="2"
            />
            <line
              x1="0"
              y1="8"
              x2="100%"
              y2="8"
              stroke={running ? '#00D9FF' : latestRun ? '#2785FF' : 'rgba(145, 160, 181, 0.25)'}
              strokeWidth="2"
              className={running || latestRun ? 'anx-flow-line' : ''}
            />
          </svg>
        </div>

        <div className="relative grid grid-cols-6 gap-3">
          {PIPELINE_META.map((meta, idx) => {
            const Icon = meta.icon;
            const step = latestRun?.steps.find((s) => s.agentName === meta.name);
            const isSelected = selectedStepName === meta.name;

            const statusLabel = running
              ? 'PROCESSING'
              : step
              ? step.executionMode === 'GEMINI_AI'
                ? 'GEMINI AI'
                : 'FALLBACK'
              : 'IDLE';

            const statusColor = running
              ? 'text-[#00D9FF]'
              : step?.executionMode === 'GEMINI_AI'
              ? 'text-[#22C98A]'
              : step
              ? 'text-[#FFB547]'
              : 'text-[#6B7E99]';

            return (
              <motion.button
                key={meta.name}
                type="button"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.05, duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
                onClick={() => onSelectStep(meta.name)}
                className={`group relative text-left rounded-xl p-3.5 transition-all cursor-pointer border ${
                  isSelected
                    ? 'bg-[#162844] border-[#00D9FF]/80 shadow-[0_0_24px_-6px_rgba(0,217,255,0.4)]'
                    : 'bg-[#0A101D] border-[#1D2B44] hover:border-[#2B3F63] hover:bg-[#111C2D]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border border-white/10"
                    style={{ backgroundColor: `${meta.accent}20`, color: meta.accent }}
                  >
                    {running ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : step ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      <Icon className="w-4 h-4" />
                    )}
                  </span>
                  <span className="font-mono text-[10px] text-[#6B7E99]">0{meta.order}</span>
                </div>

                <div className="mt-3 text-xs font-display font-semibold text-[#F4F7FC] truncate">
                  {meta.short}
                </div>
                <div className="mt-0.5 text-[10px] text-[#91A0B5] truncate">{meta.name}</div>

                <div className="mt-2.5 pt-2 border-t border-[#1D2B44] flex items-center justify-between text-[10px] font-mono">
                  <span className={statusColor}>{statusLabel}</span>
                  <span className="text-[#91A0B5] tabular-nums">
                    {step ? `${step.durationMs}ms` : '—'}
                  </span>
                </div>
              </motion.button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
