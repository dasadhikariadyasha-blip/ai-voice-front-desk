import { AutomationIntent } from '../../types/clinic';
import { AutomationRequest, UnderstandResult } from './types';

const SUPPORTED_INTENTS: readonly AutomationIntent[] = [
  'new_doctor_appointment',
  'existing_appointment_lookup',
  'appointment_rescheduling',
  'appointment_cancellation',
  'diagnostic_test_enquiry',
  'diagnostic_booking',
  'home_sample_collection_booking',
  'home_collection_rescheduling',
  'general_clinic_enquiry',
  'callback_or_staff_handover',
];

const CLINICAL_OR_OUT_OF_SCOPE_PATTERNS: Array<{
  pattern: RegExp;
  reason: string;
}> = [
  {
    pattern:
      /\b(chest pain|breathlessness|unconscious|stroke|seizure|heavy bleeding|emergency|ambulance|suicide|overdose)\b/i,
    reason:
      'Urgent clinical symptoms or emergency request requires immediate human staff triage.',
  },
  {
    pattern:
      /\b(prescribe|prescription refill|medicine dosage|diagnose my|medical advice|interpret my report)\b/i,
    reason:
      'Clinical diagnosis, prescription changes, and report interpretation must be handled by clinic staff or a doctor.',
  },
  {
    pattern:
      /\b(refund|insurance claim|billing dispute|legal|complaint|supervisor|speak to (a )?(human|person|receptionist|staff|agent))\b/i,
    reason:
      'Billing disputes, complaints, or direct staff requests require human front-desk handover.',
  },
];

function isSupportedIntent(value: string): value is AutomationIntent {
  return (SUPPORTED_INTENTS as readonly string[]).includes(value);
}

function normalizePhoneDigits(phone?: string): string | undefined {
  if (!phone) return undefined;
  const digits = phone.replace(/\D/g, '');
  if (!digits) return undefined;
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function understandPatientRequest(
  request: AutomationRequest
): UnderstandResult {
  const notes: string[] = [];
  const text = (request.utteranceOrSummary ?? '').trim();

  const tokenMatch = text.match(/\bOPD-\d+\b/i);
  const bookingCodeMatch = text.match(/\bDX-\d+\b/i);

  const normalizedEntities = {
    phoneDigits: normalizePhoneDigits(request.patient?.phone),
    date: request.date?.trim() || undefined,
    timeSlot: request.timeSlot?.trim() || undefined,
    newDate: request.newDate?.trim() || undefined,
    newTimeSlot: request.newTimeSlot?.trim() || undefined,
    tokenNumber: request.tokenNumber?.trim() || tokenMatch?.[0]?.toUpperCase(),
    bookingCode:
      request.bookingCode?.trim() || bookingCodeMatch?.[0]?.toUpperCase(),
    doctorQuery:
      request.doctorName?.trim() ||
      request.specialization?.trim() ||
      undefined,
    testQuery:
      request.testName?.trim() || request.testCode?.trim() || undefined,
    locality:
      request.locality?.trim() || request.patient?.locality?.trim() || undefined,
  };

  // 1. Explicit safety / triage / unsupported escalation checks
  if (request.requiresClinicalTriage) {
    notes.push('Request flagged for clinical triage; routing to human handover.');
    return {
      intent: 'callback_or_staff_handover',
      confidence: 'high',
      normalizedEntities,
      requiresHandover: true,
      handoverTriggerReason:
        request.handoverReason?.trim() ||
        'Clinical triage required — automated desk cannot provide medical advice.',
      notes,
    };
  }

  if (request.unsupportedReason) {
    notes.push(
      `Unsupported request reason provided: ${request.unsupportedReason}`
    );
    return {
      intent: 'callback_or_staff_handover',
      confidence: 'high',
      normalizedEntities,
      requiresHandover: true,
      handoverTriggerReason: request.unsupportedReason.trim(),
      notes,
    };
  }

  if (text) {
    for (const rule of CLINICAL_OR_OUT_OF_SCOPE_PATTERNS) {
      if (rule.pattern.test(text)) {
        notes.push(`Safety filter matched: ${rule.reason}`);
        return {
          intent: 'callback_or_staff_handover',
          confidence: 'high',
          normalizedEntities,
          requiresHandover: true,
          handoverTriggerReason: rule.reason,
          notes,
        };
      }
    }
  }

  // 2. Explicit declared intent check
  if (request.declaredIntent) {
    if (isSupportedIntent(request.declaredIntent)) {
      notes.push(`Recognized explicit intent "${request.declaredIntent}".`);
      return {
        intent: request.declaredIntent,
        confidence: 'high',
        normalizedEntities,
        requiresHandover: request.declaredIntent === 'callback_or_staff_handover',
        handoverTriggerReason:
          request.declaredIntent === 'callback_or_staff_handover'
            ? request.handoverReason?.trim() ||
              text ||
              'Patient requested callback or staff assistance.'
            : undefined,
        notes,
      };
    }

    notes.push(
      `Unrecognized declared intent "${request.declaredIntent}"; escalating to human handover.`
    );
    return {
      intent: 'callback_or_staff_handover',
      confidence: 'low',
      normalizedEntities,
      requiresHandover: true,
      handoverTriggerReason: `Unsupported request type "${request.declaredIntent}" requires front-desk staff review.`,
      notes,
    };
  }

  // 3. Deterministic structured & keyword intent inference
  if (
    request.bookingId ||
    normalizedEntities.bookingCode ||
    /\b(home collection|sample collection|phlebotomist)\b/i.test(text)
  ) {
    if (
      /\breschedul|earlier|move|change time|postpone\b/i.test(text) ||
      Boolean(request.newTimeSlot)
    ) {
      notes.push('Inferred intent "home_collection_rescheduling" from booking reference and time change.');
      return {
        intent: 'home_collection_rescheduling',
        confidence: 'high',
        normalizedEntities,
        requiresHandover: false,
        notes,
      };
    }

    if (
      request.collectionMode === 'Home Collection' ||
      /\b(home collection|home sample|visit home|collect from home|phlebotomist)\b/i.test(
        text
      )
    ) {
      notes.push('Inferred intent "home_sample_collection_booking".');
      return {
        intent: 'home_sample_collection_booking',
        confidence: 'high',
        normalizedEntities,
        requiresHandover: false,
        notes,
      };
    }
  }

  if (
    request.appointmentId ||
    normalizedEntities.tokenNumber ||
    /\b(appointment|opd|token)\b/i.test(text)
  ) {
    if (/\bcancel\b/i.test(text)) {
      notes.push('Inferred intent "appointment_cancellation".');
      return {
        intent: 'appointment_cancellation',
        confidence: 'high',
        normalizedEntities,
        requiresHandover: false,
        notes,
      };
    }
    if (
      /\breschedul|move|postpone|prepone|change slot|change time\b/i.test(
        text
      ) ||
      Boolean(request.newTimeSlot || request.newDate)
    ) {
      notes.push('Inferred intent "appointment_rescheduling".');
      return {
        intent: 'appointment_rescheduling',
        confidence: 'high',
        normalizedEntities,
        requiresHandover: false,
        notes,
      };
    }
    if (
      /\b(lookup|check|status|when is|details|find my|existing)\b/i.test(text) ||
      Boolean(request.appointmentId || normalizedEntities.tokenNumber)
    ) {
      notes.push('Inferred intent "existing_appointment_lookup".');
      return {
        intent: 'existing_appointment_lookup',
        confidence: 'high',
        normalizedEntities,
        requiresHandover: false,
        notes,
      };
    }
  }

  if (
    request.testId ||
    request.testCode ||
    request.testName ||
    /\b(test|lab|blood|cbc|hba1c|lipid|thyroid|ecg|ultrasound|panel|fasting|diagnostic)\b/i.test(
      text
    )
  ) {
    if (
      /\b(book|schedule|need a|appointment for test|order)\b/i.test(text) ||
      Boolean(request.date && request.timeSlot)
    ) {
      if (request.collectionMode === 'Home Collection') {
        notes.push('Inferred intent "home_sample_collection_booking".');
        return {
          intent: 'home_sample_collection_booking',
          confidence: 'high',
          normalizedEntities,
          requiresHandover: false,
          notes,
        };
      }
      notes.push('Inferred intent "diagnostic_booking".');
      return {
        intent: 'diagnostic_booking',
        confidence: 'high',
        normalizedEntities,
        requiresHandover: false,
        notes,
      };
    }

    notes.push('Inferred intent "diagnostic_test_enquiry".');
    return {
      intent: 'diagnostic_test_enquiry',
      confidence: 'medium',
      normalizedEntities,
      requiresHandover: false,
      notes,
    };
  }

  if (
    request.doctorId ||
    request.doctorName ||
    request.specialization ||
    /\b(book|doctor|consultation|opd|visit|see dr)\b/i.test(text)
  ) {
    notes.push('Inferred intent "new_doctor_appointment".');
    return {
      intent: 'new_doctor_appointment',
      confidence: 'high',
      normalizedEntities,
      requiresHandover: false,
      notes,
    };
  }

  if (
    request.enquiryTopic ||
    /\b(hours|timing|open|close|address|location|branch|phone|contact|services|greeting)\b/i.test(
      text
    )
  ) {
    notes.push('Inferred intent "general_clinic_enquiry".');
    return {
      intent: 'general_clinic_enquiry',
      confidence: 'medium',
      normalizedEntities,
      requiresHandover: false,
      notes,
    };
  }

  notes.push(
    'Unable to classify request confidently into an automated workflow; routing to staff handover.'
  );
  return {
    intent: 'callback_or_staff_handover',
    confidence: 'low',
    normalizedEntities,
    requiresHandover: true,
    handoverTriggerReason:
      request.handoverReason?.trim() ||
      (text
        ? `Unclassified or unsupported request ("${text.slice(0, 120)}") routed to human front-desk staff.`
        : 'Incomplete request without recognizable intent or target entities.'),
    notes,
  };
}
