import { AlertTriangle, ArrowRight, PlugZap } from 'lucide-react';
import { StatusText } from '../../components/common/StatusText';
import { useClinic } from '../../context/ClinicContext';
import { StaffVoiceAssistant } from './StaffVoiceAssistant';
import { PatientCallSimulator } from './PatientCallSimulator';
import { NavSection } from '../../types/clinic';
import { formatInr, getTodayWorkingConfig } from '../../utils/formatters';

interface OverviewPageProps {
  onNavigate: (section: NavSection) => void;
  onQuickNewDiagnostic: () => void;
}

export function OverviewPage({
  onNavigate,
  onQuickNewDiagnostic,
}: OverviewPageProps) {
  const {
    state,
    updateAppointmentStatus,
    updateDiagnosticStatus,
  } = useClinic();

  const {
    clinic,
    branches,
    activeBranch,
    activeBranchId,
    profile,
    workingHours,
    appointmentSettings,
    conversationConfig,
    doctors,
    patients,
    appointments,
    diagnosticBookings,
    diagnosticCatalog,
    phlebotomists,
  } = state;

  const { capabilities } = clinic;
  const todayConfig = getTodayWorkingConfig(workingHours);
  const activeDoctorsCount = doctors.filter((d) => d.status !== 'On Leave').length;
  const activePhlebotomistsCount = phlebotomists.filter(
    (p) => p.status !== 'Off Duty'
  ).length;
  const openAppointments = appointments.filter(
    (a) => a.status !== 'Cancelled'
  );
  const homeCollectionCount = diagnosticBookings.filter(
    (b) => b.collectionMode === 'Home Collection' && b.status !== 'Cancelled'
  ).length;

  const patientMap = new Map(patients.map((p) => [p.id, p]));
  const doctorMap = new Map(doctors.map((d) => [d.id, d]));
  const testMap = new Map(diagnosticCatalog.map((t) => [t.id, t]));
  const phlebotomistMap = new Map(phlebotomists.map((p) => [p.id, p]));
  const branchMap = new Map(branches.map((b) => [b.id, b]));

  const kpiCards: Array<{
    label: string;
    value: string;
    suffix?: string;
    subtext: string;
  }> = [];

  if (capabilities.doctorConsultations) {
    kpiCards.push({
      label: 'OPD Appointments',
      value: String(openAppointments.length),
      subtext: `${appointments.filter((a) => a.status === 'Checked In').length} checked in · ${appointments.filter((a) => a.status === 'Scheduled').length} upcoming`,
    });
  }

  if (capabilities.diagnosticTests) {
    kpiCards.push({
      label: 'Diagnostic Bookings',
      value: String(diagnosticBookings.length),
      subtext: `${homeCollectionCount} home collections · ${diagnosticBookings.filter((b) => b.status === 'Report Ready').length} reports ready`,
    });
  }

  if (capabilities.doctorConsultations) {
    kpiCards.push({
      label: 'Doctors On Roster',
      value: String(activeDoctorsCount),
      suffix: ` / ${doctors.length}`,
      subtext: `${doctors.filter((d) => d.status === 'In OPD').length} currently in OPD`,
    });
  }

  if (capabilities.diagnosticTests && capabilities.homeSampleCollection) {
    kpiCards.push({
      label: 'Phlebotomists Active',
      value: String(activePhlebotomistsCount),
      suffix: ` / ${phlebotomists.length}`,
      subtext: appointmentSettings.homeCollectionEnabled
        ? `${appointmentSettings.homeCollectionRadiusKm} km home radius`
        : 'Home collection paused for branch',
    });
  }

  if (kpiCards.length < 4) {
    kpiCards.push({
      label: 'Registered Patients',
      value: String(patients.length),
      subtext: activeBranch
        ? `Assigned to ${activeBranch.name}`
        : `Across ${branches.length} ${branches.length === 1 ? 'branch' : 'branches'}`,
    });
  }

  if (kpiCards.length < 4) {
    const activeBranchesCount = branches.filter((b) => b.isActive).length;
    kpiCards.push({
      label: 'Clinic Branches',
      value: String(activeBranchesCount),
      suffix: ` / ${branches.length}`,
      subtext: `${clinic.clinicType}`,
    });
  }

  const showOpdQueue = capabilities.doctorConsultations;
  const showDiagQueue = capabilities.diagnosticTests;

  return (
    <div className="space-y-6">
      <StaffVoiceAssistant />
      <PatientCallSimulator />
      {/* Contextual Operational Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Front Desk Operations
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            <span>{clinic.name}</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>{profile.branchLabel}</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>
              {todayConfig?.isOpen
                ? `Open today ${todayConfig.openTime} – ${todayConfig.closeTime}`
                : 'Closed today'}
            </span>
            {capabilities.doctorConsultations && (
              <>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {appointmentSettings.slotDurationMinutes} min OPD slots
                </span>
              </>
            )}
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>
              {clinic.isDemo
                ? 'Demo Environment (Fictional sample data)'
                : `Customer Clinic Workspace · ${state.users.filter((u) => u.isActive).length} active users`}
            </span>
          </p>
        </div>

        {capabilities.diagnosticTests && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onQuickNewDiagnostic}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              Book Diagnostic Test
            </button>
          </div>
        )}
      </div>

      {/* Connected Mode Status Strip */}
      {clinic.operatingMode === 'connected' && (
        <section
          className={`flex flex-col gap-3 rounded-xl border px-5 py-4 text-xs sm:flex-row sm:items-center sm:justify-between ${
            state.integrationConfig?.syncStatus === 'Unavailable'
              ? 'border-red-200 bg-red-50/70'
              : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex items-start gap-3">
            {state.integrationConfig?.syncStatus === 'Unavailable' ? (
              <AlertTriangle
                className="h-4 w-4 mt-0.5 shrink-0 text-red-700"
                aria-hidden="true"
              />
            ) : (
              <PlugZap
                className="h-4 w-4 mt-0.5 shrink-0 text-teal-700"
                aria-hidden="true"
              />
            )}
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900">
                  Connected Mode: {state.integrationConfig?.softwareName || 'External Clinic Software'}
                </span>
                <StatusText
                  status={state.integrationConfig?.syncStatus ?? 'Not Configured'}
                />
              </div>
              <p className="text-slate-600">
                {state.integrationConfig?.syncStatus === 'Unavailable'
                  ? `Integration unavailable (${state.integrationConfig.lastErrorMessage || 'connection interrupted'}). New bookings will not silently fall back to standalone mode; staff handover or safe retry is required.`
                  : `External software remains source of truth · ${state.externalPatientMappings.length} mapped patients · ${state.integrationHandovers.filter((h) => h.status === 'Pending Staff Action').length} pending staff handovers`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('integrations')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap self-start sm:self-auto"
          >
            <span>Open Integrations</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </section>
      )}

      {/* Responsive Flat KPI Bar */}
      <div
        className={`grid grid-cols-1 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-2 sm:divide-y-0 sm:divide-x ${
          kpiCards.length >= 4
            ? 'lg:grid-cols-4'
            : kpiCards.length === 3
            ? 'lg:grid-cols-3'
            : 'lg:grid-cols-2'
        }`}
      >
        {kpiCards.map((card, index) => (
          <div
            key={card.label}
            className={`p-5 ${
              index >= 2 ? 'sm:border-t lg:border-t-0 border-slate-200' : ''
            }`}
          >
            <p className="text-xs font-medium text-slate-500">{card.label}</p>
            <p className="mt-2 font-display text-2xl font-semibold text-slate-900 tabular-nums">
              {card.value}
              {card.suffix && (
                <span className="text-sm font-normal text-slate-400">
                  {card.suffix}
                </span>
              )}
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {card.subtext}
            </p>
          </div>
        ))}
      </div>

      {/* Main Operational Grids */}
      {(showOpdQueue || showDiagQueue) && (
        <div
          className={`grid grid-cols-1 gap-6 ${
            showOpdQueue && showDiagQueue ? 'xl:grid-cols-2' : ''
          }`}
        >
          {/* Upcoming OPD Queue */}
          {showOpdQueue && (
            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    OPD Appointment Queue
                  </h3>
                  <p className="text-xs text-slate-500">
                    Latest scheduled consultations and check-ins
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('appointments')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
                >
                  <span>View all</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              {appointments.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <span>
                    {doctors.length === 0
                      ? 'No doctors or OPD appointments configured yet.'
                      : 'No OPD appointments scheduled for this branch yet.'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate(doctors.length === 0 ? 'doctors' : 'appointments')
                    }
                    className="font-medium text-teal-700 hover:text-teal-900 text-left whitespace-nowrap"
                  >
                    {doctors.length === 0 ? 'Add Doctors →' : 'Book Appointment →'}
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                        <th className="px-5 py-2.5 font-medium">Token / Time</th>
                        <th className="px-4 py-2.5 font-medium">Patient</th>
                        <th className="px-4 py-2.5 font-medium">Doctor</th>
                        <th className="px-4 py-2.5 font-medium">Status</th>
                        <th className="px-5 py-2.5 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {appointments.slice(0, 5).map((apt) => {
                        const patient = patientMap.get(apt.patientId);
                        const doctor = doctorMap.get(apt.doctorId);
                        const branch = branchMap.get(apt.branchId);
                        return (
                          <tr key={apt.id} className="hover:bg-slate-50/75">
                            <td className="px-5 py-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              <span className="font-medium text-slate-900">
                                {apt.tokenNumber}
                              </span>
                              <span className="mx-1.5 text-slate-300">·</span>
                              <span>{apt.timeSlot}</span>
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-900">
                                {patient?.fullName ?? 'Unknown Patient'}
                              </p>
                              <p className="text-slate-500">
                                {apt.visitType}
                                {activeBranchId === 'ALL' && branch
                                  ? ` · ${branch.name}`
                                  : ''}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-slate-700">
                              <p className="truncate max-w-[150px]">
                                {doctor?.name ?? 'Unassigned'}
                              </p>
                              <p className="text-slate-500">{doctor?.roomNumber}</p>
                            </td>
                            <td className="px-4 py-3">
                              <StatusText status={apt.status} />
                            </td>
                            <td className="px-5 py-3 text-right whitespace-nowrap">
                              {apt.status === 'Scheduled' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateAppointmentStatus(apt.id, 'Checked In')
                                  }
                                  className="text-xs font-medium text-teal-700 hover:text-teal-900"
                                >
                                  Check In
                                </button>
                              )}
                              {apt.status === 'Checked In' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateAppointmentStatus(apt.id, 'In Consultation')
                                  }
                                  className="text-xs font-medium text-teal-700 hover:text-teal-900"
                                >
                                  Start OPD
                                </button>
                              )}
                              {apt.status === 'In Consultation' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateAppointmentStatus(apt.id, 'Completed')
                                  }
                                  className="text-xs font-medium text-emerald-700 hover:text-emerald-900"
                                >
                                  Complete
                                </button>
                              )}
                              {(apt.status === 'Completed' ||
                                apt.status === 'Cancelled') && (
                                <span className="text-slate-400 font-mono tabular-nums">
                                  {formatInr(apt.feeInr)}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* Diagnostic Bookings Queue */}
          {showDiagQueue && (
            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Diagnostic & Home Collection Queue
                  </h3>
                  <p className="text-xs text-slate-500">
                    Active lab tests, sample pickups, and report readiness
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('diagnostics')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
                >
                  <span>View all</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              {diagnosticBookings.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <span>
                    {diagnosticCatalog.length === 0
                      ? 'No diagnostic tests or bookings configured yet.'
                      : 'No diagnostic bookings scheduled for this branch yet.'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      diagnosticCatalog.length === 0
                        ? onNavigate('settings')
                        : onQuickNewDiagnostic()
                    }
                    className="font-medium text-teal-700 hover:text-teal-900 text-left whitespace-nowrap"
                  >
                    {diagnosticCatalog.length === 0
                      ? 'Configure Test Catalog →'
                      : 'Book Diagnostic Test →'}
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                        <th className="px-5 py-2.5 font-medium">Code / Slot</th>
                        <th className="px-4 py-2.5 font-medium">Patient & Test</th>
                        <th className="px-4 py-2.5 font-medium">Collection</th>
                        <th className="px-4 py-2.5 font-medium">Status</th>
                        <th className="px-5 py-2.5 font-medium text-right">Next</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {diagnosticBookings.slice(0, 5).map((booking) => {
                        const patient = patientMap.get(booking.patientId);
                        const test = testMap.get(booking.testId);
                        const phleb = booking.phlebotomistId
                          ? phlebotomistMap.get(booking.phlebotomistId)
                          : null;

                        return (
                          <tr key={booking.id} className="hover:bg-slate-50/75">
                            <td className="px-5 py-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              <span className="font-medium text-slate-900">
                                {booking.bookingCode}
                              </span>
                              <span className="mx-1.5 text-slate-300">·</span>
                              <span>{booking.timeSlot}</span>
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-900">
                                {patient?.fullName ?? 'Unknown'}
                              </p>
                              <p className="text-slate-500 truncate max-w-[180px]">
                                {test?.name ?? 'Diagnostic Test'}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-slate-600">
                              <p>{booking.collectionMode}</p>
                              <p className="text-slate-500">
                                {phleb ? (
                                  <>
                                    {phleb.name}
                                    {phleb.activeBookingId === booking.id && (
                                      <span className="text-slate-400">
                                        {' '}
                                        · {phleb.currentActivity}
                                        {phleb.status === 'Travelling' &&
                                        booking.estimatedArrivalAt
                                          ? ` (ETA ${booking.estimatedArrivalAt})`
                                          : ''}
                                      </span>
                                    )}
                                  </>
                                ) : (
                                  'Centre Desk'
                                )}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <StatusText status={booking.status} />
                            </td>
                            <td className="px-5 py-3 text-right whitespace-nowrap">
                              {booking.status === 'Booked' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateDiagnosticStatus(
                                      booking.id,
                                      'Sample Collected'
                                    )
                                  }
                                  className="text-xs font-medium text-teal-700 hover:text-teal-900"
                                >
                                  Mark Collected
                                </button>
                              )}
                              {booking.status === 'Sample Collected' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateDiagnosticStatus(booking.id, 'Processing')
                                  }
                                  className="text-xs font-medium text-teal-700 hover:text-teal-900"
                                >
                                  Send to Lab
                                </button>
                              )}
                              {booking.status === 'Processing' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateDiagnosticStatus(booking.id, 'Report Ready')
                                  }
                                  className="text-xs font-medium text-emerald-700 hover:text-emerald-900"
                                >
                                  Mark Ready
                                </button>
                              )}
                              {(booking.status === 'Report Ready' ||
                                booking.status === 'Cancelled') && (
                                <span className="text-slate-400 font-mono tabular-nums">
                                  {formatInr(booking.amountInr)}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Directory & Configuration Summary */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Configured Clinic Parameters ({clinic.clinicType})
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              <span>{profile.address}, {profile.city} {profile.pincode}</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{profile.phone}</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>Desk: {conversationConfig.deskDisplayName}</span>
              {capabilities.diagnosticTests && capabilities.homeSampleCollection && (
                <>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    Home pickup fee: {formatInr(appointmentSettings.homeCollectionFeeInr)}
                  </span>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap self-start sm:self-auto"
          >
            Edit Clinic Settings
          </button>
        </div>
      </section>
    </div>
  );
}
