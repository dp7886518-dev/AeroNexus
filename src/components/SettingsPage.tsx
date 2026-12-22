import { useCallback, useEffect, useState } from 'react';
import { CloudSun, Database, Globe, Mail, Plane, RefreshCw, Shield, User } from 'lucide-react';
import { api } from '../lib/api.ts';
import { getConnectedGmailEmail, getGmailAccessToken } from '../lib/gmailAuth.ts';
import type { LiveAirspacePayload, UserProfile } from '../types.ts';
import { PageHeader } from './common/StatusText.tsx';

interface SettingsPageProps {
  user: UserProfile;
  airportCode: string;
}

interface HealthSummary {
  status: string;
  phase: number;
  phaseLabel: string;
  database: { engine: string; postgresReadySchema: boolean; airports: number; flights: number };
  services?: {
    sessionTtlHours: number;
    adsbRadar: string;
    metarWeather: string;
    geminiConfigured: boolean;
    twilioConfigured: boolean;
    openWeatherConfigured: boolean;
  };
}

export function SettingsPage({ user, airportCode }: SettingsPageProps) {
  const [health, setHealth] = useState<HealthSummary | null>(null);
  const [geminiReady, setGeminiReady] = useState<boolean | null>(null);
  const [waReady, setWaReady] = useState<boolean | null>(null);
  const [liveProbe, setLiveProbe] = useState<LiveAirspacePayload | null>(null);
  const [probeLatencyMs, setProbeLatencyMs] = useState<number | null>(null);
  const [checkingAll, setCheckingAll] = useState(false);

  const runServiceCheck = useCallback(
    async (forceFeeds = false) => {
      setCheckingAll(true);
      const started = performance.now();
      try {
        const [healthRes, runsRes, waRes, liveRes] = await Promise.allSettled([
          api.health(),
          api.listAgentRuns(airportCode),
          api.listWhatsApp(airportCode),
          api.getLiveAirspace(airportCode, { force: forceFeeds, radiusNm: 150 }),
        ]);

        if (healthRes.status === 'fulfilled') setHealth(healthRes.value);
        if (runsRes.status === 'fulfilled') setGeminiReady(runsRes.value.geminiConfigured);
        if (waRes.status === 'fulfilled') setWaReady(waRes.value.configured);
        if (liveRes.status === 'fulfilled') setLiveProbe(liveRes.value);
        setProbeLatencyMs(Math.round(performance.now() - started));
      } finally {
        setCheckingAll(false);
      }
    },
    [airportCode]
  );

  useEffect(() => {
    void runServiceCheck(false);
  }, [runServiceCheck]);

  const mapsKeyPresent = Boolean((import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim());
  const gmailConnected = Boolean(getGmailAccessToken() && getConnectedGmailEmail());

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="Workspace & Service Diagnostics"
        title="Settings & Live Service Checks"
        description="Inspect active operator credentials, 24-hour signed session persistence, real-time ADS-B radar, aviation weather, database readiness, and external integrations."
        actions={
          <button
            type="button"
            disabled={checkingAll}
            onClick={() => void runServiceCheck(true)}
            className="h-9 px-3.5 rounded-lg bg-gradient-to-r from-[#2785FF] to-[#00D9FF] hover:brightness-110 disabled:opacity-60 text-xs font-semibold text-[#050C17] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingAll ? 'animate-spin' : ''}`} />
            <span>{checkingAll ? 'Checking Services...' : 'Check All Services'}</span>
          </button>
        }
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
              <dd className="mt-1 font-mono text-[#F4F7FC]">
                {user.assignedAirportCode || 'All Global Hubs'}
              </dd>
            </div>
          </dl>
        </section>

        <section className="anx-panel rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 text-[#A288FF]">
              <Database className="w-4 h-4" />
              <h2 className="text-base font-display font-semibold text-[#F4F7FC]">Persistence Engine</h2>
            </div>
            {probeLatencyMs !== null && (
              <span className="text-[11px] font-mono text-[#22C98A] tabular-nums">
                Check {probeLatencyMs} ms
              </span>
            )}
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
              <dd className="mt-1 font-mono tabular-nums text-[#F4F7FC]">
                {health?.database.airports ?? '—'}
              </dd>
            </div>
            <div>
              <dt className="text-[#91A0B5]">Flight Records</dt>
              <dd className="mt-1 font-mono tabular-nums text-[#F4F7FC]">
                {health?.database.flights ?? '—'}
              </dd>
            </div>
          </dl>
        </section>

        <section className="lg:col-span-2 anx-panel rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 text-[#22C98A]">
              <Globe className="w-4 h-4" />
              <h2 className="text-base font-display font-semibold text-[#F4F7FC]">
                Live Aviation Feeds &amp; Platform Services
              </h2>
            </div>
            <span className="text-[11px] font-mono text-[#91A0B5]">
              Active Hub: {airportCode}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-[#1D2B44] text-xs">
            <div className="rounded-xl bg-[#070B14] border border-[#1D2B44] p-4">
              <div className="text-[#91A0B5] flex items-center gap-1.5">
                <Plane className="w-3.5 h-3.5 text-[#00D9FF]" />
                <span>Real-Time ADS-B Radar</span>
              </div>
              <div
                className={`mt-1.5 font-mono font-semibold ${
                  liveProbe?.dataSource === 'LIVE' ? 'text-[#22C98A]' : 'text-[#FFB547]'
                }`}
              >
                {liveProbe === null
                  ? 'Checking...'
                  : liveProbe.dataSource === 'LIVE'
                  ? `LIVE · ${liveProbe.airborneCount} Airborne`
                  : 'Standby / Retry'}
              </div>
              <div className="mt-1 text-[11px] text-[#6B7E99] truncate">
                {liveProbe?.provider || 'ADS-B.lol / OpenSky'}
              </div>
            </div>

            <div className="rounded-xl bg-[#070B14] border border-[#1D2B44] p-4">
              <div className="text-[#91A0B5] flex items-center gap-1.5">
                <CloudSun className="w-3.5 h-3.5 text-[#22C98A]" />
                <span>METAR &amp; Weather</span>
              </div>
              <div
                className={`mt-1.5 font-mono font-semibold ${
                  liveProbe?.weather.dataSource === 'LIVE' ? 'text-[#22C98A]' : 'text-[#FFB547]'
                }`}
              >
                {liveProbe === null
                  ? 'Checking...'
                  : liveProbe.weather.dataSource === 'LIVE'
                  ? `LIVE · ${liveProbe.weather.tempC ?? '—'}°C`
                  : 'Unavailable'}
              </div>
              <div className="mt-1 text-[11px] text-[#6B7E99] truncate">
                {liveProbe?.weather.provider || 'AviationWeather METAR'}
              </div>
            </div>

            <div className="rounded-xl bg-[#070B14] border border-[#1D2B44] p-4">
              <div className="text-[#91A0B5] flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-[#00D9FF]" />
                <span>Session Persistence</span>
              </div>
              <div className="mt-1.5 font-mono font-semibold text-[#22C98A]">
                {health?.services?.sessionTtlHours ?? 24}h Signed + Local
              </div>
              <div className="mt-1 text-[11px] text-[#6B7E99]">
                HMAC-SHA256 + SQLite
              </div>
            </div>

            <div className="rounded-xl bg-[#070B14] border border-[#1D2B44] p-4">
              <div className="text-[#91A0B5]">Interactive Airport Map</div>
              <div className="mt-1.5 font-mono font-semibold text-[#22C98A]">
                {mapsKeyPresent ? 'Google Maps Live' : 'Open Leaflet Map'}
              </div>
              <div className="mt-1 text-[11px] text-[#6B7E99]">
                {mapsKeyPresent ? 'API Key Active' : 'Satellite + Dark Vector'}
              </div>
            </div>

            <div className="rounded-xl bg-[#070B14] border border-[#1D2B44] p-4">
              <div className="text-[#91A0B5]">Gemini AI Engine</div>
              <div
                className={`mt-1.5 font-mono font-semibold ${
                  geminiReady ? 'text-[#22C98A]' : 'text-[#FFB547]'
                }`}
              >
                {geminiReady === null ? 'Checking...' : geminiReady ? 'Configured' : 'Fallback Rules'}
              </div>
              <div className="mt-1 text-[11px] text-[#6B7E99]">6-Agent Recovery Suite</div>
            </div>

            <div className="rounded-xl bg-[#070B14] border border-[#1D2B44] p-4">
              <div className="text-[#91A0B5]">Gmail OTP Delivery</div>
              <div
                className={`mt-1.5 font-mono font-semibold flex items-center gap-1.5 ${
                  gmailConnected ? 'text-[#22C98A]' : 'text-[#91A0B5]'
                }`}
              >
                <Mail className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{gmailConnected ? 'Connected' : 'Ready on Login'}</span>
              </div>
              <div className="mt-1 text-[11px] text-[#6B7E99]">
                {getConnectedGmailEmail() || 'OAuth Client Configured'}
              </div>
            </div>

            <div className="rounded-xl bg-[#070B14] border border-[#1D2B44] p-4">
              <div className="text-[#91A0B5]">Twilio WhatsApp</div>
              <div
                className={`mt-1.5 font-mono font-semibold ${
                  waReady ? 'text-[#22C98A]' : 'text-[#91A0B5]'
                }`}
              >
                {waReady === null ? 'Checking...' : waReady ? 'Live Gateway' : 'Dry-Run Mode'}
              </div>
              <div className="mt-1 text-[11px] text-[#6B7E99]">Passenger Comms</div>
            </div>

            <div className="rounded-xl bg-[#070B14] border border-[#1D2B44] p-4">
              <div className="text-[#91A0B5]">API &amp; Health Status</div>
              <div
                className={`mt-1.5 font-mono font-semibold ${
                  health?.status === 'ok' ? 'text-[#22C98A]' : 'text-[#FFB547]'
                }`}
              >
                {health ? `${health.status.toUpperCase()} · Phase ${health.phase}` : 'Checking...'}
              </div>
              <div className="mt-1 text-[11px] text-[#6B7E99]">
                {health?.phaseLabel || 'AeroNexus AOCC'}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
