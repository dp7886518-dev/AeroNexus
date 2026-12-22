import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Search } from 'lucide-react';
import type { AirportRecord, AppView } from '../../types.ts';

interface CommandItem {
  id: string;
  label: string;
  group: string;
  keywords?: string;
  action: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  airports: AirportRecord[];
  onClose: () => void;
  onNavigate: (view: AppView) => void;
  onSelectAirport: (code: string) => void;
  onOpenGlobe: () => void;
  isAdmin: boolean;
}

export function CommandPalette({
  open,
  airports,
  onClose,
  onNavigate,
  onSelectAirport,
  onOpenGlobe,
  isAdmin,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const items: CommandItem[] = useMemo(() => {
    const base: CommandItem[] = [
      { id: 'v-globe', label: 'Open Interactive 3D Globe (Zoom & Explore)', group: 'Quick', keywords: 'earth world map zoom globe 3d', action: () => onOpenGlobe() },
      { id: 'v-overview', label: 'Overview Command Dashboard', group: 'Navigate', action: () => onNavigate('overview') },
      { id: 'v-flights', label: 'Live Flights Monitor', group: 'Navigate', action: () => onNavigate('flights') },
      { id: 'v-twin', label: '3D Airport Digital Twin', group: 'Navigate', action: () => onNavigate('roadmap-twin') },
      { id: 'v-disruptions', label: 'Disruption Detection & Simulator', group: 'Navigate', action: () => onNavigate('disruptions') },
      { id: 'v-agents', label: 'AI Command Centre (6 Agents)', group: 'Navigate', action: () => onNavigate('roadmap-agents') },
      { id: 'v-recovery', label: 'Recovery Plans & Approvals', group: 'Navigate', action: () => onNavigate('roadmap-recovery') },
      { id: 'v-map', label: 'Global & India Airport Map', group: 'Navigate', action: () => onNavigate('roadmap-map') },
      { id: 'v-gates', label: 'Gate Management', group: 'Navigate', action: () => onNavigate('roadmap-gates') },
      { id: 'v-baggage', label: 'Baggage Tracking', group: 'Navigate', action: () => onNavigate('roadmap-baggage') },
      { id: 'v-crew', label: 'Crew Roster & Duty Limits', group: 'Navigate', action: () => onNavigate('roadmap-crew') },
      { id: 'v-pax', label: 'Passenger Rebooking', group: 'Navigate', action: () => onNavigate('roadmap-passengers') },
      { id: 'v-qr', label: 'QR Check-In Scanner', group: 'Navigate', action: () => onNavigate('roadmap-qr') },
      { id: 'v-wa', label: 'WhatsApp Advisories', group: 'Navigate', action: () => onNavigate('roadmap-whatsapp') },
      { id: 'v-analytics', label: 'Global Hub Analytics & CSV Export', group: 'Navigate', action: () => onNavigate('roadmap-analytics') },
      { id: 'v-airports', label: `Airports Directory (${airports.length} global hubs)`, group: 'Navigate', action: () => onNavigate('airports') },
      { id: 'v-audit', label: 'Audit Logs', group: 'Navigate', action: () => onNavigate('audit') },
      { id: 'v-settings', label: 'System & Integration Settings', group: 'Navigate', action: () => onNavigate('settings') },
    ];
    if (isAdmin) {
      base.splice(16, 0, {
        id: 'v-users',
        label: 'Users & Access Control',
        group: 'Navigate',
        action: () => onNavigate('users'),
      });
    }
    const airportItems: CommandItem[] = airports.map((ap) => ({
      id: `h-${ap.iataCode}`,
      label: `Switch Hub → ${ap.iataCode} (${ap.city}, ${ap.country})`,
      group: ap.country === 'India' ? 'India' : 'International',
      keywords: `${ap.iataCode} ${ap.icaoCode} ${ap.name} ${ap.state} ${ap.country}`.toLowerCase(),
      action: () => onSelectAirport(ap.iataCode),
    }));
    return [...base, ...airportItems];
  }, [airports, isAdmin, onNavigate, onOpenGlobe, onSelectAirport]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 40);
    return items
      .filter(
        (i) =>
          i.label.toLowerCase().includes(q) ||
          i.group.toLowerCase().includes(q) ||
          (i.keywords && i.keywords.includes(q))
      )
      .slice(0, 60);
  }, [items, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % Math.max(1, filtered.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => (prev - 1 + Math.max(1, filtered.length)) % Math.max(1, filtered.length));
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        filtered[activeIndex].action();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, filtered, activeIndex, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-[70] bg-black/70 flex items-start justify-center pt-[12vh] px-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl anx-overlay-surface overflow-hidden"
            role="dialog"
            aria-label="Quick command navigation"
          >
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[#1D2B44]">
              <Search className="w-4 h-4 text-[#00D9FF] shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Jump to module or search any airport (HYD, DEL, DXB, LHR, JFK)..."
                className="flex-1 bg-transparent text-sm text-[#F4F7FC] placeholder:text-[#6B7E99] focus:outline-none"
              />
              <button
                type="button"
                onClick={onClose}
                className="text-[11px] font-mono text-[#91A0B5] hover:text-[#F4F7FC] border border-[#1D2B44] rounded px-1.5 py-0.5 cursor-pointer"
              >
                ESC
              </button>
            </div>

            <ul className="max-h-[340px] overflow-y-auto p-2 space-y-0.5">
              {filtered.length === 0 ? (
                <li className="py-8 text-center text-xs text-[#91A0B5]">No matching commands found.</li>
              ) : (
                filtered.map((item, idx) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => {
                        item.action();
                        onClose();
                      }}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                        idx === activeIndex
                          ? 'bg-[#2785FF]/20 text-[#F4F7FC]'
                          : 'text-[#CBD6E6] hover:bg-[#111C2D]'
                      }`}
                    >
                      <span className="truncate font-medium">{item.label}</span>
                      <span className="flex items-center gap-1.5 text-[11px] font-mono text-[#91A0B5] shrink-0">
                        <span>{item.group}</span>
                        <ArrowRight className="w-3 h-3" />
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
