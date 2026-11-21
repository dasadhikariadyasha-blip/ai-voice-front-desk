import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FlaskConical,
  Info,
  PlugZap,
  RefreshCw,
  Search,
} from 'lucide-react';
import { EmptyState } from '../../components/common/EmptyState';
import { Modal } from '../../components/common/Modal';
import { StatusText } from '../../components/common/StatusText';
import { useClinic } from '../../context/ClinicContext';
import { TODAY_ISO } from '../../data/seedData';
import {
  AllocationExplanation,
  CollectionMode,
  DiagnosticBooking,
  DiagnosticStatus,
} from '../../types/clinic';
import { formatInr } from '../../utils/formatters';
import {
  evaluateHomeCollectionAllocation,
  findEarlierRescheduleProposal,
  formatMinutesToTime,
  parseTimeToMinutes,
} from '../../utils/phlebotomistAllocator';

interface DiagnosticsPageProps {
  openCreateOnMount?: boolean;
  onHandledOpenCreate?: () => void;
  onOpenIntegrations?: () => void;
}

const COLLECTION_TIME_SLOTS = [
  '07:00',
  '07:30',
  '08:00',
  '08:30',
  '09:00',
  '09:30',
  '10:00',
  '10:30',
  '11:00',
  '11:30',
  '12:00',
  '12:30',
  '13:30',
  '14:30',
  '16:00',
  '17:00',
];

export function DiagnosticsPage({
  openCreateOnMount = false,
  onHandledOpenCreate,
  onOpenIntegrations,
}: DiagnosticsPageProps) {
  const {
    state,
    addDiagnosticBooking,
    updateDiagnosticStatus,
    assignPhlebotomist,
    rescheduleDiagnosticBooking,
    toggleDiagnosticPayment,
    executeConnectedDiagnosticBooking,
    createHumanHandoverRequest,
  } = useClinic();

  const isConnectedMode = state.clinic.operatingMode === 'connected';

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [modeFilter, setModeFilter] = useState<string>('All');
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

  // Allocation Explanation inspection modal
  const [inspectedBooking, setInspectedBooking] =
    useState<DiagnosticBooking | null>(null);

  // Dynamic Earlier Slot Reschedule modal
  const [rescheduleTarget, setRescheduleTarget] =
    useState<DiagnosticBooking | null>(null);
  const [requestedEarlierTime, setRequestedEarlierTime] = useState<string>('10:30');

  const diagnosticBranches = useMemo(() => {
    const eligible = state.branches.filter((b) => b.offersDiagnosticServices);
    return eligible.length > 0 ? eligible : state.branches;
  }, [state.branches]);

  const branchMap = useMemo(
    () => new Map(state.branches.map((b) => [b.id, b])),
    [state.branches]
  );

  const defaultBranchId =
    state.activeBranch && state.activeBranch.offersDiagnosticServices
      ? state.activeBranch.id
      : diagnosticBranches[0]?.id ?? state.branches[0]?.id ?? '';

  const [formState, setFormState] = useState<{
    branchId: string;
    patientId: string;
    externalPatientName: string;
    externalPatientPhone: string;
    testId: string;
    date: string;
    timeSlot: string;
    collectionMode: CollectionMode;
    locality: string;
    address: string;
    allocationMode: 'Auto' | 'Manual';
    manualPhlebotomistId: string;
    paymentStatus: DiagnosticBooking['paymentStatus'];
  }>({
    branchId: defaultBranchId,
    patientId: state.patients[0]?.id ?? (isConnectedMode ? '__manual__' : ''),
    externalPatientName: '',
    externalPatientPhone: '',
    testId: state.diagnosticCatalog.find((t) => t.isActive)?.id ?? '',
    date: TODAY_ISO,
    timeSlot: '11:00',
    collectionMode: state.appointmentSettings.homeCollectionEnabled
      ? 'Home Collection'
      : 'Walk-In Centre',
    locality:
      state.patients[0]?.locality ??
      state.simulatedLocalities[0]?.name ??
      state.activeBranch?.locality ??
      state.profile.city ??
      'Main Centre',
    address: '',
    allocationMode: 'Auto',
    manualPhlebotomistId: state.phlebotomists[0]?.id ?? '',
    paymentStatus: 'Pending',
  });

  const activeTests = useMemo(
    () =>
      state.diagnosticCatalog.filter(
        (t) =>
          t.isActive &&
          (t.branchIds.length === 0 || t.branchIds.includes(formState.branchId))
      ),
    [state.diagnosticCatalog, formState.branchId]
  );

  const selectedFormBranch = branchMap.get(formState.branchId);
  const canHomeCollectInForm =
    state.clinic.capabilities.homeSampleCollection &&
    state.appointmentSettings.homeCollectionEnabled &&
    (selectedFormBranch ? selectedFormBranch.homeCollectionAvailable : true);

  useEffect(() => {
    if (openCreateOnMount) {
      openCreateModal();
      onHandledOpenCreate?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openCreateOnMount]);

  const patientMap = useMemo(
    () => new Map(state.patients.map((p) => [p.id, p])),
    [state.patients]
  );
  const testMap = useMemo(
    () => new Map(state.diagnosticCatalog.map((t) => [t.id, t])),
    [state.diagnosticCatalog]
  );
  const phlebotomistMap = useMemo(
    () => new Map(state.phlebotomists.map((p) => [p.id, p])),
    [state.phlebotomists]
  );

  const selectedTest = testMap.get(formState.testId);
  const pickupFee =
    formState.collectionMode === 'Home Collection'
      ? state.appointmentSettings.homeCollectionFeeInr
      : 0;
  const computedTotalInr = (selectedTest?.priceInr ?? 0) + pickupFee;

  // Live location-aware allocation preview for the Create Booking modal
  const liveAllocationPreview: AllocationExplanation | null = useMemo(() => {
    if (formState.collectionMode !== 'Home Collection') return null;
    return evaluateHomeCollectionAllocation({
      date: formState.date,
      timeSlot: formState.timeSlot,
      targetLocality: formState.locality,
      bookings: state.diagnosticBookings,
      phlebotomists: state.phlebotomists,
      localities: state.simulatedLocalities,
      settings: state.allocationSettings,
      mode: 'Auto',
    });
  }, [
    formState.collectionMode,
    formState.date,
    formState.timeSlot,
    formState.locality,
    state.diagnosticBookings,
    state.phlebotomists,
    state.simulatedLocalities,
    state.allocationSettings,
  ]);

  // Dynamic Earlier Reschedule evaluation
  const rescheduleProposal = useMemo(() => {
    if (!rescheduleTarget) return null;
    return findEarlierRescheduleProposal(
      rescheduleTarget,
      requestedEarlierTime,
      state.diagnosticBookings,
      state.phlebotomists,
      state.simulatedLocalities,
      state.allocationSettings
    );
  }, [
    rescheduleTarget,
    requestedEarlierTime,
    state.diagnosticBookings,
    state.phlebotomists,
    state.simulatedLocalities,
    state.allocationSettings,
  ]);

  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.diagnosticBookings.filter((b) => {
      const patient = patientMap.get(b.patientId);
      const test = testMap.get(b.testId);
      const matchesStatus =
        statusFilter === 'All' || b.status === statusFilter;
      const matchesMode =
        modeFilter === 'All' || b.collectionMode === modeFilter;
      const matchesQuery =
        !q ||
        b.bookingCode.toLowerCase().includes(q) ||
        (patient?.fullName.toLowerCase().includes(q) ?? false) ||
        (test?.name.toLowerCase().includes(q) ?? false) ||
        b.address.toLowerCase().includes(q) ||
        b.locality.toLowerCase().includes(q);
      return matchesStatus && matchesMode && matchesQuery;
    });
  }, [
    state.diagnosticBookings,
    searchQuery,
    statusFilter,
    modeFilter,
    patientMap,
    testMap,
  ]);

  const openCreateModal = () => {
    const firstPatient = state.patients[0];
    const firstExtPatient = state.externalPatientMappings[0];
    const targetBranch = branchMap.get(defaultBranchId);
    const defaultLocality =
      firstPatient?.locality ??
      firstExtPatient?.locality ??
      targetBranch?.locality ??
      state.simulatedLocalities[0]?.name ??
      state.profile.city;
    const allowHome =
      state.clinic.capabilities.homeSampleCollection &&
      state.appointmentSettings.homeCollectionEnabled &&
      (targetBranch ? targetBranch.homeCollectionAvailable : true);
    const branchTest = state.diagnosticCatalog.find(
      (t) =>
        t.isActive &&
        (t.branchIds.length === 0 || t.branchIds.includes(defaultBranchId))
    );

    const defaultPatientSelection = isConnectedMode
      ? firstExtPatient
        ? `ext:${firstExtPatient.id}`
        : firstPatient
          ? firstPatient.id
          : '__manual__'
      : firstPatient?.id ?? '';

    setConnectedModalError(null);
    setHandoverSavedMsg(null);
    setModalIdempotencyKey(`diag-${state.clinic.id}-${Date.now()}`);
    setFormState({
      branchId: defaultBranchId,
      patientId: defaultPatientSelection,
      externalPatientName: '',
      externalPatientPhone: '',
      testId: branchTest?.id ?? '',
      date: TODAY_ISO,
      timeSlot: '11:00',
      collectionMode: allowHome ? 'Home Collection' : 'Walk-In Centre',
      locality: defaultLocality,
      address: firstPatient
        ? `${firstPatient.locality}, ${firstPatient.city}`
        : '',
      allocationMode: 'Auto',
      manualPhlebotomistId:
        state.phlebotomists.find((p) => p.status !== 'Off Duty')?.id ?? '',
      paymentStatus: 'Pending',
    });
    setIsModalOpen(true);
  };

  const openRescheduleModal = (booking: DiagnosticBooking) => {
    const currentMin = parseTimeToMinutes(booking.timeSlot);
    const nowMin = parseTimeToMinutes(
      state.allocationSettings.simulatedCurrentTime
    );
    const suggestedEarlier = formatMinutesToTime(
      Math.max(nowMin + 15, currentMin - 30)
    );
    setRequestedEarlierTime(suggestedEarlier);
    setRescheduleTarget(booking);
  };

  const handleManualAssign = (booking: DiagnosticBooking, phlebId: string) => {
    if (!phlebId) {
      assignPhlebotomist(booking.id, null);
      return;
    }
    const evaluation = evaluateHomeCollectionAllocation({
      date: booking.date,
      timeSlot: booking.timeSlot,
      targetLocality: booking.locality || booking.address,
      bookings: state.diagnosticBookings,
      phlebotomists: state.phlebotomists,
      localities: state.simulatedLocalities,
      settings: state.allocationSettings,
      excludeBookingId: booking.id,
      mode: 'Manual',
    });
    const chosenCand = evaluation.candidates.find(
      (c) => c.phlebotomistId === phlebId
    );
    const manualExplanation: AllocationExplanation = {
      ...evaluation,
      mode: 'Manual',
      selectedPhlebotomistId: phlebId,
      selectedPhlebotomistName:
        chosenCand?.phlebotomistName ??
        phlebotomistMap.get(phlebId)?.name ??
        'Staff',
      estimatedTravelMinutes: chosenCand?.estimatedTravelMinutes ?? 0,
      summary: chosenCand
        ? `Manually assigned to ${chosenCand.phlebotomistName}. ${chosenCand.reason}`
        : 'Manually assigned by front desk.',
    };
    assignPhlebotomist(booking.id, phlebId, manualExplanation);
  };

  const resolveConnectedPatientDetails = () => {
    if (formState.patientId.startsWith('ext:')) {
      const mapped = state.externalPatientMappings.find(
        (m) => m.id === formState.patientId.slice(4)
      );
      if (mapped) {
        return {
          patientId: mapped.localPatientRefId,
          externalPatientId: mapped.externalPatientId,
          patientName: mapped.fullName,
          patientPhone: mapped.phone,
          city: state.profile.city,
        };
      }
    }
    if (formState.patientId === '__manual__') {
      return {
        patientId: undefined,
        externalPatientId: undefined,
        patientName: formState.externalPatientName.trim(),
        patientPhone: formState.externalPatientPhone.trim(),
        city: state.profile.city,
      };
    }
    const local = patientMap.get(formState.patientId);
    return {
      patientId: local?.id,
      externalPatientId: local?.externalMrn,
      patientName: local?.fullName ?? '',
      patientPhone: local?.phone ?? '',
      city: local?.city ?? state.profile.city,
    };
  };

  const computeBookingDispatchParams = (patientCity: string) => {
    const isHome = formState.collectionMode === 'Home Collection';
    const resolvedBranch = branchMap.get(formState.branchId);
    const resolvedBranchLabel = resolvedBranch?.name ?? state.profile.branchLabel;
    const resolvedLocality = isHome
      ? formState.locality
      : resolvedBranch?.locality ?? resolvedBranchLabel;
    const resolvedAddress = isHome
      ? formState.address.trim() || `${resolvedLocality}, ${patientCity}`
      : resolvedBranchLabel;

    let assignedPhlebId: string | null = null;
    let explanation: AllocationExplanation | undefined = undefined;

    if (isHome) {
      if (formState.allocationMode === 'Auto' && liveAllocationPreview) {
        assignedPhlebId = liveAllocationPreview.selectedPhlebotomistId;
        explanation = liveAllocationPreview;
      } else if (formState.manualPhlebotomistId) {
        assignedPhlebId = formState.manualPhlebotomistId;
        const chosenCand = liveAllocationPreview?.candidates.find(
          (c) => c.phlebotomistId === assignedPhlebId
        );
        if (liveAllocationPreview) {
          explanation = {
            ...liveAllocationPreview,
            mode: 'Manual',
            selectedPhlebotomistId: assignedPhlebId,
            selectedPhlebotomistName:
              chosenCand?.phlebotomistName ??
              phlebotomistMap.get(assignedPhlebId)?.name ??
              'Staff',
            estimatedTravelMinutes: chosenCand?.estimatedTravelMinutes ?? 0,
            summary: chosenCand
              ? `Manually selected ${chosenCand.phlebotomistName}. ${chosenCand.reason}`
              : 'Manually assigned at booking.',
          };
        }
      }
    }

    return {
      resolvedLocality,
      resolvedAddress,
      assignedPhlebId,
      explanation,
    };
  };

  const runConnectedDiagnosticSubmit = (idempotencyKeyToUse: string) => {
    const pat = resolveConnectedPatientDetails();
    if (!pat.patientName || !formState.testId) return;

    const dispatch = computeBookingDispatchParams(pat.city);
    setConnectedModalError(null);
    setHandoverSavedMsg(null);
    const res = executeConnectedDiagnosticBooking({
      branchId: formState.branchId || defaultBranchId,
      patientId: pat.patientId,
      externalPatientId: pat.externalPatientId,
      patientName: pat.patientName,
      patientPhone: pat.patientPhone || state.profile.phone,
      testId: formState.testId,
      date: formState.date,
      timeSlot: formState.timeSlot,
      collectionMode: formState.collectionMode,
      locality: dispatch.resolvedLocality,
      address: dispatch.resolvedAddress,
      paymentStatus: formState.paymentStatus,
      phlebotomistId: dispatch.assignedPhlebId,
      allocationExplanation: dispatch.explanation,
      idempotencyKey: idempotencyKeyToUse,
    });

    if (res.ok) {
      setConnectedBanner({
        ok: true,
        message:
          res.outcome === 'Duplicate_Prevented'
            ? `Idempotent replay prevented duplicate diagnostic order — existing external order ${res.externalReferenceId} confirmed.`
            : `Diagnostic booking confirmed in ${state.integrationConfig?.softwareName || 'external software'} (Order Ref ${res.externalReferenceId}).`,
      });
      setIsModalOpen(false);
    } else {
      setConnectedModalError({
        message:
          res.errorMessage ||
          'External diagnostic system could not confirm this booking.',
        outcome: res.outcome,
        retryable: res.retryable,
        idempotencyKey: res.idempotencyKey,
      });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isConnectedMode) {
      runConnectedDiagnosticSubmit(
        modalIdempotencyKey || `diag-${state.clinic.id}-${Date.now()}`
      );
      return;
    }

    if (!formState.patientId || !formState.testId) return;

    const patient = patientMap.get(formState.patientId);
    const dispatch = computeBookingDispatchParams(
      patient?.city ?? state.profile.city
    );

    addDiagnosticBooking({
      branchId: formState.branchId || defaultBranchId,
      patientId: formState.patientId,
      testId: formState.testId,
      date: formState.date,
      timeSlot: formState.timeSlot,
      collectionMode: formState.collectionMode,
      address: dispatch.resolvedAddress,
      locality: dispatch.resolvedLocality,
      phlebotomistId: dispatch.assignedPhlebId,
      status: 'Booked',
      amountInr: computedTotalInr,
      paymentStatus: formState.paymentStatus,
      allocationExplanation: dispatch.explanation,
    });
    setIsModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Diagnostic Bookings
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            <span>
              {state.appointmentSettings.homeCollectionEnabled
                ? `Location-aware dispatch active (${formatInr(state.appointmentSettings.homeCollectionFeeInr)} home pickup fee)`
                : 'Walk-in centre testing only'}
            </span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span className="tabular-nums">
              {state.diagnosticBookings.length} bookings
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          New Diagnostic Booking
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
                  Connected Mode Diagnostic Sync ({state.integrationConfig?.softwareName || 'External Software'})
                </span>
                <StatusText
                  status={state.integrationConfig?.syncStatus ?? 'Not Configured'}
                />
              </div>
              <p className="mt-0.5 text-slate-600">
                Diagnostic and home collection bookings verify external capability & authorisation and confirm only upon external system acknowledgment.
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

      {/* Filter Toolbar */}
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
              placeholder="Search booking code, patient, test, or locality"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Filter by collection mode"
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700 focus:border-teal-700 focus:outline-none"
            >
              <option value="All">All Modes</option>
              <option value="Home Collection">Home Collection</option>
              <option value="Walk-In Centre">Walk-In Centre</option>
            </select>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 overflow-x-auto">
              {[
                'All',
                'Booked',
                'Sample Collected',
                'Processing',
                'Report Ready',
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

      {/* Table */}
      {filteredBookings.length === 0 ? (
        <EmptyState
          icon={FlaskConical}
          title="No diagnostic bookings found"
          description="Clear active filters or create a new pathology or radiology test booking."
          actionLabel="New Diagnostic Booking"
          onAction={openCreateModal}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-5 py-3 font-medium">Code & Slot</th>
                  <th className="px-4 py-3 font-medium">Patient & Test</th>
                  <th className="px-4 py-3 font-medium">Collection & Locality</th>
                  <th className="px-4 py-3 font-medium">Phlebotomist Allocation</th>
                  <th className="px-4 py-3 font-medium text-right">Amount</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium text-right">Workflow</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBookings.map((booking) => {
                  const patient = patientMap.get(booking.patientId);
                  const test = testMap.get(booking.testId);

                  return (
                    <tr key={booking.id} className="hover:bg-slate-50/75 align-top">
                      <td className="px-5 py-3.5 font-mono tabular-nums whitespace-nowrap">
                        <p className="font-medium text-slate-900">
                          {booking.bookingCode}
                        </p>
                        <p className="text-slate-500">
                          {booking.date} · {booking.timeSlot}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-900">
                          {patient?.fullName ?? 'Unknown'}
                        </p>
                        <p className="text-slate-600">
                          {test?.name ?? 'Diagnostic Test'}
                          {test?.fastingRequired && (
                            <span className="text-amber-700"> · Fasting</span>
                          )}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-800">
                          {booking.collectionMode} ·{' '}
                          <span className="font-normal text-slate-600">
                            {branchMap.get(booking.branchId)?.name ?? 'Branch'}
                          </span>
                        </p>
                        <p className="text-slate-500 truncate max-w-[200px]">
                          {booking.address}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        {booking.collectionMode === 'Home Collection' ? (
                          <div className="space-y-1.5">
                            <select
                              aria-label={`Assign phlebotomist for ${booking.bookingCode}`}
                              value={booking.phlebotomistId ?? ''}
                              onChange={(e) =>
                                handleManualAssign(booking, e.target.value)
                              }
                              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 focus:border-teal-700 focus:outline-none"
                            >
                              <option value="">Unassigned</option>
                              {state.phlebotomists.map((phl) => (
                                <option key={phl.id} value={phl.id}>
                                  {phl.name} ({phl.status})
                                </option>
                              ))}
                            </select>

                            {(() => {
                              const assignedPhleb = booking.phlebotomistId
                                ? phlebotomistMap.get(booking.phlebotomistId)
                                : undefined;
                              if (
                                !assignedPhleb ||
                                assignedPhleb.activeBookingId !== booking.id
                              ) {
                                return null;
                              }
                              return (
                                <p className="text-slate-600">
                                  {assignedPhleb.currentActivity}
                                  {assignedPhleb.status === 'Travelling' &&
                                    booking.estimatedArrivalAt && (
                                      <span className="ml-1.5 font-mono tabular-nums font-medium text-teal-700">
                                        · ETA {booking.estimatedArrivalAt}
                                      </span>
                                    )}
                                </p>
                              );
                            })()}

                            <div className="flex flex-wrap items-center gap-3">
                              {booking.allocationExplanation && (
                                <button
                                  type="button"
                                  onClick={() => setInspectedBooking(booking)}
                                  className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900"
                                >
                                  <Info className="h-3 w-3" aria-hidden="true" />
                                  <span>Why selected</span>
                                </button>
                              )}
                              {booking.status === 'Booked' && (
                                <button
                                  type="button"
                                  onClick={() => openRescheduleModal(booking)}
                                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-teal-700"
                                >
                                  <Clock className="h-3 w-3" aria-hidden="true" />
                                  <span>Request Earlier Slot</span>
                                </button>
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">Centre Desk</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <p className="font-mono tabular-nums font-medium text-slate-900">
                          {formatInr(booking.amountInr)}
                        </p>
                        <button
                          type="button"
                          onClick={() => toggleDiagnosticPayment(booking.id)}
                          className={`text-xs font-medium underline-offset-2 hover:underline ${
                            booking.paymentStatus === 'Paid'
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {booking.paymentStatus}
                        </button>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusText status={booking.status} />
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <select
                          aria-label={`Change status for ${booking.bookingCode}`}
                          value={booking.status}
                          onChange={(e) =>
                            updateDiagnosticStatus(
                              booking.id,
                              e.target.value as DiagnosticStatus
                            )
                          }
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 focus:border-teal-700 focus:outline-none"
                        >
                          <option value="Booked">Booked</option>
                          <option value="Sample Collected">Sample Collected</option>
                          <option value="Processing">Processing</option>
                          <option value="Report Ready">Report Ready</option>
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

      {/* New Diagnostic Booking Modal with Live Location-Aware Allocation */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="New Diagnostic Booking"
        subtitle="Location-aware dispatch evaluates all active staff, travel times, and confirmed schedules."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {!isConnectedMode &&
            (state.patients.length === 0 || activeTests.length === 0) && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900 leading-relaxed">
                {state.patients.length === 0 && activeTests.length === 0
                  ? 'Please register a patient in Patients and add at least one active test in Clinic Settings → Diagnostic Catalog before creating a booking.'
                  : state.patients.length === 0
                  ? 'Please register a patient in the Patients section before creating a diagnostic booking.'
                  : 'No active diagnostic tests are configured for this branch. Add tests in Clinic Settings → Diagnostic Catalog.'}
              </div>
            )}
          {isConnectedMode && activeTests.length === 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900 leading-relaxed">
              No active diagnostic tests are configured for this branch. Add tests in Clinic Settings → Diagnostic Catalog.
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700">
                Diagnostic Branch *
              </label>
              <select
                value={formState.branchId}
                onChange={(e) => {
                  const nextBranchId = e.target.value;
                  const nextBranch = branchMap.get(nextBranchId);
                  const allowHome =
                    state.clinic.capabilities.homeSampleCollection &&
                    state.appointmentSettings.homeCollectionEnabled &&
                    (nextBranch ? nextBranch.homeCollectionAvailable : true);
                  const nextTest = state.diagnosticCatalog.find(
                    (t) =>
                      t.isActive &&
                      (t.branchIds.length === 0 ||
                        t.branchIds.includes(nextBranchId))
                  );
                  setFormState({
                    ...formState,
                    branchId: nextBranchId,
                    testId: nextTest?.id ?? formState.testId,
                    collectionMode: allowHome
                      ? formState.collectionMode
                      : 'Walk-In Centre',
                  });
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {diagnosticBranches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                    {branch.homeCollectionAvailable
                      ? ' (Walk-In & Home Pickup)'
                      : ' (Walk-In Lab Only)'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Patient *
              </label>
              <select
                required
                value={formState.patientId}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val.startsWith('ext:')) {
                    const mapped = state.externalPatientMappings.find(
                      (m) => m.id === val.slice(4)
                    );
                    setFormState({
                      ...formState,
                      patientId: val,
                      locality: mapped?.locality ?? formState.locality,
                      address: mapped?.locality
                        ? `${mapped.locality}, ${state.profile.city}`
                        : formState.address,
                    });
                    return;
                  }
                  const patient = patientMap.get(val);
                  setFormState({
                    ...formState,
                    patientId: val,
                    locality: patient?.locality ?? formState.locality,
                    address: patient
                      ? `${patient.locality}, ${patient.city}`
                      : formState.address,
                  });
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {isConnectedMode &&
                  state.externalPatientMappings.map((m) => (
                    <option key={m.id} value={`ext:${m.id}`}>
                      [External {m.externalPatientId}] {m.fullName}
                    </option>
                  ))}
                {state.patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} ({p.uhid})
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
              <div className="sm:col-span-2 grid grid-cols-1 gap-4 sm:grid-cols-2">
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
              </div>
            )}

            <div>
              <label className="block font-medium text-slate-700">
                Diagnostic Test / Panel *
              </label>
              <select
                required
                value={formState.testId}
                onChange={(e) =>
                  setFormState({ ...formState, testId: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {activeTests.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} — {formatInr(t.priceInr)}
                    {t.fastingRequired ? ' · Fasting' : ''}
                  </option>
                ))}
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
                Collection Slot *
              </label>
              <select
                value={formState.timeSlot}
                onChange={(e) =>
                  setFormState({ ...formState, timeSlot: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {COLLECTION_TIME_SLOTS.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Collection Mode
              </label>
              <select
                value={formState.collectionMode}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    collectionMode: e.target.value as CollectionMode,
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {canHomeCollectInForm && (
                  <option value="Home Collection">Home Collection</option>
                )}
                <option value="Walk-In Centre">Walk-In Centre</option>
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
                    paymentStatus: e.target.value as DiagnosticBooking['paymentStatus'],
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                <option value="Pending">Pending</option>
                <option value="Paid">Paid</option>
              </select>
            </div>

            {formState.collectionMode === 'Home Collection' && (
              <>
                <div>
                  <label className="block font-medium text-slate-700">
                    Patient Locality (Simulated) *
                  </label>
                  <select
                    value={formState.locality}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        locality: e.target.value,
                        address: `${e.target.value}, ${state.profile.city}`,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                  >
                    {!state.simulatedLocalities.some(
                      (l) => l.name === formState.locality
                    ) &&
                      formState.locality && (
                        <option value={formState.locality}>
                          {formState.locality}
                        </option>
                      )}
                    {state.simulatedLocalities.length === 0 &&
                      !formState.locality && (
                        <option value={state.profile.city || 'Main Centre'}>
                          {state.profile.city || 'Main Centre'}
                        </option>
                      )}
                    {state.simulatedLocalities.map((loc) => (
                      <option key={loc.id} value={loc.name}>
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-700">
                    Street Address
                  </label>
                  <input
                    type="text"
                    value={formState.address}
                    onChange={(e) =>
                      setFormState({ ...formState, address: e.target.value })
                    }
                    placeholder="House / Street / Locality"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      Phlebotomist Allocation
                    </span>
                    <div className="flex items-center gap-1 rounded-md bg-slate-200/70 p-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setFormState({ ...formState, allocationMode: 'Auto' })
                        }
                        className={`rounded px-2.5 py-1 text-xs font-medium ${
                          formState.allocationMode === 'Auto'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600'
                        }`}
                      >
                        Auto-Assign Best Fit
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setFormState({
                            ...formState,
                            allocationMode: 'Manual',
                          })
                        }
                        className={`rounded px-2.5 py-1 text-xs font-medium ${
                          formState.allocationMode === 'Manual'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600'
                        }`}
                      >
                        Manual Override
                      </button>
                    </div>
                  </div>

                  {formState.allocationMode === 'Auto' && liveAllocationPreview && (
                    <div className="space-y-2">
                      <p className="text-slate-800">
                        Recommended:{' '}
                        <span className="font-semibold text-teal-700">
                          {liveAllocationPreview.selectedPhlebotomistName}
                        </span>
                      </p>
                      <p className="text-slate-600 leading-relaxed">
                        {liveAllocationPreview.summary}
                      </p>
                    </div>
                  )}

                  {formState.allocationMode === 'Manual' && (
                    <div>
                      <select
                        value={formState.manualPhlebotomistId}
                        onChange={(e) =>
                          setFormState({
                            ...formState,
                            manualPhlebotomistId: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                      >
                        <option value="">Leave Unassigned</option>
                        {liveAllocationPreview?.candidates.map((cand) => (
                          <option
                            key={cand.phlebotomistId}
                            value={cand.phlebotomistId}
                          >
                            {cand.phlebotomistName} — {cand.estimatedTravelMinutes}m travel (
                            {cand.feasible ? 'Feasible' : 'Conflict'})
                          </option>
                        ))}
                      </select>
                      {formState.manualPhlebotomistId &&
                        liveAllocationPreview && (
                          <p className="mt-1.5 text-slate-600">
                            {
                              liveAllocationPreview.candidates.find(
                                (c) =>
                                  c.phlebotomistId ===
                                  formState.manualPhlebotomistId
                              )?.reason
                            }
                          </p>
                        )}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
            <span className="text-slate-600">
              Total Payable
              {pickupFee > 0 && (
                <span className="text-slate-400">
                  {' '}
                  (incl. {formatInr(pickupFee)} home collection)
                </span>
              )}
            </span>
            <span className="font-mono tabular-nums font-semibold text-slate-900">
              {formatInr(computedTotalInr)}
            </span>
          </div>

          {connectedModalError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 p-4 space-y-2.5 text-red-900"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-red-700" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-semibold">
                    Integration Unavailable / Diagnostic Booking Not Confirmed ({connectedModalError.outcome})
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
                      runConnectedDiagnosticSubmit(
                        connectedModalError.idempotencyKey
                      )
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
                      sourceFlow: 'diagnostic',
                      patientName: pat.patientName || 'Patient',
                      patientPhone: pat.patientPhone || state.profile.phone,
                      externalPatientId: pat.externalPatientId,
                      requestedDetails: `${formState.collectionMode} — ${selectedTest?.name ?? 'Diagnostic Test'} on ${formState.date} at ${formState.timeSlot}`,
                      failureReason: connectedModalError.message,
                      recommendedAction: 'Staff Handover',
                      idempotencyKey: connectedModalError.idempotencyKey,
                    });
                    setHandoverSavedMsg(
                      'Callback / Staff Handover logged in Integrations → Staff Handover Queue. No duplicate standalone diagnostic booking was created.'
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
                !formState.testId ||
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
                : 'Create Booking'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Allocation Explanation Modal */}
      <Modal
        isOpen={Boolean(inspectedBooking)}
        onClose={() => setInspectedBooking(null)}
        title={`Allocation Explanation — ${inspectedBooking?.bookingCode ?? ''}`}
        subtitle={
          inspectedBooking?.allocationExplanation
            ? `${inspectedBooking.allocationExplanation.targetLocality} at ${inspectedBooking.allocationExplanation.targetTimeSlot}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {inspectedBooking?.allocationExplanation && (
          <div className="space-y-4 text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="font-medium text-slate-900">
                Assigned: {inspectedBooking.allocationExplanation.selectedPhlebotomistName} (
                {inspectedBooking.allocationExplanation.mode})
              </p>
              <p className="mt-1 text-slate-600 leading-relaxed">
                {inspectedBooking.allocationExplanation.summary}
              </p>
            </div>

            {inspectedBooking.allocationExplanation.candidates.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <th className="px-3 py-2 font-medium">Staff</th>
                      <th className="px-3 py-2 font-medium">Origin</th>
                      <th className="px-3 py-2 font-medium">Travel</th>
                      <th className="px-3 py-2 font-medium">Load</th>
                      <th className="px-3 py-2 font-medium">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {inspectedBooking.allocationExplanation.candidates.map(
                      (cand) => (
                        <tr key={cand.phlebotomistId}>
                          <td className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap">
                            {cand.phlebotomistName}
                          </td>
                          <td className="px-3 py-2 text-slate-600">
                            {cand.originLocation}
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums text-slate-700">
                            {cand.estimatedTravelMinutes}m
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums text-slate-700">
                            {cand.assignedCount}
                          </td>
                          <td
                            className={`px-3 py-2 ${
                              cand.feasible ? 'text-slate-700' : 'text-red-700'
                            }`}
                          >
                            {cand.reason}
                          </td>
                        </tr>
                      )
                    )}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setInspectedBooking(null)}
                className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Dynamic Earlier Collection Rescheduling Modal */}
      <Modal
        isOpen={Boolean(rescheduleTarget)}
        onClose={() => setRescheduleTarget(null)}
        title={`Dynamic Rescheduling — ${rescheduleTarget?.bookingCode ?? ''}`}
        subtitle={
          rescheduleTarget
            ? `Current slot: ${rescheduleTarget.timeSlot} · ${rescheduleTarget.locality}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {rescheduleTarget && rescheduleProposal && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block font-medium text-slate-700">
                  Patient Requested Earlier Time
                </label>
                <select
                  value={requestedEarlierTime}
                  onChange={(e) => setRequestedEarlierTime(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                >
                  {COLLECTION_TIME_SLOTS.filter(
                    (s) =>
                      parseTimeToMinutes(s) <
                      parseTimeToMinutes(rescheduleTarget.timeSlot)
                  ).map((slot) => (
                    <option key={slot} value={slot}>
                      {slot}
                    </option>
                  ))}
                </select>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <p className="text-slate-500">Current Assignment</p>
                <p className="mt-0.5 font-medium text-slate-900">
                  {rescheduleTarget.phlebotomistId
                    ? phlebotomistMap.get(rescheduleTarget.phlebotomistId)?.name
                    : 'Unassigned'}{' '}
                  · {rescheduleTarget.timeSlot}
                </p>
              </div>
            </div>

            <div
              className={`rounded-lg border p-4 ${
                rescheduleProposal.feasible
                  ? 'border-emerald-200 bg-emerald-50/50'
                  : 'border-amber-200 bg-amber-50/50'
              }`}
            >
              <p className="font-semibold text-slate-900">
                {rescheduleProposal.feasible
                  ? `Feasible Earlier Slot Found: ${rescheduleProposal.proposedTimeSlot} (${rescheduleProposal.allocation?.selectedPhlebotomistName})`
                  : 'Cannot Move Earlier Without Disrupting Confirmed Bookings'}
              </p>
              <p className="mt-1 text-slate-700 leading-relaxed">
                {rescheduleProposal.summary}
              </p>
            </div>

            {rescheduleProposal.allocation &&
              rescheduleProposal.allocation.candidates.length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                        <th className="px-3 py-2 font-medium">Staff Evaluated</th>
                        <th className="px-3 py-2 font-medium">Travel</th>
                        <th className="px-3 py-2 font-medium">Load</th>
                        <th className="px-3 py-2 font-medium">Feasibility</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rescheduleProposal.allocation.candidates.map((cand) => (
                        <tr key={cand.phlebotomistId}>
                          <td className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap">
                            {cand.phlebotomistName}
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums text-slate-700">
                            {cand.estimatedTravelMinutes}m
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums text-slate-700">
                            {cand.assignedCount}
                          </td>
                          <td
                            className={`px-3 py-2 ${
                              cand.feasible ? 'text-slate-700' : 'text-red-700'
                            }`}
                          >
                            {cand.reason}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

            <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
              >
                Keep Current Slot ({rescheduleTarget.timeSlot})
              </button>
              {rescheduleProposal.feasible &&
                rescheduleProposal.proposedTimeSlot &&
                rescheduleProposal.allocation && (
                  <button
                    type="button"
                    onClick={() => {
                      rescheduleDiagnosticBooking(
                        rescheduleTarget.id,
                        rescheduleProposal.proposedTimeSlot!,
                        rescheduleProposal.allocation!.selectedPhlebotomistId,
                        rescheduleProposal.allocation!
                      );
                      setRescheduleTarget(null);
                    }}
                    className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800"
                  >
                    Confirm Earlier Slot ({rescheduleProposal.proposedTimeSlot})
                  </button>
                )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
