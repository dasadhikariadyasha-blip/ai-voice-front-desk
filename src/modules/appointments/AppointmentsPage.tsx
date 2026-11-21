import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  PlugZap,
  RefreshCw,
  Search,
} from 'lucide-react';
import { EmptyState } from '../../components/common/EmptyState';
import { Modal } from '../../components/common/Modal';
import { StatusText } from '../../components/common/StatusText';
import { useClinic } from '../../context/ClinicContext';
import { TODAY_ISO } from '../../data/seedData';
import { Appointment, AppointmentStatus } from '../../types/clinic';
import { formatInr, generateTimeSlots } from '../../utils/formatters';

interface AppointmentsPageProps {
  openCreateOnMount?: boolean;
  onHandledOpenCreate?: () => void;
  onOpenIntegrations?: () => void;
}

export function AppointmentsPage({
  openCreateOnMount = false,
  onHandledOpenCreate,
  onOpenIntegrations,
}: AppointmentsPageProps) {
  const {
    state,
    addAppointment,
    updateAppointmentStatus,
    toggleAppointmentPayment,
    executeConnectedAppointmentBooking,
    createHumanHandoverRequest,
  } = useClinic();

  const isConnectedMode = state.clinic.operatingMode === 'connected';

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [doctorFilter, setDoctorFilter] = useState<string>('All');
  const [isModalOpen, setIsModalOpen] = useState(false);

  const [connectedBanner, setConnectedBanner] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [modalIdempotencyKey, setModalIdempotencyKey] = useState<string>('');
  const [connectedModalError, setConnectedModalError] = useState<{
    message: string;
    outcome: string;
    retryable: boolean;
    idempotencyKey: string;
  } | null>(null);
  const [handoverSavedMsg, setHandoverSavedMsg] = useState<string | null>(null);

  const activeDoctors = useMemo(
    () => state.doctors.filter((d) => d.status !== 'On Leave'),
    [state.doctors]
  );

  const defaultBranchId =
    state.activeBranch?.id ??
    state.branches.find((b) => b.isPrimary)?.id ??
    state.branches[0]?.id ??
    '';

  const branchMap = useMemo(
    () => new Map(state.branches.map((b) => [b.id, b])),
    [state.branches]
  );

  const [formState, setFormState] = useState<{
    branchId: string;
    patientId: string;
    externalPatientName: string;
    externalPatientPhone: string;
    externalPatientId: string;
    doctorId: string;
    date: string;
    timeSlot: string;
    visitType: Appointment['visitType'];
    reason: string;
    paymentStatus: Appointment['paymentStatus'];
  }>({
    branchId: defaultBranchId,
    patientId: state.patients[0]?.id ?? (isConnectedMode ? '__manual__' : ''),
    externalPatientName: '',
    externalPatientPhone: '',
    externalPatientId: '',
    doctorId: activeDoctors[0]?.id ?? state.doctors[0]?.id ?? '',
    date: TODAY_ISO,
    timeSlot: '10:00',
    visitType: state.appointmentSettings.defaultVisitType,
    reason: '',
    paymentStatus: 'Pending',
  });

  useEffect(() => {
    if (openCreateOnMount) {
      openCreateModal();
      onHandledOpenCreate?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openCreateOnMount]);

  const selectedDoctor = useMemo(
    () => state.doctors.find((d) => d.id === formState.doctorId),
    [state.doctors, formState.doctorId]
  );

  const availableSlots = useMemo(() => {
    if (!selectedDoctor) return ['09:30', '10:00', '10:30', '11:00'];
    const duration =
      selectedDoctor.slotDurationMinutes ||
      state.appointmentSettings.slotDurationMinutes;
    return generateTimeSlots(
      selectedDoctor.opdStartTime,
      selectedDoctor.opdEndTime,
      duration,
      state.appointmentSettings.bufferMinutes
    );
  }, [selectedDoctor, state.appointmentSettings]);

  const patientMap = useMemo(
    () => new Map(state.patients.map((p) => [p.id, p])),
    [state.patients]
  );
  const doctorMap = useMemo(
    () => new Map(state.doctors.map((d) => [d.id, d])),
    [state.doctors]
  );

  const filteredAppointments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.appointments.filter((apt) => {
      const patient = patientMap.get(apt.patientId);
      const doctor = doctorMap.get(apt.doctorId);
      const matchesStatus =
        statusFilter === 'All' || apt.status === statusFilter;
      const matchesDoctor =
        doctorFilter === 'All' || apt.doctorId === doctorFilter;
      const matchesQuery =
        !q ||
        apt.tokenNumber.toLowerCase().includes(q) ||
        (patient?.fullName.toLowerCase().includes(q) ?? false) ||
        (doctor?.name.toLowerCase().includes(q) ?? false) ||
        apt.reason.toLowerCase().includes(q);
      return matchesStatus && matchesDoctor && matchesQuery;
    });
  }, [
    state.appointments,
    searchQuery,
    statusFilter,
    doctorFilter,
    patientMap,
    doctorMap,
  ]);

  const openCreateModal = () => {
    const branchDoctors = state.doctors.filter(
      (d) => d.branchId === defaultBranchId && d.status !== 'On Leave'
    );
    const defaultDoc =
      branchDoctors[0] ?? activeDoctors[0] ?? state.doctors[0];
    const resolvedBranchId = defaultDoc?.branchId ?? defaultBranchId;
    const slots = defaultDoc
      ? generateTimeSlots(
          defaultDoc.opdStartTime,
          defaultDoc.opdEndTime,
          defaultDoc.slotDurationMinutes,
          state.appointmentSettings.bufferMinutes
        )
      : ['10:00'];

    const defaultPatientSelection = isConnectedMode
      ? state.externalPatientMappings[0]
        ? `ext:${state.externalPatientMappings[0].id}`
        : state.patients[0]
          ? state.patients[0].id
          : '__manual__'
      : state.patients[0]?.id ?? '';

    setConnectedModalError(null);
    setHandoverSavedMsg(null);
    setModalIdempotencyKey(`apt-${state.clinic.id}-${Date.now()}`);
    setFormState({
      branchId: resolvedBranchId,
      patientId: defaultPatientSelection,
      externalPatientName: '',
      externalPatientPhone: '',
      externalPatientId: '',
      doctorId: defaultDoc?.id ?? '',
      date: TODAY_ISO,
      timeSlot: slots[0] ?? '10:00',
      visitType: state.appointmentSettings.defaultVisitType,
      reason: '',
      paymentStatus: 'Pending',
    });
    setIsModalOpen(true);
  };

  const resolveConnectedPatientDetails = () => {
    if (formState.patientId.startsWith('ext:')) {
      const mappingId = formState.patientId.slice(4);
      const mapped = state.externalPatientMappings.find(
        (m) => m.id === mappingId
      );
      if (mapped) {
        return {
          patientId: mapped.localPatientRefId,
          externalPatientId: mapped.externalPatientId,
          patientName: mapped.fullName,
          patientPhone: mapped.phone,
        };
      }
    }
    if (formState.patientId === '__manual__') {
      return {
        patientId: undefined,
        externalPatientId: formState.externalPatientId.trim() || undefined,
        patientName: formState.externalPatientName.trim(),
        patientPhone: formState.externalPatientPhone.trim(),
      };
    }
    const local = patientMap.get(formState.patientId);
    return {
      patientId: local?.id,
      externalPatientId: local?.externalMrn,
      patientName: local?.fullName ?? '',
      patientPhone: local?.phone ?? '',
    };
  };

  const runConnectedSubmit = (idempotencyKeyToUse: string) => {
    const resolvedPatient = resolveConnectedPatientDetails();
    if (!resolvedPatient.patientName || !formState.doctorId) return;

    setConnectedModalError(null);
    setHandoverSavedMsg(null);
    const res = executeConnectedAppointmentBooking({
      branchId:
        formState.branchId || selectedDoctor?.branchId || defaultBranchId,
      patientId: resolvedPatient.patientId,
      externalPatientId: resolvedPatient.externalPatientId,
      patientName: resolvedPatient.patientName,
      patientPhone: resolvedPatient.patientPhone || state.profile.phone,
      doctorId: formState.doctorId,
      date: formState.date,
      timeSlot: formState.timeSlot,
      visitType: formState.visitType,
      reason: formState.reason.trim() || 'General OPD consultation',
      paymentStatus: formState.paymentStatus,
      idempotencyKey: idempotencyKeyToUse,
    });

    if (res.ok) {
      setConnectedBanner({
        ok: true,
        message:
          res.outcome === 'Duplicate_Prevented'
            ? `Idempotent replay prevented duplicate booking — existing external appointment ${res.externalReferenceId} confirmed.`
            : `External appointment confirmed in ${state.integrationConfig?.softwareName || 'clinic software'} (Ref ${res.externalReferenceId}).`,
      });
      setIsModalOpen(false);
    } else {
      // CRITICAL: Keep modal open; NEVER silently fall back to standalone booking!
      setConnectedModalError({
        message:
          res.errorMessage ||
          'External clinic software could not confirm this appointment.',
        outcome: res.outcome,
        retryable: res.retryable,
        idempotencyKey: res.idempotencyKey,
      });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isConnectedMode) {
      runConnectedSubmit(
        modalIdempotencyKey || `apt-${state.clinic.id}-${Date.now()}`
      );
      return;
    }

    if (!formState.patientId || !formState.doctorId) return;

    addAppointment({
      branchId: formState.branchId || selectedDoctor?.branchId || defaultBranchId,
      patientId: formState.patientId,
      doctorId: formState.doctorId,
      date: formState.date,
      timeSlot: formState.timeSlot,
      visitType: formState.visitType,
      reason: formState.reason.trim() || 'General OPD consultation',
      status: 'Scheduled',
      feeInr: selectedDoctor?.consultationFeeInr ?? 600,
      paymentStatus: formState.paymentStatus,
    });
    setIsModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            OPD Appointments
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            <span>
              Slot grid configured at{' '}
              <span className="tabular-nums">
                {state.appointmentSettings.slotDurationMinutes} min
              </span>{' '}
              with{' '}
              <span className="tabular-nums">
                {state.appointmentSettings.bufferMinutes} min
              </span>{' '}
              buffer
            </span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span className="tabular-nums">
              {state.appointments.length} total bookings
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          Book Appointment
        </button>
      </div>

      {/* Connected Mode Status Strip */}
      {isConnectedMode && (
        <section
          className={`flex flex-col gap-3 rounded-xl border px-5 py-3.5 text-xs sm:flex-row sm:items-center sm:justify-between ${
            state.integrationConfig?.syncStatus === 'Unavailable'
              ? 'border-red-200 bg-red-50/70'
              : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {state.integrationConfig?.syncStatus === 'Unavailable' ? (
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-red-700" aria-hidden="true" />
            ) : (
              <PlugZap className="h-4 w-4 mt-0.5 shrink-0 text-teal-700" aria-hidden="true" />
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900">
                  Connected Mode Appointment Sync ({state.integrationConfig?.softwareName || 'External Software'})
                </span>
                <StatusText
                  status={state.integrationConfig?.syncStatus ?? 'Not Configured'}
                />
              </div>
              <p className="mt-0.5 text-slate-600">
                Appointments check external doctor availability first and confirm only after acknowledgment from your existing clinic software. Silent local fallback is disabled.
              </p>
            </div>
          </div>
          {onOpenIntegrations && (
            <button
              type="button"
              onClick={onOpenIntegrations}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap self-start sm:self-auto"
            >
              Open Integrations
            </button>
          )}
        </section>
      )}

      {connectedBanner && (
        <div
          role={connectedBanner.ok ? 'status' : 'alert'}
          className={`flex items-center justify-between gap-3 rounded-xl border px-5 py-3 text-xs ${
            connectedBanner.ok
              ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <span>{connectedBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setConnectedBanner(null)}
            className="font-medium underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search token, patient, doctor, or reason"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Filter by doctor"
              value={doctorFilter}
              onChange={(e) => setDoctorFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700 focus:border-teal-700 focus:outline-none"
            >
              <option value="All">All Doctors</option>
              {state.doctors.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.name}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 overflow-x-auto">
              {[
                'All',
                'Scheduled',
                'Checked In',
                'In Consultation',
                'Completed',
                'Cancelled',
              ].map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    statusFilter === status
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Appointments Table */}
      {filteredAppointments.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title="No appointments found"
          description={
            state.appointments.length === 0
              ? 'Schedule your clinic’s first OPD appointment once patients and doctors are added.'
              : 'Try resetting your status or doctor filter, or schedule a new OPD appointment.'
          }
          actionLabel="Book Appointment"
          onAction={openCreateModal}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-5 py-3 font-medium">Token & Slot</th>
                  <th className="px-4 py-3 font-medium">Patient</th>
                  <th className="px-4 py-3 font-medium">Doctor & Room</th>
                  <th className="px-4 py-3 font-medium">Visit Reason</th>
                  <th className="px-4 py-3 font-medium text-right">Fee</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium text-right">Update</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAppointments.map((apt) => {
                  const patient = patientMap.get(apt.patientId);
                  const doctor = doctorMap.get(apt.doctorId);

                  return (
                    <tr key={apt.id} className="hover:bg-slate-50/75">
                      <td className="px-5 py-3.5 font-mono tabular-nums whitespace-nowrap">
                        <p className="font-medium text-slate-900">
                          {apt.tokenNumber}
                        </p>
                        <p className="text-slate-500">
                          {apt.date} · {apt.timeSlot}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-900">
                          {patient?.fullName ?? 'Unknown'}
                        </p>
                        <p className="font-mono tabular-nums text-slate-500">
                          {patient?.uhid} · {apt.visitType}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="text-slate-900">
                          {doctor?.name ?? 'Unassigned'}
                        </p>
                        <p className="text-slate-500">
                          {branchMap.get(apt.branchId)?.name ?? 'Branch'} ·{' '}
                          {doctor?.specialization} · {doctor?.roomNumber}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-slate-600 max-w-[200px] truncate">
                        {apt.reason}
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <p className="font-mono tabular-nums font-medium text-slate-900">
                          {formatInr(apt.feeInr)}
                        </p>
                        <button
                          type="button"
                          onClick={() => toggleAppointmentPayment(apt.id)}
                          className={`text-xs font-medium underline-offset-2 hover:underline ${
                            apt.paymentStatus === 'Paid'
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {apt.paymentStatus}
                        </button>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusText status={apt.status} />
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <select
                          aria-label={`Change status for ${apt.tokenNumber}`}
                          value={apt.status}
                          onChange={(e) =>
                            updateAppointmentStatus(
                              apt.id,
                              e.target.value as AppointmentStatus
                            )
                          }
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 focus:border-teal-700 focus:outline-none"
                        >
                          <option value="Scheduled">Scheduled</option>
                          <option value="Checked In">Checked In</option>
                          <option value="In Consultation">In Consultation</option>
                          <option value="Completed">Completed</option>
                          <option value="Cancelled">Cancelled</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* New OPD Appointment Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Schedule OPD Appointment"
        subtitle="Slots and consultation fees update dynamically from doctor & clinic settings."
      >
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {!isConnectedMode &&
            (state.patients.length === 0 || state.doctors.length === 0) && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900 leading-relaxed">
                {state.patients.length === 0 && state.doctors.length === 0
                  ? 'Please register at least one patient in Patients and add at least one doctor in Doctors before booking an OPD appointment.'
                  : state.patients.length === 0
                  ? 'Please register a patient in the Patients section before booking an OPD appointment.'
                  : 'Please add at least one doctor in the Doctors section before booking an OPD appointment.'}
              </div>
            )}

          {isConnectedMode && state.doctors.length === 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900 leading-relaxed">
              Please add at least one doctor in the Doctors section to verify appointment slots against your external clinic software.
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700">
                Branch *
              </label>
              <select
                value={formState.branchId}
                onChange={(e) => {
                  const nextBranchId = e.target.value;
                  const branchDoc =
                    state.doctors.find(
                      (d) =>
                        d.branchId === nextBranchId && d.status !== 'On Leave'
                    ) ?? state.doctors.find((d) => d.branchId === nextBranchId);
                  const nextSlots = branchDoc
                    ? generateTimeSlots(
                        branchDoc.opdStartTime,
                        branchDoc.opdEndTime,
                        branchDoc.slotDurationMinutes,
                        state.appointmentSettings.bufferMinutes
                      )
                    : ['10:00'];
                  setFormState({
                    ...formState,
                    branchId: nextBranchId,
                    doctorId: branchDoc?.id ?? formState.doctorId,
                    timeSlot: nextSlots[0] ?? '10:00',
                  });
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {state.branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name} ({branch.locality})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700">
                {isConnectedMode ? 'Patient (External Mapping or New Details) *' : 'Patient *'}
              </label>
              <select
                required
                value={formState.patientId}
                onChange={(e) =>
                  setFormState({ ...formState, patientId: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {isConnectedMode &&
                  state.externalPatientMappings.map((m) => (
                    <option key={m.id} value={`ext:${m.id}`}>
                      [External {m.externalPatientId}] {m.fullName} · {m.phone}
                    </option>
                  ))}
                {state.patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} ({p.uhid} · {p.phone})
                  </option>
                ))}
                {isConnectedMode && (
                  <option value="__manual__">
                    Enter External Patient Details Manually
                  </option>
                )}
              </select>
            </div>

            {isConnectedMode && formState.patientId === '__manual__' && (
              <>
                <div>
                  <label className="block font-medium text-slate-700">
                    External Patient Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={formState.externalPatientName}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        externalPatientName: e.target.value,
                      })
                    }
                    placeholder="Patient full name"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">
                    Patient Phone *
                  </label>
                  <input
                    type="text"
                    required
                    value={formState.externalPatientPhone}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        externalPatientPhone: e.target.value,
                      })
                    }
                    placeholder="+91 98000 00000"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900"
                  />
                </div>
              </>
            )}

            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700">
                Consultant Doctor *
              </label>
              <select
                required
                value={formState.doctorId}
                onChange={(e) => {
                  const doc = state.doctors.find((d) => d.id === e.target.value);
                  const nextSlots = doc
                    ? generateTimeSlots(
                        doc.opdStartTime,
                        doc.opdEndTime,
                        doc.slotDurationMinutes,
                        state.appointmentSettings.bufferMinutes
                      )
                    : ['10:00'];
                  setFormState({
                    ...formState,
                    branchId: doc?.branchId ?? formState.branchId,
                    doctorId: e.target.value,
                    timeSlot: nextSlots[0] ?? '10:00',
                  });
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {state.doctors.map((d) => {
                  const bName = branchMap.get(d.branchId)?.name ?? '';
                  return (
                    <option
                      key={d.id}
                      value={d.id}
                      disabled={d.status === 'On Leave'}
                    >
                      {d.name} — {d.specialization} ({bName} · {formatInr(d.consultationFeeInr)})
                      {d.status === 'On Leave' ? ' [On Leave]' : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700">Date *</label>
              <input
                type="date"
                required
                value={formState.date}
                onChange={(e) =>
                  setFormState({ ...formState, date: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Available Time Slot *
              </label>
              <select
                value={formState.timeSlot}
                onChange={(e) =>
                  setFormState({ ...formState, timeSlot: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {availableSlots.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Visit Type
              </label>
              <select
                value={formState.visitType}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    visitType: e.target.value as Appointment['visitType'],
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                <option value="In-Clinic OPD">In-Clinic OPD</option>
                <option value="Follow-Up">Follow-Up</option>
                <option value="Walk-In">Walk-In</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Payment Status
              </label>
              <select
                value={formState.paymentStatus}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    paymentStatus: e.target.value as Appointment['paymentStatus'],
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                <option value="Pending">Pending (Pay at Desk)</option>
                <option value="Paid">Paid</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700">
                Visit Reason / Chief Complaint
              </label>
              <input
                type="text"
                value={formState.reason}
                onChange={(e) =>
                  setFormState({ ...formState, reason: e.target.value })
                }
                placeholder="e.g., Follow-up blood pressure check"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>
          </div>

          {selectedDoctor && (
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
              <span className="text-slate-600">
                Consultation Fee ({selectedDoctor.roomNumber})
              </span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {formatInr(selectedDoctor.consultationFeeInr)}
              </span>
            </div>
          )}

          {connectedModalError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 p-4 space-y-2.5 text-red-900"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-red-700" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-semibold">
                    Integration Unavailable / Booking Not Confirmed ({connectedModalError.outcome})
                  </p>
                  <p className="leading-relaxed">{connectedModalError.message}</p>
                  <p className="font-mono text-red-800">
                    Idempotency Key: {connectedModalError.idempotencyKey}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pl-6">
                {connectedModalError.retryable && (
                  <button
                    type="button"
                    onClick={() =>
                      runConnectedSubmit(connectedModalError.idempotencyKey)
                    }
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-800 hover:bg-slate-50"
                  >
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    <span>Retry Safely (Same Key)</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const pat = resolveConnectedPatientDetails();
                    createHumanHandoverRequest({
                      branchId: formState.branchId || defaultBranchId,
                      sourceFlow: 'appointment',
                      patientName: pat.patientName || 'Patient',
                      patientPhone: pat.patientPhone || state.profile.phone,
                      externalPatientId: pat.externalPatientId,
                      requestedDetails: `OPD with ${selectedDoctor?.name ?? 'Doctor'} on ${formState.date} at ${formState.timeSlot}`,
                      failureReason: connectedModalError.message,
                      recommendedAction: 'Callback',
                      idempotencyKey: connectedModalError.idempotencyKey,
                    });
                    setHandoverSavedMsg(
                      'Callback / Staff Handover logged in Integrations → Staff Handover Queue. No duplicate standalone appointment was created.'
                    );
                  }}
                  className="rounded-md bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800"
                >
                  Log Callback / Staff Handover
                </button>
              </div>
            </div>
          )}

          {handoverSavedMsg && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-900">
              {handoverSavedMsg}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                !formState.doctorId ||
                (isConnectedMode
                  ? formState.patientId === '__manual__'
                    ? !formState.externalPatientName.trim() ||
                      !formState.externalPatientPhone.trim()
                    : !formState.patientId
                  : !formState.patientId)
              }
              className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isConnectedMode
                ? 'Verify & Confirm in External Software'
                : 'Confirm Booking'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
