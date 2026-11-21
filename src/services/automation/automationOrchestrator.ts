import { TODAY_ISO } from '../../data/seedData';
import {
  AutomationOperationLog,
  AutomationOutcomeStatus,
  AutomationStageName,
  ClinicBranch,
  ClinicState,
  CollectionMode,
  PlatformState,
} from '../../types/clinic';
import { formatInr } from '../../utils/formatters';
import { projectClinicState } from '../../utils/tenantScope';
import { executeAutomationAction } from './actionExecutor';
import {
  buildTestEnquirySummary,
  checkDiagnosticBookingEligibility,
  findDiagnosticAlternatives,
  findMatchingDiagnosticTests,
  lookupDiagnosticBooking,
  resolveDiagnosticDateDefault,
} from './diagnosticsEngine';
import { understandPatientRequest } from './intentRecognizer';
import { buildNotificationPayload } from './notificationDispatcher';
import {
  checkDateRules,
  checkDoctorSlotAvailability,
  findDoctorAlternativeSlots,
  findMatchingDoctors,
  findMatchingPatient,
  lookupPatientAppointments,
  normalizePhone,
} from './schedulingEngine';
import {
  evaluateEarlierHomeCollectionReschedule,
  evaluateHomeCollectionSlot,
  findAlternativeHomeCollectionSlots,
} from './staffAllocationBridge';
import {
  AlternativeOption,
  AlternativesResult,
  AutomationRequest,
  AutomationResponse,
  ConfirmResult,
  ExecuteResult,
  InvestigateResult,
  UnderstandResult,
} from './types';

function resolveTargetBranch(
  state: ClinicState,
  request: AutomationRequest,
  preferredBranchId?: string | null
): ClinicBranch | undefined {
  const idToUse =
    request.branchId ||
    preferredBranchId ||
    (state.activeBranchId !== 'ALL' ? state.activeBranchId : undefined);
  if (idToUse) {
    const match = state.branches.find((b) => b.id === idToUse && b.isActive);
    if (match) return match;
  }
  return (
    state.branches.find((b) => b.isPrimary && b.isActive) ??
    state.branches.find((b) => b.isActive) ??
    state.branches[0]
  );
}

function buildCreatePatientDraft(request: AutomationRequest, branch: ClinicBranch | undefined) {
  const fullName = request.patient?.fullName?.trim();
  const phone = request.patient?.phone?.trim();
  if (!fullName || normalizePhone(phone).length < 10) {
    return undefined;
  }
  return {
    fullName,
    phone: phone!,
    age: request.patient?.age && request.patient.age > 0 ? request.patient.age : 30,
    gender: request.patient?.gender ?? ('Other' as const),
    locality:
      request.locality?.trim() ||
      request.patient?.locality?.trim() ||
      branch?.locality ||
      'Main Centre',
    address: request.address?.trim() || request.patient?.address?.trim(),
    preferredLanguage: request.patient?.preferredLanguage ?? ('English' as const),
  };
}

function investigateRequest(
  state: ClinicState,
  request: AutomationRequest,
  understand: UnderstandResult
): InvestigateResult {
  const blockers: string[] = [];
  const operationalNotes: string[] = [];
  const resolvedPatient = findMatchingPatient(state, request.patient);
  const defaultBranch = resolveTargetBranch(state, request);

  if (resolvedPatient) {
    operationalNotes.push(
      `Matched patient ${resolvedPatient.fullName} (${resolvedPatient.uhid}).`
    );
  }

  // 0. Safety / Escalation handover from UNDERSTAND
  if (
    understand.requiresHandover ||
    understand.intent === 'callback_or_staff_handover'
  ) {
    const reason =
      understand.handoverTriggerReason ??
      request.handoverReason?.trim() ??
      'Patient requested human front-desk callback or staff handover.';
    operationalNotes.push(`Handover triggered: ${reason}`);
    return {
      fulfilledAsRequested: true,
      blockers,
      operationalNotes,
      clinicId: state.clinic.id,
      resolvedBranchId: defaultBranch?.id ?? null,
      resolvedPatient,
      resolvedDoctor: null,
      resolvedAppointment: null,
      matchedAppointments: [],
      resolvedTest: null,
      matchedTests: [],
      resolvedDiagnosticBooking: null,
      allocationEvaluation: null,
      proposedPlan: {
        operation: 'create_handover',
        branchId: defaultBranch?.id ?? null,
        patientId: resolvedPatient?.id,
        handoverSourceFlow:
          request.testId || request.testName || request.bookingId
            ? 'diagnostic'
            : 'appointment',
        handoverDetails:
          request.utteranceOrSummary?.trim() ||
          request.handoverReason?.trim() ||
          `Callback/handover for ${resolvedPatient?.fullName ?? request.patient?.fullName ?? 'patient'}`,
        handoverFailureReason: reason,
        recommendedAction:
          request.requiresClinicalTriage || understand.requiresHandover
            ? 'Staff Handover'
            : 'Callback',
      },
    };
  }

  // 1. NEW DOCTOR APPOINTMENT
  if (understand.intent === 'new_doctor_appointment') {
    const matchedDoctors = findMatchingDoctors(state, request);
    const doctor = matchedDoctors[0] ?? null;
    if (!doctor) {
      blockers.push(
        request.doctorName || request.specialization
          ? `No matching doctor found in ${state.profile.name} for "${request.doctorName ?? request.specialization}".`
          : 'No doctor or specialization was specified.'
      );
      return {
        fulfilledAsRequested: false,
        blockers,
        operationalNotes,
        clinicId: state.clinic.id,
        resolvedBranchId: defaultBranch?.id ?? null,
        resolvedPatient,
        resolvedDoctor: null,
        resolvedAppointment: null,
        matchedAppointments: [],
        resolvedTest: null,
        matchedTests: [],
        resolvedDiagnosticBooking: null,
        allocationEvaluation: null,
        proposedPlan: {
          operation: 'blocked_needs_alternatives',
          branchId: defaultBranch?.id ?? null,
          patientId: resolvedPatient?.id,
        },
      };
    }

    const docBranch = resolveTargetBranch(state, request, doctor.branchId);
    const dateStr = request.date?.trim() || TODAY_ISO;
    const timeSlot = request.timeSlot?.trim() || '';

    const createDraft = !resolvedPatient
      ? buildCreatePatientDraft(request, docBranch)
      : undefined;

    if (!resolvedPatient && !createDraft) {
      blockers.push(
        'Patient record could not be identified. Provide existing patient UHID/phone or full name + 10-digit phone to register.'
      );
    }

    const slotCheck = checkDoctorSlotAvailability(
      state,
      doctor,
      docBranch,
      dateStr,
      timeSlot
    );
    if (!slotCheck.available && slotCheck.reason) {
      blockers.push(slotCheck.reason);
    }

    const fulfilled = blockers.length === 0;
    return {
      fulfilledAsRequested: fulfilled,
      blockers,
      operationalNotes: [
        ...operationalNotes,
        `Evaluated ${doctor.name} (${doctor.specialization}, Fee ₹${doctor.consultationFeeInr}) at ${docBranch?.name ?? 'Main Centre'} for ${dateStr} ${timeSlot || '(no time)'}.`,
      ],
      clinicId: state.clinic.id,
      resolvedBranchId: docBranch?.id ?? null,
      resolvedPatient,
      resolvedDoctor: doctor,
      resolvedAppointment: null,
      matchedAppointments: [],
      resolvedTest: null,
      matchedTests: [],
      resolvedDiagnosticBooking: null,
      allocationEvaluation: null,
      proposedPlan: fulfilled
        ? {
            operation: 'create_appointment',
            branchId: doctor.branchId,
            patientId: resolvedPatient?.id,
            createPatientDraft: createDraft,
            doctorId: doctor.id,
            date: dateStr,
            timeSlot,
            visitType:
              request.visitType ?? state.appointmentSettings.defaultVisitType,
            reason: request.reason?.trim() || 'OPD consultation',
            paymentStatus: request.paymentStatus ?? 'Pending',
            feeOrAmountInr: doctor.consultationFeeInr,
          }
        : {
            operation: 'blocked_needs_alternatives',
            branchId: doctor.branchId,
            patientId: resolvedPatient?.id,
            doctorId: doctor.id,
            date: dateStr,
            timeSlot,
          },
    };
  }

  // 2. EXISTING APPOINTMENT LOOKUP
  if (understand.intent === 'existing_appointment_lookup') {
    const matched = lookupPatientAppointments(state, request, resolvedPatient);
    if (matched.length === 0) {
      blockers.push(
        `No appointments found in ${state.profile.name} matching the provided patient/token details.`
      );
    }
    const doctorMap = new Map(state.doctors.map((d) => [d.id, d.name]));
    const branchMap = new Map(state.branches.map((b) => [b.id, b.name]));
    return {
      fulfilledAsRequested: matched.length > 0,
      blockers,
      operationalNotes: [
        ...operationalNotes,
        `Found ${matched.length} matching appointment(s).`,
      ],
      clinicId: state.clinic.id,
      resolvedBranchId: matched[0]?.branchId ?? defaultBranch?.id ?? null,
      resolvedPatient,
      resolvedDoctor: matched[0]
        ? state.doctors.find((d) => d.id === matched[0].doctorId) ?? null
        : null,
      resolvedAppointment: matched[0] ?? null,
      matchedAppointments: matched,
      resolvedTest: null,
      matchedTests: [],
      resolvedDiagnosticBooking: null,
      allocationEvaluation: null,
      proposedPlan: {
        operation: 'read_only',
        branchId: matched[0]?.branchId ?? defaultBranch?.id ?? null,
      },
      enquiryData: {
        appointments: matched.map((a) => ({
          id: a.id,
          tokenNumber: a.tokenNumber,
          doctorName: doctorMap.get(a.doctorId) ?? 'Doctor',
          branchName: branchMap.get(a.branchId) ?? state.profile.branchLabel,
          date: a.date,
          timeSlot: a.timeSlot,
          status: a.status,
          feeInr: a.feeInr,
          paymentStatus: a.paymentStatus,
        })),
      },
    };
  }

  // 3. APPOINTMENT RESCHEDULING
  if (understand.intent === 'appointment_rescheduling') {
    const matched = lookupPatientAppointments(state, request, resolvedPatient);
    const activeApt =
      matched.find(
        (a) => a.status === 'Scheduled' || a.status === 'Checked In'
      ) ?? matched[0] ?? null;

    if (!activeApt) {
      blockers.push(
        'No active Scheduled or Checked In appointment was found to reschedule.'
      );
      return {
        fulfilledAsRequested: false,
        blockers,
        operationalNotes,
        clinicId: state.clinic.id,
        resolvedBranchId: defaultBranch?.id ?? null,
        resolvedPatient,
        resolvedDoctor: null,
        resolvedAppointment: null,
        matchedAppointments: matched,
        resolvedTest: null,
        matchedTests: [],
        resolvedDiagnosticBooking: null,
        allocationEvaluation: null,
        proposedPlan: {
          operation: 'blocked_invalid',
          branchId: defaultBranch?.id ?? null,
        },
      };
    }

    if (
      activeApt.status !== 'Scheduled' &&
      activeApt.status !== 'Checked In'
    ) {
      blockers.push(
        `Appointment ${activeApt.tokenNumber} is "${activeApt.status}" and cannot be rescheduled.`
      );
    }

    const doctor =
      state.doctors.find((d) => d.id === (request.doctorId ?? activeApt.doctorId)) ??
      null;
    const branch = doctor
      ? state.branches.find((b) => b.id === doctor.branchId)
      : defaultBranch;
    const targetDate = request.newDate?.trim() || request.date?.trim() || activeApt.date;
    const targetTime = request.newTimeSlot?.trim() || request.timeSlot?.trim() || '';

    if (!doctor) {
      blockers.push('Doctor for this appointment was not found in clinic directory.');
    } else if (blockers.length === 0) {
      const slotCheck = checkDoctorSlotAvailability(
        state,
        doctor,
        branch,
        targetDate,
        targetTime,
        activeApt.id
      );
      if (!slotCheck.available && slotCheck.reason) {
        blockers.push(slotCheck.reason);
      }
    }

    const fulfilled = blockers.length === 0;
    return {
      fulfilledAsRequested: fulfilled,
      blockers,
      operationalNotes: [
        ...operationalNotes,
        `Reschedule check for ${activeApt.tokenNumber} (${activeApt.date} ${activeApt.timeSlot}) -> ${targetDate} ${targetTime || '(no slot)'}.`,
      ],
      clinicId: state.clinic.id,
      resolvedBranchId: activeApt.branchId,
      resolvedPatient:
        resolvedPatient ??
        state.patients.find((p) => p.id === activeApt.patientId) ??
        null,
      resolvedDoctor: doctor,
      resolvedAppointment: activeApt,
      matchedAppointments: matched,
      resolvedTest: null,
      matchedTests: [],
      resolvedDiagnosticBooking: null,
      allocationEvaluation: null,
      proposedPlan: fulfilled
        ? {
            operation: 'reschedule_appointment',
            branchId: doctor?.branchId ?? activeApt.branchId,
            appointmentId: activeApt.id,
            doctorId: doctor?.id ?? activeApt.doctorId,
            date: targetDate,
            timeSlot: targetTime,
          }
        : {
            operation: 'blocked_needs_alternatives',
            branchId: activeApt.branchId,
            appointmentId: activeApt.id,
            doctorId: doctor?.id,
            date: targetDate,
            timeSlot: targetTime,
          },
    };
  }

  // 4. APPOINTMENT CANCELLATION
  if (understand.intent === 'appointment_cancellation') {
    const matched = lookupPatientAppointments(state, request, resolvedPatient);
    const activeApt =
      matched.find(
        (a) => a.status === 'Scheduled' || a.status === 'Checked In'
      ) ?? matched[0] ?? null;

    if (!activeApt) {
      blockers.push('No matching appointment found to cancel.');
    } else if (
      activeApt.status === 'Completed' ||
      activeApt.status === 'Cancelled'
    ) {
      blockers.push(
        `Appointment ${activeApt.tokenNumber} is already "${activeApt.status}".`
      );
    }

    const fulfilled = blockers.length === 0 && Boolean(activeApt);
    return {
      fulfilledAsRequested: fulfilled,
      blockers,
      operationalNotes: [
        ...operationalNotes,
        activeApt
          ? `Located appointment ${activeApt.tokenNumber} (${activeApt.status}) for cancellation.`
          : 'No cancellable appointment matched.',
      ],
      clinicId: state.clinic.id,
      resolvedBranchId: activeApt?.branchId ?? defaultBranch?.id ?? null,
      resolvedPatient:
        resolvedPatient ??
        (activeApt
          ? state.patients.find((p) => p.id === activeApt.patientId) ?? null
          : null),
      resolvedDoctor: activeApt
        ? state.doctors.find((d) => d.id === activeApt.doctorId) ?? null
        : null,
      resolvedAppointment: activeApt,
      matchedAppointments: matched,
      resolvedTest: null,
      matchedTests: [],
      resolvedDiagnosticBooking: null,
      allocationEvaluation: null,
      proposedPlan: fulfilled && activeApt
        ? {
            operation: 'cancel_appointment',
            branchId: activeApt.branchId,
            appointmentId: activeApt.id,
          }
        : {
            operation: 'blocked_invalid',
            branchId: defaultBranch?.id ?? null,
          },
    };
  }

  // 5. DIAGNOSTIC TEST ENQUIRY
  if (understand.intent === 'diagnostic_test_enquiry') {
    const matchedTests = findMatchingDiagnosticTests(state, request);
    if (!state.clinic.capabilities.diagnosticTests) {
      blockers.push(
        `${state.profile.name} is configured as an Independent Clinic without diagnostic test services.`
      );
    } else if (matchedTests.length === 0) {
      blockers.push(
        `No active diagnostic test in ${state.profile.name}'s catalogue matches "${request.testName ?? request.testCode ?? request.utteranceOrSummary ?? ''}".`
      );
    }

    const summary = buildTestEnquirySummary(state, matchedTests);
    return {
      fulfilledAsRequested: blockers.length === 0,
      blockers,
      operationalNotes: [...operationalNotes, summary.summaryText],
      clinicId: state.clinic.id,
      resolvedBranchId: defaultBranch?.id ?? null,
      resolvedPatient,
      resolvedDoctor: null,
      resolvedAppointment: null,
      matchedAppointments: [],
      resolvedTest: matchedTests[0] ?? null,
      matchedTests,
      resolvedDiagnosticBooking: null,
      allocationEvaluation: null,
      proposedPlan: {
        operation: 'read_only',
        branchId: defaultBranch?.id ?? null,
      },
      enquiryData: {
        tests: summary.items,
        summaryText: summary.summaryText,
        homeCollectionFeeInr: state.appointmentSettings.homeCollectionFeeInr,
      },
    };
  }

  // 6 & 7. DIAGNOSTIC BOOKING / HOME SAMPLE COLLECTION BOOKING
  if (
    understand.intent === 'diagnostic_booking' ||
    understand.intent === 'home_sample_collection_booking'
  ) {
    const matchedTests = findMatchingDiagnosticTests(state, request);
    const test = matchedTests[0] ?? null;
    const collectionMode: CollectionMode =
      understand.intent === 'home_sample_collection_booking'
        ? 'Home Collection'
        : request.collectionMode ?? 'Walk-In Centre';

    if (!test) {
      blockers.push(
        `Requested diagnostic test "${request.testName ?? request.testCode ?? ''}" was not found in ${state.profile.name}'s active catalogue.`
      );
      return {
        fulfilledAsRequested: false,
        blockers,
        operationalNotes,
        clinicId: state.clinic.id,
        resolvedBranchId: defaultBranch?.id ?? null,
        resolvedPatient,
        resolvedDoctor: null,
        resolvedAppointment: null,
        matchedAppointments: [],
        resolvedTest: null,
        matchedTests: [],
        resolvedDiagnosticBooking: null,
        allocationEvaluation: null,
        proposedPlan: {
          operation: 'blocked_invalid',
          branchId: defaultBranch?.id ?? null,
        },
      };
    }

    const preferredBranchId =
      request.branchId ??
      (collectionMode === 'Home Collection'
        ? state.branches.find(
            (b) =>
              b.isActive &&
              b.offersDiagnosticServices &&
              b.homeCollectionAvailable &&
              (test.branchIds.length === 0 || test.branchIds.includes(b.id))
          )?.id
        : test.branchIds[0]);
    const branch = resolveTargetBranch(state, request, preferredBranchId);
    const dateStr = resolveDiagnosticDateDefault(request.date);
    const timeSlot = request.timeSlot?.trim() || '';
    const locality =
      request.locality?.trim() ||
      resolvedPatient?.locality ||
      request.patient?.locality?.trim() ||
      branch?.locality ||
      state.profile.city;
    const address =
      collectionMode === 'Home Collection'
        ? request.address?.trim() ||
          resolvedPatient?.address ||
          `${locality}, ${state.profile.city}`
        : branch?.name ?? state.profile.branchLabel;

    const createDraft = !resolvedPatient
      ? buildCreatePatientDraft(request, branch)
      : undefined;
    if (!resolvedPatient && !createDraft) {
      blockers.push(
        'Patient record could not be identified. Provide existing patient UHID/phone or full name + 10-digit phone.'
      );
    }

    const eligibility = checkDiagnosticBookingEligibility({
      state,
      test,
      branch,
      collectionMode,
      dateStr,
      timeSlot,
    });
    if (!eligibility.eligible && eligibility.reason) {
      blockers.push(eligibility.reason);
    }

    let allocationEvaluation = null;
    if (collectionMode === 'Home Collection' && eligibility.eligible) {
      allocationEvaluation = evaluateHomeCollectionSlot({
        state,
        dateStr,
        timeSlot,
        targetLocality: locality,
        mode: 'Auto',
      });
      if (!allocationEvaluation.selectedPhlebotomistId) {
        blockers.push(allocationEvaluation.summary);
      }
    }

    const pickupFee =
      collectionMode === 'Home Collection'
        ? state.appointmentSettings.homeCollectionFeeInr
        : 0;
    const totalAmountInr = test.priceInr + pickupFee;
    const fulfilled = blockers.length === 0;

    return {
      fulfilledAsRequested: fulfilled,
      blockers,
      operationalNotes: [
        ...operationalNotes,
        `Evaluated ${test.name} (${test.code}) via ${collectionMode} on ${dateStr} at ${timeSlot || '(no time)'} (${formatInr(totalAmountInr)}).`,
      ],
      clinicId: state.clinic.id,
      resolvedBranchId: branch?.id ?? null,
      resolvedPatient,
      resolvedDoctor: null,
      resolvedAppointment: null,
      matchedAppointments: [],
      resolvedTest: test,
      matchedTests,
      resolvedDiagnosticBooking: null,
      allocationEvaluation,
      proposedPlan: fulfilled
        ? {
            operation: 'create_diagnostic_booking',
            branchId: branch?.id ?? null,
            patientId: resolvedPatient?.id,
            createPatientDraft: createDraft,
            testId: test.id,
            date: dateStr,
            timeSlot,
            collectionMode,
            locality,
            address,
            feeOrAmountInr: totalAmountInr,
            paymentStatus: request.paymentStatus ?? 'Pending',
            phlebotomistId:
              collectionMode === 'Home Collection'
                ? allocationEvaluation?.selectedPhlebotomistId ?? null
                : null,
            allocationExplanation: allocationEvaluation ?? undefined,
          }
        : {
            operation: 'blocked_needs_alternatives',
            branchId: branch?.id ?? null,
            patientId: resolvedPatient?.id,
            testId: test.id,
            date: dateStr,
            timeSlot,
            collectionMode,
            locality,
          },
    };
  }

  // 8. HOME COLLECTION RESCHEDULING
  if (understand.intent === 'home_collection_rescheduling') {
    const booking = lookupDiagnosticBooking(state, request, resolvedPatient);
    if (!booking) {
      blockers.push('No matching Home Collection booking was found to reschedule.');
      return {
        fulfilledAsRequested: false,
        blockers,
        operationalNotes,
        clinicId: state.clinic.id,
        resolvedBranchId: defaultBranch?.id ?? null,
        resolvedPatient,
        resolvedDoctor: null,
        resolvedAppointment: null,
        matchedAppointments: [],
        resolvedTest: null,
        matchedTests: [],
        resolvedDiagnosticBooking: null,
        allocationEvaluation: null,
        proposedPlan: {
          operation: 'blocked_invalid',
          branchId: defaultBranch?.id ?? null,
        },
      };
    }

    const test =
      state.diagnosticCatalog.find((t) => t.id === booking.testId) ?? null;
    const branch = state.branches.find((b) => b.id === booking.branchId);
    const targetDate = request.newDate?.trim() || request.date?.trim() || booking.date;
    const targetTime =
      request.newTimeSlot?.trim() || request.timeSlot?.trim() || '';

    if (booking.collectionMode !== 'Home Collection') {
      blockers.push(
        `Booking ${booking.bookingCode} is a Walk-In Centre booking, not a Home Collection.`
      );
    }
    if (booking.status !== 'Booked') {
      blockers.push(
        `Booking ${booking.bookingCode} is "${booking.status}" and cannot be rescheduled.`
      );
    }
    if (test && branch) {
      const elig = checkDiagnosticBookingEligibility({
        state,
        test,
        branch,
        collectionMode: 'Home Collection',
        dateStr: targetDate,
        timeSlot: targetTime,
      });
      if (!elig.eligible && elig.reason) {
        blockers.push(elig.reason);
      }
    }

    let allocationEvaluation = null;
    if (blockers.length === 0) {
      const targetLocality = booking.locality || booking.address;
      allocationEvaluation = evaluateHomeCollectionSlot({
        state,
        dateStr: targetDate,
        timeSlot: targetTime,
        targetLocality,
        excludeBookingId: booking.id,
        mode: 'Rescheduled',
      });
      if (!allocationEvaluation.selectedPhlebotomistId) {
        blockers.push(allocationEvaluation.summary);
      }
    }

    const fulfilled = blockers.length === 0;
    return {
      fulfilledAsRequested: fulfilled,
      blockers,
      operationalNotes: [
        ...operationalNotes,
        `Reschedule check for home collection ${booking.bookingCode} (${booking.timeSlot}) -> ${targetDate} ${targetTime || '(no time)'}.`,
      ],
      clinicId: state.clinic.id,
      resolvedBranchId: booking.branchId,
      resolvedPatient:
        resolvedPatient ??
        state.patients.find((p) => p.id === booking.patientId) ??
        null,
      resolvedDoctor: null,
      resolvedAppointment: null,
      matchedAppointments: [],
      resolvedTest: test,
      matchedTests: test ? [test] : [],
      resolvedDiagnosticBooking: booking,
      allocationEvaluation,
      proposedPlan: fulfilled && allocationEvaluation?.selectedPhlebotomistId
        ? {
            operation: 'reschedule_home_collection',
            branchId: booking.branchId,
            bookingId: booking.id,
            date: targetDate,
            timeSlot: targetTime,
            phlebotomistId: allocationEvaluation.selectedPhlebotomistId,
            allocationExplanation: allocationEvaluation,
          }
        : {
            operation: 'blocked_needs_alternatives',
            branchId: booking.branchId,
            bookingId: booking.id,
            testId: test?.id,
            date: targetDate,
            timeSlot: targetTime,
            collectionMode: 'Home Collection',
            locality: booking.locality || booking.address,
          },
    };
  }

  // 9. GENERAL CLINIC ENQUIRY
  const topic = request.enquiryTopic ?? 'general';
  const activeBranches = state.branches.filter((b) => b.isActive);
  const activeDoctors = state.doctors.filter((d) => d.status !== 'On Leave');
  const openDaysSummary = state.workingHours
    .filter((d) => d.isOpen)
    .map((d) => `${d.day}: ${d.openTime}–${d.closeTime}`)
    .join('; ');

  const enquiryData = {
    topic,
    clinicName: state.clinic.name,
    clinicType: state.clinic.clinicType,
    phone: state.profile.phone,
    email: state.profile.email,
    address: state.profile.address,
    city: state.profile.city,
    capabilities: state.clinic.capabilities,
    workingHoursSummary: openDaysSummary,
    branches: activeBranches.map((b) => ({
      id: b.id,
      name: b.name,
      address: b.address,
      phone: b.phone,
      offersDiagnosticServices: b.offersDiagnosticServices,
      homeCollectionAvailable: b.homeCollectionAvailable,
    })),
    availableDoctorsCount: activeDoctors.length,
    doctors: activeDoctors.map((d) => ({
      name: d.name,
      specialization: d.specialization,
      feeInr: d.consultationFeeInr,
      workingDays: d.workingDays,
      opdHours: `${d.opdStartTime}–${d.opdEndTime}`,
    })),
    homeCollectionEnabled: state.appointmentSettings.homeCollectionEnabled,
    homeCollectionFeeInr: state.appointmentSettings.homeCollectionFeeInr,
    deskGreeting: state.conversationConfig.greetingPrompt,
  };

  return {
    fulfilledAsRequested: true,
    blockers: [],
    operationalNotes: [
      ...operationalNotes,
      `Retrieved verified clinic configuration for "${topic}" enquiry at ${state.clinic.name}.`,
    ],
    clinicId: state.clinic.id,
    resolvedBranchId: defaultBranch?.id ?? null,
    resolvedPatient,
    resolvedDoctor: null,
    resolvedAppointment: null,
    matchedAppointments: [],
    resolvedTest: null,
    matchedTests: [],
    resolvedDiagnosticBooking: null,
    allocationEvaluation: null,
    proposedPlan: {
      operation: 'read_only',
      branchId: defaultBranch?.id ?? null,
    },
    enquiryData,
  };
}

function findAlternativesForInvestigation(
  state: ClinicState,
  request: AutomationRequest,
  understand: UnderstandResult,
  investigate: InvestigateResult
): AlternativesResult {
  if (investigate.fulfilledAsRequested) {
    return {
      searched: false,
      alternatives: [],
      recommendationSummary: 'Original request satisfied without requiring fallback alternatives.',
    };
  }

  // Doctor appointment or reschedule alternatives
  if (
    understand.intent === 'new_doctor_appointment' ||
    understand.intent === 'appointment_rescheduling'
  ) {
    const dateStr =
      understand.intent === 'appointment_rescheduling'
        ? request.newDate?.trim() ||
          request.date?.trim() ||
          investigate.resolvedAppointment?.date ||
          TODAY_ISO
        : request.date?.trim() || TODAY_ISO;
    const requestedSlot =
      understand.intent === 'appointment_rescheduling'
        ? request.newTimeSlot?.trim() || request.timeSlot?.trim()
        : request.timeSlot?.trim();
    const dateCheck = checkDateRules(state, dateStr);
    const searchDate =
      dateCheck.ok && dateCheck.parsed ? dateCheck.parsed.iso : TODAY_ISO;

    const alternatives = findDoctorAlternativeSlots({
      state,
      doctor: investigate.resolvedDoctor,
      specializationHint: request.specialization,
      dateStr: searchDate,
      requestedTimeSlot: requestedSlot,
      excludeAppointmentId: investigate.resolvedAppointment?.id,
    });

    if (alternatives.length === 0) {
      alternatives.push({
        kind: 'staff_callback',
        label: `Request front-desk callback from ${state.profile.name} (${state.profile.phone})`,
      });
    }

    return {
      searched: true,
      alternatives,
      recommendationSummary:
        alternatives[0]?.kind === 'staff_callback'
          ? 'No automated OPD slots available within current rules; staff callback recommended.'
          : `Found ${alternatives.length} verified alternative OPD option(s).`,
    };
  }

  // Diagnostic or Home Collection alternatives
  if (
    understand.intent === 'diagnostic_booking' ||
    understand.intent === 'home_sample_collection_booking'
  ) {
    const test = investigate.resolvedTest;
    if (!test) {
      return {
        searched: true,
        alternatives: [
          {
            kind: 'staff_callback',
            label: `Request diagnostic coordinator callback at ${state.profile.phone}`,
          },
        ],
        recommendationSummary:
          'Requested test was not found in active catalogue; human assistance recommended.',
      };
    }

    const branch =
      state.branches.find((b) => b.id === investigate.resolvedBranchId) ??
      state.branches[0];
    const dateStr = resolveDiagnosticDateDefault(request.date);
    const requestedSlot = request.timeSlot?.trim() || '10:30';
    const mode: CollectionMode =
      understand.intent === 'home_sample_collection_booking'
        ? 'Home Collection'
        : request.collectionMode ?? 'Walk-In Centre';

    let alternatives = findDiagnosticAlternatives({
      state,
      test,
      requestedBranch: branch,
      requestedMode: mode,
      dateStr,
      requestedTimeSlot: requestedSlot,
    });

    if (mode === 'Home Collection' && branch) {
      const homeAlts = findAlternativeHomeCollectionSlots({
        state,
        test,
        branch,
        dateStr,
        requestedTimeSlot: requestedSlot,
        targetLocality:
          request.locality?.trim() ||
          investigate.resolvedPatient?.locality ||
          branch.locality,
      });
      const seen = new Set(alternatives.map((a) => a.label));
      for (const alt of homeAlts) {
        if (!seen.has(alt.label)) {
          alternatives.push(alt);
          seen.add(alt.label);
        }
      }
      alternatives = alternatives.slice(0, 5);
    }

    if (alternatives.length === 0) {
      alternatives.push({
        kind: 'staff_callback',
        label: `Request lab desk callback at ${state.profile.phone} for manual phlebotomist scheduling`,
      });
    }

    return {
      searched: true,
      alternatives,
      recommendationSummary:
        alternatives[0]?.kind === 'staff_callback'
          ? 'No feasible home collection or diagnostic slot met shift and travel constraints; staff callback recommended.'
          : `Found ${alternatives.length} feasible diagnostic/collection alternative(s).`,
    };
  }

  // Home Collection Reschedule alternatives
  if (
    understand.intent === 'home_collection_rescheduling' &&
    investigate.resolvedDiagnosticBooking
  ) {
    const booking = investigate.resolvedDiagnosticBooking;
    const test =
      investigate.resolvedTest ??
      state.diagnosticCatalog.find((t) => t.id === booking.testId) ??
      state.diagnosticCatalog[0];
    const branch =
      state.branches.find((b) => b.id === booking.branchId) ??
      state.branches[0];
    const requestedSlot =
      request.newTimeSlot?.trim() || request.timeSlot?.trim() || booking.timeSlot;
    const targetDate =
      request.newDate?.trim() || request.date?.trim() || booking.date;

    const alternatives: AlternativeOption[] = [];

    // Preserve and surface existing earlier-reschedule engine when requesting an earlier slot on the same date
    if (targetDate === booking.date) {
      const earlierProp = evaluateEarlierHomeCollectionReschedule({
        state,
        booking,
        requestedTimeSlot: requestedSlot,
      });
      if (earlierProp.feasible && earlierProp.proposedTimeSlot && earlierProp.allocation) {
        alternatives.push({
          kind: 'home_collection_slot' as const,
          label: `Home Collection on ${booking.date} at ${earlierProp.proposedTimeSlot} with ${earlierProp.allocation.selectedPhlebotomistName} (~${earlierProp.allocation.estimatedTravelMinutes}m travel)`,
          branchId: booking.branchId,
          branchName: branch?.name,
          date: booking.date,
          timeSlot: earlierProp.proposedTimeSlot,
          phlebotomistId: earlierProp.allocation.selectedPhlebotomistId ?? undefined,
          phlebotomistName: earlierProp.allocation.selectedPhlebotomistName,
          estimatedTravelMinutes: earlierProp.allocation.estimatedTravelMinutes,
          estimatedAmountInr: booking.amountInr,
        });
      }
    }

    if (test && branch) {
      const extraAlts = findAlternativeHomeCollectionSlots({
        state,
        test,
        branch,
        dateStr: targetDate,
        requestedTimeSlot: requestedSlot,
        targetLocality: booking.locality || booking.address,
        excludeBookingId: booking.id,
      });
      const seen = new Set(alternatives.map((a) => `${a.date}:${a.timeSlot}:${a.kind}`));
      for (const alt of extraAlts) {
        const key = `${alt.date}:${alt.timeSlot}:${alt.kind}`;
        if (!seen.has(key)) {
          alternatives.push(alt);
          seen.add(key);
        }
      }
    }

    if (alternatives.length === 0) {
      alternatives.push({
        kind: 'staff_callback',
        label: `Keep existing ${booking.bookingCode} (${booking.timeSlot}) unchanged and request lab desk callback`,
      });
    }

    return {
      searched: true,
      alternatives: alternatives.slice(0, 5),
      recommendationSummary:
        alternatives[0]?.kind === 'staff_callback'
          ? `No alternative slot is feasible; existing booking ${booking.bookingCode} remains safely unchanged.`
          : `Existing booking ${booking.bookingCode} preserved; found ${alternatives.length} feasible reschedule option(s).`,
    };
  }

  return {
    searched: true,
    alternatives: [
      {
        kind: 'staff_callback',
        label: `Request front-desk callback from ${state.profile.name} (${state.profile.phone})`,
      },
    ],
    recommendationSummary: investigate.blockers.join(' ') || 'Staff handover option offered.',
  };
}

function buildConfirmationStage(params: {
  state: ClinicState;
  request: AutomationRequest;
  understand: UnderstandResult;
  investigate: InvestigateResult;
  alternatives: AlternativesResult;
  execute: ExecuteResult;
}): ConfirmResult {
  const { state, request, understand, investigate, alternatives, execute } =
    params;

  let status: AutomationOutcomeStatus;
  let confirmed = false;
  let truthfulMessage = '';
  const details: Record<string, unknown> = {};

  // Critical Safeguard: If execution was attempted and failed OR verification failed -> NEVER claim success
  if (execute.attempted && (!execute.committed || !execute.verificationPassed)) {
    status = 'failed';
    confirmed = false;
    truthfulMessage = `Operation could not be completed or verified: ${execute.errorMessage ?? 'Verification check failed'}. No confirmation has been issued and all existing bookings remain unchanged.`;
    details.errorMessage = execute.errorMessage;
  } else if (execute.transactionType === 'create_handover') {
    status = 'handover_required';
    confirmed = execute.committed && execute.verificationPassed;
    truthfulMessage = `Logged ${execute.resultingHandover?.recommendedAction ?? 'Staff Handover'} (${execute.resultingHandover?.id ?? 'reference pending'}) for ${state.profile.name}: ${execute.resultingHandover?.failureReason ?? 'Staff review needed'}.`;
    details.handover = execute.resultingHandover;
  } else if (
    investigate.fulfilledAsRequested &&
    execute.committed &&
    execute.verificationPassed
  ) {
    status = 'confirmed';
    confirmed = true;

    if (execute.resultingAppointment) {
      const apt = execute.resultingAppointment;
      const docName =
        investigate.resolvedDoctor?.name ??
        state.doctors.find((d) => d.id === apt.doctorId)?.name ??
        'Doctor';
      if (understand.intent === 'appointment_cancellation') {
        truthfulMessage = `Confirmed cancellation of appointment ${apt.tokenNumber} with ${docName} (${apt.date} at ${apt.timeSlot}).`;
      } else if (understand.intent === 'appointment_rescheduling') {
        truthfulMessage = `Confirmed reschedule of appointment ${apt.tokenNumber} with ${docName} to ${apt.date} at ${apt.timeSlot} (Fee: ${formatInr(apt.feeInr)}).`;
      } else {
        truthfulMessage = `Confirmed OPD appointment ${apt.tokenNumber} with ${docName} on ${apt.date} at ${apt.timeSlot} (Fee: ${formatInr(apt.feeInr)}).`;
      }
      details.appointment = apt;
      if (execute.createdPatient) details.createdPatient = execute.createdPatient;
    } else if (execute.resultingBooking) {
      const bk = execute.resultingBooking;
      const test = investigate.resolvedTest;
      const phlebName =
        bk.allocationExplanation?.selectedPhlebotomistName ??
        state.phlebotomists.find((p) => p.id === bk.phlebotomistId)?.name;
      const fastingNote = test?.fastingRequired
        ? 'Fasting required prior to sample collection.'
        : 'No fasting required.';
      if (understand.intent === 'home_collection_rescheduling') {
        truthfulMessage = `Confirmed reschedule of Home Collection ${bk.bookingCode} to ${bk.date} at ${bk.timeSlot} assigned to ${phlebName ?? 'phlebotomist'}.`;
      } else if (bk.collectionMode === 'Home Collection') {
        truthfulMessage = `Confirmed Home Collection ${bk.bookingCode} for ${test?.name ?? 'Diagnostic Test'} on ${bk.date} at ${bk.timeSlot} assigned to ${phlebName ?? 'phlebotomist'} (Total: ${formatInr(bk.amountInr)}). ${fastingNote}`;
      } else {
        truthfulMessage = `Confirmed Walk-In diagnostic booking ${bk.bookingCode} for ${test?.name ?? 'Diagnostic Test'} on ${bk.date} at ${bk.timeSlot} (Amount: ${formatInr(bk.amountInr)}, Turnaround: ~${test?.turnaroundHours ?? 6}h). ${fastingNote}`;
      }
      details.booking = bk;
      if (execute.createdPatient) details.createdPatient = execute.createdPatient;
    }
  } else if (
    investigate.fulfilledAsRequested &&
    execute.transactionType === 'read_only' &&
    execute.verificationPassed
  ) {
    status = 'information_provided';
    confirmed = true;
    if (understand.intent === 'existing_appointment_lookup') {
      truthfulMessage = `Retrieved ${investigate.matchedAppointments.length} appointment(s) from ${state.profile.name}.`;
    } else if (understand.intent === 'diagnostic_test_enquiry') {
      truthfulMessage = String(
        investigate.enquiryData?.summaryText ??
          'Retrieved diagnostic catalogue details.'
      );
    } else {
      truthfulMessage = `Retrieved clinic details for ${state.clinic.name}: ${state.profile.phone}, ${state.profile.address}.`;
    }
    details.enquiryData = investigate.enquiryData;
  } else if (alternatives.alternatives.length > 0) {
    status = 'alternatives_offered';
    confirmed = false;
    truthfulMessage = `${investigate.blockers.join(' ')} ${alternatives.recommendationSummary}`.trim();
    details.blockers = investigate.blockers;
    details.alternatives = alternatives.alternatives;
  } else {
    status = 'failed';
    confirmed = false;
    truthfulMessage =
      investigate.blockers.join(' ') ||
      'Request could not be fulfilled with current clinic rules and availability.';
    details.blockers = investigate.blockers;
  }

  const notification = buildNotificationPayload({
    state,
    request,
    investigate,
    execute,
    truthfulMessage,
  });

  return {
    status,
    confirmed,
    truthfulMessage,
    details,
    notification,
  };
}

/**
 * Central AI Automation Orchestration Engine.
 * Enforces the canonical 5-stage pipeline:
 *   UNDERSTAND -> INVESTIGATE -> FIND_ALTERNATIVES -> EXECUTE -> CONFIRM
 * Strictly operates over tenant-isolated clinic state without introducing
 * any parallel scheduling or patient database.
 */
export function runClinicAutomationPipeline(
  platform: PlatformState,
  request: AutomationRequest
): AutomationResponse {
  const clinicId = request.clinicId || platform.activeClinicId;
  const clinicState = projectClinicState({
    ...platform,
    activeClinicId: clinicId,
    activeBranchId: request.branchId ?? 'ALL',
  });

  const nowTs = Date.now();
  const requestId =
    request.requestId ||
    `req-${nowTs}-${Math.random().toString(36).slice(2, 6)}`;
  const idempotencyKey = request.idempotencyKey || `${requestId}-idem`;
  const stagesExecuted: AutomationStageName[] = [];

  // Stage 1: UNDERSTAND
  const understand = understandPatientRequest(request);
  stagesExecuted.push('UNDERSTAND');

  // Stage 2: INVESTIGATE
  const investigate = investigateRequest(clinicState, request, understand);
  stagesExecuted.push('INVESTIGATE');

  // Stage 3: FIND ALTERNATIVES
  const findAlternatives = findAlternativesForInvestigation(
    clinicState,
    request,
    understand,
    investigate
  );
  stagesExecuted.push('FIND_ALTERNATIVES');

  // Stage 4: EXECUTE & VERIFY
  const { nextPlatform: platformAfterExec, execute } = executeAutomationAction({
    platform,
    clinicState,
    request,
    plan: investigate.proposedPlan,
    idempotencyKey,
  });
  stagesExecuted.push('EXECUTE');

  // Stage 5: CONFIRM (strictly truthful, post-verification only)
  const confirm = buildConfirmationStage({
    state: clinicState,
    request,
    understand,
    investigate,
    alternatives: findAlternatives,
    execute,
  });
  stagesExecuted.push('CONFIRM');

  const patientLabel =
    investigate.resolvedPatient?.fullName ??
    execute.createdPatient?.fullName ??
    request.patient?.fullName?.trim() ??
    request.patient?.phone?.trim() ??
    'Walk-in / Unidentified Caller';

  const operationLog: AutomationOperationLog = {
    id: `alog-${nowTs}-${Math.random().toString(36).slice(2, 6)}`,
    clinicId: clinicState.clinic.id,
    branchId: investigate.resolvedBranchId,
    requestId,
    idempotencyKey,
    intent: understand.intent,
    channel: request.channel ?? 'structured_api',
    patientSummary: patientLabel,
    requestSummary:
      request.utteranceOrSummary?.trim() ||
      `${understand.intent} (${investigate.proposedPlan.operation})`,
    stagesExecuted: [...stagesExecuted],
    outcomeStatus: confirm.status,
    executedAction: execute.transactionType,
    createdOrUpdatedRecordId: execute.createdOrUpdatedId,
    createdOrUpdatedCode: execute.createdOrUpdatedCode,
    verificationPassed: execute.verificationPassed,
    errorMessage: execute.errorMessage ?? investigate.blockers[0],
    timestamp: new Date().toISOString(),
  };

  const finalPlatform: PlatformState = {
    ...platformAfterExec,
    automationLogs: [
      operationLog,
      ...(platformAfterExec.automationLogs ?? []),
    ].slice(0, 150),
  };

  const ok =
    confirm.status === 'confirmed' || confirm.status === 'information_provided';

  return {
    ok,
    requestId,
    idempotencyKey,
    clinicId: clinicState.clinic.id,
    intent: understand.intent,
    outcomeStatus: confirm.status,
    stagesExecuted,
    stages: {
      understand,
      investigate,
      findAlternatives,
      execute,
      confirm,
    },
    operationLog,
    nextPlatform: finalPlatform,
  };
}
