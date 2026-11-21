import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Info,
  MapPin,
  Search,
  UserCheck,
} from 'lucide-react';
import { EmptyState } from '../../components/common/EmptyState';
import { Modal } from '../../components/common/Modal';
import { StatusText } from '../../components/common/StatusText';
import {
  findActiveBookingForPhlebotomist,
  useClinic,
} from '../../context/ClinicContext';
import { TODAY_ISO } from '../../data/seedData';
import {
  AllocationExplanation,
  Phlebotomist,
  PhlebotomistStatus,
} from '../../types/clinic';
import {
  evaluateHomeCollectionAllocation,
  formatRemainingMinutes,
  getPhlebotomistScheduleSnapshot,
} from '../../utils/phlebotomistAllocator';
import { PhlebotomistFieldWorkflowPanel } from './PhlebotomistFieldWorkflowPanel';

const DASHBOARD_STATUS_OPTIONS: PhlebotomistStatus[] = [
  'Available',
  'Assigned',
  'Travelling',
  'Collecting Sample',
  'Off Duty',
];

export function PhlebotomistsPage() {
  const {
    state,
    addPhlebotomist,
    updatePhlebotomist,
    transitionPhlebotomistStatus,
    updatePhlebotomistLocation,
  } = useClinic();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [selectedFieldPhlebId, setSelectedFieldPhlebId] = useState<string>(
    state.phlebotomists[0]?.id ?? ''
  );
  const [statusError, setStatusError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPhleb, setEditingPhleb] = useState<Phlebotomist | null>(null);
  const [inspectedExplanation, setInspectedExplanation] =
    useState<AllocationExplanation | null>(null);

  const defaultBranchId =
    state.activeBranch?.id ??
    state.branches.find((b) => b.isPrimary)?.id ??
    state.branches[0]?.id ??
    '';

  const branchMap = useMemo(
    () => new Map(state.branches.map((b) => [b.id, b])),
    [state.branches]
  );

  // Interactive Allocation Simulator state
  const [simLocality, setSimLocality] = useState<string>(
    state.simulatedLocalities[1]?.name ??
      state.simulatedLocalities[0]?.name ??
      state.profile.city
  );
  const [simTimeSlot, setSimTimeSlot] = useState<string>('11:00');
  const [showSimulatorCandidates, setShowSimulatorCandidates] = useState(true);

  useEffect(() => {
    if (
      state.phlebotomists.length > 0 &&
      !state.phlebotomists.some((p) => p.id === selectedFieldPhlebId)
    ) {
      setSelectedFieldPhlebId(state.phlebotomists[0].id);
    }
  }, [state.phlebotomists, selectedFieldPhlebId]);

  useEffect(() => {
    if (
      state.simulatedLocalities.length > 0 &&
      !state.simulatedLocalities.some((l) => l.name === simLocality)
    ) {
      setSimLocality(
        state.simulatedLocalities[1]?.name ?? state.simulatedLocalities[0].name
      );
    }
  }, [state.simulatedLocalities, simLocality]);

  const [formState, setFormState] = useState<{
    branchId: string;
    name: string;
    phone: string;
    zonesInput: string;
    currentLocation: string;
    expectedAvailableAt: string;
    shiftStart: string;
    shiftEnd: string;
    vehicleType: Phlebotomist['vehicleType'];
    status: PhlebotomistStatus;
  }>({
    branchId: defaultBranchId,
    name: '',
    phone: '+91 98000 ',
    zonesInput: state.simulatedLocalities.slice(0, 2).map((l) => l.name).join(', '),
    currentLocation: state.simulatedLocalities[0]?.name ?? state.profile.city,
    expectedAvailableAt: state.allocationSettings.simulatedCurrentTime,
    shiftStart: '07:00',
    shiftEnd: '15:00',
    vehicleType: 'Two-Wheeler',
    status: 'Available',
  });

  const patientMap = useMemo(
    () => new Map(state.patients.map((p) => [p.id, p])),
    [state.patients]
  );

  const schedulesByPhleb = useMemo(() => {
    const map = new Map<
      string,
      ReturnType<typeof getPhlebotomistScheduleSnapshot>
    >();
    state.phlebotomists.forEach((phleb) => {
      map.set(
        phleb.id,
        getPhlebotomistScheduleSnapshot(
          phleb,
          state.diagnosticBookings,
          TODAY_ISO,
          state.allocationSettings
        )
      );
    });
    return map;
  }, [
    state.phlebotomists,
    state.diagnosticBookings,
    state.allocationSettings,
  ]);

  const filteredPhlebotomists = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.phlebotomists.filter((p) => {
      const matchesStatus =
        statusFilter === 'All' || p.status === statusFilter;
      const matchesQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.employeeCode.toLowerCase().includes(q) ||
        p.currentLocation.toLowerCase().includes(q) ||
        p.assignedZones.some((z) => z.toLowerCase().includes(q));
      return matchesStatus && matchesQuery;
    });
  }, [state.phlebotomists, searchQuery, statusFilter]);

  const simulatedEvaluation = useMemo(
    () =>
      evaluateHomeCollectionAllocation({
        date: TODAY_ISO,
        timeSlot: simTimeSlot,
        targetLocality: simLocality,
        bookings: state.diagnosticBookings,
        phlebotomists: state.phlebotomists,
        localities: state.simulatedLocalities,
        settings: state.allocationSettings,
        mode: 'Auto',
      }),
    [
      simTimeSlot,
      simLocality,
      state.diagnosticBookings,
      state.phlebotomists,
      state.simulatedLocalities,
      state.allocationSettings,
    ]
  );

  const recentExplainedBookings = useMemo(
    () =>
      state.diagnosticBookings.filter(
        (b) =>
          b.collectionMode === 'Home Collection' &&
          Boolean(b.allocationExplanation)
      ),
    [state.diagnosticBookings]
  );

  const openCreateModal = () => {
    setEditingPhleb(null);
    setModalError(null);
    setFormState({
      branchId: defaultBranchId,
      name: '',
      phone: '+91 98000 31099',
      zonesInput:
        state.simulatedLocalities
          .slice(0, 2)
          .map((l) => l.name)
          .join(', ') || state.profile.city,
      currentLocation:
        state.simulatedLocalities[0]?.name ?? state.profile.city,
      expectedAvailableAt: state.allocationSettings.simulatedCurrentTime,
      shiftStart: '07:00',
      shiftEnd: '15:00',
      vehicleType: 'Two-Wheeler',
      status: 'Available',
    });
    setIsModalOpen(true);
  };

  const openEditModal = (phleb: Phlebotomist) => {
    setEditingPhleb(phleb);
    setModalError(null);
    setFormState({
      branchId: phleb.branchId || defaultBranchId,
      name: phleb.name,
      phone: phleb.phone,
      zonesInput: phleb.assignedZones.join(', '),
      currentLocation: phleb.currentLocation,
      expectedAvailableAt: phleb.expectedAvailableAt,
      shiftStart: phleb.shiftStart,
      shiftEnd: phleb.shiftEnd,
      vehicleType: phleb.vehicleType,
      status: phleb.status,
    });
    setIsModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.name.trim()) return;
    setModalError(null);

    const zones = formState.zonesInput
      .split(',')
      .map((z) => z.trim())
      .filter(Boolean);

    const loc =
      formState.currentLocation.trim() ||
      state.simulatedLocalities[0]?.name ||
      state.profile.city;
    const payload = {
      branchId: formState.branchId || defaultBranchId,
      name: formState.name.trim(),
      phone: formState.phone.trim(),
      assignedZones: zones.length > 0 ? zones : [loc],
      currentLocation: loc,
      lastConfirmedLocation: editingPhleb?.lastConfirmedLocation || loc,
      locationUpdatesActive: formState.status === 'Travelling',
      activeBookingId: editingPhleb?.activeBookingId ?? null,
      expectedAvailableAt:
        formState.expectedAvailableAt ||
        state.allocationSettings.simulatedCurrentTime,
      shiftStart: formState.shiftStart,
      shiftEnd: formState.shiftEnd,
      vehicleType: formState.vehicleType,
      status: formState.status,
    };

    const res = editingPhleb
      ? updatePhlebotomist({ ...editingPhleb, ...payload })
      : addPhlebotomist(payload);

    if (!res.ok) {
      setModalError(res.error ?? 'Unable to update phlebotomist status.');
      return;
    }
    setIsModalOpen(false);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Phlebotomists & Field Dispatch
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            <span>
              Simulated dispatch clock:{' '}
              <span className="font-mono tabular-nums font-medium text-slate-700">
                {state.allocationSettings.simulatedCurrentTime}
              </span>
            </span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>
              {state.allocationSettings.allowCrossZoneAllocation
                ? 'Preferred areas are indicative only (cross-area dispatch active)'
                : 'Strict preferred-area matching enabled'}
            </span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>Simulated locations (no live GPS)</span>
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          Add Phlebotomist
        </button>
      </div>

      {/* 5-Step Field Status Workflow Panel */}
      <PhlebotomistFieldWorkflowPanel
        selectedPhlebotomistId={selectedFieldPhlebId}
        onSelectPhlebotomist={setSelectedFieldPhlebId}
      />

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by staff name, code, current location, or preferred area"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 overflow-x-auto">
          {['All', ...DASHBOARD_STATUS_OPTIONS].map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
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

      {statusError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
        >
          <div className="flex items-start gap-2">
            <AlertCircle
              className="h-4 w-4 mt-0.5 shrink-0 text-red-700"
              aria-hidden="true"
            />
            <p className="leading-relaxed">{statusError}</p>
          </div>
          <button
            type="button"
            onClick={() => setStatusError(null)}
            className="font-medium text-red-700 hover:text-red-900 shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Staff Table */}
      {filteredPhlebotomists.length === 0 ? (
        <EmptyState
          icon={UserCheck}
          title="No phlebotomists match the current filter"
          description="Clear search filters or register a new phlebotomist for home sample collections."
          actionLabel="Add Phlebotomist"
          onAction={openCreateModal}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-5 py-3 font-medium">Staff & Preferred Areas</th>
                  <th className="px-4 py-3 font-medium">Current Location (Simulated)</th>
                  <th className="px-4 py-3 font-medium">Field Status</th>
                  <th className="px-4 py-3 font-medium">Current & Next Assignment</th>
                  <th className="px-4 py-3 font-medium">Expected Free / Shift Left</th>
                  <th className="px-4 py-3 font-medium text-right">Bookings</th>
                  <th className="px-5 py-3 font-medium text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPhlebotomists.map((phleb) => {
                  const snapshot = schedulesByPhleb.get(phleb.id);
                  const activeBooking =
                    phleb.activeBookingId ||
                    phleb.status === 'Assigned' ||
                    phleb.status === 'Travelling' ||
                    phleb.status === 'Collecting Sample'
                      ? findActiveBookingForPhlebotomist(
                          phleb,
                          state.diagnosticBookings
                        )
                      : null;
                  const activePatient = activeBooking
                    ? patientMap.get(activeBooking.patientId)
                    : null;
                  const nextBooking = snapshot?.nextAssignment;
                  const nextPatient = nextBooking
                    ? patientMap.get(nextBooking.patientId)
                    : null;

                  return (
                    <tr key={phleb.id} className="hover:bg-slate-50/75 align-top">
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-slate-900">
                          {phleb.name}
                        </p>
                        <p className="font-mono tabular-nums text-slate-500">
                          {phleb.employeeCode} ·{' '}
                          {branchMap.get(phleb.branchId)?.name ?? 'Base'} ·{' '}
                          {phleb.vehicleType}
                        </p>
                        <p className="mt-1 text-slate-400 max-w-[200px]">
                          Preferred: {phleb.assignedZones.join(', ')}
                        </p>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-1.5 text-slate-800">
                          <MapPin
                            className="h-3.5 w-3.5 shrink-0 text-teal-700"
                            aria-hidden="true"
                          />
                          <select
                            aria-label={`Simulated location for ${phleb.name}`}
                            value={phleb.currentLocation}
                            onChange={(e) =>
                              updatePhlebotomistLocation(
                                phleb.id,
                                e.target.value
                              )
                            }
                            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 focus:border-teal-700 focus:outline-none"
                          >
                            {!state.simulatedLocalities.some(
                              (l) => l.name === phleb.currentLocation
                            ) && (
                              <option value={phleb.currentLocation}>
                                {phleb.currentLocation}
                              </option>
                            )}
                            {state.simulatedLocalities.map((loc) => (
                              <option key={loc.id} value={loc.name}>
                                {loc.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        {phleb.locationUpdatesActive && (
                          <p className="mt-1 text-amber-700">
                            Simulated location updates active
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <StatusText status={phleb.status} />
                        <p className="mt-0.5 text-slate-600">
                          {phleb.currentActivity}
                        </p>
                        <div className="mt-1.5">
                          <select
                            aria-label={`Change status for ${phleb.name}`}
                            value={phleb.status}
                            onChange={(e) => {
                              const next = e.target.value as PhlebotomistStatus;
                              const res = transitionPhlebotomistStatus(
                                phleb.id,
                                next
                              );
                              if (!res.ok) {
                                setStatusError(
                                  res.error ?? 'Unable to update status.'
                                );
                              } else {
                                setStatusError(null);
                              }
                            }}
                            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 focus:border-teal-700 focus:outline-none"
                          >
                            {DASHBOARD_STATUS_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 max-w-[260px]">
                        <div>
                          <p className="text-slate-400">Current Assignment</p>
                          {activeBooking ? (
                            <div className="space-y-0.5">
                              <p className="font-medium text-slate-900">
                                <span className="font-mono">
                                  {activeBooking.bookingCode}
                                </span>{' '}
                                · {activePatient?.fullName ?? 'Patient'}
                              </p>
                              <p className="text-slate-600 truncate">
                                {activeBooking.address}
                              </p>
                              <p className="font-mono tabular-nums text-slate-500">
                                {activePatient?.phone ?? ''}
                                {phleb.status === 'Travelling' &&
                                activeBooking.estimatedArrivalAt ? (
                                  <span className="ml-2 font-semibold text-teal-700">
                                    Est. arrival:{' '}
                                    {activeBooking.estimatedArrivalAt}
                                  </span>
                                ) : null}
                              </p>
                            </div>
                          ) : (
                            <p className="text-slate-600">
                              {phleb.currentActivity === 'Off Duty'
                                ? `Off Duty · Shift starts ${phleb.shiftStart}`
                                : phleb.currentActivity ===
                                  'Collection Completed'
                                ? `Collection Completed${
                                    phleb.lastCompletedBookingCode
                                      ? ` (${phleb.lastCompletedBookingCode})`
                                      : ''
                                  } · Available`
                                : 'No booking assigned — accept an assignment first'}
                            </p>
                          )}
                        </div>
                        <div className="mt-1.5">
                          <p className="text-slate-400">Next Scheduled</p>
                          <p className="text-slate-700 truncate">
                            {nextBooking ? (
                              <>
                                <span className="font-mono tabular-nums font-medium">
                                  {nextBooking.timeSlot}
                                </span>{' '}
                                · {nextBooking.bookingCode} (
                                {nextPatient?.fullName ?? nextBooking.locality})
                              </>
                            ) : (
                              'None queued'
                            )}
                          </p>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <p className="font-mono tabular-nums font-medium text-slate-900">
                          {phleb.status === 'Available'
                            ? `Now (${state.allocationSettings.simulatedCurrentTime})`
                            : snapshot?.expectedAvailableAt ??
                              phleb.expectedAvailableAt}
                        </p>
                        <p className="mt-0.5 text-slate-500 tabular-nums">
                          {formatRemainingMinutes(
                            snapshot?.remainingShiftMinutes ?? 0
                          )}
                        </p>
                        <p className="font-mono tabular-nums text-slate-400">
                          Shift {phleb.shiftStart} – {phleb.shiftEnd}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {snapshot?.assignedBookingsToday.length ?? 0}
                      </td>

                      <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-3">
                        <button
                          type="button"
                          onClick={() => setSelectedFieldPhlebId(phleb.id)}
                          className="font-medium text-slate-700 hover:text-teal-700"
                        >
                          Field View
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(phleb)}
                          className="font-medium text-teal-700 hover:text-teal-900"
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Allocation Explanation & Live Dispatch Evaluator */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Interactive Allocation Evaluator */}
        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-4 flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Allocation Decision Preview
              </h3>
              <p className="text-xs text-slate-500">
                Test how the location-aware engine selects staff without strict zone locks
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setShowSimulatorCandidates((prev) => !prev)
              }
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
            >
              <span>{showSimulatorCandidates ? 'Hide matrix' : 'Show matrix'}</span>
              {showSimulatorCandidates ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          <div className="p-5 space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block font-medium text-slate-700">
                  Patient Simulated Locality
                </label>
                <select
                  value={simLocality}
                  onChange={(e) => setSimLocality(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                >
                  {state.simulatedLocalities.length === 0 && (
                    <option value={simLocality || state.profile.city || 'Main Area'}>
                      {simLocality || state.profile.city || 'Main Area'}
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
                  Requested Collection Slot
                </label>
                <select
                  value={simTimeSlot}
                  onChange={(e) => setSimTimeSlot(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                >
                  {[
                    '10:30',
                    '11:00',
                    '11:30',
                    '12:00',
                    '12:30',
                    '13:30',
                    '14:30',
                    '16:00',
                  ].map((slot) => (
                    <option key={slot} value={slot}>
                      {slot}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="font-medium text-slate-900">
                Recommended:{' '}
                <span className="text-teal-700">
                  {simulatedEvaluation.selectedPhlebotomistName}
                </span>
              </p>
              <p className="mt-1 leading-relaxed text-slate-600">
                {simulatedEvaluation.summary}
              </p>
            </div>

            {showSimulatorCandidates && (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <th className="px-3 py-2 font-medium">Staff</th>
                      <th className="px-3 py-2 font-medium">Travel</th>
                      <th className="px-3 py-2 font-medium">Load</th>
                      <th className="px-3 py-2 font-medium">Evaluation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {simulatedEvaluation.candidates.map((cand) => (
                      <tr key={cand.phlebotomistId}>
                        <td className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap">
                          {cand.phlebotomistName}
                          {cand.phlebotomistId ===
                            simulatedEvaluation.selectedPhlebotomistId && (
                            <span className="ml-1.5 text-teal-700 font-semibold">
                              (Selected)
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums text-slate-700 whitespace-nowrap">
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
          </div>
        </section>

        {/* Recent Booking Allocation Explanations */}
        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-4">
            <h3 className="text-sm font-semibold text-slate-900">
              Recent Booking Allocation Explanations
            </h3>
            <p className="text-xs text-slate-500">
              Audit trail explaining why a phlebotomist was selected for each home visit
            </p>
          </div>

          <div className="divide-y divide-slate-100">
            {recentExplainedBookings.length === 0 ? (
              <div className="p-6 text-xs text-slate-500">
                No home collection allocation explanations recorded yet. Create or reschedule a booking in Diagnostic Bookings.
              </div>
            ) : (
              recentExplainedBookings.map((booking) => {
                const patient = patientMap.get(booking.patientId);
                const exp = booking.allocationExplanation!;
                return (
                  <div
                    key={booking.id}
                    className="px-5 py-4 text-xs flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono font-semibold text-slate-900">
                          {booking.bookingCode}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-medium text-slate-800 truncate">
                          {patient?.fullName ?? 'Patient'} ({booking.locality})
                        </span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono tabular-nums text-slate-600">
                          {booking.timeSlot}
                        </span>
                      </div>

                      {exp.candidates.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setInspectedExplanation(exp)}
                          className="inline-flex items-center gap-1 font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
                        >
                          <Info className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Inspect</span>
                        </button>
                      )}
                    </div>

                    <p className="text-slate-600 leading-relaxed">
                      {exp.summary}
                    </p>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* Candidate Breakdown Modal */}
      <Modal
        isOpen={Boolean(inspectedExplanation)}
        onClose={() => setInspectedExplanation(null)}
        title="Allocation Decision Breakdown"
        subtitle={
          inspectedExplanation
            ? `${inspectedExplanation.targetLocality} at ${inspectedExplanation.targetTimeSlot} · Evaluated at ${inspectedExplanation.evaluatedAt}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {inspectedExplanation && (
          <div className="space-y-4 text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="font-medium text-slate-900">
                Selected: {inspectedExplanation.selectedPhlebotomistName} ({inspectedExplanation.mode})
              </p>
              <p className="mt-1 text-slate-600 leading-relaxed">
                {inspectedExplanation.summary}
              </p>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-3 py-2 font-medium">Phlebotomist</th>
                    <th className="px-3 py-2 font-medium">Origin</th>
                    <th className="px-3 py-2 font-medium">Travel</th>
                    <th className="px-3 py-2 font-medium">Load</th>
                    <th className="px-3 py-2 font-medium">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inspectedExplanation.candidates.map((cand) => (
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
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setInspectedExplanation(null)}
                className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Add / Edit Phlebotomist Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setModalError(null);
        }}
        title={editingPhleb ? `Edit ${editingPhleb.name}` : 'Add Phlebotomist'}
        subtitle="Preferred service areas are indicative only; location-aware dispatch considers all active staff."
      >
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {modalError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-red-800"
            >
              <AlertCircle
                className="h-4 w-4 mt-0.5 shrink-0 text-red-700"
                aria-hidden="true"
              />
              <p className="leading-relaxed">{modalError}</p>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700">
                Base Branch *
              </label>
              <select
                value={formState.branchId}
                onChange={(e) =>
                  setFormState({ ...formState, branchId: e.target.value })
                }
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
                Full Name *
              </label>
              <input
                type="text"
                required
                value={formState.name}
                onChange={(e) =>
                  setFormState({ ...formState, name: e.target.value })
                }
                placeholder="e.g., Ramesh Kulkarni"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Phone Number *
              </label>
              <input
                type="text"
                required
                value={formState.phone}
                onChange={(e) =>
                  setFormState({ ...formState, phone: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Vehicle / Mobility
              </label>
              <select
                value={formState.vehicleType}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    vehicleType: e.target.value as Phlebotomist['vehicleType'],
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                <option value="Two-Wheeler">Two-Wheeler</option>
                <option value="Clinic Van">Clinic Van</option>
                <option value="On Foot">On Foot</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Current Simulated Location
              </label>
              <select
                value={formState.currentLocation}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    currentLocation: e.target.value,
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {!state.simulatedLocalities.some(
                  (l) => l.name === formState.currentLocation
                ) &&
                  formState.currentLocation && (
                    <option value={formState.currentLocation}>
                      {formState.currentLocation}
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
                Field Status
              </label>
              <select
                value={formState.status}
                onChange={(e) => {
                  setModalError(null);
                  setFormState({
                    ...formState,
                    status: e.target.value as PhlebotomistStatus,
                  });
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {DASHBOARD_STATUS_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Expected Availability Time
              </label>
              <input
                type="time"
                value={formState.expectedAvailableAt}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    expectedAvailableAt: e.target.value,
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Operational Activity (Synchronised)
              </label>
              <div className="mt-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700">
                {formState.status === 'Travelling'
                  ? 'Travelling to patient'
                  : formState.status === 'Assigned'
                  ? 'Booking Assigned'
                  : formState.status}
              </div>
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Shift Start
              </label>
              <input
                type="time"
                value={formState.shiftStart}
                onChange={(e) =>
                  setFormState({ ...formState, shiftStart: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700">
                Shift End
              </label>
              <input
                type="time"
                value={formState.shiftEnd}
                onChange={(e) =>
                  setFormState({ ...formState, shiftEnd: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700">
                Preferred / Indicative Service Areas (comma separated)
              </label>
              <input
                type="text"
                value={formState.zonesInput}
                onChange={(e) =>
                  setFormState({ ...formState, zonesInput: e.target.value })
                }
                placeholder="e.g., Sector 4, Main Market"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>
          </div>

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
              className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800"
            >
              {editingPhleb ? 'Save Changes' : 'Add Phlebotomist'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
