import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { api, ApiError, getStoredSession, setSessionToken, setUnauthorizedHandler } from './lib/api.ts';
import type { AirportRecord, AppView, AuthStatus, DashboardPayload, UserProfile } from './types.ts';
import { AuthGate } from './components/AuthGate.tsx';
import { CommandSidebar } from './components/layout/CommandSidebar.tsx';
import { TopBar } from './components/layout/TopBar.tsx';
import { CommandPalette } from './components/layout/CommandPalette.tsx';
import { OverviewDashboard } from './components/dashboard/OverviewDashboard.tsx';
import { AirportsPage } from './components/AirportsPage.tsx';
import { FlightsPage } from './components/FlightsPage.tsx';
import { DisruptionsPage } from './components/DisruptionsPage.tsx';
import { UsersPage } from './components/UsersPage.tsx';
import { AuditLogsPage } from './components/AuditLogsPage.tsx';
import { SettingsPage } from './components/SettingsPage.tsx';
import { DigitalTwinPage } from './components/DigitalTwinPage.tsx';
import { AgentsAndRecoveryPage } from './components/AgentsAndRecoveryPage.tsx';
import { AirportMapPage } from './components/AirportMapPage.tsx';
import { PassengersAndQrPage } from './components/PassengersAndQrPage.tsx';
import { WhatsAppPage } from './components/WhatsAppPage.tsx';
import { AnalyticsPage } from './components/AnalyticsPage.tsx';
import { ErrorBoundary } from './components/common/ErrorBoundary.tsx';
import { ToastProvider } from './components/common/ToastProvider.tsx';
import { GlobeExplorerModal } from './components/3d/GlobeExplorerModal.tsx';

const VIEW_LABELS: Record<AppView, string> = {
  overview: 'Overview',
  airports: 'Airports',
  flights: 'Live Flights',
  disruptions: 'Disruptions',
  users: 'Users & Access',
  audit: 'Audit Logs',
  settings: 'Settings',
  'roadmap-twin': '3D Digital Twin',
  'roadmap-map': 'Airport Map',
  'roadmap-agents': 'AI Command Centre',
  'roadmap-recovery': 'Recovery Plans',
  'roadmap-passengers': 'Passengers',
  'roadmap-gates': 'Gate Management',
  'roadmap-baggage': 'Baggage',
  'roadmap-crew': 'Crew',
  'roadmap-whatsapp': 'WhatsApp Alerts',
  'roadmap-qr': 'QR Check-In',
  'roadmap-analytics': 'Analytics',
};

function AeroNexusShell() {
  const [initialSession] = useState(() => getStoredSession());
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(initialSession?.user ?? null);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(initialSession?.expiresAt ?? null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const [activeView, setActiveView] = useState<AppView>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [globeOpen, setGlobeOpen] = useState(false);

  const [airports, setAirports] = useState<AirportRecord[]>([]);
  const [airportsReady, setAirportsReady] = useState(false);
  const [activeAirportCode, setActiveAirportCode] = useState<string>(
    initialSession?.user?.assignedAirportCode || 'HYD'
  );

  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setSessionToken(null);
      setUser(null);
      setSessionExpiresAt(null);
      setSessionNotice('Your session expired. Please sign in again.');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const checkAuthStatus = useCallback(async () => {
    setBootError(null);
    try {
      const status = await api.authStatus();
      const stored = getStoredSession();
      if (stored) {
        try {
          const meRes = await api.me();
          const verifiedExpiry = meRes.expiresAt || stored.expiresAt;
          setSessionToken(stored.token, verifiedExpiry, meRes.user);
          setUser(meRes.user);
          setSessionExpiresAt(verifiedExpiry);
        } catch (meErr) {
          if (meErr instanceof ApiError && (meErr.status === 401 || meErr.status === 403)) {
            setSessionToken(null);
            setUser(null);
            setSessionExpiresAt(null);
          }
        }
      }
      setAuthStatus(status);
    } catch (err) {
      setBootError(err instanceof ApiError ? err.message : 'Unable to reach AeroNexus backend API.');
    }
  }, []);

  useEffect(() => {
    void checkAuthStatus();
  }, [checkAuthStatus]);

  const loadAirports = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api.listAirports();
      setAirports(res.airports);
      if (res.airports.length > 0) {
        setActiveAirportCode((current) => {
          if (res.airports.some((a) => a.iataCode === current)) return current;
          return user.assignedAirportCode &&
            res.airports.some((a) => a.iataCode === user.assignedAirportCode)
            ? user.assignedAirportCode
            : res.airports[0].iataCode;
        });
      }
    } catch (err) {
      if (!(err instanceof ApiError && (err.status === 401 || err.status === 403))) {
        console.error('Failed to load airports:', err);
      }
    } finally {
      setAirportsReady(true);
    }
  }, [user]);

  useEffect(() => {
    if (user && authStatus) {
      void loadAirports();
    }
  }, [user, authStatus, loadAirports]);

  const loadDashboard = useCallback(async () => {
    if (!user || !activeAirportCode) return;
    setDashboardLoading(true);
    setDashboardError(null);
    try {
      const payload = await api.getDashboard(activeAirportCode);
      setDashboard(payload);
    } catch (err) {
      setDashboardError(err instanceof ApiError ? err.message : 'Unable to load dashboard metrics.');
    } finally {
      setDashboardLoading(false);
    }
  }, [user, activeAirportCode]);

  useEffect(() => {
    if (user && airportsReady) {
      void loadDashboard();
    }
  }, [user, airportsReady, activeAirportCode, loadDashboard]);

  async function handleLogout() {
    try {
      await api.logout();
    } catch {
      // Clear local state regardless
    }
    setSessionToken(null);
    setUser(null);
    setSessionExpiresAt(null);
    setDashboard(null);
    setAirports([]);
    setAirportsReady(false);
    setActiveView('overview');
    setSessionNotice(null);
    void checkAuthStatus();
  }

  const handleSessionExpired = useCallback(() => {
    setSessionToken(null);
    setUser(null);
    setSessionExpiresAt(null);
    setDashboard(null);
    setAirports([]);
    setAirportsReady(false);
    setActiveView('overview');
    setSessionNotice('Your session expired. Please sign in again.');
    void checkAuthStatus();
  }, [checkAuthStatus]);

  function handleAuthenticated(profile: UserProfile, expiresAt: string) {
    setSessionNotice(null);
    setSessionExpiresAt(expiresAt);
    setAirportsReady(false);
    setUser(profile);
    if (profile.assignedAirportCode) {
      setActiveAirportCode(profile.assignedAirportCode);
    }
    setActiveView('overview');
  }

  function handleAirportUpdated(updated: AirportRecord) {
    setAirports((prev) =>
      prev.map((ap) => (ap.iataCode === updated.iataCode ? { ...ap, ...updated } : ap))
    );
    if (updated.iataCode === activeAirportCode) {
      void loadDashboard();
    }
  }

  if (bootError) {
    return (
      <div className="min-h-screen bg-[#070B14] text-[#F4F7FC] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl anx-panel border-[#FF5268]/40 p-8 text-center">
          <h1 className="text-lg font-display font-semibold text-[#F4F7FC]">AeroNexus API Unavailable</h1>
          <p className="mt-2 text-sm text-[#91A0B5]">{bootError}</p>
          <button
            type="button"
            onClick={() => void checkAuthStatus()}
            className="mt-5 px-4 py-2 rounded-lg bg-[#2785FF] hover:bg-[#3B92FF] text-[#050C17] text-sm font-semibold cursor-pointer"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (!authStatus) {
    return (
      <div className="min-h-screen bg-[#070B14] text-[#91A0B5] flex items-center justify-center text-sm font-mono">
        Connecting to AeroNexus backend...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        authStatus={authStatus}
        sessionNotice={sessionNotice}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const pageTransitionKey = `${activeView}-${activeAirportCode}`;

  return (
    <div className="min-h-screen bg-[#070B14] text-[#F4F7FC] flex">
      <CommandSidebar
        activeView={activeView}
        onSelectView={setActiveView}
        onOpenGlobe={() => setGlobeOpen(true)}
        user={user}
        onLogout={() => void handleLogout()}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {mapsQuotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}

        <TopBar
          activeViewLabel={VIEW_LABELS[activeView]}
          activeAirportCode={activeAirportCode}
          airports={airports}
          onSelectAirport={setActiveAirportCode}
          dataProvenance={dashboard?.dataProvenance || 'SIMULATED'}
          disruptions={dashboard?.disruptions || []}
          user={user}
          sessionExpiresAt={sessionExpiresAt}
          onSessionExpired={handleSessionExpired}
          loading={dashboardLoading}
          onRefresh={() => {
            void loadAirports();
            void loadDashboard();
          }}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenCommandPalette={() => setPaletteOpen(true)}
          onOpenGlobe={() => setGlobeOpen(true)}
          onNavigate={setActiveView}
        />

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1520px] w-full mx-auto">
          <ErrorBoundary key={activeView}>
            <AnimatePresence mode="wait">
              <motion.div
                key={pageTransitionKey}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              >
                {activeView === 'overview' && (
                  <OverviewDashboard
                    data={dashboard}
                    airports={airports}
                    loading={dashboardLoading}
                    error={dashboardError}
                    onRetry={() => void loadDashboard()}
                    onNavigate={setActiveView}
                    onOpenGlobe={() => setGlobeOpen(true)}
                  />
                )}

                {activeView === 'airports' && (
                  <AirportsPage
                    airports={airports}
                    activeAirportCode={activeAirportCode}
                    user={user}
                    onSelectAirport={(code) => {
                      setActiveAirportCode(code);
                      setActiveView('overview');
                    }}
                    onOpenTwin={(code) => {
                      setActiveAirportCode(code);
                      setActiveView('roadmap-twin');
                    }}
                    onAirportUpdated={handleAirportUpdated}
                  />
                )}

                {activeView === 'flights' && <FlightsPage airportCode={activeAirportCode} />}

                {activeView === 'disruptions' && (
                  <DisruptionsPage
                    airportCode={activeAirportCode}
                    user={user}
                    dashboard={dashboard}
                    onDataChanged={() => {
                      void loadAirports();
                      void loadDashboard();
                    }}
                    onNavigate={setActiveView}
                  />
                )}

                {(activeView === 'roadmap-twin' ||
                  activeView === 'roadmap-gates' ||
                  activeView === 'roadmap-baggage' ||
                  activeView === 'roadmap-crew') && (
                  <DigitalTwinPage
                    airportCode={activeAirportCode}
                    airports={airports}
                    onSelectAirport={setActiveAirportCode}
                    user={user}
                    initialTab={
                      activeView === 'roadmap-gates'
                        ? 'gates'
                        : activeView === 'roadmap-baggage'
                        ? 'baggage'
                        : activeView === 'roadmap-crew'
                        ? 'crew'
                        : 'overview'
                    }
                    onDataChanged={() => {
                      void loadAirports();
                      void loadDashboard();
                    }}
                  />
                )}

                {(activeView === 'roadmap-agents' || activeView === 'roadmap-recovery') && (
                  <AgentsAndRecoveryPage
                    airportCode={activeAirportCode}
                    user={user}
                    mode={activeView === 'roadmap-agents' ? 'agents' : 'recovery'}
                    onDataChanged={() => void loadDashboard()}
                  />
                )}

                {activeView === 'roadmap-map' && (
                  <AirportMapPage
                    airportCode={activeAirportCode}
                    airports={airports}
                    onSelectAirport={setActiveAirportCode}
                  />
                )}

                {(activeView === 'roadmap-passengers' || activeView === 'roadmap-qr') && (
                  <PassengersAndQrPage
                    airportCode={activeAirportCode}
                    user={user}
                    mode={activeView === 'roadmap-qr' ? 'qr' : 'rebooking'}
                  />
                )}

                {activeView === 'roadmap-whatsapp' && (
                  <WhatsAppPage airportCode={activeAirportCode} user={user} />
                )}

                {activeView === 'roadmap-analytics' && (
                  <AnalyticsPage airportCode={activeAirportCode} />
                )}

                {activeView === 'users' &&
                  (user.isRootOwner || user.canManageAccess || user.role === 'admin') && (
                  <UsersPage currentUser={user} airports={airports} />
                )}

                {activeView === 'audit' && (
                  <AuditLogsPage airportCode={activeAirportCode} user={user} />
                )}

                {activeView === 'settings' && (
                  <SettingsPage user={user} airportCode={activeAirportCode} />
                )}
              </motion.div>
            </AnimatePresence>
          </ErrorBoundary>
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        airports={airports}
        onClose={() => setPaletteOpen(false)}
        onNavigate={setActiveView}
        onSelectAirport={setActiveAirportCode}
        onOpenGlobe={() => setGlobeOpen(true)}
        isAdmin={Boolean(user.isRootOwner || user.canManageAccess || user.role === 'admin')}
      />

      <GlobeExplorerModal
        open={globeOpen}
        onClose={() => setGlobeOpen(false)}
        airports={airports}
        activeAirportCode={activeAirportCode}
        onSelectAirport={setActiveAirportCode}
        onOpenGoogleMap={(code) => {
          setActiveAirportCode(code);
          setActiveView('roadmap-map');
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ToastProvider>
        <AeroNexusShell />
      </ToastProvider>
    </MotionConfig>
  );
}
