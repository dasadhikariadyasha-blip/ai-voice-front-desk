import {
  Activity,
  Building2,
  CalendarClock,
  FlaskConical,
  LayoutDashboard,
  PlugZap,
  Settings,
  Stethoscope,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useClinic } from '../../context/ClinicContext';
import { NavSection } from '../../types/clinic';

export interface NavItemConfig {
  id: NavSection;
  label: string;
  icon: typeof LayoutDashboard;
}

export const NAV_ITEMS: NavItemConfig[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'patients', label: 'Patients', icon: Users },
  { id: 'doctors', label: 'Doctors', icon: Stethoscope },
  { id: 'appointments', label: 'Appointments', icon: CalendarClock },
  { id: 'diagnostics', label: 'Diagnostic Bookings', icon: FlaskConical },
  { id: 'phlebotomists', label: 'Phlebotomists', icon: UserCheck },
  { id: 'integrations', label: 'Integrations', icon: PlugZap },
  { id: 'settings', label: 'Clinic Settings', icon: Settings },
];

export function isSectionAllowedForClinic(
  section: NavSection,
  capabilities: {
    doctorConsultations: boolean;
    diagnosticTests: boolean;
    homeSampleCollection: boolean;
  }
): boolean {
  switch (section) {
    case 'doctors':
    case 'appointments':
      return capabilities.doctorConsultations;
    case 'diagnostics':
      return capabilities.diagnosticTests;
    case 'phlebotomists':
      return capabilities.diagnosticTests && capabilities.homeSampleCollection;
    case 'overview':
    case 'patients':
    case 'migration':
    case 'integrations':
    case 'settings':
    default:
      return true;
  }
}

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  onOpenPlatformAdmin: () => void;
  onStartOnboarding: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activeSection,
  onSelectSection,
  onOpenPlatformAdmin,
  onStartOnboarding,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const { state, selectBranch } = useClinic();
  const { clinic, branches, activeBranchId, profile } = state;

  const visibleNavItems = NAV_ITEMS.filter((item) =>
    isSectionAllowedForClinic(item.id, clinic.capabilities)
  );

  const handleNavClick = (section: NavSection) => {
    onSelectSection(section);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-700 text-white">
            <Activity className="h-4 w-4" aria-hidden="true" />
          </div>
          <span className="font-display text-sm font-bold tracking-tight text-slate-900 whitespace-nowrap truncate">
            AI Voice Front Desk
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Active Clinic & Branch Switcher */}
      <div className="border-b border-slate-200 px-4 py-3.5 space-y-2.5">
        <div className="px-1">
          <p className="text-xs font-semibold text-slate-900 truncate">
            {clinic.name}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 truncate">
            <span
              className={
                clinic.isDemo
                  ? 'font-medium text-teal-700'
                  : 'font-medium text-emerald-700'
              }
            >
              {clinic.isDemo ? 'Demo Environment' : 'Customer Account'}
            </span>
            <span className="mx-1.5 text-slate-300" aria-hidden="true">
              ·
            </span>
            <span>
              {clinic.operatingMode === 'connected'
                ? 'Connected Mode'
                : 'Standalone Mode'}
            </span>
          </p>
        </div>

        <div>
          <label
            htmlFor="sidebar-branch-select"
            className="sr-only"
          >
            Select clinic branch
          </label>
          <select
            id="sidebar-branch-select"
            value={activeBranchId}
            onChange={(e) => selectBranch(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-700 focus:bg-white focus:outline-none"
          >
            <option value="ALL">
              All Branches ({branches.length})
            </option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
                {branch.isPrimary ? ' (Main)' : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      <nav
        aria-label="Clinic administration navigation"
        className="flex-1 overflow-y-auto px-3 py-4 space-y-1"
      >
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                isActive
                  ? 'bg-teal-50 text-teal-800'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  isActive ? 'text-teal-700' : 'text-slate-400'
                }`}
                aria-hidden="true"
              />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Separate Platform Admin & Onboarding Controls */}
      <div className="border-t border-slate-200 px-4 py-3.5 space-y-2">
        <button
          type="button"
          onClick={() => {
            onStartOnboarding();
            onCloseMobile();
          }}
          className="flex w-full items-center justify-between gap-2 rounded-lg border border-teal-700/30 bg-teal-50/50 px-3 py-2 text-xs font-medium text-teal-800 hover:bg-teal-50 transition-colors"
        >
          <span className="truncate">Onboard New Clinic</span>
          <span className="text-teal-700">+</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenPlatformAdmin();
            onCloseMobile();
          }}
          className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <Building2 className="h-3.5 w-3.5 shrink-0 text-teal-700" aria-hidden="true" />
            <span>Platform Admin</span>
          </span>
          <span className="text-slate-400">Switch</span>
        </button>

        <div className="px-1 pt-1">
          <p className="text-xs text-slate-500">
            {clinic.isDemo ? 'Demo Environment' : 'Customer SaaS Workspace'}
          </p>
          <p className="mt-0.5 text-xs text-slate-400 font-mono tabular-nums truncate">
            {clinic.code} · {profile.centreCode}
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-64">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw]">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
