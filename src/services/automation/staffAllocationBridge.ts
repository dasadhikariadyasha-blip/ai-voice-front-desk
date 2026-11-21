import {
  AllocationExplanation,
  ClinicBranch,
  ClinicState,
  DiagnosticBooking,
  DiagnosticTestCatalogItem,
} from '../../types/clinic';
import { formatInr, generateTimeSlots } from '../../utils/formatters';
import {
  evaluateHomeCollectionAllocation,
  findEarlierRescheduleProposal,
  parseTimeToMinutes,
} from '../../utils/phlebotomistAllocator';
import { checkDiagnosticBookingEligibility } from './diagnosticsEngine';
import { checkDateRules } from './schedulingEngine';
import { AlternativeOption } from './types';

export function evaluateHomeCollectionSlot(params: {
  state: ClinicState;
  dateStr: string;
  timeSlot: string;
  targetLocality: string;
  excludeBookingId?: string;
  mode?: 'Auto' | 'Rescheduled';
}): AllocationExplanation {
  const {
    state,
    dateStr,
    timeSlot,
    targetLocality,
    excludeBookingId,
    mode = 'Auto',
  } = params;

  return evaluateHomeCollectionAllocation({
    date: dateStr,
    timeSlot,
    targetLocality,
    bookings: state.diagnosticBookings,
    phlebotomists: state.phlebotomists,
    localities: state.simulatedLocalities,
    settings: state.allocationSettings,
    excludeBookingId,
    mode,
  });
}

export function evaluateEarlierHomeCollectionReschedule(params: {
  state: ClinicState;
  booking: DiagnosticBooking;
  requestedTimeSlot: string;
}) {
  return findEarlierRescheduleProposal(
    params.booking,
    params.requestedTimeSlot,
    params.state.diagnosticBookings,
    params.state.phlebotomists,
    params.state.simulatedLocalities,
    params.state.allocationSettings
  );
}

export function findAlternativeHomeCollectionSlots(params: {
  state: ClinicState;
  test: DiagnosticTestCatalogItem;
  branch: ClinicBranch;
  dateStr: string;
  requestedTimeSlot: string;
  targetLocality: string;
  excludeBookingId?: string;
  maxOptions?: number;
}): AlternativeOption[] {
  const {
    state,
    test,
    branch,
    dateStr,
    requestedTimeSlot,
    targetLocality,
    excludeBookingId,
    maxOptions = 4,
  } = params;

  const dateParsed = checkDateRules(state, dateStr);
  if (!dateParsed.ok || !dateParsed.parsed) return [];

  const dayConfig = branch.operatingHours.find(
    (d) => d.day === dateParsed.parsed!.dayOfWeek
  );
  if (!dayConfig || !dayConfig.isOpen) return [];

  const candidateSlots = generateTimeSlots(
    dayConfig.openTime,
    dayConfig.closeTime,
    30
  );
  const targetMinutes = parseTimeToMinutes(requestedTimeSlot || '10:30');
  const sortedSlots = [...candidateSlots]
    .filter((s) => s !== requestedTimeSlot)
    .sort(
      (a, b) =>
        Math.abs(parseTimeToMinutes(a) - targetMinutes) -
        Math.abs(parseTimeToMinutes(b) - targetMinutes)
    );

  const totalHomeAmount =
    test.priceInr + state.appointmentSettings.homeCollectionFeeInr;
  const alternatives: AlternativeOption[] = [];

  for (const slot of sortedSlots) {
    if (alternatives.length >= maxOptions) break;
    const elig = checkDiagnosticBookingEligibility({
      state,
      test,
      branch,
      collectionMode: 'Home Collection',
      dateStr,
      timeSlot: slot,
    });
    if (!elig.eligible) continue;

    const evalRes = evaluateHomeCollectionAllocation({
      date: dateStr,
      timeSlot: slot,
      targetLocality,
      bookings: state.diagnosticBookings,
      phlebotomists: state.phlebotomists,
      localities: state.simulatedLocalities,
      settings: state.allocationSettings,
      excludeBookingId,
      mode: excludeBookingId ? 'Rescheduled' : 'Auto',
    });

    if (evalRes.selectedPhlebotomistId) {
      alternatives.push({
        kind: 'home_collection_slot',
        label: `Home Collection on ${dateStr} at ${slot} with ${evalRes.selectedPhlebotomistName} (~${evalRes.estimatedTravelMinutes}m travel, ${formatInr(totalHomeAmount)})`,
        branchId: branch.id,
        branchName: branch.name,
        date: dateStr,
        timeSlot: slot,
        phlebotomistId: evalRes.selectedPhlebotomistId,
        phlebotomistName: evalRes.selectedPhlebotomistName,
        estimatedTravelMinutes: evalRes.estimatedTravelMinutes,
        estimatedAmountInr: totalHomeAmount,
      });
    }
  }

  // Also include Walk-In Centre at the supporting branch as a fallback when phlebotomists are stretched
  if (alternatives.length < maxOptions) {
    const walkInElig = checkDiagnosticBookingEligibility({
      state,
      test,
      branch,
      collectionMode: 'Walk-In Centre',
      dateStr,
      timeSlot: requestedTimeSlot,
    });
    if (walkInElig.eligible) {
      alternatives.push({
        kind: 'walk_in_branch',
        label: `Walk-In Centre sample drop at ${branch.name} on ${dateStr} at ${requestedTimeSlot} (${formatInr(test.priceInr)}, no home visit fee)`,
        branchId: branch.id,
        branchName: branch.name,
        date: dateStr,
        timeSlot: requestedTimeSlot,
        estimatedAmountInr: test.priceInr,
      });
    }
  }

  return alternatives.slice(0, maxOptions);
}
