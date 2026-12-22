import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import type { AuditLogRecord, UserProfile } from '../types.ts';

interface AuditLogsPageProps {
  airportCode: string;
  user: UserProfile;
}

export function AuditLogsPage({ airportCode, user }: AuditLogsPageProps) {
  const [scope, setScope] = useState<'airport' | 'global'>('airport');
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadLogs() {
    setLoading(true);
    setError(null);
    try {
      const res =
        scope === 'global' && user.role === 'admin'
          ? await api.listAllAuditLogs()
          : await api.listAirportAuditLogs(airportCode);
      setLogs(res.logs);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load audit logs.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadLogs();
  }, [airportCode, scope, user.role]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl lg:text-2xl font-semibold text-white tracking-tight">
            Audit Logs
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Immutable SQLite event trail recording authentication, hub changes, and user actions.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {user.role === 'admin' && (
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D1422] border border-[#1E2D45]">
              <button
                onClick={() => setScope('airport')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                  scope === 'airport'
                    ? 'bg-sky-500 text-[#04101D]'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {airportCode} Scope
              </button>
              <button
                onClick={() => setScope('global')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                  scope === 'global'
                    ? 'bg-sky-500 text-[#04101D]'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                All Hubs
              </button>
            </div>
          )}

          <button
            onClick={() => void loadLogs()}
            className="h-9 px-3 rounded-lg bg-[#0D1422] hover:bg-[#162238] border border-[#1E2D45] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-lg bg-rose-950/30 border border-rose-800/60 text-sm text-rose-200">
          {error}
        </div>
      )}

      <div className="anx-panel rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#1E2D45] bg-[#0A101B] text-[11px] font-medium text-slate-400">
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Actor</th>
                <th className="py-3 px-4">Hub</th>
                <th className="py-3 px-4">Entity</th>
                <th className="py-3 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2D45] text-xs">
              {loading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={6} className="py-3.5 px-4">
                      <div className="h-4 rounded bg-[#162238] animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center text-slate-400">
                    No audit entries recorded in this scope yet.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#111B2E] transition-colors">
                    <td className="py-3 px-4 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 font-mono text-sky-300 whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-3 px-4 text-slate-200 whitespace-nowrap">{log.actorEmail}</td>
                    <td className="py-3 px-4 font-mono text-slate-300 whitespace-nowrap">
                      {log.airportCode || 'GLOBAL'}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-400 whitespace-nowrap">
                      {log.entityType}
                      {log.entityId ? ` · ${log.entityId}` : ''}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-400 max-w-xs truncate">
                      {Object.keys(log.details).length > 0 ? JSON.stringify(log.details) : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
