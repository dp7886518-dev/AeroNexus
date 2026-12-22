import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AlertTriangle, Bell, ChevronDown, Clock, Globe2, MapPin, Menu, RefreshCw, Search, User } from 'lucide-react';
import type { AirportRecord, AppView, DisruptionRecord, UserProfile } from '../../types.ts';

interface TopBarProps {
  activeViewLabel: string;
  activeAirportCode: string;
  airports: AirportRecord[];
  onSelectAirport: (code: string) => void;
  dataProvenance: string;
  disruptions: DisruptionRecord[];
  user: UserProfile;
  sessionExpiresAt: string | null;
  onSessionExpired: () => void;
  loading: boolean;
  onRefresh: () => void;
  onOpenMobileMenu: () => void;
  onOpenCommandPalette: () => void;
  onOpenGlobe: () => void;
  onNavigate: (view: AppView) => void;
}

export function TopBar({
  activeViewLabel,
  activeAirportCode,
  airports,
  onSelectAirport,
  dataProvenance,
  disruptions,
  user,
  sessionExpiresAt,
  onSessionExpired,
  loading,
  onRefresh,
  onOpenMobileMenu,
  onOpenCommandPalette,
  onOpenGlobe,
  onNavigate,
}: TopBarProps) {
  const [notifOpen, setNotifOpen] = useState(false);
  const [hubOpen, setHubOpen] = useState(false);
  const [hubSearch, setHubSearch] = useState('');
  const [hubRegion, setHubRegion] = useState<'ALL' | 'INDIA' | 'INTERNATIONAL'>('ALL');
  const [sessionRemainingMs, setSessionRemainingMs] = useState<number | null>(null);
  const [utcClock, setUtcClock] = useState<string>(() => new Date().toISOString().slice(11, 19));
  const expiredFiredRef = useRef(false);
  const notifRef = useRef<HTMLDivElement | null>(null);
  const hubRef = useRef<HTMLDivElement | null>(null);
  const hubSearchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const tickUtc = () => setUtcClock(new Date().toISOString().slice(11, 19));
    tickUtc();
    const utcTimer = window.setInterval(tickUtc, 1000);
    return () => window.clearInterval(utcTimer);
  }, []);

  useEffect(() => {
    expiredFiredRef.current = false;
    if (!sessionExpiresAt) {
      setSessionRemainingMs(null);
      return;
    }
    const targetMs = Date.parse(sessionExpiresAt);
    if (!Number.isFinite(targetMs)) {
      setSessionRemainingMs(null);
      return;
    }

    const updateRemaining = () => {
      const remaining = Math.max(0, targetMs - Date.now());
      setSessionRemainingMs(remaining);
      if (remaining === 0 && !expiredFiredRef.current) {
        expiredFiredRef.current = true;
        onSessionExpired();
      }
    };

    updateRemaining();
    const timer = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timer);
  }, [sessionExpiresAt, onSessionExpired]);

  const sessionTiming = useMemo(() => {
    if (sessionRemainingMs === null || !sessionExpiresAt) return null;
    const totalSeconds = Math.floor(sessionRemainingMs / 1000);
    const hours = String(Math.floor(totalSeconds / 3600)).padStart(2, '0');
    const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
    const seconds = String(totalSeconds % 60).padStart(2, '0');
    const expiresLabel = new Date(sessionExpiresAt).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
    const toneClass =
      totalSeconds <= 120
        ? 'border-[#FF5268]/50 bg-[#FF5268]/12 text-[#FF98A5]'
        : totalSeconds <= 900
        ? 'border-[#FFB547]/50 bg-[#FFB547]/12 text-[#FFD796]'
        : 'border-[#1D2B44] bg-[#0D1422] text-[#CBD6E6]';
    const iconClass =
      totalSeconds <= 120
        ? 'text-[#FF5268]'
        : totalSeconds <= 900
        ? 'text-[#FFB547]'
        : 'text-[#00D9FF]';

    return {
      countdown: `${hours}:${minutes}:${seconds}`,
      title: `Session expires ${expiresLabel}`,
      toneClass,
      iconClass,
    };
  }, [sessionRemainingMs, sessionExpiresAt]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (hubRef.current && !hubRef.current.contains(e.target as Node)) {
        setHubOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    if (hubOpen) {
      setHubSearch('');
      window.setTimeout(() => hubSearchInputRef.current?.focus(), 20);
    }
  }, [hubOpen]);

  const activeAlerts = disruptions.filter((d) => d.status !== 'RESOLVED');

  const activeAirport = useMemo(
    () => airports.find((a) => a.iataCode === activeAirportCode) || null,
    [airports, activeAirportCode]
  );

  const filteredAirports = useMemo(() => {
    const q = hubSearch.trim().toLowerCase();
    return airports
      .filter((a) => {
        if (hubRegion === 'INDIA' && a.country !== 'India') return false;
        if (hubRegion === 'INTERNATIONAL' && a.country === 'India') return false;
        if (!q) return true;
        return (
          a.iataCode.toLowerCase().includes(q) ||
          a.icaoCode.toLowerCase().includes(q) ||
          a.city.toLowerCase().includes(q) ||
          a.country.toLowerCase().includes(q) ||
          a.name.toLowerCase().includes(q)
        );
      })
      .slice(0, 60);
  }, [airports, hubRegion, hubSearch]);

  const isQuickPin =
    activeAirportCode === 'HYD' || activeAirportCode === 'BOM' || activeAirportCode === 'VTZ';

  return (
    <header className="h-16 sticky top-0 z-30 bg-[#070B14]/92 backdrop-blur-md border-b border-[#1D2B44] px-4 lg:px-7 flex items-center justify-between gap-3">
      {/* Left: mobile menu + breadcrumb */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation"
          className="lg:hidden w-9 h-9 flex items-center justify-center rounded-lg border border-[#1D2B44] bg-[#0D1422] text-[#F4F7FC] shrink-0 cursor-pointer"
        >
          <Menu className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2 min-w-0 text-sm whitespace-nowrap">
          <span className="text-[#91A0B5] hidden sm:inline">AeroNexus</span>
          <span className="text-[#3C5070] hidden sm:inline">/</span>
          <span className="font-display font-semibold text-[#F4F7FC] truncate">{activeViewLabel}</span>
          <span className="hidden md:inline text-xs font-mono text-[#00D9FF] ml-1">
            {activeAirportCode} · {dataProvenance}
          </span>
        </div>
      </div>

      {/* Right: UTC ops clock, Session expiry, Airport switcher + Global Hub dropdown, search trigger, notifications, refresh, profile */}
      <div className="flex items-center gap-2 shrink-0">
        <div
          title="Coordinated Universal Time (AOCC Zulu Clock)"
          className="hidden 2xl:inline-flex h-9 px-2.5 rounded-lg border border-[#1D2B44] bg-[#0D1422] items-center gap-1.5 text-xs font-mono tabular-nums whitespace-nowrap shrink-0 text-[#22C98A]"
        >
          <span className="text-[10px] text-[#91A0B5]">UTC</span>
          <span>{utcClock}Z</span>
        </div>

        {sessionTiming && (
          <div
            title={sessionTiming.title}
            aria-label={`Session expires in ${sessionTiming.countdown}`}
            className={`h-9 px-2.5 rounded-lg border inline-flex items-center gap-1.5 text-xs font-mono tabular-nums whitespace-nowrap shrink-0 ${sessionTiming.toneClass}`}
          >
            <Clock className={`w-3.5 h-3.5 shrink-0 ${sessionTiming.iconClass}`} />
            <span className="hidden xl:inline text-[11px] text-[#91A0B5]">Exp</span>
            <span>{sessionTiming.countdown}</span>
          </div>
        )}

        <div
          role="group"
          aria-label="Quick hub selector"
          className="hidden sm:flex items-center gap-0.5 p-1 rounded-lg bg-[#0D1422] border border-[#1D2B44]"
        >
          {(['HYD', 'BOM', 'VTZ'] as const).map((code) => {
            const selected = activeAirportCode === code;
            return (
              <button
                key={code}
                type="button"
                onClick={() => onSelectAirport(code)}
                className={`relative px-2.5 py-1 rounded-md text-xs font-mono font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  selected ? 'text-[#050C17]' : 'text-[#91A0B5] hover:text-[#F4F7FC]'
                }`}
              >
                {selected && (
                  <motion.span
                    layoutId="hub-switcher-pill"
                    transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                    className="absolute inset-0 rounded-md bg-gradient-to-r from-[#2785FF] to-[#00D9FF]"
                    aria-hidden="true"
                  />
                )}
                <span className="relative">{code}</span>
              </button>
            );
          })}
        </div>

        {/* All Airports Global Selector Dropdown */}
        <div className="relative" ref={hubRef}>
          <button
            type="button"
            onClick={() => setHubOpen((v) => !v)}
            aria-label="Browse all India and international airports"
            className={`h-9 px-2.5 sm:px-3 rounded-lg border text-xs font-mono inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              !isQuickPin
                ? 'bg-[#00D9FF]/15 border-[#00D9FF]/60 text-[#00D9FF]'
                : 'bg-[#0D1422] hover:bg-[#162338] border-[#1D2B44] text-[#CBD6E6] hover:text-[#F4F7FC]'
            }`}
          >
            <MapPin className="w-3.5 h-3.5 shrink-0" />
            <span>{!isQuickPin ? activeAirportCode : `All (${airports.length || '—'})`}</span>
            <ChevronDown className="w-3 h-3 opacity-75 shrink-0" />
          </button>

          <AnimatePresence>
            {hubOpen && (
              <motion.div
                initial={{ opacity: 0, y: 8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.98 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="absolute right-0 mt-2 w-[340px] max-w-[calc(100vw-2rem)] rounded-xl anx-overlay-surface overflow-hidden z-50"
              >
                <div className="p-3 border-b border-[#1D2B44] space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-display font-semibold text-[#F4F7FC]">
                      Select Airport Hub
                    </span>
                    <span className="font-mono text-[10px] text-[#91A0B5]">
                      Active: {activeAirport ? `${activeAirport.iataCode} (${activeAirport.country})` : activeAirportCode}
                    </span>
                  </div>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#91A0B5] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      ref={hubSearchInputRef}
                      type="text"
                      value={hubSearch}
                      onChange={(e) => setHubSearch(e.target.value)}
                      placeholder="Search IATA, city, country, airport..."
                      className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#070B14] border border-[#1D2B44] text-xs text-[#F4F7FC] placeholder:text-[#6B7E99] focus:outline-none focus:border-[#00D9FF]"
                    />
                  </div>
                  <div className="flex items-center gap-1 p-0.5 rounded-md bg-[#070B14] border border-[#1D2B44]">
                    {(
                      [
                        ['ALL', 'All'],
                        ['INDIA', 'India'],
                        ['INTERNATIONAL', 'International'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setHubRegion(id)}
                        className={`flex-1 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                          hubRegion === id
                            ? 'bg-[#1D2E49] text-[#00D9FF]'
                            : 'text-[#91A0B5] hover:text-[#F4F7FC]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <ul className="max-h-72 overflow-y-auto divide-y divide-[#1D2B44]/60">
                  {filteredAirports.length === 0 ? (
                    <li className="px-4 py-6 text-center text-xs text-[#91A0B5]">
                      No airports match &ldquo;{hubSearch}&rdquo;.
                    </li>
                  ) : (
                    filteredAirports.map((ap) => {
                      const selected = ap.iataCode === activeAirportCode;
                      return (
                        <li key={ap.iataCode}>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectAirport(ap.iataCode);
                              setHubOpen(false);
                            }}
                            className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                              selected ? 'bg-[#00D9FF]/12' : 'hover:bg-[#111C2D]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`font-mono text-xs font-semibold ${
                                    selected ? 'text-[#00D9FF]' : 'text-[#F4F7FC]'
                                  }`}
                                >
                                  {ap.iataCode}
                                </span>
                                <span className="text-[11px] text-[#91A0B5] truncate">
                                  {ap.city}
                                </span>
                              </div>
                              <div className="text-[10px] text-[#6B7E99] truncate">{ap.name}</div>
                            </div>
                            <span
                              className={`text-[10px] font-mono shrink-0 ${
                                ap.country === 'India' ? 'text-[#22C98A]' : 'text-[#7AAEFF]'
                              }`}
                            >
                              {ap.country === 'India' ? 'IN' : ap.country.slice(0, 12)}
                            </span>
                          </button>
                        </li>
                      );
                    })
                  )}
                </ul>

                <div className="px-3.5 py-2 border-t border-[#1D2B44] flex items-center justify-between text-[11px]">
                  <span className="text-[#6B7E99] font-mono">
                    Showing {filteredAirports.length} of {airports.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setHubOpen(false);
                      onNavigate('airports');
                    }}
                    className="text-[#00D9FF] hover:text-[#66E7FF] font-medium cursor-pointer"
                  >
                    Open Full Directory →
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <button
          type="button"
          onClick={onOpenGlobe}
          aria-label="Open interactive 3D Globe"
          title="Open interactive zoomable 3D Globe"
          className="h-9 px-2.5 sm:px-3 rounded-lg bg-[#00D9FF]/12 hover:bg-[#00D9FF]/22 border border-[#00D9FF]/45 text-xs font-medium text-[#00D9FF] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Globe2 className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Globe</span>
        </button>

        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label="Quick search"
          className="h-9 px-2.5 sm:px-3 rounded-lg bg-[#0D1422] hover:bg-[#162338] border border-[#1D2B44] text-xs text-[#91A0B5] hover:text-[#F4F7FC] inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Search className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">Search</span>
          <span className="hidden xl:inline font-mono text-[10px] text-[#6B7E99] border border-[#1D2B44] rounded px-1 py-0.5">
            ⌘K
          </span>
        </button>

        {/* Notifications dropdown wired to real disruption alerts */}
        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => setNotifOpen((v) => !v)}
            aria-label="Active disruptions"
            className="h-9 w-9 rounded-lg bg-[#0D1422] hover:bg-[#162338] border border-[#1D2B44] text-[#CBD6E6] hover:text-[#F4F7FC] inline-flex items-center justify-center transition-colors cursor-pointer relative shrink-0"
          >
            <Bell className="w-4 h-4" />
            {activeAlerts.length > 0 && (
              <span className="sr-only">{activeAlerts.length} active alerts</span>
            )}
          </button>

          <AnimatePresence>
            {notifOpen && (
              <motion.div
                initial={{ opacity: 0, y: 8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.98 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="absolute right-0 mt-2 w-[320px] max-w-[calc(100vw-2rem)] rounded-xl anx-overlay-surface overflow-hidden z-50"
              >
                <div className="px-4 py-3 border-b border-[#1D2B44] flex items-center justify-between">
                  <span className="text-xs font-display font-semibold text-[#F4F7FC]">
                    Active Alerts · {activeAirportCode}
                  </span>
                  <span className="text-[11px] font-mono text-[#91A0B5] tabular-nums">
                    {activeAlerts.length} open
                  </span>
                </div>
                {activeAlerts.length === 0 ? (
                  <div className="px-4 py-6 text-xs text-[#91A0B5] text-center">
                    No active disruptions reported for {activeAirportCode}.
                  </div>
                ) : (
                  <ul className="divide-y divide-[#1D2B44] max-h-72 overflow-y-auto">
                    {activeAlerts.slice(0, 6).map((alert) => (
                      <li key={alert.id} className="px-4 py-3 hover:bg-[#111C2D] transition-colors">
                        <div className="flex items-center gap-1.5 text-[11px] font-mono">
                          <AlertTriangle
                            className={`w-3 h-3 shrink-0 ${
                              alert.severity === 'CRITICAL'
                                ? 'text-[#FF5268]'
                                : alert.severity === 'HIGH'
                                ? 'text-[#FFB547]'
                                : 'text-[#00D9FF]'
                            }`}
                          />
                          <span className="text-[#F4F7FC]">{alert.severity}</span>
                          <span className="text-[#6B7E99]">·</span>
                          <span className="text-[#91A0B5]">{alert.flight_number || alert.category}</span>
                        </div>
                        <p className="mt-1 text-xs font-medium text-[#E4ECF7]">{alert.title}</p>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="px-4 py-2.5 border-t border-[#1D2B44] flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setNotifOpen(false);
                      onNavigate('disruptions');
                    }}
                    className="text-xs font-medium text-[#00D9FF] hover:text-[#66E7FF] cursor-pointer"
                  >
                    Open Disruptions Console
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          aria-label="Refresh airport data"
          className="h-9 w-9 sm:w-auto sm:px-3 rounded-lg bg-[#0D1422] hover:bg-[#162338] border border-[#1D2B44] text-xs font-medium text-[#CBD6E6] hover:text-[#F4F7FC] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#00D9FF]' : ''}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('settings')}
          title={`${user.fullName} — Settings`}
          aria-label="Open profile and settings"
          className="hidden sm:inline-flex h-9 w-9 rounded-lg bg-[#111C2D] hover:bg-[#162338] border border-[#2B3F63] text-[#00D9FF] items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <User className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}
