import { useMemo, useState, type FormEvent } from 'react';
import { Box, Check, ChevronLeft, ChevronRight, MapPin, Search } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import type { AirportRecord, UserProfile } from '../types.ts';

interface AirportsPageProps {
  airports: AirportRecord[];
  activeAirportCode: string;
  user: UserProfile;
  onSelectAirport: (code: string) => void;
  onOpenTwin?: (code: string) => void;
  onAirportUpdated: (updated: AirportRecord) => void;
}

const PAGE_SIZE = 12;

export function AirportsPage({
  airports,
  activeAirportCode,
  user,
  onSelectAirport,
  onOpenTwin,
  onAirportUpdated,
}: AirportsPageProps) {
  const [regionFilter, setRegionFilter] = useState<'ALL' | 'INDIA' | 'INTERNATIONAL'>('ALL');
  const [countryFilter, setCountryFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [runwayStatus, setRunwayStatus] = useState<AirportRecord['runwayStatus']>('OPERATIONAL');
  const [weatherMode, setWeatherMode] = useState<AirportRecord['weatherMode']>('VFR');
  const [slotCapacityPerHour, setSlotCapacityPerHour] = useState<number>(30);
  const [operationalNotes, setOperationalNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; message: string } | null>(null);

  const indiaCount = useMemo(() => airports.filter((a) => a.country === 'India').length, [airports]);
  const intlCount = useMemo(() => airports.filter((a) => a.country !== 'India').length, [airports]);

  const countries = useMemo(() => {
    const set = new Set<string>();
    airports.forEach((a) => set.add(a.country));
    return Array.from(set).sort((a, b) => (a === 'India' ? -1 : b === 'India' ? 1 : a.localeCompare(b)));
  }, [airports]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return airports.filter((a) => {
      if (regionFilter === 'INDIA' && a.country !== 'India') return false;
      if (regionFilter === 'INTERNATIONAL' && a.country === 'India') return false;
      if (countryFilter !== 'ALL' && a.country !== countryFilter) return false;
      if (!q) return true;
      return (
        a.iataCode.toLowerCase().includes(q) ||
        a.icaoCode.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.city.toLowerCase().includes(q) ||
        a.state.toLowerCase().includes(q) ||
        a.country.toLowerCase().includes(q)
      );
    });
  }, [airports, regionFilter, countryFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  function canEditAirport(code: string): boolean {
    if (user.role === 'admin') return true;
    if (user.role === 'duty_manager') {
      return !user.assignedAirportCode || user.assignedAirportCode === code;
    }
    return false;
  }

  function startEdit(airport: AirportRecord) {
    setFeedback(null);
    setEditingCode(airport.iataCode);
    setRunwayStatus(airport.runwayStatus);
    setWeatherMode(airport.weatherMode);
    setSlotCapacityPerHour(airport.slotCapacityPerHour);
    setOperationalNotes(airport.operationalNotes);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!editingCode) return;
    setSaving(true);
    setFeedback(null);

    try {
      const res = await api.updateAirport(editingCode, {
        runwayStatus,
        weatherMode,
        slotCapacityPerHour: Number(slotCapacityPerHour),
        operationalNotes,
      });
      onAirportUpdated(res.airport);
      setFeedback({
        type: 'ok',
        message: `Saved operational settings for ${editingCode} and logged to audit trail.`,
      });
      setEditingCode(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : 'Failed to update airport settings.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl lg:text-2xl font-display font-semibold text-[#F4F7FC] tracking-tight">
            Global &amp; India Airports Directory
          </h1>
          <p className="mt-1 text-sm text-[#91A0B5]">
            {airports.length} independent airports across India ({indiaCount}) and {countries.length - 1} other countries ({intlCount}) with isolated flights, gates, disruptions, and crew rosters.
          </p>
        </div>
        <span className="text-xs font-mono text-[#00D9FF] shrink-0">
          {filtered.length} matching hubs
        </span>
      </div>

      {/* Filters toolbar */}
      <div className="anx-panel rounded-xl p-3.5 flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#070B14] border border-[#1D2B44] shrink-0">
          {(
            [
              ['ALL', `All (${airports.length})`],
              ['INDIA', `India (${indiaCount})`],
              ['INTERNATIONAL', `International (${intlCount})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setRegionFilter(id);
                setCountryFilter('ALL');
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                regionFilter === id
                  ? 'bg-[#1B2C47] text-[#00D9FF]'
                  : 'text-[#91A0B5] hover:text-[#F4F7FC]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <select
          value={countryFilter}
          onChange={(e) => {
            setCountryFilter(e.target.value);
            setRegionFilter('ALL');
            setPage(1);
          }}
          aria-label="Filter by country"
          className="h-9 px-3 rounded-lg bg-[#070B14] border border-[#1D2B44] text-xs text-[#F4F7FC] focus:outline-none focus:border-[#00D9FF]"
        >
          <option value="ALL">All Countries ({countries.length})</option>
          {countries.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-[#91A0B5] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search IATA, ICAO, airport name, city, state, or country..."
            className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#070B14] border border-[#1D2B44] text-xs text-[#F4F7FC] placeholder:text-[#6B7E99] focus:outline-none focus:border-[#00D9FF]"
          />
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-lg border text-sm ${
            feedback.type === 'ok'
              ? 'bg-emerald-950/30 border-emerald-800/60 text-emerald-200'
              : 'bg-rose-950/30 border-rose-800/60 text-rose-200'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {pageItems.length === 0 ? (
        <div className="anx-panel rounded-xl p-10 text-center text-sm text-[#91A0B5]">
          No airports match the selected filters. Try clearing your search term or selecting &ldquo;All Countries&rdquo;.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {pageItems.map((ap) => {
            const isSelected = ap.iataCode === activeAirportCode;
            const editable = canEditAirport(ap.iataCode);

            return (
              <article
                key={ap.iataCode}
                className={`anx-panel-interactive rounded-xl p-5 flex flex-col justify-between transition-colors ${
                  isSelected ? 'border-[#00D9FF]/60' : ''
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-mono">
                        <span className="text-[#00D9FF] font-semibold">{ap.iataCode}</span>
                        <span aria-hidden="true" className="text-[#3C5070]">/</span>
                        <span className="text-[#91A0B5]">{ap.icaoCode}</span>
                        <span
                          className={`ml-1 text-[10px] ${
                            ap.country === 'India' ? 'text-[#22C98A]' : 'text-[#7AAEFF]'
                          }`}
                        >
                          {ap.country === 'India' ? 'INDIA' : ap.country.toUpperCase()}
                        </span>
                      </div>
                      <h2 className="mt-1.5 text-base font-display font-semibold text-[#F4F7FC] leading-snug">
                        {ap.name}
                      </h2>
                      <p className="mt-1 text-xs text-[#91A0B5] flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          {ap.city}, {ap.state}, {ap.country}
                        </span>
                      </p>
                    </div>
                    {isSelected && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#00D9FF] shrink-0">
                        <Check className="w-3.5 h-3.5" />
                        Active
                      </span>
                    )}
                  </div>

                  <dl className="mt-5 pt-4 border-t border-[#1D2B44] grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
                    <div>
                      <dt className="text-[#91A0B5]">Runway Status</dt>
                      <dd
                        className={`mt-0.5 font-mono font-medium ${
                          ap.runwayStatus === 'OPERATIONAL'
                            ? 'text-[#22C98A]'
                            : ap.runwayStatus === 'REDUCED_CAPACITY'
                            ? 'text-[#FFB547]'
                            : 'text-[#FF5268]'
                        }`}
                      >
                        {ap.runwayStatus.replace('_', ' ')}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#91A0B5]">Weather Mode</dt>
                      <dd className="mt-0.5 font-mono text-[#F4F7FC]">{ap.weatherMode}</dd>
                    </div>
                    <div>
                      <dt className="text-[#91A0B5]">Flights (Sim.)</dt>
                      <dd className="mt-0.5 font-mono text-[#F4F7FC] tabular-nums">
                        {ap.metrics?.totalFlights ?? 0} total · {ap.metrics?.delayedFlights ?? 0} delayed
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#91A0B5]">Gates (Sim.)</dt>
                      <dd className="mt-0.5 font-mono text-[#F4F7FC] tabular-nums">
                        {ap.metrics?.availableGates ?? 0} / {ap.metrics?.totalGates ?? 0} free
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#91A0B5]">Runways / Terminals</dt>
                      <dd className="mt-0.5 font-mono text-[#CBD6E6] tabular-nums">
                        {ap.runwaysCount} rwy · {ap.terminalsCount} term
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#91A0B5]">Slot Capacity</dt>
                      <dd className="mt-0.5 font-mono text-[#CBD6E6] tabular-nums">
                        {ap.slotCapacityPerHour}/hr
                      </dd>
                    </div>
                  </dl>

                  <p className="mt-4 text-xs text-[#91A0B5] leading-relaxed line-clamp-2">
                    {ap.operationalNotes}
                  </p>
                </div>

                <div className="mt-5 pt-4 border-t border-[#1D2B44] flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectAirport(ap.iataCode)}
                    disabled={isSelected}
                    className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:cursor-default whitespace-nowrap ${
                      isSelected
                        ? 'bg-[#111C2D] text-[#00D9FF] border border-[#00D9FF]/30'
                        : 'bg-[#2785FF] hover:bg-[#3B92FF] text-[#04101D]'
                    }`}
                  >
                    {isSelected ? 'Selected Hub' : 'Set Active Hub'}
                  </button>
                  {onOpenTwin && (
                    <button
                      type="button"
                      onClick={() => onOpenTwin(ap.iataCode)}
                      className="py-2 px-3 rounded-lg text-xs font-medium text-[#00D9FF] hover:text-[#66E7FF] bg-[#00D9FF]/10 hover:bg-[#00D9FF]/20 border border-[#00D9FF]/35 inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Box className="w-3.5 h-3.5" />
                      <span>3D Twin</span>
                    </button>
                  )}
                  {editable && (
                    <button
                      type="button"
                      onClick={() => startEdit(ap)}
                      className="py-2 px-3 rounded-lg text-xs font-medium text-[#CBD6E6] hover:text-[#F4F7FC] bg-[#111C2D] hover:bg-[#162338] border border-[#2B3F63] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Configure
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-3 pt-2">
          <span className="text-xs font-mono text-[#91A0B5]">
            Page {safePage} of {totalPages} · Showing {(safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-8 px-3 rounded-lg bg-[#0D1422] border border-[#1D2B44] text-xs text-[#CBD6E6] hover:text-[#F4F7FC] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="h-8 px-3 rounded-lg bg-[#0D1422] border border-[#1D2B44] text-xs text-[#CBD6E6] hover:text-[#F4F7FC] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 cursor-pointer"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {editingCode && (
        <section className="rounded-xl bg-[#0D1422] border border-[#00D9FF]/40 p-6">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="text-base font-display font-semibold text-[#F4F7FC]">
                Update Operational Settings — {editingCode}
              </h2>
              <p className="text-xs text-[#91A0B5] mt-0.5">
                Changes persist immediately to SQLite and append an immutable audit log record.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEditingCode(null)}
              className="text-xs text-[#91A0B5] hover:text-[#F4F7FC] cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <form onSubmit={handleSave} className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#CBD6E6] mb-1.5">
                Runway Status
              </label>
              <select
                value={runwayStatus}
                onChange={(e) => setRunwayStatus(e.target.value as AirportRecord['runwayStatus'])}
                className="w-full h-10 px-3 rounded-lg bg-[#070B14] border border-[#1D2B44] text-sm text-[#F4F7FC] focus:outline-none focus:border-[#00D9FF]"
              >
                <option value="OPERATIONAL">Operational</option>
                <option value="REDUCED_CAPACITY">Reduced Capacity</option>
                <option value="CLOSED">Closed</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#CBD6E6] mb-1.5">
                Weather Mode
              </label>
              <select
                value={weatherMode}
                onChange={(e) => setWeatherMode(e.target.value as AirportRecord['weatherMode'])}
                className="w-full h-10 px-3 rounded-lg bg-[#070B14] border border-[#1D2B44] text-sm text-[#F4F7FC] focus:outline-none focus:border-[#00D9FF]"
              >
                <option value="VFR">VFR</option>
                <option value="MVFR">MVFR</option>
                <option value="IFR">IFR</option>
                <option value="LIFR">LIFR</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#CBD6E6] mb-1.5">
                Slot Capacity / Hour
              </label>
              <input
                type="number"
                min={4}
                max={120}
                required
                value={slotCapacityPerHour}
                onChange={(e) => setSlotCapacityPerHour(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg bg-[#070B14] border border-[#1D2B44] text-sm font-mono tabular-nums text-[#F4F7FC] focus:outline-none focus:border-[#00D9FF]"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-[#CBD6E6] mb-1.5">
                Operational Notes
              </label>
              <textarea
                rows={3}
                maxLength={600}
                value={operationalNotes}
                onChange={(e) => setOperationalNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#070B14] border border-[#1D2B44] text-sm text-[#F4F7FC] focus:outline-none focus:border-[#00D9FF] resize-none"
              />
            </div>

            <div className="md:col-span-3 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditingCode(null)}
                className="px-4 py-2 rounded-lg text-xs font-medium text-[#CBD6E6] hover:text-[#F4F7FC] bg-[#111C2D] border border-[#1D2B44] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#2785FF] hover:bg-[#3B92FF] disabled:opacity-60 text-[#04101D] cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
