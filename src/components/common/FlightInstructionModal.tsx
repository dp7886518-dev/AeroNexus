import { useEffect, useState, type FormEvent } from 'react';
import { CloudLightning, Radio, Send, X } from 'lucide-react';
import { api, ApiError } from '../../lib/api.ts';
import type {
  FlightInstructionPriority,
  FlightInstructionRecord,
  FlightInstructionType,
} from '../../types.ts';

export interface FlightInstructionTarget {
  mode: 'SINGLE' | 'BROADCAST';
  airportCode: string;
  flightId?: string | null;
  corridorId?: string | null;
  flightNumber: string;
  routeLabel: string;
  suggestedWeather?: string;
  suggestedMessage?: string;
  broadcastTargets?: Array<{
    flightId?: string | null;
    corridorId?: string | null;
    flightNumber: string;
    airportCode?: string;
  }>;
}

interface FlightInstructionModalProps {
  target: FlightInstructionTarget | null;
  onClose: () => void;
  onDispatched: (instructions: FlightInstructionRecord[]) => void;
}

const INSTRUCTION_TYPES: ReadonlyArray<{
  id: FlightInstructionType;
  label: string;
  defaultMsg: string;
}> = [
  {
    id: 'WEATHER_AVOIDANCE',
    label: 'Weather Avoidance',
    defaultMsg: 'Deviate 20 NM North around convective weather cell; report clear of build-ups.',
  },
  {
    id: 'ALTITUDE_CHANGE',
    label: 'Altitude / FL',
    defaultMsg: 'Climb and maintain FL380 immediately to top weather / jet shear layer.',
  },
  {
    id: 'HEADING_VECTOR',
    label: 'Heading Vector',
    defaultMsg: 'Turn right heading 295° for ATC traffic spacing and storm avoidance.',
  },
  {
    id: 'SPEED_ADJUST',
    label: 'Speed Adjust',
    defaultMsg: 'Maintain turbulence penetration speed 275 kts / Mach 0.78 until smooth.',
  },
  {
    id: 'HOLD_PATTERN',
    label: 'Hold Pattern',
    defaultMsg: 'Enter holding pattern at published arrival fix; expect 15-min EFC clearance.',
  },
  {
    id: 'REROUTE',
    label: 'Reroute Airway',
    defaultMsg: 'Cleared direct alternate airway waypoint; expect revised ETA update.',
  },
  {
    id: 'DIVERT',
    label: 'Divert Alternate',
    defaultMsg: 'Divert to designated alternate hub due to terminal weather minima.',
  },
  {
    id: 'CLEAR_APPROACH',
    label: 'Clear Approach',
    defaultMsg: 'Cleared ILS approach runway in use; report established on localizer.',
  },
];

export function FlightInstructionModal({
  target,
  onClose,
  onDispatched,
}: FlightInstructionModalProps) {
  const [instructionType, setInstructionType] = useState<FlightInstructionType>('WEATHER_AVOIDANCE');
  const [priority, setPriority] = useState<FlightInstructionPriority>('URGENT');
  const [altitudeFl, setAltitudeFl] = useState('FL380');
  const [headingDeg, setHeadingDeg] = useState('');
  const [speedKts, setSpeedKts] = useState('');
  const [weatherReason, setWeatherReason] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    setError(null);
    const hasWx = Boolean(target.suggestedWeather || target.suggestedMessage);
    setInstructionType(hasWx ? 'WEATHER_AVOIDANCE' : 'HEADING_VECTOR');
    setPriority(hasWx ? 'URGENT' : 'ROUTINE');
    setWeatherReason(target.suggestedWeather || '');
    setMessage(
      target.suggestedMessage ||
        (hasWx
          ? `Weather advisory (${target.suggestedWeather}): deviate 15° around convective core and maintain FL380.`
          : 'Maintain present heading and cruise flight level; report next waypoint check-in.')
    );
    setAltitudeFl('FL380');
    setHeadingDeg('');
    setSpeedKts('');
  }, [target]);

  if (!target) return null;

  function applyPreset(type: FlightInstructionType) {
    setInstructionType(type);
    const preset = INSTRUCTION_TYPES.find((item) => item.id === type);
    if (preset) {
      setMessage(preset.defaultMsg);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!target || !message.trim()) return;
    setSubmitting(true);
    setError(null);

    try {
      if (target.mode === 'BROADCAST') {
        const res = await api.broadcastFlightInstructions(target.airportCode, {
          instructionType,
          priority,
          altitudeFl: altitudeFl.trim() || null,
          speedKts: speedKts ? Number(speedKts) : null,
          weatherReason: weatherReason.trim(),
          message: message.trim(),
          targets: target.broadcastTargets,
        });
        onDispatched(res.instructions);
        onClose();
      } else {
        const res = await api.createFlightInstruction(target.airportCode, {
          flightId: target.flightId ?? null,
          corridorId: target.corridorId ?? null,
          flightNumber: target.flightNumber,
          instructionType,
          priority,
          headingDeg: headingDeg ? Number(headingDeg) : null,
          altitudeFl: altitudeFl.trim() || null,
          speedKts: speedKts ? Number(speedKts) : null,
          weatherReason: weatherReason.trim(),
          message: message.trim(),
        });
        onDispatched([res.instruction]);
        onClose();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to dispatch flight instruction.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[100] bg-[#040811]/85 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Dispatch ATC & Weather Flight Instruction"
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#0A111F] border border-[#243652] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1D2B44] bg-[#070B14] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] font-mono text-[#00D9FF] font-semibold">
              <Radio className="w-3.5 h-3.5" />
              <span>
                {target.mode === 'BROADCAST'
                  ? `BROADCAST TO ALL ACTIVE FLIGHTS · ${target.airportCode}`
                  : `ATC / DISPATCH UPLINK · ${target.flightNumber}`}
              </span>
            </div>
            <h3 className="mt-0.5 text-base font-display font-semibold text-[#F4F7FC] truncate">
              {target.mode === 'BROADCAST'
                ? `Instruct Every Active Flight (${target.broadcastTargets?.length ?? 'Hub'})`
                : `Instruct Flight ${target.flightNumber}`}
            </h3>
            <p className="text-xs text-[#91A0B5] truncate">{target.routeLabel}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close flight instruction dialog"
            className="w-8 h-8 rounded-lg bg-[#0D1422] hover:bg-[#162338] border border-[#1D2B44] text-[#CBD6E6] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {target.suggestedWeather && (
            <div className="px-3.5 py-2.5 rounded-xl bg-[#FFB547]/10 border border-[#FFB547]/40 flex items-start gap-2.5 text-xs">
              <CloudLightning className="w-4 h-4 text-[#FFB547] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-mono text-[10px] font-semibold text-[#FFB547] uppercase">
                  Active Weather Hazard Detected
                </div>
                <div className="text-[#F4F7FC] mt-0.5">{target.suggestedWeather}</div>
              </div>
            </div>
          )}

          <div>
            <div className="text-[11px] font-medium text-[#91A0B5] mb-1.5">Instruction Preset</div>
            <div className="flex flex-wrap gap-1.5">
              {INSTRUCTION_TYPES.map((item) => {
                const active = instructionType === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => applyPreset(item.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#00D9FF]/20 border-[#00D9FF]/60 text-[#00D9FF]'
                        : 'bg-[#070B14] border-[#1D2B44] text-[#91A0B5] hover:text-[#F4F7FC]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="block text-[10px] font-mono text-[#91A0B5] mb-1 uppercase">
                Priority
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as FlightInstructionPriority)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#070B14] border border-[#1D2B44] text-xs text-[#F4F7FC] focus:outline-none focus:border-[#00D9FF]"
              >
                <option value="ROUTINE">ROUTINE</option>
                <option value="URGENT">URGENT</option>
                <option value="EMERGENCY">EMERGENCY</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-mono text-[#91A0B5] mb-1 uppercase">
                Flight Level
              </label>
              <input
                type="text"
                value={altitudeFl}
                onChange={(e) => setAltitudeFl(e.target.value)}
                placeholder="FL380"
                className="w-full h-9 px-2.5 rounded-lg bg-[#070B14] border border-[#1D2B44] text-xs font-mono text-[#F4F7FC] focus:outline-none focus:border-[#00D9FF]"
              />
            </div>
            <div>
              <label className="block text-[10px] font-mono text-[#91A0B5] mb-1 uppercase">
                Heading (°)
              </label>
              <input
                type="number"
                min={0}
                max={360}
                disabled={target.mode === 'BROADCAST'}
                value={headingDeg}
                onChange={(e) => setHeadingDeg(e.target.value)}
                placeholder={target.mode === 'BROADCAST' ? 'Auto' : '295'}
                className="w-full h-9 px-2.5 rounded-lg bg-[#070B14] border border-[#1D2B44] text-xs font-mono text-[#F4F7FC] disabled:opacity-45 focus:outline-none focus:border-[#00D9FF]"
              />
            </div>
            <div>
              <label className="block text-[10px] font-mono text-[#91A0B5] mb-1 uppercase">
                Speed (kts)
              </label>
              <input
                type="number"
                min={120}
                max={620}
                value={speedKts}
                onChange={(e) => setSpeedKts(e.target.value)}
                placeholder="280"
                className="w-full h-9 px-2.5 rounded-lg bg-[#070B14] border border-[#1D2B44] text-xs font-mono text-[#F4F7FC] focus:outline-none focus:border-[#00D9FF]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-mono text-[#91A0B5] mb-1 uppercase">
              Weather / Operational Reason (optional)
            </label>
            <input
              type="text"
              value={weatherReason}
              onChange={(e) => setWeatherReason(e.target.value)}
              placeholder="e.g. SIGMET Thunderstorm Cell, 58kt Crosswind, CAT Core"
              className="w-full h-9 px-3 rounded-lg bg-[#070B14] border border-[#1D2B44] text-xs text-[#F4F7FC] placeholder:text-[#6B7E99] focus:outline-none focus:border-[#00D9FF]"
            />
          </div>

          <div>
            <label className="block text-[10px] font-mono text-[#91A0B5] mb-1 uppercase">
              Clearance / Instruction Text
            </label>
            <textarea
              required
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Enter ATC vector, weather avoidance, hold, or speed instruction..."
              className="w-full px-3 py-2 rounded-lg bg-[#070B14] border border-[#1D2B44] text-xs text-[#F4F7FC] placeholder:text-[#6B7E99] focus:outline-none focus:border-[#00D9FF]"
            />
          </div>

          {error && (
            <div className="px-3 py-2 rounded-lg bg-[#FF5268]/15 border border-[#FF5268]/45 text-xs text-[#FF98A5]">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-lg bg-[#0D1422] hover:bg-[#162338] border border-[#1D2B44] text-xs font-medium text-[#CBD6E6] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !message.trim()}
              className="h-9 px-4 rounded-lg bg-gradient-to-r from-[#2785FF] to-[#00D9FF] hover:brightness-110 disabled:opacity-50 text-xs font-semibold text-[#050C17] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {submitting
                  ? 'Transmitting...'
                  : target.mode === 'BROADCAST'
                  ? 'Transmit to All Flights'
                  : 'Transmit Instruction'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
