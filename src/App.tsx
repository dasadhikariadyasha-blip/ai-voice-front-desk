/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import CarephonyLandingPage from './CarephonyLandingPage';
import { Activity, ArrowLeft, Building2, CheckCircle2 } from 'lucide-react';
import {
  isSectionAllowedForClinic,
  Sidebar,
} from './components/layout/Sidebar';
import { TopBar } from './components/layout/TopBar';
import { ClinicProvider, useClinic } from './context/ClinicContext';
import { AppointmentsPage } from './modules/appointments/AppointmentsPage';
import { DiagnosticsPage } from './modules/diagnostics/DiagnosticsPage';
import { DoctorsPage } from './modules/doctors/DoctorsPage';
import { IntegrationsPage } from './modules/integrations/IntegrationsPage';
import { ClinicOnboardingPage } from './modules/onboarding/ClinicOnboardingPage';
import { OverviewPage } from './modules/overview/OverviewPage';
import { PatientsPage } from './modules/patients/PatientsPage';
import { PatientMigrationCentre } from './modules/migration/PatientMigrationCentre';
import { PhlebotomistsPage } from './modules/phlebotomists/PhlebotomistsPage';
import { PlatformAdminPage } from './modules/platform/PlatformAdminPage';
import { ClinicSettingsPage } from './modules/settings/ClinicSettingsPage';
import { NavSection, WorkspaceMode } from './types/clinic';

function DashboardShell() {
  const { state } = useClinic();
  const [showLandingPage, setShowLandingPage] = useState(true);
  const [workspaceMode, setWorkspaceMode] =
    useState<WorkspaceMode>('clinic_admin');
  const [returnMode, setReturnMode] = useState<'clinic_admin' | 'platform_admin'>(
    'clinic_admin'
  );
  const [onboardingClinicId, setOnboardingClinicId] = useState<
    string | undefined
  >(undefined);
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [migrationReturnTo, setMigrationReturnTo] =
    useState<NavSection>('patients');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openNewAppointment, setOpenNewAppointment] = useState(false);
  const [openNewDiagnostic, setOpenNewDiagnostic] = useState(false);

  const openMigrationCentre = (from: NavSection) => {
    setMigrationReturnTo(from);
    setActiveSection('migration');
  };

  const { capabilities, isActive } = state.clinic;

  // Ensure users never remain on a module disabled for the active clinic
  useEffect(() => {
    if (!isSectionAllowedForClinic(activeSection, capabilities)) {
      setActiveSection('overview');
    }
  }, [activeSection, capabilities, state.clinic.id]);

  const startOnboardingFlow = (
    existingClinicId?: string,
    fromMode: 'clinic_admin' | 'platform_admin' = 'platform_admin'
  ) => {
    setOnboardingClinicId(existingClinicId);
    setReturnMode(fromMode);
    setWorkspaceMode('onboarding');
  };

  const handleQuickNewAppointment = () => {
    if (!capabilities.doctorConsultations) return;
    setActiveSection('appointments');
    setOpenNewAppointment(true);
  };

  const handleQuickNewDiagnostic = () => {
    if (!capabilities.diagnosticTests) return;
    setActiveSection('diagnostics');
    setOpenNewDiagnostic(true);
  };

  const getPrimaryAction = () => {
    if (
      activeSection === 'overview' &&
      isActive &&
      capabilities.doctorConsultations
    ) {
      return {
        label: 'New OPD Appointment',
        onClick: handleQuickNewAppointment,
      };
    }
    return undefined;
  };

  const renderSection = () => {
    if (!isActive) {
      return (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center max-w-lg mx-auto mt-10">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
            <Building2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold text-slate-900">
            Clinic Workspace Deactivated
          </h2>
          <p className="mt-2 text-xs text-slate-600 leading-relaxed">
            <span className="font-medium text-slate-900">
              {state.clinic.name}
            </span>{' '}
            is currently marked inactive in Platform Administration. Reactivate this account or switch to another active tenant to resume front-desk operations.
          </p>
          <button
            type="button"
            onClick={() => setWorkspaceMode('platform_admin')}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors"
          >
            <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Open Platform Administration</span>
          </button>
        </div>
      );
    }

    switch (activeSection) {
      case 'overview':
        return (
          <OverviewPage
            onNavigate={setActiveSection}
            onQuickNewDiagnostic={handleQuickNewDiagnostic}
          />
        );
      case 'patients':
        return (
          <PatientsPage
            onOpenMigration={() => openMigrationCentre('patients')}
            onOpenIntegrations={() => setActiveSection('integrations')}
          />
        );
      case 'migration':
        return (
          <PatientMigrationCentre
            returnTo={migrationReturnTo}
            onNavigate={setActiveSection}
          />
        );
      case 'doctors':
        return capabilities.doctorConsultations ? (
          <DoctorsPage />
        ) : (
          <OverviewPage
            onNavigate={setActiveSection}
            onQuickNewDiagnostic={handleQuickNewDiagnostic}
          />
        );
      case 'appointments':
        return capabilities.doctorConsultations ? (
          <AppointmentsPage
            openCreateOnMount={openNewAppointment}
            onHandledOpenCreate={() => setOpenNewAppointment(false)}
            onOpenIntegrations={() => setActiveSection('integrations')}
          />
        ) : (
          <OverviewPage
            onNavigate={setActiveSection}
            onQuickNewDiagnostic={handleQuickNewDiagnostic}
          />
        );
      case 'diagnostics':
        return capabilities.diagnosticTests ? (
          <DiagnosticsPage
            openCreateOnMount={openNewDiagnostic}
            onHandledOpenCreate={() => setOpenNewDiagnostic(false)}
            onOpenIntegrations={() => setActiveSection('integrations')}
          />
        ) : (
          <OverviewPage
            onNavigate={setActiveSection}
            onQuickNewDiagnostic={handleQuickNewDiagnostic}
          />
        );
      case 'phlebotomists':
        return capabilities.diagnosticTests && capabilities.homeSampleCollection ? (
          <PhlebotomistsPage />
        ) : (
          <OverviewPage
            onNavigate={setActiveSection}
            onQuickNewDiagnostic={handleQuickNewDiagnostic}
          />
        );
      case 'integrations':
        return <IntegrationsPage />;
      case 'settings':
        return (
          <ClinicSettingsPage
            onOpenMigration={() => openMigrationCentre('settings')}
            onOpenIntegrations={() => setActiveSection('integrations')}
          />
        );
      default:
        return (
          <OverviewPage
            onNavigate={setActiveSection}
            onQuickNewDiagnostic={handleQuickNewDiagnostic}
          />
        );
    }
  };
if (showLandingPage) {
  return (
    <CarephonyLandingPage
      onEnterPrototype={() => setShowLandingPage(false)}
    />
  );
}
  if (workspaceMode === 'onboarding') {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-700 text-white">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-display font-bold tracking-tight text-slate-900 whitespace-nowrap">
                AI Voice Front Desk
              </span>
              <span className="text-slate-300" aria-hidden="true">
                /
              </span>
              <h1 className="font-display font-semibold text-teal-700 truncate">
                Customer Clinic Onboarding
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setWorkspaceMode(returnMode)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back</span>
          </button>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-5xl w-full mx-auto">
          <ClinicOnboardingPage
            existingClinicId={onboardingClinicId}
            onCancel={() => setWorkspaceMode(returnMode)}
            onCompleted={() => {
              setActiveSection('overview');
              setWorkspaceMode('clinic_admin');
            }}
          />
        </main>
      </div>
    );
  }

  if (workspaceMode === 'platform_admin') {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-display font-bold tracking-tight text-slate-900 whitespace-nowrap">
                AI Voice Front Desk
              </span>
              <span className="text-slate-300" aria-hidden="true">
                /
              </span>
              <h1 className="font-display font-semibold text-teal-700 truncate">
                Platform Administration
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setWorkspaceMode('clinic_admin')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Clinic Workspace:</span>
            <span className="font-semibold text-slate-900 truncate max-w-[180px]">
              {state.clinic.name}
            </span>
          </button>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-7xl w-full mx-auto">
          <PlatformAdminPage
            onEnterClinicWorkspace={() => {
              setActiveSection('overview');
              setWorkspaceMode('clinic_admin');
            }}
            onStartOnboarding={(existingClinicId) =>
              startOnboardingFlow(existingClinicId, 'platform_admin')
            }
          />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        onOpenPlatformAdmin={() => setWorkspaceMode('platform_admin')}
        onStartOnboarding={() => startOnboardingFlow(undefined, 'clinic_admin')}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="lg:pl-64 flex min-h-screen flex-col">
        <TopBar
          activeSection={activeSection}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          primaryAction={getPrimaryAction()}
        />

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-7xl w-full mx-auto space-y-5">
          {!state.clinic.isDemo &&
            !state.clinic.onboardingCompleted &&
            isActive && (
              <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-5 py-3.5 text-xs sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2.5 text-amber-900">
                  <CheckCircle2
                    className="h-4 w-4 mt-0.5 shrink-0 text-amber-700"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold">
                      Clinic onboarding is pending for {state.clinic.name}
                    </p>
                    <p className="mt-0.5 text-amber-800">
                      This customer account starts with zero preloaded doctors, patients, tests, or staff. Complete guided setup to configure your clinic.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    startOnboardingFlow(state.clinic.id, 'clinic_admin')
                  }
                  className="rounded-lg bg-teal-700 px-3.5 py-2 font-medium text-white hover:bg-teal-800 whitespace-nowrap self-start sm:self-auto"
                >
                  Complete Clinic Onboarding
                </button>
              </div>
            )}

          {renderSection()}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ClinicProvider>
      <DashboardShell />
    </ClinicProvider>
  );
}
