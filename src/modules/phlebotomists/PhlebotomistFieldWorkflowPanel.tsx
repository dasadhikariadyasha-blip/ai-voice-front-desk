import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FlaskConical,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
} from 'lucide-react';
import { StatusText } from '../../components/common/StatusText';
import {
  findActiveBookingForPhlebotomist,
  useClinic,
} from '../../context/ClinicContext';
import { TODAY_ISO } from '../../data/seedData';
import {
  evaluateNextAssignmentForPhlebotomist,
  NextAssignmentResult,
} from '../../utils/phlebotomistAllocator';

interface PhlebotomistFieldWorkflowPanelProps {
  selectedPhlebotomistId: string;
  onSelectPhlebotomist: (id: string) => void;
}

export function PhlebotomistFieldWorkflowPanel({
  selectedPhlebotomistId,
  onSelectPhlebotomist,
}: PhlebotomistFieldWorkflowPanelProps) {
  const {
    state,
    assignPhlebotomist,
    startPhlebotomistTravel,
    startPhlebotomistCollection,
    completePhlebotomistCollection,
  } = useClinic();

  const [lastCompletionResult, setLastCompletionResult] =
    useState<NextAssignmentResult | null>(null);
  const [workflowError, setWorkflowError] = useState<string | null>(null);

  const phlebotomist = useMemo(
    () =>
      state.phlebotomists.find((p) => p.id === selectedPhlebotomistId) ??
      state.phlebotomists[0],
    [state.phlebotomists, selectedPhlebotomistId]
  );

  const activeBooking = useMemo(() => {
    if (!phlebotomist) return null;
    return findActiveBookingForPhlebotomist(
      phlebotomist,
      state.diagnosticBookings
    );
  }, [phlebotomist, state.diagnosticBookings]);

  const patient = activeBooking
    ? state.patients.find((p) => p.id === activeBooking.patientId)
    : undefined;
  const test = activeBooking
    ? state.diagnosticCatalog.find((t) => t.id === activeBooking.testId)
    : undefined;

  if (!phlebotomist) return null;

  const currentStepIndex =
    phlebotomist.status === 'Collecting Sample'
      ? 2
      : phlebotomist.status === 'Travelling'
      ? 1
      : phlebotomist.status === 'Assigned' && activeBooking
      ? 0
      : phlebotomist.currentActivity === 'Collection Completed'
      ? 3
      : -1;

  const steps = [
    { label: '1. Booking Assigned' },
    { label: '2. Start Travel' },
    { label: '3. Start Collection' },
    { label: '4. Collection Done' },
    { label: '5. Next / Available' },
  ];

  const handleStartTravel = () => {
    setWorkflowError(null);
    const res = startPhlebotomistTravel(phlebotomist.id, activeBooking?.id);
    if (!res.ok && res.error) {
      setWorkflowError(res.error);
    }
  };

  const handleStartCollection = () => {
    setWorkflowError(null);
    const res = startPhlebotomistCollection(phlebotomist.id, activeBooking?.id);
    if (!res.ok && res.error) {
      setWorkflowError(res.error);
    }
  };

  const handleCollectionDone = () => {
    if (!activeBooking) return;
    setWorkflowError(null);
    const result = completePhlebotomistCollection(
      phlebotomist.id,
      activeBooking.id
    );
    setLastCompletionResult(result);
  };

  const handlePullNextPending = () => {
    setWorkflowError(null);
    const nextResult = evaluateNextAssignmentForPhlebotomist({
      phlebotomist,
      completedBookingId: '',
      lastConfirmedLocation:
        phlebotomist.lastConfirmedLocation || phlebotomist.currentLocation,
      completedAtTime: state.allocationSettings.simulatedCurrentTime,
      date: TODAY_ISO,
      bookings: state.diagnosticBookings,
      localities: state.simulatedLocalities,
      settings: state.allocationSettings,
    });
    setLastCompletionResult(nextResult);
    if (nextResult.assignedBooking && nextResult.explanation) {
      assignPhlebotomist(
        nextResult.assignedBooking.id,
        phlebotomist.id,
        nextResult.explanation
      );
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Field Status Workflow
          </h3>
          <p className="text-xs text-slate-500">
            Simulated mobile dispatch view · Booking Assigned → Start Travel → Start Collection → Collection Done → Next Assignment / Available
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label
            htmlFor="field-phleb-select"
            className="text-xs font-medium text-slate-600 whitespace-nowrap"
          >
            Staff View:
          </label>
          <select
            id="field-phleb-select"
            value={phlebotomist.id}
            onChange={(e) => {
              onSelectPhlebotomist(e.target.value);
              setLastCompletionResult(null);
              setWorkflowError(null);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-teal-700 focus:outline-none"
          >
            {state.phlebotomists.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.status})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 5-step workflow rail */}
      <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 overflow-x-auto">
        <div className="flex items-center gap-2 min-w-max text-xs">
          {steps.map((step, index) => {
            const isCurrent = index === currentStepIndex;
            const isCompleted = currentStepIndex > index;
            return (
              <div key={step.label} className="flex items-center gap-2">
                <span
                  className={`font-medium whitespace-nowrap ${
                    isCurrent
                      ? 'text-teal-700 font-semibold'
                      : isCompleted
                      ? 'text-emerald-700'
                      : 'text-slate-400'
                  }`}
                >
                  {step.label}
                </span>
                {index < steps.length - 1 && (
                  <span className="text-slate-300" aria-hidden="true">
                    →
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="p-5 space-y-5 text-xs">
        {workflowError && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-800"
          >
            <div className="flex items-start gap-2">
              <AlertCircle
                className="h-4 w-4 mt-0.5 shrink-0 text-red-700"
                aria-hidden="true"
              />
              <p className="leading-relaxed">{workflowError}</p>
            </div>
            <button
              type="button"
              onClick={() => setWorkflowError(null)}
              className="font-medium text-red-700 hover:text-red-900 shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Staff Header Summary */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-sm font-semibold text-slate-900">
                {phlebotomist.name}
              </span>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <StatusText status={phlebotomist.status} />
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="font-medium text-slate-700">
                Activity: {phlebotomist.currentActivity}
              </span>
            </div>
            <p className="text-slate-500">
              Last confirmed location:{' '}
              <span className="font-medium text-slate-700">
                {phlebotomist.lastConfirmedLocation}
              </span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>
                {phlebotomist.locationUpdatesActive
                  ? 'Permitted simulated location updates active (no live GPS)'
                  : 'Location updates idle'}
              </span>
            </p>
          </div>

          <div className="text-right font-mono tabular-nums text-slate-600">
            <p>
              Shift {phlebotomist.shiftStart} – {phlebotomist.shiftEnd}
            </p>
            <p className="text-slate-400">
              Expected free: {phlebotomist.expectedAvailableAt}
            </p>
          </div>
        </div>

        {/* Active Assignment Card OR Available / Off Duty State */}
        {activeBooking && phlebotomist.status !== 'Off Duty' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            {/* Patient & Booking Details */}
            <div className="lg:col-span-2 rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-mono font-semibold text-slate-900">
                    {activeBooking.bookingCode} · Scheduled{' '}
                    {activeBooking.timeSlot}
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-slate-900">
                    {patient?.fullName ?? 'Sample Patient'}
                  </p>
                </div>
                <span className="font-mono tabular-nums text-slate-600">
                  {activeBooking.date}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-1">
                <div className="flex items-start gap-2">
                  <MapPin
                    className="h-3.5 w-3.5 mt-0.5 shrink-0 text-teal-700"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-slate-500">Collection Address</p>
                    <p className="font-medium text-slate-800">
                      {activeBooking.address}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <Phone
                    className="h-3.5 w-3.5 mt-0.5 shrink-0 text-teal-700"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-slate-500">Patient Phone</p>
                    <p className="font-mono tabular-nums font-medium text-slate-800">
                      {patient?.phone ?? 'N/A'}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <FlaskConical
                    className="h-3.5 w-3.5 mt-0.5 shrink-0 text-teal-700"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-slate-500">Ordered Test / Panel</p>
                    <p className="font-medium text-slate-800">
                      {test?.name ?? 'Diagnostic Panel'} ({test?.code})
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <Clock
                    className="h-3.5 w-3.5 mt-0.5 shrink-0 text-teal-700"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-slate-500">Relevant Instructions</p>
                    <p className="font-medium text-slate-800">
                      {test?.fastingRequired
                        ? 'Fasting sample required prior to collection'
                        : 'No fasting required'}
                      {patient?.notes ? ` · ${patient.notes}` : ''}
                    </p>
                  </div>
                </div>
              </div>

              {/* Recorded Step Timestamps & ETA */}
              {(activeBooking.travelStartedAt ||
                activeBooking.estimatedArrivalAt ||
                activeBooking.collectionStartedAt) && (
                <div className="flex flex-wrap items-center gap-4 border-t border-slate-200 pt-3 font-mono tabular-nums text-slate-600">
                  {activeBooking.travelStartedAt && (
                    <span>Travel started: {activeBooking.travelStartedAt}</span>
                  )}
                  {activeBooking.estimatedArrivalAt && (
                    <span className="font-semibold text-teal-800">
                      Est. arrival: {activeBooking.estimatedArrivalAt}
                    </span>
                  )}
                  {activeBooking.collectionStartedAt && (
                    <span>
                      Collection started: {activeBooking.collectionStartedAt}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Primary Step Action Box */}
            <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-4 space-y-4">
              <div>
                <p className="font-semibold text-slate-900">Next Field Action</p>
                <p className="mt-1 text-slate-600 leading-relaxed">
                  {phlebotomist.status === 'Assigned' &&
                    `Activity: ${phlebotomist.currentActivity}. Tap Start Travel when departing for ${patient?.fullName ?? 'the patient'} at ${activeBooking.address}.`}
                  {phlebotomist.status === 'Travelling' &&
                    `Activity: ${phlebotomist.currentActivity}. Simulated location updates active. Estimated arrival at ${
                      activeBooking.estimatedArrivalAt ?? 'pending'
                    }. Tap Start Collection upon reaching the patient.`}
                  {phlebotomist.status === 'Collecting Sample' &&
                    `Activity: ${phlebotomist.currentActivity}. Sample collection in progress since ${
                      activeBooking.collectionStartedAt ?? 'now'
                    }. Tap Collection Done after leaving the premises to trigger next assignment evaluation.`}
                  {phlebotomist.status === 'Available' &&
                    'Booking is in queue. Tap Start Travel to begin this assignment.'}
                </p>
              </div>

              <div className="space-y-2">
                {(phlebotomist.status === 'Assigned' ||
                  phlebotomist.status === 'Available') && (
                  <button
                    type="button"
                    onClick={handleStartTravel}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap"
                  >
                    <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Start Travel</span>
                  </button>
                )}

                {phlebotomist.status === 'Travelling' && (
                  <button
                    type="button"
                    onClick={handleStartCollection}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap"
                  >
                    <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Start Collection</span>
                  </button>
                )}

                {phlebotomist.status === 'Collecting Sample' && (
                  <button
                    type="button"
                    onClick={handleCollectionDone}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-medium text-white hover:bg-emerald-800 transition-colors whitespace-nowrap"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Collection Done</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-semibold text-slate-900">
                {phlebotomist.status === 'Off Duty'
                  ? 'Off Duty — No Active Assignment'
                  : phlebotomist.currentActivity === 'Collection Completed'
                  ? `Collection Completed${
                      phlebotomist.lastCompletedBookingCode
                        ? ` (${phlebotomist.lastCompletedBookingCode})`
                        : ''
                    } — Available for Next Assignment`
                  : 'Available — No Assigned Booking'}
              </p>
              <p className="mt-1 text-slate-600">
                {phlebotomist.status === 'Off Duty'
                  ? `Next shift starts at ${phlebotomist.shiftStart}. Accept or assign a booking once on duty.`
                  : 'Please accept or assign a home collection booking before starting travel.'}
              </p>
            </div>
            {phlebotomist.status === 'Available' && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleStartTravel}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap"
                >
                  <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Start Travel</span>
                </button>
                <button
                  type="button"
                  onClick={handlePullNextPending}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Evaluate Pending Bookings</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Intelligent Next Assignment Outcome Banner */}
        {(lastCompletionResult || phlebotomist.lastDispatchOutcome) && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-slate-900">
                Completion & Next Assignment Evaluation
              </p>
              {phlebotomist.lastCompletedAt && (
                <span className="font-mono tabular-nums text-emerald-700 font-medium">
                  Collection Completed · {phlebotomist.lastCompletedAt}
                </span>
              )}
            </div>
            <p className="text-slate-700 leading-relaxed">
              {phlebotomist.lastDispatchOutcome ??
                lastCompletionResult?.summary}
            </p>

            {lastCompletionResult &&
              lastCompletionResult.candidates.length > 0 && (
                <div className="overflow-x-auto rounded-md border border-slate-200 bg-white mt-2">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                        <th className="px-3 py-2 font-medium">Pending Booking</th>
                        <th className="px-3 py-2 font-medium">Locality</th>
                        <th className="px-3 py-2 font-medium">Travel</th>
                        <th className="px-3 py-2 font-medium">ETA</th>
                        <th className="px-3 py-2 font-medium">Evaluation</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {lastCompletionResult.candidates.map((cand) => (
                        <tr key={cand.bookingId}>
                          <td className="px-3 py-2 font-mono font-medium text-slate-900 whitespace-nowrap">
                            {cand.bookingCode} ({cand.timeSlot})
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {cand.locality}
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums text-slate-700">
                            {cand.travelMinutes}m
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums text-slate-700">
                            {cand.estimatedArrivalAt}
                          </td>
                          <td
                            className={`px-3 py-2 ${
                              cand.feasible ? 'text-emerald-700' : 'text-red-700'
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
        )}
      </div>
    </section>
  );
}
