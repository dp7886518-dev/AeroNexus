import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Send } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import type { UserProfile } from '../types.ts';

interface WhatsAppPageProps {
  airportCode: string;
  user: UserProfile;
}

export function WhatsAppPage({ airportCode, user }: WhatsAppPageProps) {
  const [configured, setConfigured] = useState(false);
  const [logs, setLogs] = useState<Array<Record<string, unknown>>>([]);
  const [passengers, setPassengers] = useState<Array<Record<string, unknown>>>([]);
  const [passengerId, setPassengerId] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('+919000010101');
  const [messageBody, setMessageBody] = useState(
    `AeroNexus ${airportCode} Advisory: Your connecting flight schedule has been updated. Please check with the transfer desk for your new boarding gate.`
  );
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; message: string } | null>(null);

  const canSend = user.role === 'admin' || user.role === 'duty_manager';

  const loadData = useCallback(async () => {
    try {
      const [wa, pax] = await Promise.all([
        api.listWhatsApp(airportCode),
        api.listPassengers(airportCode),
      ]);
      setConfigured(wa.configured);
      setLogs(wa.logs);
      setPassengers(pax.passengers);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : 'Unable to load notification logs.',
      });
    }
  }, [airportCode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function handleSelectPassenger(id: string) {
    setPassengerId(id);
    const match = passengers.find((p) => String(p.id) === id);
    if (match) {
      setRecipientPhone(String(match.phone));
      setMessageBody(
        `AeroNexus ${airportCode} Advisory for ${String(match.full_name)} (PNR ${String(match.pnr)}): Your flight ${String(match.flight_number || '')} status is under recovery coordination.`
      );
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSending(true);
    setFeedback(null);
    try {
      const res = await api.sendWhatsApp(airportCode, {
        passengerId: passengerId || undefined,
        recipientPhone: recipientPhone.trim(),
        messageBody: messageBody.trim(),
      });
      setFeedback({
        type: 'ok',
        message: `Notification recorded with status ${res.deliveryStatus}.${
          res.errorMessage ? ` ${res.errorMessage}` : ''
        }`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : 'Failed to send notification.',
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl lg:text-2xl font-semibold text-white tracking-tight">
          WhatsApp Notifications — {airportCode}
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Twilio Gateway Status:{' '}
          <span className="font-mono text-sky-300">
            {configured ? 'Live Twilio Credentials Configured' : 'Dry-Run Mode (Twilio env vars unset)'}
          </span>
        </p>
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

      {canSend && (
        <form onSubmit={handleSubmit} className="anx-panel rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-white">Compose Passenger Advisory</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Passenger (optional)</label>
              <select
                value={passengerId}
                onChange={(e) => handleSelectPassenger(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#0A101B] border border-[#1E2D45] text-sm text-white"
              >
                <option value="">Manual recipient</option>
                {passengers.map((p) => (
                  <option key={String(p.id)} value={String(p.id)}>
                    {String(p.full_name)} ({String(p.pnr)}) — {String(p.phone)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Recipient Phone (E.164)</label>
              <input
                type="tel"
                required
                value={recipientPhone}
                onChange={(e) => setRecipientPhone(e.target.value)}
                placeholder="+919000010101"
                className="w-full h-10 px-3 rounded-lg bg-[#0A101B] border border-[#1E2D45] text-sm font-mono text-white"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Message Body</label>
            <textarea
              rows={3}
              required
              maxLength={600}
              value={messageBody}
              onChange={(e) => setMessageBody(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0A101B] border border-[#1E2D45] text-sm text-white resize-none"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={sending}
              className="h-10 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:bg-sky-800 text-[#04101D] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sending ? 'Dispatching...' : configured ? 'Send WhatsApp' : 'Log Dry-Run Preview'}</span>
            </button>
          </div>
        </form>
      )}

      <div className="anx-panel rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#1E2D45] bg-[#0A101B] text-[11px] font-medium text-slate-400">
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Recipient</th>
                <th className="py-3 px-4">Message</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Sender</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2D45]">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 px-4 text-center text-slate-400">
                    No WhatsApp notifications logged for {airportCode} yet.
                  </td>
                </tr>
              ) : (
                logs.map((l) => (
                  <tr key={String(l.id)} className="hover:bg-[#111B2E]">
                    <td className="py-3 px-4 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                      {new Date(String(l.created_at)).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-200 whitespace-nowrap">
                      {String(l.recipient_phone)}
                    </td>
                    <td className="py-3 px-4 text-slate-300 max-w-md">{String(l.message_body)}</td>
                    <td className="py-3 px-4 font-mono text-sky-300 whitespace-nowrap">
                      {String(l.delivery_status)}
                    </td>
                    <td className="py-3 px-4 text-slate-400 whitespace-nowrap">{String(l.sent_by_email)}</td>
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
