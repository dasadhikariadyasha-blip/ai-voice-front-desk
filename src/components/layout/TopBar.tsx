import { Menu } from 'lucide-react';
import { useClinic } from '../../context/ClinicContext';
import { NavSection } from '../../types/clinic';
import { NAV_ITEMS } from './Sidebar';

interface TopBarProps {
  activeSection: NavSection;
  onOpenMobileMenu: () => void;
  primaryAction?: {
    label: string;
    onClick: () => void;
  };
}

export function TopBar({
  activeSection,
  onOpenMobileMenu,
  primaryAction,
}: TopBarProps) {
  const { state } = useClinic();
  const currentItem = NAV_ITEMS.find((item) => item.id === activeSection);
  const sectionLabel =
    activeSection === 'migration'
      ? 'Patient Data Migration Centre'
      : currentItem?.label ?? 'Overview';
  const branchText = state.activeBranch
    ? state.activeBranch.name
    : `All Branches (${state.branches.length})`;

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6 lg:px-8">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 lg:hidden shrink-0"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="hidden sm:inline text-slate-500 truncate max-w-[200px]">
            {state.clinic.name}
          </span>
          <span className="hidden md:inline text-slate-300" aria-hidden="true">
            /
          </span>
          <span className="hidden md:inline text-slate-500 truncate max-w-[180px]">
            {branchText}
          </span>
          <span className="hidden sm:inline text-slate-300" aria-hidden="true">
            /
          </span>
          <h1 className="font-display text-base font-semibold text-slate-900 truncate">
            {sectionLabel}
          </h1>
          <span className="hidden xl:inline text-slate-300" aria-hidden="true">
            ·
          </span>
          <span
            className={`hidden xl:inline text-xs font-medium whitespace-nowrap ${
              state.clinic.isDemo ? 'text-teal-700' : 'text-emerald-700'
            }`}
          >
            {state.clinic.isDemo ? 'Demo Environment' : 'Customer Account'}
          </span>
          <span className="hidden xl:inline text-slate-300" aria-hidden="true">
            ·
          </span>
          <span className="hidden xl:inline text-xs text-slate-500 whitespace-nowrap">
            {state.clinic.operatingMode === 'connected'
              ? 'Connected Mode'
              : 'Standalone Mode'}
          </span>
        </div>
      </div>

      {primaryAction && (
        <button
          type="button"
          onClick={primaryAction.onClick}
          className="inline-flex items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 whitespace-nowrap shrink-0"
        >
          {primaryAction.label}
        </button>
      )}
    </header>
  );
}
