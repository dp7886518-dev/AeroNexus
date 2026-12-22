import { useState } from 'react';
import { Bot, CloudRain, Play, Search, ShieldAlert } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import type { AppView, DashboardPayload, UserProfile } from '../types.ts';
import { PageHeader, severityTextClass } from './common/StatusText.tsx';
import { useToast } from './common/ToastProvider.tsx';
import { CascadeTwinLab } from './disruptions/CascadeTwinLab.tsx';

interface DisruptionsPageProps {
  airportCode: string;
  user: UserProfile;
  dashboard: DashboardPayload | null;
  onDataChanged: () => void;
  onNavigate: (view: AppView) => void;
}

export function DisruptionsPage({
  airportCode,
  user,
  dashboard,
  onDataChanged,
  onNavigate,
}: DisruptionsPageProps) {
  const { notify } = useToast();
  const [severityFilter, setSeverityFilter] = useState<'ALL' | 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW'>('ALL');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const canMutate = user.role === 'admin' || user.role === 'duty_manager';
  const list = (dashboard?.disruptions || []).filter((d) => {
    const sevOk = severityFilter === 'ALL' || d.severity === severityFilter;
    const q = search.trim().toLowerCase();
    const qOk =
      !q ||
      d.title.toLowerCase().includes(q) ||
      d.summary.toLowerCase().includes(q) ||
      (d.flight_number || '').toLowerCase().includes(q) ||
      d.category.toLowerCase().includes(q);
    return sevOk && qOk;
  });

  async function runScan() {
    setBusy('scan');
    try {
      const res = await api.scanDisruptions(airportCode);
      notify(`Scan complete: ${res.findings.length} checks, ${res.createdDisruptions} new alert(s).`, 'success');
      onDataChanged();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Scan failed.', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function runScenario(key: 'WEATHER_IFR' | 'DELAY_WAVE' | 'GATE_OUTAGE' | 'RESOLVE_ACTIVE') {
    setBusy(key);
    try {
      const res = await api.simulateScenario(airportCode, key);
      notify(res.summary, 'success');
      onDataChanged();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Simulation failed.', 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={`Deterministic Detection Engine · ${airportCode}`}
        title={`Disruptions Console — ${airportCode}`}
        description="Monitor active delays, gate conflicts, weather constraints, and passenger connection risks. Run automated scans or trigger simulated stress scenarios to evaluate AI recovery."
        actions={
          <>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void runScan()}
              className="h-9 px-3.5 rounded-lg bg-[#111C2D] hover:bg-[#18273E] border border-[#2B3F63] text-xs font-medium text-[#F4F7FC] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-[#FFB547]" />
              <span>{busy === 'scan' ? 'Scanning...' : 'Scan Disruptions'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('roadmap-agents')}
              className="h-9 px-3.5 rounded-lg bg-gradient-to-r from-[#2785FF] to-[#00D9FF] hover:brightness-110 text-xs font-semibold text-[#050C17] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Bot className="w-3.5 h-3.5" />
              <span>Launch AI Recovery</span>
            </button>
          </>
        }
      />

      {canMutate && (
        <div className="anx-panel rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-[#CBD6E6]">
            <CloudRain className="w-4 h-4 text-[#00D9FF] shrink-0" />
            <span>
              <strong className="text-[#F4F7FC]">Stress Test Simulator</strong> · Writes SIMULATED disruptions to SQLite
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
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
                disabled={busy !== null}
                onClick={() => void runScenario(key)}
                className="h-8 px-3 rounded-lg bg-[#0D1422] hover:bg-[#18273E] border border-[#2B3F63] text-[11px] font-medium text-[#E4ECF7] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Play className="w-3 h-3 text-[#00D9FF]" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {dashboard && dashboard.flights.length > 0 && (
        <CascadeTwinLab
          airportCode={airportCode}
          flights={dashboard.flights}
          canMutate={canMutate}
          onDataChanged={onDataChanged}
        />
      )}

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0D1422] border border-[#1D2B44] overflow-x-auto">
          {(['ALL', 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const).map((sev) => (
            <button
              key={sev}
              type="button"
              onClick={() => setSeverityFilter(sev)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                severityFilter === sev
                  ? 'bg-[#2785FF] text-[#050C17] font-semibold'
                  : 'text-[#91A0B5] hover:text-[#F4F7FC]'
              }`}
            >
              {sev === 'ALL' ? 'All Severities' : sev}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-[#6B7E99] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter alerts, flights, categories..."
            className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#0D1422] border border-[#1D2B44] text-sm text-[#F4F7FC] placeholder:text-[#6B7E99] focus:outline-none focus:border-[#00D9FF]"
          />
        </div>
      </div>

      {list.length === 0 ? (
        <div className="anx-panel rounded-xl p-10 text-center text-sm text-[#91A0B5]">
          No disruption alerts match the selected filters for {airportCode}.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {list.map((d) => (
            <article key={d.id} className="anx-panel-interactive rounded-xl p-5 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                <span className={`font-semibold ${severityTextClass(d.severity)}`}>
                  {d.severity} · {d.status}
                </span>
                <span className="text-[#91A0B5]">
                  {d.category} · {d.data_source}
                </span>
              </div>
              <h2 className="text-base font-display font-semibold text-[#F4F7FC]">{d.title}</h2>
              <p className="text-xs text-[#CBD6E6] leading-relaxed">{d.summary}</p>
              <div className="mt-auto pt-3 border-t border-[#1D2B44] flex items-center justify-between text-[11px] font-mono text-[#91A0B5]">
                <span>{d.flight_number ? `Flight ${d.flight_number}` : 'Hub-wide advisory'}</span>
                <span className="tabular-nums">{d.affected_passengers} pax affected</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
