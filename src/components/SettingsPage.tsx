import { useEffect, useState } from 'react';
import { Database, Globe, Mail, Shield, User } from 'lucide-react';
import { api } from '../lib/api.ts';
import { getConnectedGmailEmail, getGmailAccessToken } from '../lib/gmailAuth.ts';
import type { UserProfile } from '../types.ts';
import { PageHeader } from './common/StatusText.tsx';

interface SettingsPageProps {
  user: UserProfile;
  airportCode: string;
}

export function SettingsPage({ user, airportCode }: SettingsPageProps) {
  const [health, setHealth] = useState<{
    status: string;
    phase: number;
    phaseLabel: string;
    database: { engine: string; postgresReadySchema: boolean; airports: number; flights: number };
  } | null>(null);
  const [geminiReady, setGeminiReady] = useState<boolean | null>(null);
  const [waReady, setWaReady] = useState<boolean | null>(null);

  useEffect(() => {
    void api.health().then(setHealth).catch(() => setHealth(null));
    void api.listAgentRuns(airportCode).then((r) => setGeminiReady(r.geminiConfigured)).catch(() => setGeminiReady(null));
    void api.listWhatsApp(airportCode).then((w) => setWaReady(w.configured)).catch(() => setWaReady(null));
  }, [airportCode]);

  const mapsKeyPresent = Boolean((import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim());
  const gmailConnected = Boolean(getGmailAccessToken() && getConnectedGmailEmail());

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="Workspace Configuration"
        title="Settings & Integrations"
        description="Review active operator credentials, database engine status, and connected external service readiness without exposing sensitive keys."
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="anx-panel rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-[#00D9FF]">
            <User className="w-4 h-4" />
            <h2 className="text-base font-display font-semibold text-[#F4F7FC]">Operator Profile</h2>
          </div>
          <dl className="grid grid-cols-2 gap-4 text-xs pt-2 border-t border-[#1D2B44]">
            <div>
              <dt className="text-[#91A0B5]">Full Name</dt>
              <dd className="mt-1 font-medium text-[#F4F7FC]">{user.fullName}</dd>
            </div>
            <div>
              <dt className="text-[#91A0B5]">Email</dt>
              <dd className="mt-1 font-mono text-[#F4F7FC] truncate">{user.email}</dd>
            </div>
            <div>
              <dt className="text-[#91A0B5]">Role</dt>
              <dd className="mt-1 font-mono text-[#00D9FF]">{user.role.replace('_', ' ')}</dd>
            </div>
            <div>
              <dt className="text-[#91A0B5]">Assigned Hub</dt>
              <dd className="mt-1 font-mono text-[#F4F7FC]">{user.assignedAirportCode || 'All Hubs (HYD/BOM/VTZ)'}</dd>
            </div>
          </dl>
        </section>

        <section className="anx-panel rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-[#A288FF]">
            <Database className="w-4 h-4" />
            <h2 className="text-base font-display font-semibold text-[#F4F7FC]">Persistence Engine</h2>
          </div>
          <dl className="grid grid-cols-2 gap-4 text-xs pt-2 border-t border-[#1D2B44]">
            <div>
              <dt className="text-[#91A0B5]">Database</dt>
              <dd className="mt-1 font-mono text-[#F4F7FC]">{health?.database.engine || 'Loading...'}</dd>
            </div>
            <div>
              <dt className="text-[#91A0B5]">Schema Mode</dt>
              <dd className="mt-1 font-mono text-[#22C98A]">
                {health?.database.postgresReadySchema ? 'PostgreSQL-Ready' : 'Standard'}
              </dd>
            </div>
            <div>
              <dt className="text-[#91A0B5]">Active Airports</dt>
              <dd className="mt-1 font-mono tabular-nums text-[#F4F7FC]">{health?.database.airports ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-[#91A0B5]">Flight Records</dt>
              <dd className="mt-1 font-mono tabular-nums text-[#F4F7FC]">{health?.database.flights ?? '—'}</dd>
            </div>
          </dl>
        </section>

        <section className="lg:col-span-2 anx-panel rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-[#22C98A]">
            <Globe className="w-4 h-4" />
            <h2 className="text-base font-display font-semibold text-[#F4F7FC]">External Service Readiness</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 pt-2 border-t border-[#1D2B44] text-xs">
            <div className="rounded-xl bg-[#070B14] border border-[#1D2B44] p-4">
              <div className="text-[#91A0B5]">Gemini AI Engine</div>
              <div className={`mt-1.5 font-mono font-semibold ${geminiReady ? 'text-[#22C98A]' : 'text-[#FFB547]'}`}>
                {geminiReady === null ? 'Checking...' : geminiReady ? 'Configured' : 'Fallback Rules'}
              </div>
            </div>
            <div className="rounded-xl bg-[#070B14] border border-[#1D2B44] p-4">
              <div className="text-[#91A0B5]">Google Maps Platform</div>
              <div className={`mt-1.5 font-mono font-semibold ${mapsKeyPresent ? 'text-[#22C98A]' : 'text-[#FFB547]'}`}>
                {mapsKeyPresent ? 'Enabled' : 'Not Configured'}
              </div>
            </div>
            <div className="rounded-xl bg-[#070B14] border border-[#1D2B44] p-4">
              <div className="text-[#91A0B5]">Gmail OTP Delivery</div>
              <div className={`mt-1.5 font-mono font-semibold flex items-center gap-1.5 ${gmailConnected ? 'text-[#22C98A]' : 'text-[#91A0B5]'}`}>
                <Mail className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{gmailConnected ? 'Connected' : 'Connect at Login'}</span>
              </div>
            </div>
            <div className="rounded-xl bg-[#070B14] border border-[#1D2B44] p-4">
              <div className="text-[#91A0B5]">Twilio WhatsApp</div>
              <div className={`mt-1.5 font-mono font-semibold ${waReady ? 'text-[#22C98A]' : 'text-[#91A0B5]'}`}>
                {waReady === null ? 'Checking...' : waReady ? 'Live Gateway' : 'Dry-Run Mode'}
              </div>
            </div>
            <div className="rounded-xl bg-[#070B14] border border-[#1D2B44] p-4">
              <div className="text-[#91A0B5]">Security Controls</div>
              <div className="mt-1.5 font-mono font-semibold text-[#00D9FF] flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5" />
                <span>In-Memory Auth</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
