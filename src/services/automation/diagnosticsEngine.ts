import { TODAY_ISO } from '../../data/seedData';
import {
  ClinicBranch,
  ClinicState,
  CollectionMode,
  DiagnosticBooking,
  DiagnosticTestCatalogItem,
  Patient,
} from '../../types/clinic';
import { formatInr, generateTimeSlots } from '../../utils/formatters';
import { parseTimeToMinutes } from '../../utils/phlebotomistAllocator';
import { checkDateRules, isValidTimeSlot, isWithinOperatingHours } from './schedulingEngine';
import { AlternativeOption, AutomationRequest } from './types';

export function findMatchingDiagnosticTests(
  state: ClinicState,
  request: AutomationRequest
): DiagnosticTestCatalogItem[] {
  const activeOnly = state.diagnosticCatalog.filter((t) => t.isActive);

  if (request.testId) {
    return activeOnly.filter((t) => t.id === request.testId);
  }
  if (request.testCode) {
    const codeNeedle = request.testCode.trim().toLowerCase();
    return activeOnly.filter((t) => t.code.toLowerCase() === codeNeedle);
  }
  const query = (request.testName ?? request.utteranceOrSummary ?? '')
    .trim()
    .toLowerCase();
  if (!query) return activeOnly;

  const directMatches = activeOnly.filter(
    (t) =>
      t.name.toLowerCase().includes(query) ||
      t.code.toLowerCase().includes(query) ||
      t.category.toLowerCase() === query
  );
  if (directMatches.length > 0) return directMatches;

  // Token match across test keywords (e.g. "thyroid", "cbc", "lipid", "hba1c", "ecg", "ultrasound")
  const tokens = query
    .split(/[\s,]+/)
    .map((tok) => tok.trim())
    .filter((tok) => tok.length >= 3);
  if (tokens.length > 0) {
    const tokenMatches = activeOnly.filter((t) =>
      tokens.some(
        (tok) =>
          t.name.toLowerCase().includes(tok) ||
          t.code.toLowerCase().includes(tok) ||
          t.category.toLowerCase().includes(tok)
      )
    );
    if (tokenMatches.length > 0) return tokenMatches;
  }

  return [];
}

export function testSupportsHomeCollection(
  test: DiagnosticTestCatalogItem
): boolean {
  return test.category === 'Pathology' || test.category === 'Preventive Panel';
}

export interface DiagnosticEligibilityResult {
  eligible: boolean;
  reason?: string;
}

export function checkDiagnosticBookingEligibility(params: {
  state: ClinicState;
  test: DiagnosticTestCatalogItem;
  branch: ClinicBranch | undefined;
  collectionMode: CollectionMode;
  dateStr: string;
  timeSlot: string;
}): DiagnosticEligibilityResult {
  const { state, test, branch, collectionMode, dateStr, timeSlot } = params;

  if (!state.clinic.capabilities.diagnosticTests) {
    return {
      eligible: false,
      reason: 'Diagnostic services are disabled in this clinic configuration.',
    };
  }

  if (!test.isActive) {
    return {
      eligible: false,
      reason: `${test.name} (${test.code}) is currently inactive in the diagnostic catalogue.`,
    };
  }

  if (!branch || !branch.isActive) {
    return {
      eligible: false,
      reason: 'No active clinic branch is available for this diagnostic booking.',
    };
  }

  if (!branch.offersDiagnosticServices) {
    return {
      eligible: false,
      reason: `${branch.name} does not offer diagnostic testing services.`,
    };
  }

  if (test.branchIds.length > 0 && !test.branchIds.includes(branch.id)) {
    return {
      eligible: false,
      reason: `${test.name} (${test.code}) is not offered at ${branch.name}.`,
    };
  }

  const dateCheck = checkDateRules(state, dateStr);
  if (!dateCheck.ok || !dateCheck.parsed) {
    return { eligible: false, reason: dateCheck.reason };
  }

  if (!isValidTimeSlot(timeSlot)) {
    return {
      eligible: false,
      reason: `Invalid time slot "${timeSlot}". Use HH:MM format.`,
    };
  }

  if (dateCheck.parsed.daysFromToday === 0) {
    const nowMin = parseTimeToMinutes(
      state.allocationSettings.simulatedCurrentTime
    );
    if (parseTimeToMinutes(timeSlot) < nowMin) {
      return {
        eligible: false,
        reason: `Requested diagnostic slot ${timeSlot} is earlier than current clinic time (${state.allocationSettings.simulatedCurrentTime}).`,
      };
    }
  }

  const duration =
    collectionMode === 'Home Collection'
      ? state.allocationSettings.collectionDurationMinutes
      : 20;

  const hoursCheck = isWithinOperatingHours(
    branch.operatingHours,
    dateCheck.parsed.dayOfWeek,
    timeSlot,
    duration
  );
  if (!hoursCheck.ok) {
    return { eligible: false, reason: hoursCheck.reason };
  }

  if (collectionMode === 'Home Collection') {
    if (!state.clinic.capabilities.homeSampleCollection) {
      return {
        eligible: false,
        reason: 'Home sample collection capability is disabled at clinic level.',
      };
    }
    if (!state.appointmentSettings.homeCollectionEnabled) {
      return {
        eligible: false,
        reason: 'Home sample collection is turned off in clinic appointment settings.',
      };
    }
    if (!branch.homeCollectionAvailable) {
      return {
        eligible: false,
        reason: `${branch.name} does not dispatch home sample collections.`,
      };
    }
    if (!testSupportsHomeCollection(test)) {
      return {
        eligible: false,
        reason: `${test.name} (${test.category}) requires in-centre equipment and cannot be performed via home sample collection.`,
      };
    }
  }

  return { eligible: true };
}

export function findDiagnosticAlternatives(params: {
  state: ClinicState;
  test: DiagnosticTestCatalogItem;
  requestedBranch: ClinicBranch | undefined;
  requestedMode: CollectionMode;
  dateStr: string;
  requestedTimeSlot: string;
}): AlternativeOption[] {
  const { state, test, requestedBranch, requestedMode, dateStr, requestedTimeSlot } =
    params;

  const options: AlternativeOption[] = [];

  // 1. If Home Collection is unsupported for this test category (e.g. Radiology/Cardiology), suggest Walk-In Centre
  if (
    requestedMode === 'Home Collection' &&
    !testSupportsHomeCollection(test)
  ) {
    const supportingBranches = state.branches.filter(
      (b) =>
        b.isActive &&
        b.offersDiagnosticServices &&
        (test.branchIds.length === 0 || test.branchIds.includes(b.id))
    );
    for (const b of supportingBranches) {
      const check = checkDiagnosticBookingEligibility({
        state,
        test,
        branch: b,
        collectionMode: 'Walk-In Centre',
        dateStr,
        timeSlot: requestedTimeSlot,
      });
      const candidateSlot = check.eligible
        ? requestedTimeSlot
        : generateTimeSlots(
            b.operatingHours[0]?.openTime ?? '08:00',
            b.operatingHours[0]?.closeTime ?? '18:00',
            30
          ).find(
            (s) =>
              checkDiagnosticBookingEligibility({
                state,
                test,
                branch: b,
                collectionMode: 'Walk-In Centre',
                dateStr,
                timeSlot: s,
              }).eligible
          );

      if (candidateSlot) {
        options.push({
          kind: 'walk_in_branch',
          label: `Walk-In Centre at ${b.name} on ${dateStr} at ${candidateSlot} (${formatInr(test.priceInr)})`,
          branchId: b.id,
          branchName: b.name,
          date: dateStr,
          timeSlot: candidateSlot,
          estimatedAmountInr: test.priceInr,
        });
      }
    }
  }

  // 2. Check other supporting branches if requested branch lacks the test or home collection
  const otherBranches = state.branches.filter(
    (b) =>
      b.id !== requestedBranch?.id &&
      b.isActive &&
      b.offersDiagnosticServices &&
      (test.branchIds.length === 0 || test.branchIds.includes(b.id)) &&
      (requestedMode !== 'Home Collection' || b.homeCollectionAvailable)
  );
  for (const b of otherBranches) {
    const check = checkDiagnosticBookingEligibility({
      state,
      test,
      branch: b,
      collectionMode: requestedMode,
      dateStr,
      timeSlot: requestedTimeSlot,
    });
    if (check.eligible) {
      const amount =
        test.priceInr +
        (requestedMode === 'Home Collection'
          ? state.appointmentSettings.homeCollectionFeeInr
          : 0);
      options.push({
        kind:
          requestedMode === 'Home Collection'
            ? 'home_collection_slot'
            : 'walk_in_branch',
        label: `${requestedMode} via ${b.name} on ${dateStr} at ${requestedTimeSlot} (${formatInr(amount)})`,
        branchId: b.id,
        branchName: b.name,
        date: dateStr,
        timeSlot: requestedTimeSlot,
        estimatedAmountInr: amount,
      });
    }
  }

  // 3. Check alternative time slots on the requested branch for Walk-In Centre
  if (
    requestedMode === 'Walk-In Centre' &&
    requestedBranch &&
    requestedBranch.offersDiagnosticServices
  ) {
    const dateParsed = checkDateRules(state, dateStr);
    const dayCfg = dateParsed.parsed
      ? requestedBranch.operatingHours.find(
          (d) => d.day === dateParsed.parsed!.dayOfWeek
        )
      : undefined;
    if (dayCfg && dayCfg.isOpen) {
      const slots = generateTimeSlots(dayCfg.openTime, dayCfg.closeTime, 30);
      const validSlots = slots.filter(
        (slot) =>
          slot !== requestedTimeSlot &&
          checkDiagnosticBookingEligibility({
            state,
            test,
            branch: requestedBranch,
            collectionMode: 'Walk-In Centre',
            dateStr,
            timeSlot: slot,
          }).eligible
      );
      for (const slot of validSlots.slice(0, 3)) {
        options.push({
          kind: 'diagnostic_slot',
          label: `Walk-In Centre at ${requestedBranch.name} on ${dateStr} at ${slot} (${formatInr(test.priceInr)})`,
          branchId: requestedBranch.id,
          branchName: requestedBranch.name,
          date: dateStr,
          timeSlot: slot,
          estimatedAmountInr: test.priceInr,
        });
      }
    }
  }

  return options.slice(0, 5);
}

export function lookupDiagnosticBooking(
  state: ClinicState,
  request: AutomationRequest,
  resolvedPatient: Patient | null
): DiagnosticBooking | null {
  if (request.bookingId) {
    return state.diagnosticBookings.find((b) => b.id === request.bookingId) ?? null;
  }
  if (request.bookingCode) {
    const code = request.bookingCode.trim().toLowerCase();
    return (
      state.diagnosticBookings.find(
        (b) => b.bookingCode.toLowerCase() === code
      ) ?? null
    );
  }
  if (resolvedPatient) {
    return (
      state.diagnosticBookings.find(
        (b) =>
          b.patientId === resolvedPatient.id &&
          b.collectionMode === 'Home Collection' &&
          b.status === 'Booked'
      ) ??
      state.diagnosticBookings.find((b) => b.patientId === resolvedPatient.id) ??
      null
    );
  }
  return null;
}

export function buildTestEnquirySummary(
  state: ClinicState,
  tests: DiagnosticTestCatalogItem[]
): {
  summaryText: string;
  items: Array<{
    id: string;
    code: string;
    name: string;
    category: DiagnosticTestCatalogItem['category'];
    priceInr: number;
    fastingRequired: boolean;
    turnaroundHours: number;
    homeCollectionSupported: boolean;
    branchNames: string[];
  }>;
} {
  const branchMap = new Map(state.branches.map((b) => [b.id, b.name]));
  const items = tests.map((t) => ({
    id: t.id,
    code: t.code,
    name: t.name,
    category: t.category,
    priceInr: t.priceInr,
    fastingRequired: t.fastingRequired,
    turnaroundHours: t.turnaroundHours,
    homeCollectionSupported:
      state.appointmentSettings.homeCollectionEnabled &&
      testSupportsHomeCollection(t),
    branchNames:
      t.branchIds.length > 0
        ? t.branchIds
            .map((id) => branchMap.get(id))
            .filter((n): n is string => Boolean(n))
        : state.branches.map((b) => b.name),
  }));

  const parts = items.slice(0, 4).map((item) => {
    const fasting = item.fastingRequired
      ? 'fasting required'
      : 'no fasting required';
    const homeInfo = item.homeCollectionSupported
      ? `home collection available (+${formatInr(state.appointmentSettings.homeCollectionFeeInr)})`
      : 'in-centre only';
    return `${item.name} (${item.code}): ${formatInr(item.priceInr)}, ${fasting}, report in ~${item.turnaroundHours}h, ${homeInfo}`;
  });

  const summaryText =
    items.length === 0
      ? `No matching diagnostic tests were found in ${state.profile.name}'s active catalogue.`
      : `${parts.join(' | ')}${items.length > 4 ? ` (+${items.length - 4} more active test(s))` : ''}`;

  return { summaryText, items };
}

export function resolveDiagnosticDateDefault(date?: string): string {
  return date?.trim() || TODAY_ISO;
}
