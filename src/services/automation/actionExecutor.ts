import {
  Appointment,
  ClinicState,
  DiagnosticBooking,
  HumanHandoverRequest,
  Patient,
  PhlebotomistActivity,
  PhlebotomistStatus,
  PlatformState,
} from '../../types/clinic';
import {
  formatMinutesToTime,
  parseTimeToMinutes,
} from '../../utils/phlebotomistAllocator';
import { projectClinicState } from '../../utils/tenantScope';
import { checkDoctorSlotAvailability } from './schedulingEngine';
import {
  AutomationRequest,
  ExecuteResult,
  ProposedExecutionPlan,
} from './types';

function findNextBookedForPhlebotomist(
  phlebotomistId: string,
  clinicId: string,
  bookings: DiagnosticBooking[]
): DiagnosticBooking | null {
  return (
    bookings
      .filter(
        (b) =>
          b.clinicId === clinicId &&
          b.phlebotomistId === phlebotomistId &&
          b.collectionMode === 'Home Collection' &&
          b.status === 'Booked'
      )
      .sort(
        (a, b) =>
          parseTimeToMinutes(a.timeSlot) - parseTimeToMinutes(b.timeSlot)
      )[0] ?? null
  );
}

interface ConfirmedAptInvariant {
  id: string;
  patientId: string;
  doctorId: string;
  date: string;
  timeSlot: string;
  status: Appointment['status'];
}

interface ConfirmedBookingInvariant {
  id: string;
  patientId: string;
  testId: string;
  date: string;
  timeSlot: string;
  status: DiagnosticBooking['status'];
  phlebotomistId: string | null;
}

function captureAppointmentInvariants(
  platform: PlatformState,
  clinicId: string,
  excludeId?: string
): ConfirmedAptInvariant[] {
  return platform.appointments
    .filter(
      (a) =>
        a.clinicId === clinicId &&
        a.id !== excludeId &&
        a.status !== 'Cancelled'
    )
    .map((a) => ({
      id: a.id,
      patientId: a.patientId,
      doctorId: a.doctorId,
      date: a.date,
      timeSlot: a.timeSlot,
      status: a.status,
    }));
}

function captureBookingInvariants(
  platform: PlatformState,
  clinicId: string,
  excludeId?: string
): ConfirmedBookingInvariant[] {
  return platform.diagnosticBookings
    .filter(
      (b) =>
        b.clinicId === clinicId &&
        b.id !== excludeId &&
        b.status !== 'Cancelled'
    )
    .map((b) => ({
      id: b.id,
      patientId: b.patientId,
      testId: b.testId,
      date: b.date,
      timeSlot: b.timeSlot,
      status: b.status,
      phlebotomistId: b.phlebotomistId,
    }));
}

function verifyOtherPatientsPreserved(params: {
  nextPlatform: PlatformState;
  clinicId: string;
  aptBefore: ConfirmedAptInvariant[];
  bookingBefore: ConfirmedBookingInvariant[];
  excludeAptId?: string;
  excludeBookingId?: string;
}): { ok: boolean; notes: string[] } {
  const {
    nextPlatform,
    clinicId,
    aptBefore,
    bookingBefore,
    excludeAptId,
    excludeBookingId,
  } = params;
  const notes: string[] = [];

  const aptAfter = captureAppointmentInvariants(
    nextPlatform,
    clinicId,
    excludeAptId
  );
  const aptAfterMap = new Map(aptAfter.map((a) => [a.id, a]));
  for (const prev of aptBefore) {
    const cur = aptAfterMap.get(prev.id);
    if (
      !cur ||
      cur.patientId !== prev.patientId ||
      cur.doctorId !== prev.doctorId ||
      cur.date !== prev.date ||
      cur.timeSlot !== prev.timeSlot ||
      cur.status !== prev.status
    ) {
      return {
        ok: false,
        notes: [
          `Integrity check failed: existing appointment ${prev.id} was altered unexpectedly.`,
        ],
      };
    }
  }

  const bookingAfter = captureBookingInvariants(
    nextPlatform,
    clinicId,
    excludeBookingId
  );
  const bookingAfterMap = new Map(bookingAfter.map((b) => [b.id, b]));
  for (const prev of bookingBefore) {
    const cur = bookingAfterMap.get(prev.id);
    if (
      !cur ||
      cur.patientId !== prev.patientId ||
      cur.testId !== prev.testId ||
      cur.date !== prev.date ||
      cur.timeSlot !== prev.timeSlot ||
      cur.status !== prev.status ||
      cur.phlebotomistId !== prev.phlebotomistId
    ) {
      return {
        ok: false,
        notes: [
          `Integrity check failed: existing diagnostic booking ${prev.id} was altered unexpectedly.`,
        ],
      };
    }
  }

  notes.push(
    `Preserved ${aptBefore.length} other confirmed appointment(s) and ${bookingBefore.length} other diagnostic booking(s).`
  );
  return { ok: true, notes };
}

export function executeAutomationAction(params: {
  platform: PlatformState;
  clinicState: ClinicState;
  request: AutomationRequest;
  plan: ProposedExecutionPlan;
  idempotencyKey: string;
}): { nextPlatform: PlatformState; execute: ExecuteResult } {
  const { platform, clinicState, request, plan, idempotencyKey } = params;
  const clinicId = clinicState.clinic.id;

  const excludeAptId =
    plan.operation === 'reschedule_appointment' ||
    plan.operation === 'cancel_appointment'
      ? plan.appointmentId
      : undefined;
  const excludeBookingId =
    plan.operation === 'reschedule_home_collection'
      ? plan.bookingId
      : undefined;

  const aptBefore = captureAppointmentInvariants(
    platform,
    clinicId,
    excludeAptId
  );
  const bookingBefore = captureBookingInvariants(
    platform,
    clinicId,
    excludeBookingId
  );

  const buildUnchangedResult = (
    overrides: Partial<ExecuteResult>
  ): { nextPlatform: PlatformState; execute: ExecuteResult } => ({
    nextPlatform: platform,
    execute: {
      attempted: false,
      committed: false,
      wasIdempotentReplay: false,
      transactionType: plan.operation,
      otherConfirmedAppointmentsBefore: aptBefore.length,
      otherConfirmedAppointmentsAfter: aptBefore.length,
      otherConfirmedBookingsBefore: bookingBefore.length,
      otherConfirmedBookingsAfter: bookingBefore.length,
      verificationPassed: false,
      verificationNotes: [],
      ...overrides,
    },
  });

  if (
    plan.operation === 'read_only' ||
    plan.operation === 'blocked_needs_alternatives' ||
    plan.operation === 'blocked_invalid'
  ) {
    return buildUnchangedResult({
      attempted: false,
      committed: false,
      verificationPassed: plan.operation === 'read_only',
      verificationNotes: [
        plan.operation === 'read_only'
          ? 'Read-only lookup/enquiry executed with zero clinical state mutations.'
          : 'Operation was not committed because prerequisites or slot checks were not met.',
      ],
    });
  }

  // Idempotency guard against duplicate commits
  const priorSuccess = (platform.automationLogs ?? []).find(
    (log) =>
      log.clinicId === clinicId &&
      log.idempotencyKey === idempotencyKey &&
      log.verificationPassed &&
      log.createdOrUpdatedRecordId
  );
  if (priorSuccess) {
    return buildUnchangedResult({
      attempted: true,
      committed: true,
      wasIdempotentReplay: true,
      createdOrUpdatedId: priorSuccess.createdOrUpdatedRecordId,
      createdOrUpdatedCode: priorSuccess.createdOrUpdatedCode,
      verificationPassed: true,
      verificationNotes: [
        `Idempotent replay detected for key ${idempotencyKey}; preserved existing record ${priorSuccess.createdOrUpdatedCode ?? priorSuccess.createdOrUpdatedRecordId}.`,
      ],
    });
  }

  // Explicit simulated failure safeguard: abort cleanly before mutating state
  if (request.simulateExecutionFailure) {
    return buildUnchangedResult({
      attempted: true,
      committed: false,
      errorMessage: request.simulateExecutionFailure.trim(),
      verificationPassed: false,
      verificationNotes: [
        `Transaction aborted cleanly due to execution failure: ${request.simulateExecutionFailure.trim()}. No confirmation issued and all records remain intact.`,
      ],
    });
  }

  const nowTs = Date.now();
  const suffix = Math.random().toString(36).slice(2, 5);
  const resolvedBranchId =
    plan.branchId ||
    clinicState.branches.find((b) => b.isPrimary)?.id ||
    clinicState.branches[0]?.id ||
    '';

  let workingPlatform = platform;
  let createdPatient: Patient | undefined;

  if (!plan.patientId && plan.createPatientDraft) {
    const clinicPatientCount = workingPlatform.patients.filter(
      (p) => p.clinicId === clinicId
    ).length;
    const prefix = clinicState.clinic.code.slice(-2);
    const nextNumber = 401 + clinicPatientCount + 1;
    createdPatient = {
      id: `pat-${nowTs}-${suffix}`,
      clinicId,
      primaryBranchId: resolvedBranchId,
      uhid: `${prefix}-2026-0${nextNumber}`,
      fullName: plan.createPatientDraft.fullName,
      age: plan.createPatientDraft.age,
      gender: plan.createPatientDraft.gender,
      phone: plan.createPatientDraft.phone,
      address: plan.createPatientDraft.address,
      locality: plan.createPatientDraft.locality,
      city: clinicState.profile.city,
      bloodGroup: 'Unknown',
      preferredLanguage: plan.createPatientDraft.preferredLanguage,
      emergencyContactName: 'Self / Family',
      emergencyContactPhone: plan.createPatientDraft.phone,
      registeredAt: new Date().toISOString().slice(0, 10),
      notes: 'Registered via front desk automation workflow.',
    };
    workingPlatform = {
      ...workingPlatform,
      patients: [createdPatient, ...workingPlatform.patients],
    };
  }

  const resolvedPatientId = plan.patientId ?? createdPatient?.id;

  // 1. CREATE APPOINTMENT
  if (plan.operation === 'create_appointment') {
    if (!resolvedPatientId || !plan.doctorId || !plan.date || !plan.timeSlot) {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage: 'Missing required patient, doctor, date, or time slot for appointment creation.',
        verificationPassed: false,
      });
    }

    // Re-check doctor slot availability immediately prior to commit
    const projectedPreCommit = projectClinicState({
      ...workingPlatform,
      activeClinicId: clinicId,
      activeBranchId: 'ALL',
    });
    const doctor = projectedPreCommit.doctors.find(
      (d) => d.id === plan.doctorId
    );
    const branch = projectedPreCommit.branches.find(
      (b) => b.id === (doctor?.branchId ?? resolvedBranchId)
    );
    if (!doctor) {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage: 'Selected doctor record could not be verified before commit.',
      });
    }
    const slotGuard = checkDoctorSlotAvailability(
      projectedPreCommit,
      doctor,
      branch,
      plan.date,
      plan.timeSlot
    );
    if (!slotGuard.available) {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage: slotGuard.reason ?? 'Target OPD slot is unavailable.',
      });
    }

    const clinicAptCount = workingPlatform.appointments.filter(
      (a) => a.clinicId === clinicId
    ).length;
    const nextToken = String(clinicAptCount + 1).padStart(2, '0');
    const createdApt: Appointment = {
      id: `apt-${nowTs}-${suffix}`,
      clinicId,
      branchId: doctor.branchId || resolvedBranchId,
      tokenNumber: `OPD-${nextToken}`,
      patientId: resolvedPatientId,
      doctorId: doctor.id,
      date: plan.date,
      timeSlot: plan.timeSlot,
      visitType: plan.visitType ?? clinicState.appointmentSettings.defaultVisitType,
      reason: plan.reason?.trim() || 'General OPD consultation',
      status: 'Scheduled',
      feeInr: doctor.consultationFeeInr,
      paymentStatus: plan.paymentStatus ?? 'Pending',
    };

    const nextPlatform: PlatformState = {
      ...workingPlatform,
      appointments: [createdApt, ...workingPlatform.appointments],
    };

    const persisted = nextPlatform.appointments.find(
      (a) =>
        a.id === createdApt.id &&
        a.clinicId === clinicId &&
        a.status === 'Scheduled' &&
        a.date === plan.date &&
        a.timeSlot === plan.timeSlot
    );
    const integrity = verifyOtherPatientsPreserved({
      nextPlatform,
      clinicId,
      aptBefore,
      bookingBefore,
    });

    if (!persisted || !integrity.ok) {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage:
          integrity.notes[0] ?? 'Post-commit verification failed for appointment.',
      });
    }

    return {
      nextPlatform,
      execute: {
        attempted: true,
        committed: true,
        wasIdempotentReplay: false,
        transactionType: 'create_appointment',
        createdOrUpdatedId: createdApt.id,
        createdOrUpdatedCode: createdApt.tokenNumber,
        otherConfirmedAppointmentsBefore: aptBefore.length,
        otherConfirmedAppointmentsAfter: aptBefore.length,
        otherConfirmedBookingsBefore: bookingBefore.length,
        otherConfirmedBookingsAfter: bookingBefore.length,
        verificationPassed: true,
        verificationNotes: [
          `Verified appointment ${createdApt.tokenNumber} persisted for ${createdApt.date} at ${createdApt.timeSlot}.`,
          ...integrity.notes,
        ],
        createdPatient,
        resultingAppointment: createdApt,
      },
    };
  }

  // 2. RESCHEDULE APPOINTMENT
  if (plan.operation === 'reschedule_appointment') {
    if (!plan.appointmentId || !plan.date || !plan.timeSlot) {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage: 'Missing appointment ID or target date/time for rescheduling.',
      });
    }

    const targetApt = workingPlatform.appointments.find(
      (a) => a.id === plan.appointmentId && a.clinicId === clinicId
    );
    if (!targetApt) {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage: 'Target appointment was not found in this clinic.',
      });
    }
    if (targetApt.status !== 'Scheduled' && targetApt.status !== 'Checked In') {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage: `Appointment ${targetApt.tokenNumber} has status "${targetApt.status}" and cannot be rescheduled.`,
      });
    }

    const targetDoctorId = plan.doctorId ?? targetApt.doctorId;
    const doctor = clinicState.doctors.find((d) => d.id === targetDoctorId);
    const branch = clinicState.branches.find(
      (b) => b.id === (doctor?.branchId ?? targetApt.branchId)
    );
    if (!doctor) {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage: 'Assigned doctor could not be verified in clinic directory.',
      });
    }

    const slotGuard = checkDoctorSlotAvailability(
      clinicState,
      doctor,
      branch,
      plan.date,
      plan.timeSlot,
      targetApt.id
    );
    if (!slotGuard.available) {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage: slotGuard.reason ?? 'Target reschedule slot is not available.',
      });
    }

    const updatedApt: Appointment = {
      ...targetApt,
      doctorId: doctor.id,
      branchId: doctor.branchId || targetApt.branchId,
      date: plan.date,
      timeSlot: plan.timeSlot,
      feeInr: doctor.consultationFeeInr,
    };

    const nextPlatform: PlatformState = {
      ...workingPlatform,
      appointments: workingPlatform.appointments.map((a) =>
        a.id === targetApt.id && a.clinicId === clinicId ? updatedApt : a
      ),
    };

    const persisted = nextPlatform.appointments.find(
      (a) =>
        a.id === updatedApt.id &&
        a.clinicId === clinicId &&
        a.date === plan.date &&
        a.timeSlot === plan.timeSlot
    );
    const integrity = verifyOtherPatientsPreserved({
      nextPlatform,
      clinicId,
      aptBefore,
      bookingBefore,
      excludeAptId: targetApt.id,
    });

    if (!persisted || !integrity.ok) {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage:
          integrity.notes[0] ?? 'Post-commit verification failed for reschedule.',
      });
    }

    return {
      nextPlatform,
      execute: {
        attempted: true,
        committed: true,
        wasIdempotentReplay: false,
        transactionType: 'reschedule_appointment',
        createdOrUpdatedId: updatedApt.id,
        createdOrUpdatedCode: updatedApt.tokenNumber,
        otherConfirmedAppointmentsBefore: aptBefore.length,
        otherConfirmedAppointmentsAfter: aptBefore.length,
        otherConfirmedBookingsBefore: bookingBefore.length,
        otherConfirmedBookingsAfter: bookingBefore.length,
        verificationPassed: true,
        verificationNotes: [
          `Verified appointment ${updatedApt.tokenNumber} rescheduled to ${updatedApt.date} at ${updatedApt.timeSlot}.`,
          ...integrity.notes,
        ],
        resultingAppointment: updatedApt,
      },
    };
  }

  // 3. CANCEL APPOINTMENT
  if (plan.operation === 'cancel_appointment') {
    if (!plan.appointmentId) {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage: 'Missing target appointment ID for cancellation.',
      });
    }

    const targetApt = workingPlatform.appointments.find(
      (a) => a.id === plan.appointmentId && a.clinicId === clinicId
    );
    if (!targetApt) {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage: 'Target appointment was not found in this clinic.',
      });
    }
    if (
      targetApt.status === 'Completed' ||
      targetApt.status === 'Cancelled'
    ) {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage: `Appointment ${targetApt.tokenNumber} is already "${targetApt.status}" and cannot be cancelled.`,
      });
    }

    const cancelledApt: Appointment = {
      ...targetApt,
      status: 'Cancelled',
    };

    const nextPlatform: PlatformState = {
      ...workingPlatform,
      appointments: workingPlatform.appointments.map((a) =>
        a.id === targetApt.id && a.clinicId === clinicId ? cancelledApt : a
      ),
    };

    const persisted = nextPlatform.appointments.find(
      (a) =>
        a.id === cancelledApt.id &&
        a.clinicId === clinicId &&
        a.status === 'Cancelled'
    );
    const integrity = verifyOtherPatientsPreserved({
      nextPlatform,
      clinicId,
      aptBefore,
      bookingBefore,
      excludeAptId: targetApt.id,
    });

    if (!persisted || !integrity.ok) {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage:
          integrity.notes[0] ?? 'Post-commit verification failed for cancellation.',
      });
    }

    return {
      nextPlatform,
      execute: {
        attempted: true,
        committed: true,
        wasIdempotentReplay: false,
        transactionType: 'cancel_appointment',
        createdOrUpdatedId: cancelledApt.id,
        createdOrUpdatedCode: cancelledApt.tokenNumber,
        otherConfirmedAppointmentsBefore: aptBefore.length,
        otherConfirmedAppointmentsAfter: aptBefore.length,
        otherConfirmedBookingsBefore: bookingBefore.length,
        otherConfirmedBookingsAfter: bookingBefore.length,
        verificationPassed: true,
        verificationNotes: [
          `Verified appointment ${cancelledApt.tokenNumber} updated to Cancelled.`,
          ...integrity.notes,
        ],
        resultingAppointment: cancelledApt,
      },
    };
  }

  // 4. CREATE DIAGNOSTIC BOOKING (Walk-In Centre or Home Collection)
  if (plan.operation === 'create_diagnostic_booking') {
    if (
      !resolvedPatientId ||
      !plan.testId ||
      !plan.date ||
      !plan.timeSlot ||
      !plan.collectionMode
    ) {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage: 'Missing required patient, test, date, time slot, or collection mode.',
      });
    }

    if (plan.collectionMode === 'Home Collection' && !plan.phlebotomistId) {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage:
          'Home Collection booking cannot be confirmed without an assigned feasible phlebotomist.',
      });
    }

    const clinicBookingCount = workingPlatform.diagnosticBookings.filter(
      (b) => b.clinicId === clinicId
    ).length;
    const nextCode = 2041 + clinicBookingCount;
    const createdBooking: DiagnosticBooking = {
      id: `diag-${nowTs}-${suffix}`,
      clinicId,
      branchId: resolvedBranchId,
      bookingCode: `DX-${nextCode}`,
      patientId: resolvedPatientId,
      testId: plan.testId,
      date: plan.date,
      timeSlot: plan.timeSlot,
      collectionMode: plan.collectionMode,
      address: plan.address ?? '',
      locality: plan.locality ?? '',
      phlebotomistId: plan.phlebotomistId ?? null,
      status: 'Booked',
      amountInr: plan.feeOrAmountInr ?? 0,
      paymentStatus: plan.paymentStatus ?? 'Pending',
      allocationExplanation: plan.allocationExplanation,
    };

    const updatedPhlebotomists = createdBooking.phlebotomistId
      ? workingPlatform.phlebotomists.map((phl) =>
          phl.id === createdBooking.phlebotomistId &&
          phl.clinicId === clinicId &&
          phl.status === 'Available' &&
          !phl.activeBookingId
            ? {
                ...phl,
                status: 'Assigned' as PhlebotomistStatus,
                currentActivity: 'Booking Assigned' as PhlebotomistActivity,
                locationUpdatesActive: false,
                activeBookingId: createdBooking.id,
                expectedAvailableAt: formatMinutesToTime(
                  parseTimeToMinutes(createdBooking.timeSlot) +
                    clinicState.allocationSettings.collectionDurationMinutes
                ),
              }
            : phl
        )
      : workingPlatform.phlebotomists;

    const nextPlatform: PlatformState = {
      ...workingPlatform,
      diagnosticBookings: [createdBooking, ...workingPlatform.diagnosticBookings],
      phlebotomists: updatedPhlebotomists,
    };

    const persisted = nextPlatform.diagnosticBookings.find(
      (b) =>
        b.id === createdBooking.id &&
        b.clinicId === clinicId &&
        b.status === 'Booked' &&
        b.phlebotomistId === createdBooking.phlebotomistId
    );
    const integrity = verifyOtherPatientsPreserved({
      nextPlatform,
      clinicId,
      aptBefore,
      bookingBefore,
    });

    if (!persisted || !integrity.ok) {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage:
          integrity.notes[0] ?? 'Post-commit verification failed for diagnostic booking.',
      });
    }

    return {
      nextPlatform,
      execute: {
        attempted: true,
        committed: true,
        wasIdempotentReplay: false,
        transactionType: 'create_diagnostic_booking',
        createdOrUpdatedId: createdBooking.id,
        createdOrUpdatedCode: createdBooking.bookingCode,
        otherConfirmedAppointmentsBefore: aptBefore.length,
        otherConfirmedAppointmentsAfter: aptBefore.length,
        otherConfirmedBookingsBefore: bookingBefore.length,
        otherConfirmedBookingsAfter: bookingBefore.length,
        verificationPassed: true,
        verificationNotes: [
          `Verified diagnostic booking ${createdBooking.bookingCode} (${createdBooking.collectionMode}) on ${createdBooking.date} at ${createdBooking.timeSlot}.`,
          ...integrity.notes,
        ],
        createdPatient,
        resultingBooking: createdBooking,
      },
    };
  }

  // 5. RESCHEDULE HOME COLLECTION
  if (plan.operation === 'reschedule_home_collection') {
    if (
      !plan.bookingId ||
      !plan.timeSlot ||
      !plan.phlebotomistId ||
      !plan.allocationExplanation
    ) {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage:
          'Home collection reschedule requires a valid booking, feasible time slot, and assigned phlebotomist.',
      });
    }

    const existingBooking = workingPlatform.diagnosticBookings.find(
      (b) => b.id === plan.bookingId && b.clinicId === clinicId
    );
    if (!existingBooking || existingBooking.status !== 'Booked') {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage:
          'Target home collection booking is not in Booked status and cannot be rescheduled.',
      });
    }

    const targetDate = plan.date ?? existingBooking.date;
    const updatedBooking: DiagnosticBooking = {
      ...existingBooking,
      date: targetDate,
      timeSlot: plan.timeSlot,
      phlebotomistId: plan.phlebotomistId,
      allocationExplanation: plan.allocationExplanation,
    };

    const updatedBookings = workingPlatform.diagnosticBookings.map((b) =>
      b.id === existingBooking.id && b.clinicId === clinicId
        ? updatedBooking
        : b
    );

    const updatedPhlebotomists = workingPlatform.phlebotomists.map((phl) => {
      if (phl.clinicId !== clinicId) return phl;
      if (
        phl.activeBookingId === existingBooking.id &&
        phl.id !== plan.phlebotomistId
      ) {
        const fallback = findNextBookedForPhlebotomist(
          phl.id,
          clinicId,
          updatedBookings
        );
        if (fallback) {
          return {
            ...phl,
            status: 'Assigned' as PhlebotomistStatus,
            currentActivity: 'Booking Assigned' as PhlebotomistActivity,
            locationUpdatesActive: false,
            activeBookingId: fallback.id,
            expectedAvailableAt: formatMinutesToTime(
              parseTimeToMinutes(fallback.timeSlot) +
                clinicState.allocationSettings.collectionDurationMinutes
            ),
          };
        }
        return {
          ...phl,
          status: 'Available' as PhlebotomistStatus,
          currentActivity: 'Available' as PhlebotomistActivity,
          locationUpdatesActive: false,
          activeBookingId: null,
          expectedAvailableAt:
            clinicState.allocationSettings.simulatedCurrentTime,
        };
      }
      if (
        phl.id === plan.phlebotomistId &&
        phl.status === 'Available' &&
        !phl.activeBookingId
      ) {
        return {
          ...phl,
          status: 'Assigned' as PhlebotomistStatus,
          currentActivity: 'Booking Assigned' as PhlebotomistActivity,
          locationUpdatesActive: false,
          activeBookingId: existingBooking.id,
          expectedAvailableAt: formatMinutesToTime(
            parseTimeToMinutes(plan.timeSlot!) +
              clinicState.allocationSettings.collectionDurationMinutes
          ),
        };
      }
      return phl;
    });

    const nextPlatform: PlatformState = {
      ...workingPlatform,
      diagnosticBookings: updatedBookings,
      phlebotomists: updatedPhlebotomists,
    };

    const persisted = nextPlatform.diagnosticBookings.find(
      (b) =>
        b.id === updatedBooking.id &&
        b.clinicId === clinicId &&
        b.timeSlot === plan.timeSlot &&
        b.phlebotomistId === plan.phlebotomistId
    );
    const integrity = verifyOtherPatientsPreserved({
      nextPlatform,
      clinicId,
      aptBefore,
      bookingBefore,
      excludeBookingId: existingBooking.id,
    });

    if (!persisted || !integrity.ok) {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage:
          integrity.notes[0] ?? 'Post-commit verification failed for home collection reschedule.',
      });
    }

    return {
      nextPlatform,
      execute: {
        attempted: true,
        committed: true,
        wasIdempotentReplay: false,
        transactionType: 'reschedule_home_collection',
        createdOrUpdatedId: updatedBooking.id,
        createdOrUpdatedCode: updatedBooking.bookingCode,
        otherConfirmedAppointmentsBefore: aptBefore.length,
        otherConfirmedAppointmentsAfter: aptBefore.length,
        otherConfirmedBookingsBefore: bookingBefore.length,
        otherConfirmedBookingsAfter: bookingBefore.length,
        verificationPassed: true,
        verificationNotes: [
          `Verified home collection ${updatedBooking.bookingCode} rescheduled to ${updatedBooking.date} at ${updatedBooking.timeSlot} with ${plan.allocationExplanation.selectedPhlebotomistName}.`,
          ...integrity.notes,
        ],
        resultingBooking: updatedBooking,
      },
    };
  }

  // 6. CREATE STAFF HANDOVER REQUEST
  if (plan.operation === 'create_handover') {
    const nowIso = new Date().toISOString();
    const handover: HumanHandoverRequest = {
      id: `hnd-${nowTs}-${suffix}`,
      clinicId,
      branchId: resolvedBranchId,
      sourceFlow: plan.handoverSourceFlow ?? 'appointment',
      patientName:
        clinicState.patients.find((p) => p.id === plan.patientId)?.fullName ??
        request.patient?.fullName?.trim() ??
        'Patient',
      patientPhone:
        clinicState.patients.find((p) => p.id === plan.patientId)?.phone ??
        request.patient?.phone?.trim() ??
        clinicState.profile.phone,
      requestedDetails:
        plan.handoverDetails?.trim() ||
        request.utteranceOrSummary?.trim() ||
        'Front-desk staff assistance requested.',
      failureReason:
        plan.handoverFailureReason?.trim() ||
        'Automated desk escalated request to human clinic staff.',
      recommendedAction: plan.recommendedAction ?? 'Staff Handover',
      idempotencyKey,
      status: 'Pending Staff Action',
      createdAt: nowIso,
      createdBy: 'Automation Engine',
    };

    const nextPlatform: PlatformState = {
      ...workingPlatform,
      integrationHandovers: [
        handover,
        ...(workingPlatform.integrationHandovers ?? []),
      ],
    };

    const persisted = nextPlatform.integrationHandovers.find(
      (h) => h.id === handover.id && h.clinicId === clinicId
    );
    const integrity = verifyOtherPatientsPreserved({
      nextPlatform,
      clinicId,
      aptBefore,
      bookingBefore,
    });

    if (!persisted || !integrity.ok) {
      return buildUnchangedResult({
        attempted: true,
        committed: false,
        errorMessage: 'Failed to verify staff handover creation.',
      });
    }

    return {
      nextPlatform,
      execute: {
        attempted: true,
        committed: true,
        wasIdempotentReplay: false,
        transactionType: 'create_handover',
        createdOrUpdatedId: handover.id,
        createdOrUpdatedCode: handover.id,
        otherConfirmedAppointmentsBefore: aptBefore.length,
        otherConfirmedAppointmentsAfter: aptBefore.length,
        otherConfirmedBookingsBefore: bookingBefore.length,
        otherConfirmedBookingsAfter: bookingBefore.length,
        verificationPassed: true,
        verificationNotes: [
          `Verified handover ticket ${handover.id} logged for ${handover.recommendedAction}.`,
          ...integrity.notes,
        ],
        createdPatient,
        resultingHandover: handover,
      },
    };
  }

  return buildUnchangedResult({
    attempted: false,
    committed: false,
    errorMessage: `Unsupported execution plan "${plan.operation}".`,
  });
}
