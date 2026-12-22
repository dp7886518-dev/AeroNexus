import { motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bot,
  Briefcase,
  Building2,
  ClipboardCheck,
  FileText,
  GitBranch,
  Globe2,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plane,
  PlaneTakeoff,
  QrCode,
  Settings,
  Shield,
  Users,
  X,
} from 'lucide-react';
import type { AppView, UserProfile } from '../../types.ts';

interface CommandSidebarProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  onOpenGlobe: () => void;
  user: UserProfile;
  onLogout: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

interface NavItem {
  id: AppView;
  label: string;
  icon: typeof LayoutDashboard;
  adminOnly?: boolean;
}

const GROUPS: Array<{ heading: string; items: NavItem[] }> = [
  {
    heading: 'Command Centre',
    items: [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'flights', label: 'Live Flights', icon: Plane },
      { id: 'roadmap-twin', label: '3D Digital Twin', icon: Activity },
      { id: 'disruptions', label: 'Disruptions', icon: AlertTriangle },
      { id: 'roadmap-map', label: 'Airport Map', icon: MapIcon },
      { id: 'airports', label: 'Airports', icon: Building2 },
    ],
  },
  {
    heading: 'AI Recovery',
    items: [
      { id: 'roadmap-agents', label: 'AI Command Centre', icon: Bot },
      { id: 'roadmap-recovery', label: 'Recovery Plans', icon: ClipboardCheck },
    ],
  },
  {
    heading: 'Operations',
    items: [
      { id: 'roadmap-passengers', label: 'Passengers', icon: Users },
      { id: 'roadmap-gates', label: 'Gate Management', icon: GitBranch },
      { id: 'roadmap-baggage', label: 'Baggage', icon: Briefcase },
      { id: 'roadmap-crew', label: 'Crew', icon: Users },
      { id: 'roadmap-qr', label: 'QR Check-In', icon: QrCode },
      { id: 'roadmap-whatsapp', label: 'WhatsApp Alerts', icon: MessageSquare },
    ],
  },
  {
    heading: 'Governance',
    items: [
      { id: 'roadmap-analytics', label: 'Analytics', icon: BarChart3 },
      { id: 'audit', label: 'Audit Logs', icon: FileText },
      { id: 'users', label: 'Users & Access', icon: Shield, adminOnly: true },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

function formatRoleLabel(role: UserProfile['role']): string {
  if (role === 'admin') return 'Administrator';
  if (role === 'duty_manager') return 'Duty Manager';
  return 'Operations Analyst';
}

export function CommandSidebar({
  activeView,
  onSelectView,
  onOpenGlobe,
  user,
  onLogout,
  mobileOpen,
  onCloseMobile,
  collapsed,
  onToggleCollapse,
}: CommandSidebarProps) {
  const renderContent = (isMobile: boolean) => {
    const isNarrow = !isMobile && collapsed;

    return (
      <div className="h-full flex flex-col bg-[#090F1B] border-r border-[#1D2B44]">
        <div
          className={`h-16 flex items-center border-b border-[#1D2B44] shrink-0 ${
            isNarrow ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              onSelectView('overview');
              onCloseMobile();
            }}
            className="flex items-center gap-2.5 text-[#F4F7FC] hover:text-[#00D9FF] transition-colors cursor-pointer min-w-0"
            title="AeroNexus Overview"
          >
            <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#2785FF] to-[#00D9FF] flex items-center justify-center shrink-0 text-[#050C17]">
              <PlaneTakeoff className="w-4 h-4" />
            </span>
            {!isNarrow && (
              <span className="text-[17px] font-display font-semibold tracking-tight whitespace-nowrap truncate">
                AeroNexus
              </span>
            )}
          </button>

          {isMobile ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation"
              className="w-8 h-8 flex items-center justify-center rounded-md text-[#91A0B5] hover:text-[#F4F7FC] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            !isNarrow && (
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                className="w-7 h-7 flex items-center justify-center rounded-md text-[#91A0B5] hover:text-[#F4F7FC] hover:bg-[#111C2D] transition-colors cursor-pointer shrink-0"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )
          )}
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-4">
          {isNarrow && (
            <div className="flex justify-center mb-2">
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label="Expand sidebar"
                title="Expand sidebar"
                className="w-9 h-9 flex items-center justify-center rounded-lg text-[#91A0B5] hover:text-[#F4F7FC] hover:bg-[#111C2D] transition-colors cursor-pointer"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            </div>
          )}

          {GROUPS.map((group) => {
            const canManageAccess = Boolean(
              user.isRootOwner || user.canManageAccess || user.role === 'admin'
            );
            const items = group.items.filter((item) => !item.adminOnly || canManageAccess);
            if (items.length === 0) return null;
            return (
              <div key={group.heading}>
                {!isNarrow && (
                  <p className="px-3 mb-1.5 text-[11px] font-medium text-[#6B7E99]">
                    {group.heading}
                  </p>
                )}
                <ul className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = activeView === item.id;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          title={isNarrow ? item.label : undefined}
                          onClick={() => {
                            onSelectView(item.id);
                            onCloseMobile();
                          }}
                          className={`relative w-full flex items-center rounded-lg text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            isNarrow ? 'justify-center p-2.5' : 'gap-2.5 px-3 py-2'
                          } ${
                            active
                              ? 'text-[#F4F7FC]'
                              : 'text-[#91A0B5] hover:text-[#F4F7FC] hover:bg-[#111C2D]/70'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId={isMobile ? 'mobile-nav-indicator' : 'desktop-nav-indicator'}
                              transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                              className="absolute inset-0 rounded-lg bg-[#2785FF]/18 border border-[#00D9FF]/35"
                              aria-hidden="true"
                            />
                          )}
                          <Icon
                            className={`relative w-4 h-4 shrink-0 ${
                              active ? 'text-[#00D9FF]' : ''
                            }`}
                          />
                          {!isNarrow && <span className="relative truncate">{item.label}</span>}
                        </button>
                      </li>
                    );
                  })}
                  {group.heading === 'Command Centre' && (
                    <li>
                      <button
                        type="button"
                        title={isNarrow ? '3D Globe (Zoom & Explore)' : undefined}
                        onClick={() => {
                          onOpenGlobe();
                          onCloseMobile();
                        }}
                        className={`relative w-full flex items-center rounded-lg text-[13px] font-medium text-[#00D9FF] hover:bg-[#00D9FF]/12 transition-colors cursor-pointer whitespace-nowrap ${
                          isNarrow ? 'justify-center p-2.5' : 'gap-2.5 px-3 py-2'
                        }`}
                      >
                        <Globe2 className="relative w-4 h-4 shrink-0" />
                        {!isNarrow && <span className="relative truncate">3D Globe</span>}
                      </button>
                    </li>
                  )}
                </ul>
              </div>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#1D2B44] shrink-0">
          {!isNarrow ? (
            <>
              <div className="px-2">
                <div className="text-xs font-semibold text-[#F4F7FC] truncate">{user.fullName}</div>
                <div className="mt-0.5 text-[11px] text-[#91A0B5] truncate">
                  {formatRoleLabel(user.role)} · {user.assignedAirportCode || 'All Hubs'}
                </div>
              </div>
              <button
                type="button"
                onClick={onLogout}
                className="mt-2.5 w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#CBD6E6] hover:text-[#F4F7FC] bg-[#0D1422] hover:bg-[#162338] border border-[#1D2B44] transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onLogout}
              title="Sign Out"
              aria-label="Sign Out"
              className="w-full flex items-center justify-center p-2.5 rounded-lg text-[#91A0B5] hover:text-[#F4F7FC] hover:bg-[#162338] transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      <aside
        className={`hidden lg:block shrink-0 h-screen sticky top-0 transition-[width] duration-200 ease-out ${
          collapsed ? 'w-[72px]' : 'w-[252px]'
        }`}
      >
        {renderContent(false)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/65"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <motion.aside
            initial={{ x: -280 }}
            animate={{ x: 0 }}
            exit={{ x: -280 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-[268px] max-w-[82vw] h-full"
          >
            {renderContent(true)}
          </motion.aside>
        </div>
      )}
    </>
  );
}
