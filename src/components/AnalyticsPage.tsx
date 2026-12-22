import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, Search } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';

interface AnalyticsPageProps {
  airportCode: string;
}

const PRIMARY_CODES = new Set(['HYD', 'BOM', 'VTZ']);

export function AnalyticsPage({ airportCode }: AnalyticsPageProps) {
  const [data, setData] = useState<{
    hubComparison: Array<Record<string, unknown>>;
    disruptionByCategory: Array<Record<string, unknown>>;
    plansSummary: Array<Record<string, unknown>>;
    dataProvenance: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scope, setScope] = useState<'PRIMARY' | 'INDIA' | 'INTERNATIONAL'>('PRIMARY');
  const [tableSearch, setTableSearch] = useState('');

  useEffect(() => {
    api
      .analyticsOverview()
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Unable to load analytics.'));
  }, []);

  const chartRows = useMemo(() => {
    const rows = data?.hubComparison || [];
    if (scope === 'PRIMARY') {
      return rows.filter((r) => PRIMARY_CODES.has(String(r.iata_code)));
    }
    if (scope === 'INDIA') {
      return rows.filter((r) => String(r.country || 'India') === 'India').slice(0, 12);
    }
    return rows.filter((r) => String(r.country || 'India') !== 'India').slice(0, 12);
  }, [data, scope]);

  const tableRows = useMemo(() => {
    const rows = data?.hubComparison || [];
    const q = tableSearch.trim().toLowerCase();
    return rows
      .filter((r) => {
        if (scope === 'PRIMARY' && !PRIMARY_CODES.has(String(r.iata_code))) return false;
        if (scope === 'INDIA' && String(r.country || 'India') !== 'India') return false;
        if (scope === 'INTERNATIONAL' && String(r.country || 'India') === 'India') return false;
        if (!q) return true;
        return (
          String(r.iata_code).toLowerCase().includes(q) ||
          String(r.city).toLowerCase().includes(q) ||
          String(r.country || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 40);
  }, [data, scope, tableSearch]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl lg:text-2xl font-display font-semibold text-[#F4F7FC] tracking-tight">
            Operations Analytics &amp; Reports
          </h1>
          <p className="mt-1 text-sm text-[#91A0B5]">
            Cross-hub comparison across {data?.hubComparison.length ?? '—'} India and international airports computed from SQLite · SIMULATED operational figures.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void api.downloadFlightsCsv(airportCode)}
          className="h-9 px-3.5 rounded-lg bg-[#2785FF] hover:bg-[#3B92FF] text-[#04101D] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export {airportCode} CSV</span>
        </button>
      </div>

      {/* Scope toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D1422] border border-[#1D2B44] self-start">
          {(
            [
              ['PRIMARY', 'Primary Hubs (HYD/BOM/VTZ)'],
              ['INDIA', 'India (Top 12)'],
              ['INTERNATIONAL', 'International (Top 12)'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setScope(id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                scope === id
                  ? 'bg-[#1B2C47] text-[#00D9FF]'
                  : 'text-[#91A0B5] hover:text-[#F4F7FC]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-[#91A0B5] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={tableSearch}
            onChange={(e) => setTableSearch(e.target.value)}
            placeholder="Filter table by IATA, city, country..."
            className="w-full h-9 pl-8 pr-3 rounded-lg bg-[#0D1422] border border-[#1D2B44] text-xs text-[#F4F7FC] placeholder:text-[#6B7E99] focus:outline-none focus:border-[#00D9FF]"
          />
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-lg bg-rose-950/30 border border-rose-800/60 text-sm text-rose-200">
          {error}
        </div>
      )}

      {data && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="anx-panel rounded-xl p-5">
              <h2 className="text-base font-display font-semibold text-[#F4F7FC] mb-1">Flights by Hub</h2>
              <p className="text-xs text-[#91A0B5] mb-4">
                Total, delayed, and cancelled counts ({scope === 'PRIMARY' ? 'HYD/BOM/VTZ' : scope === 'INDIA' ? 'India Top 12' : 'International Top 12'})
              </p>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartRows}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1D2B44" vertical={false} />
                    <XAxis dataKey="iata_code" tick={{ fill: '#CBD5E1', fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fill: '#94A3B8', fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0A101B',
                        border: '1px solid #2B3F63',
                        borderRadius: '8px',
                        fontSize: '12px',
                        color: '#E2E8F0',
                      }}
                    />
                    <Bar dataKey="total_flights" name="Total" fill="#2785FF" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="delayed_flights" name="Delayed" fill="#FFB547" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="cancelled_flights" name="Cancelled" fill="#FF5268" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="anx-panel rounded-xl p-5">
              <h2 className="text-base font-display font-semibold text-[#F4F7FC] mb-1">Disruptions by Category</h2>
              <p className="text-xs text-[#91A0B5] mb-4">Alert frequency across all {data.hubComparison.length} airports</p>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.disruptionByCategory} layout="vertical" margin={{ left: 24 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1D2B44" horizontal={false} />
                    <XAxis type="number" allowDecimals={false} tick={{ fill: '#94A3B8', fontSize: 11 }} />
                    <YAxis type="category" dataKey="category" width={110} tick={{ fill: '#CBD5E1', fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0A101B',
                        border: '1px solid #2B3F63',
                        borderRadius: '8px',
                        fontSize: '12px',
                        color: '#E2E8F0',
                      }}
                    />
                    <Bar dataKey="count" name="Alerts" fill="#00D9FF" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-[#0D1422] border border-[#1D2B44] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1D2B44] bg-[#0A101D] text-[11px] font-medium text-[#91A0B5]">
                    <th className="py-3 px-4">Hub</th>
                    <th className="py-3 px-4">Country</th>
                    <th className="py-3 px-4">Runway</th>
                    <th className="py-3 px-4">Weather</th>
                    <th className="py-3 px-4 text-right">Total Flights</th>
                    <th className="py-3 px-4 text-right">Delayed</th>
                    <th className="py-3 px-4 text-right">Cancelled</th>
                    <th className="py-3 px-4 text-right">Avg Delay</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1D2B44]">
                  {tableRows.map((row) => (
                    <tr key={String(row.iata_code)} className="hover:bg-[#162338]/50">
                      <td className="py-3 px-4 font-mono text-[#F4F7FC] font-medium whitespace-nowrap">
                        {String(row.iata_code)} · <span className="font-sans text-[#91A0B5]">{String(row.city)}</span>
                      </td>
                      <td className="py-3 px-4 text-[#CBD6E6] whitespace-nowrap">
                        {String(row.country || 'India')}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#CBD6E6] whitespace-nowrap">{String(row.runway_status)}</td>
                      <td className="py-3 px-4 font-mono text-[#CBD6E6] whitespace-nowrap">{String(row.weather_mode)}</td>
                      <td className="py-3 px-4 font-mono text-right tabular-nums text-[#F4F7FC]">{String(row.total_flights)}</td>
                      <td className="py-3 px-4 font-mono text-right tabular-nums text-[#FFB547]">{String(row.delayed_flights)}</td>
                      <td className="py-3 px-4 font-mono text-right tabular-nums text-[#FF5268]">{String(row.cancelled_flights)}</td>
                      <td className="py-3 px-4 font-mono text-right tabular-nums text-[#CBD6E6]">
                        {row.avg_delay_min ? `${String(row.avg_delay_min)} min` : '0 min'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
