import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { QrCode, RefreshCw } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import type { UserProfile } from '../types.ts';

interface PassengersAndQrPageProps {
  airportCode: string;
  user: UserProfile;
  mode: 'rebooking' | 'qr';
}

export function PassengersAndQrPage({ airportCode, user, mode }: PassengersAndQrPageProps) {
  const [passengers, setPassengers] = useState<Array<Record<string, unknown>>>([]);
  const [candidateFlights, setCandidateFlights] = useState<Array<Record<string, unknown>>>([]);
  const [selectedRebookFlight, setSelectedRebookFlight] = useState<Record<string, string>>({});
  const [qrPreview, setQrPreview] = useState<{ name: string; pnr: string; token: string; dataUrl: string } | null>(null);
  const [verifyTokenInput, setVerifyTokenInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; message: string } | null>(null);

  const canManage = user.role === 'admin' || user.role === 'duty_manager';

  const loadPassengers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listPassengers(airportCode);
      setPassengers(res.passengers);
      setCandidateFlights(res.candidateFlights);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : 'Unable to load passengers.',
      });
    } finally {
      setLoading(false);
    }
  }, [airportCode]);

  useEffect(() => {
    void loadPassengers();
  }, [loadPassengers]);

  async function showQr(pax: Record<string, unknown>) {
    const token = String(pax.qr_token);
    const dataUrl = await QRCode.toDataURL(token, {
      width: 220,
      margin: 2,
      color: { dark: '#04101D', light: '#FFFFFF' },
    });
    setQrPreview({
      name: String(pax.full_name),
      pnr: String(pax.pnr),
      token,
      dataUrl,
    });
    setVerifyTokenInput(token);
  }

  async function handleRebook(paxId: string, name: string) {
    const flightId = selectedRebookFlight[paxId] || String(candidateFlights[0]?.id || '');
    if (!flightId) return;
    setFeedback(null);
    try {
      const res = await api.rebookPassenger(airportCode, paxId, flightId);
      setFeedback({
        type: 'ok',
        message: `Rebooked ${name} onto ${res.flightNumber}. Baggage rerouted & new QR token issued (${res.qrToken}).`,
      });
      await loadPassengers();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : 'Rebooking failed.',
      });
    }
  }

  async function handleVerifyQr() {
    if (!verifyTokenInput.trim()) return;
    setFeedback(null);
    try {
      const res = await api.checkinQr(airportCode, verifyTokenInput.trim());
      setFeedback({
        type: 'ok',
        message: `Verified check-in for ${res.passenger.fullName} (${res.passenger.pnr}) on ${res.passenger.flightNumber}.`,
      });
      await loadPassengers();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : 'QR verification failed.',
      });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl lg:text-2xl font-semibold text-white tracking-tight">
            {mode === 'qr' ? `QR Check-In — ${airportCode}` : `Passenger Rebooking — ${airportCode}`}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Rebooking updates flight assignment, linked baggage routing, and regenerates a signed QR boarding pass · SIMULATED records.
          </p>
        </div>
        <button
          onClick={() => void loadPassengers()}
          className="h-9 px-3 rounded-lg bg-[#0D1422] hover:bg-[#162238] border border-[#1E2D45] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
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

      {mode === 'qr' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-xl bg-[#0D1422] border border-[#1E2D45] p-6 space-y-4">
            <h2 className="text-base font-semibold text-white">Verify Boarding QR Token</h2>
            <p className="text-xs text-slate-400">
              Select any passenger below to generate their QR pass, or paste a token to verify check-in in SQLite.
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={verifyTokenInput}
                onChange={(e) => setVerifyTokenInput(e.target.value)}
                placeholder="ANX-HYD-..."
                className="flex-1 h-10 px-3 rounded-lg bg-[#0A101B] border border-[#1E2D45] text-sm font-mono text-white focus:outline-none focus:border-sky-400"
              />
              <button
                onClick={() => void handleVerifyQr()}
                className="h-10 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 text-[#04101D] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Verify Check-In
              </button>
            </div>
          </div>

          <div className="rounded-xl bg-[#0D1422] border border-[#1E2D45] p-6 flex items-center gap-5">
            {qrPreview ? (
              <>
                <img
                  src={qrPreview.dataUrl}
                  alt={`QR boarding pass for ${qrPreview.name}`}
                  className="w-36 h-36 rounded-lg bg-white p-1 shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-xs font-mono text-sky-400">{qrPreview.pnr}</div>
                  <div className="mt-1 text-base font-semibold text-white truncate">{qrPreview.name}</div>
                  <div className="mt-2 text-xs font-mono text-slate-400 break-all">{qrPreview.token}</div>
                </div>
              </>
            ) : (
              <div className="flex items-center gap-3 text-sm text-slate-400">
                <QrCode className="w-8 h-8 text-slate-600 shrink-0" />
                <span>Click “Generate QR” on any passenger row to render their scannable pass.</span>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="anx-panel rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#1E2D45] bg-[#0A101B] text-[11px] font-medium text-slate-400">
                <th className="py-3 px-4">Passenger / PNR</th>
                <th className="py-3 px-4">Flight</th>
                <th className="py-3 px-4">Seat / Class</th>
                <th className="py-3 px-4">Connection</th>
                <th className="py-3 px-4">Check-In</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2D45]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-slate-400">
                    Loading passenger manifest...
                  </td>
                </tr>
              ) : (
                passengers.map((p) => {
                  const id = String(p.id);
                  const conn = String(p.connection_status);
                  const connColor =
                    conn === 'MISSED'
                      ? 'text-rose-400'
                      : conn === 'AT_RISK'
                      ? 'text-amber-400'
                      : conn === 'REBOOKED'
                      ? 'text-sky-400'
                      : 'text-emerald-400';

                  return (
                    <tr key={id} className="hover:bg-[#111B2E]">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-medium text-white">{String(p.full_name)}</div>
                        <div className="text-[11px] font-mono text-slate-400">
                          {String(p.pnr)} · {String(p.phone)}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-200 whitespace-nowrap">
                        {String(p.flight_number || '—')}
                        {p.connection_flight_number ? (
                          <span className="block text-[11px] text-slate-400">
                            Conn: {String(p.connection_flight_number)}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-300 whitespace-nowrap">
                        {String(p.seat_number)} · {String(p.cabin_class)}
                      </td>
                      <td className={`py-3 px-4 font-mono whitespace-nowrap ${connColor}`}>{conn}</td>
                      <td className="py-3 px-4 font-mono text-slate-300 whitespace-nowrap">
                        {String(p.checkin_status)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {mode === 'rebooking' && canManage && (conn === 'MISSED' || conn === 'AT_RISK') && (
                            <>
                              <select
                                value={selectedRebookFlight[id] || String(candidateFlights[0]?.id || '')}
                                onChange={(e) =>
                                  setSelectedRebookFlight((prev) => ({ ...prev, [id]: e.target.value }))
                                }
                                className="h-8 px-2 rounded bg-[#0A101B] border border-[#2A3E5E] text-[11px] font-mono text-slate-100"
                              >
                                {candidateFlights.map((cf) => (
                                  <option key={String(cf.id)} value={String(cf.id)}>
                                    {String(cf.flight_number)} ({String(cf.destination_code)} · {String(cf.scheduled_time)})
                                  </option>
                                ))}
                              </select>
                              <button
                                onClick={() => void handleRebook(id, String(p.full_name))}
                                className="h-8 px-2.5 rounded bg-sky-500 hover:bg-sky-400 text-[#04101D] text-[11px] font-semibold cursor-pointer"
                              >
                                Rebook
                              </button>
                            </>
                          )}
                          <button
                            onClick={() => void showQr(p)}
                            className="h-8 px-2.5 rounded bg-[#111B2E] hover:bg-[#162238] border border-[#2A3E5E] text-[11px] font-medium text-slate-200 cursor-pointer"
                          >
                            Generate QR
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {mode === 'rebooking' && qrPreview && (
        <div className="rounded-xl bg-[#0D1422] border border-sky-500/40 p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <img
              src={qrPreview.dataUrl}
              alt={`QR pass for ${qrPreview.name}`}
              className="w-24 h-24 rounded-lg bg-white p-1"
            />
            <div>
              <div className="text-xs font-mono text-sky-400">{qrPreview.pnr}</div>
              <div className="text-sm font-semibold text-white">{qrPreview.name}</div>
              <div className="mt-1 text-xs font-mono text-slate-400">{qrPreview.token}</div>
            </div>
          </div>
          <button
            onClick={() => setQrPreview(null)}
            className="text-xs text-slate-400 hover:text-white cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}
