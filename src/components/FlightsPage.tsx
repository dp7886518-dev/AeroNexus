import { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, Check, ChevronLeft, ChevronRight, Radio, Search } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import type { FlightInstructionRecord, FlightRecord } from '../types.ts';
import { PageHeader, flightStatusClass } from './common/StatusText.tsx';
import {
  FlightInstructionModal,
  type FlightInstructionTarget,
} from './common/FlightInstructionModal.tsx';

interface FlightsPageProps {
  airportCode: string;
}

const STATUS_TABS = [
  { id: 'ALL', label: 'All' },
  { id: 'ON_TIME', label: 'On Time' },
  { id: 'DELAYED', label: 'Delayed' },
  { id: 'CANCELLED', label: 'Cancelled' },
  { id: 'BOARDING', label: 'Boarding' },
  { id: 'DEPARTED', label: 'Departed' },
];

type SortKey = 'flight_number' | 'scheduled_time' | 'delay_minutes' | 'passenger_count';

export function FlightsPage({ airportCode }: FlightsPageProps) {
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [directionFilter, setDirectionFilter] = useState<'ALL' | 'ARRIVAL' | 'DEPARTURE'>('ALL');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('scheduled_time');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const [flights, setFlights] = useState<FlightRecord[]>([]);
  const [instructions, setInstructions] = useState<FlightInstructionRecord[]>([]);
  const [instructTarget, setInstructTarget] = useState<FlightInstructionTarget | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    const timer = window.setTimeout(async () => {
      try {
        const [flightRes, instrRes] = await Promise.all([
          api.listFlights(airportCode, { status: statusFilter, search }),
          api.listFlightInstructions(airportCode).catch(() => ({ instructions: [] })),
        ]);
        if (!cancelled) {
          setFlights(flightRes.flights);
          setInstructions(instrRes.instructions);
          setPage(1);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Unable to fetch flights.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [airportCode, statusFilter, search]);

  const sortedFiltered = useMemo(() => {
    const base =
      directionFilter === 'ALL'
        ? flights
        : flights.filter((f) => f.direction === directionFilter);
    return [...base].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'delay_minutes' || sortKey === 'passenger_count') {
        cmp = a[sortKey] - b[sortKey];
      } else {
        cmp = String(a[sortKey]).localeCompare(String(b[sortKey]));
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [flights, directionFilter, sortKey, sortDir]);

  const latestInstructionByFlight = useMemo(() => {
    const map = new Map<string, FlightInstructionRecord>();
    for (const ins of instructions) {
      if (ins.flight_id && !map.has(ins.flight_id)) {
        map.set(ins.flight_id, ins);
      }
      if (!map.has(ins.flight_number)) {
        map.set(ins.flight_number, ins);
      }
    }
    return map;
  }, [instructions]);

  const totalPages = Math.max(1, Math.ceil(sortedFiltered.length / pageSize));
  const paginated = sortedFiltered.slice((page - 1) * pageSize, page * pageSize);

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir('asc');
    }
  }

  async function handleAckInstruction(ins: FlightInstructionRecord) {
    const nextStatus = ins.status === 'DISPATCHED' ? 'ACKNOWLEDGED' : 'COMPLETED';
    try {
      const res = await api.updateFlightInstructionStatus(ins.id, nextStatus);
      setInstructions((prev) =>
        prev.map((item) => (item.id === ins.id ? res.instruction : item))
      );
    } catch {
      // ignore transient errors
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        kicker={`${airportCode} Schedule · SQLite + ATC Dispatch Uplink`}
        title={`Live Flight Monitor — ${airportCode}`}
        description="Search, filter, inspect, and dispatch weather or ATC clearances to any individual flight or every active flight."
        actions={
          <div className="flex items-center gap-3">
            <span className="text-xs font-mono text-[#91A0B5] tabular-nums">
              {sortedFiltered.length} flights shown
            </span>
            <button
              type="button"
              disabled={sortedFiltered.length === 0}
              onClick={() =>
                setInstructTarget({
                  mode: 'BROADCAST',
                  airportCode,
                  flightNumber: `ALL-${airportCode}`,
                  routeLabel: `All ${sortedFiltered.length} active flights at ${airportCode}`,
                  suggestedWeather: 'Hub Weather / Flow Advisory',
                  broadcastTargets: sortedFiltered
                    .filter((f) => f.status !== 'CANCELLED')
                    .map((f) => ({
                      flightId: f.id,
                      flightNumber: f.flight_number,
                      airportCode,
                    })),
                })
              }
              className="h-9 px-3.5 rounded-lg bg-gradient-to-r from-[#2785FF] to-[#00D9FF] hover:brightness-110 disabled:opacity-50 text-xs font-semibold text-[#050C17] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Instruct All Flights</span>
            </button>
          </div>
        }
      />

      {/* Filter toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0D1422] border border-[#1D2B44] overflow-x-auto">
            {STATUS_TABS.map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#2785FF] text-[#050C17] font-semibold'
                      : 'text-[#91A0B5] hover:text-[#F4F7FC] hover:bg-[#162338]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <select
            value={directionFilter}
            aria-label="Filter by flight direction"
            onChange={(e) => {
              setDirectionFilter(e.target.value as 'ALL' | 'ARRIVAL' | 'DEPARTURE');
              setPage(1);
            }}
            className="h-9 px-3 rounded-lg bg-[#0D1422] border border-[#1D2B44] text-xs text-[#F4F7FC] focus:outline-none focus:border-[#00D9FF]"
          >
            <option value="ALL">All Directions</option>
            <option value="ARRIVAL">Arrivals</option>
            <option value="DEPARTURE">Departures</option>
          </select>
        </div>

        <div className="relative w-full xl:w-72">
          <Search className="w-4 h-4 text-[#6B7E99] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search flight, airline, route..."
            className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#0D1422] border border-[#1D2B44] text-sm text-[#F4F7FC] placeholder:text-[#6B7E99] focus:outline-none focus:border-[#00D9FF]"
          />
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-xl bg-[#FF5268]/10 border border-[#FF5268]/40 text-xs text-[#FF98A5]">
          {error}
        </div>
      )}

      <div className="anx-panel rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#1D2B44] bg-[#0A101D] text-[11px] font-medium text-[#91A0B5]">
                <th className="py-3 px-4">
                  <button type="button" onClick={() => toggleSort('flight_number')} className="inline-flex items-center gap-1 hover:text-[#F4F7FC] cursor-pointer">
                    <span>Flight</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Route</th>
                <th className="py-3 px-4">Gate</th>
                <th className="py-3 px-4 text-right">
                  <button type="button" onClick={() => toggleSort('scheduled_time')} className="inline-flex items-center gap-1 hover:text-[#F4F7FC] cursor-pointer">
                    <span>STD / ETD</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-4 text-right">
                  <button type="button" onClick={() => toggleSort('passenger_count')} className="inline-flex items-center gap-1 hover:text-[#F4F7FC] cursor-pointer">
                    <span>Pax</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-4 text-right">
                  <button type="button" onClick={() => toggleSort('delay_minutes')} className="inline-flex items-center gap-1 hover:text-[#F4F7FC] cursor-pointer">
                    <span>Status</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-4">Latest ATC Instruction</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1D2B44] text-xs">
              {loading ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={9} className="py-3.5 px-4">
                      <div className="h-4 rounded anx-skeleton" />
                    </td>
                  </tr>
                ))
              ) : paginated.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 px-4 text-center text-[#91A0B5]">
                    No flights match the current filter for {airportCode}.
                  </td>
                </tr>
              ) : (
                paginated.map((f) => {
                  const latestIns =
                    latestInstructionByFlight.get(f.id) ||
                    latestInstructionByFlight.get(f.flight_number) ||
                    null;

                  return (
                    <tr key={f.id} className="hover:bg-[#162338]/55 transition-colors">
                      <td className="py-3 px-4 font-mono font-medium text-[#F4F7FC] whitespace-nowrap">
                        {f.flight_number}
                        <span className="block text-[11px] font-sans font-normal text-[#91A0B5]">
                          {f.airline} · {f.aircraft_type}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-[#CBD6E6] whitespace-nowrap">{f.direction}</td>
                      <td className="py-3 px-4 font-mono text-[#E4ECF7] whitespace-nowrap">
                        {f.origin_code} → {f.destination_code}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#00D9FF] whitespace-nowrap">
                        {f.gate_code || '—'}
                      </td>
                      <td className="py-3 px-4 font-mono text-right tabular-nums whitespace-nowrap">
                        <span className="text-[#91A0B5]">{f.scheduled_time}</span>
                        <span className="block text-[#F4F7FC]">{f.estimated_time}</span>
                      </td>
                      <td className="py-3 px-4 font-mono text-[#CBD6E6] text-right tabular-nums whitespace-nowrap">
                        {f.passenger_count}
                      </td>
                      <td className={`py-3 px-4 font-mono text-right whitespace-nowrap ${flightStatusClass(f.status)}`}>
                        {f.status.replace('_', ' ')}
                        {f.delay_minutes > 0 ? ` (+${f.delay_minutes}m)` : ''}
                      </td>
                      <td className="py-3 px-4 max-w-[260px]">
                        {latestIns ? (
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5 text-[10px] font-mono">
                              <span
                                className={`font-semibold ${
                                  latestIns.status === 'COMPLETED'
                                    ? 'text-[#22C98A]'
                                    : latestIns.status === 'ACKNOWLEDGED'
                                    ? 'text-[#00D9FF]'
                                    : 'text-[#FFB547]'
                                }`}
                              >
                                {latestIns.instruction_type.replace('_', ' ')}
                              </span>
                              <span className="text-[#6B7E99]">· {latestIns.status}</span>
                              {latestIns.status !== 'COMPLETED' && (
                                <button
                                  type="button"
                                  onClick={() => handleAckInstruction(latestIns)}
                                  className="px-1.5 py-0.5 rounded bg-[#0D1422] hover:bg-[#1B2C47] border border-[#243652] text-[9px] text-[#00D9FF] inline-flex items-center gap-0.5 cursor-pointer"
                                >
                                  <Check className="w-2.5 h-2.5" />
                                  <span>{latestIns.status === 'DISPATCHED' ? 'Ack' : 'Done'}</span>
                                </button>
                              )}
                            </div>
                            <div className="text-[11px] text-[#CBD6E6] truncate" title={latestIns.message}>
                              {latestIns.message}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#6B7E99] font-mono">No active clearance</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            setInstructTarget({
                              mode: 'SINGLE',
                              airportCode,
                              flightId: f.id,
                              flightNumber: f.flight_number,
                              routeLabel: `${f.airline} · ${f.origin_code} → ${f.destination_code} (${f.aircraft_type})`,
                              suggestedWeather:
                                f.status === 'DELAYED'
                                  ? `Delayed +${f.delay_minutes}m at ${airportCode}`
                                  : undefined,
                            })
                          }
                          className="h-7 px-2.5 rounded-md bg-[#00D9FF]/15 hover:bg-[#00D9FF]/25 border border-[#00D9FF]/45 text-[11px] font-semibold text-[#00D9FF] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Radio className="w-3 h-3" />
                          <span>Instruct</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {sortedFiltered.length > pageSize && (
          <div className="px-4 py-3 border-t border-[#1D2B44] bg-[#0A101D] flex items-center justify-between text-xs text-[#91A0B5]">
            <span className="font-mono tabular-nums">
              Page {page} of {totalPages}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page === 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 w-8 rounded-md border border-[#1D2B44] flex items-center justify-center hover:bg-[#162338] disabled:opacity-40 cursor-pointer"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={page === totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-8 w-8 rounded-md border border-[#1D2B44] flex items-center justify-center hover:bg-[#162338] disabled:opacity-40 cursor-pointer"
                aria-label="Next page"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      <FlightInstructionModal
        target={instructTarget}
        onClose={() => setInstructTarget(null)}
        onDispatched={(created) => {
          setInstructions((prev) => [...created, ...prev]);
        }}
      />
    </div>
  );
}
