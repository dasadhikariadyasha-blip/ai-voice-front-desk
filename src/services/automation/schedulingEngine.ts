import { TODAY_ISO } from '../../data/seedData';
import {
  Appointment,
  ClinicBranch,
  ClinicState,
  DayOfWeek,
  Doctor,
  Patient,
  WorkingDayConfig,
} from '../../types/clinic';
import { generateTimeSlots } from '../../utils/formatters';
import { parseTimeToMinutes } from '../../utils/phlebotomistAllocator';
import { AlternativeOption, AutomationPatientInput, AutomationRequest } from './types';

const DAY_NAMES: DayOfWeek[] = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export interface ParsedCalendarDate {
  iso: string;
  dayOfWeek: DayOfWeek;
  daysFromToday: number;
}

export function parseCalendarDate(dateStr?: string): ParsedCalendarDate | null {
  if (!dateStr) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(year, month - 1, day);
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day
  ) {
    return null;
  }

  const todayMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(TODAY_ISO);
  let daysFromToday = 0;
  if (todayMatch) {
    const todayDt = new Date(
      Number(todayMatch[1]),
      Number(todayMatch[2]) - 1,
      Number(todayMatch[3])
    );
    daysFromToday = Math.round(
      (dt.getTime() - todayDt.getTime()) / (1000 * 60 * 60 * 24)
    );
  }

  return {
    iso: dateStr.trim(),
    dayOfWeek: DAY_NAMES[dt.getDay()],
    daysFromToday,
  };
}

export function isValidTimeSlot(timeSlot?: string): boolean {
  if (!timeSlot) return false;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeSlot.trim());
  return Boolean(match);
}

export function addDaysToIso(isoDate: string, daysToAdd: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const dt = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]) + daysToAdd
  );
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function checkDateRules(
  state: ClinicState,
  dateStr?: string
): { ok: boolean; parsed?: ParsedCalendarDate; reason?: string } {
  const parsed = parseCalendarDate(dateStr);
  if (!parsed) {
    return {
      ok: false,
      reason: `Invalid or missing date "${dateStr ?? ''}". Expected YYYY-MM-DD format.`,
    };
  }
  if (parsed.daysFromToday < 0) {
    return {
      ok: false,
      parsed,
      reason: `Requested date (${parsed.iso}) is in the past relative to ${TODAY_ISO}.`,
    };
  }
  if (parsed.daysFromToday === 0 && !state.appointmentSettings.allowSameDayBooking) {
    return {
      ok: false,
      parsed,
      reason: 'Same-day booking is disabled in clinic appointment settings.',
    };
  }
  if (parsed.daysFromToday > state.appointmentSettings.maxAdvanceBookingDays) {
    return {
      ok: false,
      parsed,
      reason: `Requested date (${parsed.iso}) exceeds maximum advance booking window of ${state.appointmentSettings.maxAdvanceBookingDays} day(s).`,
    };
  }
  return { ok: true, parsed };
}

export function isWithinOperatingHours(
  workingHours: WorkingDayConfig[],
  dayOfWeek: DayOfWeek,
  timeSlot: string,
  durationMinutes: number
): { ok: boolean; reason?: string } {
  if (!isValidTimeSlot(timeSlot)) {
    return { ok: false, reason: `Invalid time format "${timeSlot}". Use HH:MM.` };
  }
  const dayConfig = workingHours.find((d) => d.day === dayOfWeek);
  if (!dayConfig || !dayConfig.isOpen) {
    return {
      ok: false,
      reason: `Clinic/branch is closed on ${dayOfWeek}.`,
    };
  }

  const slotStart = parseTimeToMinutes(timeSlot);
  const slotEnd = slotStart + durationMinutes;
  const openMin = parseTimeToMinutes(dayConfig.openTime);
  const closeMin = parseTimeToMinutes(dayConfig.closeTime);

  if (slotStart < openMin || slotEnd > closeMin) {
    return {
      ok: false,
      reason: `Requested time ${timeSlot} falls outside operating hours (${dayConfig.openTime} – ${dayConfig.closeTime}) on ${dayOfWeek}.`,
    };
  }

  if (dayConfig.breakStart && dayConfig.breakEnd) {
    const breakStart = parseTimeToMinutes(dayConfig.breakStart);
    const breakEnd = parseTimeToMinutes(dayConfig.breakEnd);
    if (slotStart < breakEnd && slotEnd > breakStart) {
      return {
        ok: false,
        reason: `Requested time ${timeSlot} overlaps the clinic break window (${dayConfig.breakStart} – ${dayConfig.breakEnd}).`,
      };
    }
  }

  return { ok: true };
}

export function normalizePhone(phone?: string): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function findMatchingPatient(
  state: ClinicState,
  input?: AutomationPatientInput
): Patient | null {
  if (!input) return null;
  if (input.patientId) {
    const byId = state.patients.find((p) => p.id === input.patientId);
    if (byId) return byId;
  }
  if (input.uhid) {
    const uNeedle = input.uhid.trim().toLowerCase();
    const byUhid = state.patients.find((p) => p.uhid.toLowerCase() === uNeedle);
    if (byUhid) return byUhid;
  }
  const phoneDigits = normalizePhone(input.phone);
  const nameNeedle = input.fullName?.trim().toLowerCase();

  if (phoneDigits && nameNeedle) {
    const exactBoth = state.patients.find(
      (p) =>
        normalizePhone(p.phone) === phoneDigits &&
        p.fullName.toLowerCase() === nameNeedle
    );
    if (exactBoth) return exactBoth;
  }

  if (phoneDigits.length >= 10) {
    const byPhone = state.patients.find(
      (p) => normalizePhone(p.phone) === phoneDigits
    );
    if (byPhone) return byPhone;
  }

  if (nameNeedle) {
    const byExactName = state.patients.find(
      (p) => p.fullName.toLowerCase() === nameNeedle
    );
    if (byExactName) return byExactName;
    const byPartial = state.patients.find((p) =>
      p.fullName.toLowerCase().includes(nameNeedle)
    );
    if (byPartial) return byPartial;
  }

  return null;
}

export function findMatchingDoctors(
  state: ClinicState,
  request: AutomationRequest
): Doctor[] {
  const branchFiltered = request.branchId
    ? state.doctors.filter((d) => d.branchId === request.branchId)
    : state.doctors;
  const pool = branchFiltered.length > 0 ? branchFiltered : state.doctors;

  if (request.doctorId) {
    const exact = state.doctors.filter((d) => d.id === request.doctorId);
    if (exact.length > 0) return exact;
  }

  if (request.doctorName) {
    const needle = request.doctorName.trim().toLowerCase();
    const matches = pool.filter(
      (d) =>
        d.name.toLowerCase().includes(needle) ||
        d.code.toLowerCase() === needle
    );
    if (matches.length > 0) return matches;
    // Search across all branches in the clinic if not found in requested branch
    const clinicWide = state.doctors.filter(
      (d) =>
        d.name.toLowerCase().includes(needle) ||
        d.code.toLowerCase() === needle
    );
    if (clinicWide.length > 0) return clinicWide;
    return [];
  }

  if (request.specialization) {
    const specNeedle = request.specialization.trim().toLowerCase();
    const matches = pool.filter((d) =>
      d.specialization.toLowerCase().includes(specNeedle)
    );
    if (matches.length > 0) return matches;
    return state.doctors.filter((d) =>
      d.specialization.toLowerCase().includes(specNeedle)
    );
  }

  return [];
}

export interface SlotAvailabilityResult {
  available: boolean;
  reason?: string;
}

export function checkDoctorSlotAvailability(
  state: ClinicState,
  doctor: Doctor,
  branch: ClinicBranch | undefined,
  dateStr: string,
  timeSlot: string,
  excludeAppointmentId?: string
): SlotAvailabilityResult {
  if (!state.clinic.capabilities.doctorConsultations) {
    return {
      available: false,
      reason: 'Doctor consultations are not enabled in this clinic configuration.',
    };
  }

  const dateRule = checkDateRules(state, dateStr);
  if (!dateRule.ok || !dateRule.parsed) {
    return { available: false, reason: dateRule.reason };
  }

  if (!isValidTimeSlot(timeSlot)) {
    return {
      available: false,
      reason: `Invalid or missing time slot "${timeSlot}". Expected HH:MM format.`,
    };
  }

  if (doctor.status === 'On Leave') {
    return {
      available: false,
      reason: `${doctor.name} (${doctor.specialization}) is currently marked On Leave.`,
    };
  }

  if (!doctor.workingDays.includes(dateRule.parsed.dayOfWeek)) {
    return {
      available: false,
      reason: `${doctor.name} does not hold OPD on ${dateRule.parsed.dayOfWeek} (working days: ${doctor.workingDays.join(', ')}).`,
    };
  }

  const slotDuration =
    doctor.slotDurationMinutes || state.appointmentSettings.slotDurationMinutes;
  const workingHours = branch?.operatingHours ?? state.workingHours;
  const branchHoursCheck = isWithinOperatingHours(
    workingHours,
    dateRule.parsed.dayOfWeek,
    timeSlot,
    slotDuration
  );
  if (!branchHoursCheck.ok) {
    return { available: false, reason: branchHoursCheck.reason };
  }

  const slotStart = parseTimeToMinutes(timeSlot);
  const slotEnd = slotStart + slotDuration;
  const opdStart = parseTimeToMinutes(doctor.opdStartTime);
  const opdEnd = parseTimeToMinutes(doctor.opdEndTime);

  if (slotStart < opdStart || slotEnd > opdEnd) {
    return {
      available: false,
      reason: `Requested time ${timeSlot} is outside ${doctor.name}'s OPD hours (${doctor.opdStartTime} – ${doctor.opdEndTime}).`,
    };
  }

  // Same-day cutoff check relative to simulated clock when available
  if (dateRule.parsed.daysFromToday === 0) {
    const nowMin = parseTimeToMinutes(
      state.allocationSettings.simulatedCurrentTime
    );
    if (slotStart < nowMin) {
      return {
        available: false,
        reason: `Requested slot ${timeSlot} has already passed relative to current clinic time (${state.allocationSettings.simulatedCurrentTime}).`,
      };
    }
  }

  const conflicting = state.appointments.find((apt) => {
    if (apt.id === excludeAppointmentId) return false;
    if (apt.doctorId !== doctor.id) return false;
    if (apt.date !== dateStr) return false;
    if (apt.status === 'Cancelled') return false;
    const exStart = parseTimeToMinutes(apt.timeSlot);
    const exEnd = exStart + slotDuration;
    return slotStart < exEnd && slotEnd > exStart;
  });

  if (conflicting) {
    return {
      available: false,
      reason: `${doctor.name} already has a confirmed booking (${conflicting.tokenNumber} at ${conflicting.timeSlot}) on ${dateStr}.`,
    };
  }

  return { available: true };
}

export function findDoctorAlternativeSlots(params: {
  state: ClinicState;
  doctor: Doctor | null;
  specializationHint?: string;
  dateStr: string;
  requestedTimeSlot?: string;
  excludeAppointmentId?: string;
  maxOptions?: number;
}): AlternativeOption[] {
  const {
    state,
    doctor,
    specializationHint,
    dateStr,
    requestedTimeSlot,
    excludeAppointmentId,
    maxOptions = 5,
  } = params;

  const branchMap = new Map(state.branches.map((b) => [b.id, b]));
  const options: AlternativeOption[] = [];
  const targetMinutes = isValidTimeSlot(requestedTimeSlot)
    ? parseTimeToMinutes(requestedTimeSlot!)
    : parseTimeToMinutes(state.allocationSettings.simulatedCurrentTime);

  const collectForDoctorOnDate = (
    doc: Doctor,
    targetDate: string,
    kind: AlternativeOption['kind'],
    limit: number
  ) => {
    const branch = branchMap.get(doc.branchId);
    const duration =
      doc.slotDurationMinutes || state.appointmentSettings.slotDurationMinutes;
    const rawSlots = generateTimeSlots(
      doc.opdStartTime,
      doc.opdEndTime,
      duration,
      state.appointmentSettings.bufferMinutes
    );

    const validSlots = rawSlots
      .filter((slot) => slot !== requestedTimeSlot || doc.id !== doctor?.id || targetDate !== dateStr)
      .filter(
        (slot) =>
          checkDoctorSlotAvailability(
            state,
            doc,
            branch,
            targetDate,
            slot,
            excludeAppointmentId
          ).available
      )
      .sort(
        (a, b) =>
          Math.abs(parseTimeToMinutes(a) - targetMinutes) -
          Math.abs(parseTimeToMinutes(b) - targetMinutes)
      );

    for (const slot of validSlots.slice(0, limit)) {
      options.push({
        kind,
        label: `${doc.name} (${doc.specialization}) on ${targetDate} at ${slot} — ${branch?.name ?? 'Main Clinic'} (₹${doc.consultationFeeInr})`,
        branchId: doc.branchId,
        branchName: branch?.name,
        date: targetDate,
        timeSlot: slot,
        doctorId: doc.id,
        doctorName: doc.name,
        consultationFeeInr: doc.consultationFeeInr,
      });
    }
  };

  if (doctor && doctor.status !== 'On Leave') {
    collectForDoctorOnDate(doctor, dateStr, 'appointment_slot', 3);

    // If no slots on requested date, search upcoming working days within window
    if (options.length === 0) {
      const baseParsed = parseCalendarDate(dateStr) ?? parseCalendarDate(TODAY_ISO);
      const startIso = baseParsed?.iso ?? TODAY_ISO;
      const maxDays = Math.min(state.appointmentSettings.maxAdvanceBookingDays, 7);
      for (let offset = 1; offset <= maxDays && options.length < 3; offset++) {
        const nextIso = addDaysToIso(startIso, offset);
        collectForDoctorOnDate(doctor, nextIso, 'appointment_slot', 2);
      }
    }
  }

  // Explore other active doctors with the same specialization (or requested specialization)
  const spec =
    doctor?.specialization ?? specializationHint?.trim() ?? '';
  if (spec) {
    const peers = state.doctors.filter(
      (d) =>
        d.id !== doctor?.id &&
        d.status !== 'On Leave' &&
        d.specialization.toLowerCase().includes(spec.toLowerCase())
    );
    for (const peer of peers) {
      if (options.length >= maxOptions) break;
      collectForDoctorOnDate(peer, dateStr, 'alternate_doctor', 2);
    }
  }

  // If still empty and original doctor was On Leave without a same-specialization peer, look for General/Family Medicine physicians
  if (options.length === 0) {
    const generalDocs = state.doctors.filter(
      (d) =>
        d.id !== doctor?.id &&
        d.status !== 'On Leave' &&
        (d.specialization.toLowerCase().includes('general') ||
          d.specialization.toLowerCase().includes('family'))
    );
    for (const gDoc of generalDocs) {
      if (options.length >= maxOptions) break;
      collectForDoctorOnDate(gDoc, dateStr, 'alternate_doctor', 2);
    }
  }

  return options.slice(0, maxOptions);
}

export function lookupPatientAppointments(
  state: ClinicState,
  request: AutomationRequest,
  resolvedPatient: Patient | null
): Appointment[] {
  if (request.appointmentId) {
    const exact = state.appointments.find(
      (a) => a.id === request.appointmentId
    );
    return exact ? [exact] : [];
  }

  if (request.tokenNumber) {
    const tNeedle = request.tokenNumber.trim().toLowerCase();
    const byToken = state.appointments.filter(
      (a) => a.tokenNumber.toLowerCase() === tNeedle
    );
    if (byToken.length > 0) return byToken;
  }

  if (resolvedPatient) {
    return state.appointments.filter((a) => a.patientId === resolvedPatient.id);
  }

  return [];
}
