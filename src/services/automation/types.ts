import {
  AllocationExplanation,
  Appointment,
  AutomationIntent,
  AutomationOperationLog,
  AutomationOutcomeStatus,
  AutomationStageName,
  CollectionMode,
  DiagnosticBooking,
  DiagnosticTestCatalogItem,
  Doctor,
  Gender,
  HumanHandoverRequest,
  Patient,
  PlatformState,
} from '../../types/clinic';

export interface AutomationPatientInput {
  patientId?: string;
  uhid?: string;
  fullName?: string;
  phone?: string;
  age?: number;
  gender?: Gender;
  locality?: string;
  address?: string;
  preferredLanguage?: Patient['preferredLanguage'];
}

export interface AutomationRequest {
  requestId?: string;
  idempotencyKey?: string;
  clinicId?: string;
  branchId?: string;
  channel?: 'structured_api' | 'front_desk_simulation' | 'voice_future';
  /** Structured intent when known; unknown/unsupported strings safely trigger human handover. */
  declaredIntent?: AutomationIntent | string;
  /** Optional summary/utterance text used for intent inference and clinical/scope safety checks. */
  utteranceOrSummary?: string;
  patient?: AutomationPatientInput;

  // Doctor appointment fields
  doctorId?: string;
  doctorName?: string;
  specialization?: string;
  appointmentId?: string;
  tokenNumber?: string;
  date?: string;
  timeSlot?: string;
  newDate?: string;
  newTimeSlot?: string;
  visitType?: Appointment['visitType'];
  reason?: string;
  paymentStatus?: 'Paid' | 'Pending';

  // Diagnostic & home collection fields
  testId?: string;
  testCode?: string;
  testName?: string;
  bookingId?: string;
  bookingCode?: string;
  collectionMode?: CollectionMode;
  locality?: string;
  address?: string;

  // General enquiry & handover fields
  enquiryTopic?:
    | 'hours'
    | 'branches'
    | 'services'
    | 'contact'
    | 'doctors'
    | 'general';
  handoverReason?: string;
  requiresClinicalTriage?: boolean;
  unsupportedReason?: string;

  /**
   * Explicit prototype failure-injection hook for verifying that failed execution
   * never produces a false confirmation and always leaves existing records intact.
   */
  simulateExecutionFailure?: string;
}

export interface UnderstandResult {
  intent: AutomationIntent;
  confidence: 'high' | 'medium' | 'low';
  normalizedEntities: {
    phoneDigits?: string;
    date?: string;
    timeSlot?: string;
    newDate?: string;
    newTimeSlot?: string;
    tokenNumber?: string;
    bookingCode?: string;
    doctorQuery?: string;
    testQuery?: string;
    locality?: string;
  };
  requiresHandover: boolean;
  handoverTriggerReason?: string;
  notes: string[];
}

export interface AlternativeOption {
  kind:
    | 'appointment_slot'
    | 'alternate_doctor'
    | 'diagnostic_slot'
    | 'home_collection_slot'
    | 'walk_in_branch'
    | 'staff_callback';
  label: string;
  branchId?: string;
  branchName?: string;
  date?: string;
  timeSlot?: string;
  doctorId?: string;
  doctorName?: string;
  consultationFeeInr?: number;
  phlebotomistId?: string;
  phlebotomistName?: string;
  estimatedTravelMinutes?: number;
  estimatedAmountInr?: number;
}

export type ExecutionOperationKind =
  | 'create_appointment'
  | 'reschedule_appointment'
  | 'cancel_appointment'
  | 'create_diagnostic_booking'
  | 'reschedule_home_collection'
  | 'create_handover'
  | 'read_only'
  | 'blocked_needs_alternatives'
  | 'blocked_invalid';

export interface ProposedExecutionPlan {
  operation: ExecutionOperationKind;
  branchId: string | null;
  patientId?: string;
  createPatientDraft?: {
    fullName: string;
    phone: string;
    age: number;
    gender: Gender;
    locality: string;
    address?: string;
    preferredLanguage: Patient['preferredLanguage'];
  };
  doctorId?: string;
  appointmentId?: string;
  testId?: string;
  bookingId?: string;
  date?: string;
  timeSlot?: string;
  visitType?: Appointment['visitType'];
  reason?: string;
  paymentStatus?: 'Paid' | 'Pending';
  feeOrAmountInr?: number;
  collectionMode?: CollectionMode;
  locality?: string;
  address?: string;
  phlebotomistId?: string | null;
  allocationExplanation?: AllocationExplanation;
  handoverSourceFlow?: HumanHandoverRequest['sourceFlow'];
  handoverDetails?: string;
  handoverFailureReason?: string;
  recommendedAction?: 'Callback' | 'Staff Handover';
}

export interface InvestigateResult {
  fulfilledAsRequested: boolean;
  blockers: string[];
  operationalNotes: string[];
  clinicId: string;
  resolvedBranchId: string | null;
  resolvedPatient: Patient | null;
  resolvedDoctor: Doctor | null;
  resolvedAppointment: Appointment | null;
  matchedAppointments: Appointment[];
  resolvedTest: DiagnosticTestCatalogItem | null;
  matchedTests: DiagnosticTestCatalogItem[];
  resolvedDiagnosticBooking: DiagnosticBooking | null;
  allocationEvaluation: AllocationExplanation | null;
  proposedPlan: ProposedExecutionPlan;
  enquiryData?: Record<string, unknown>;
}

export interface AlternativesResult {
  searched: boolean;
  alternatives: AlternativeOption[];
  recommendationSummary: string;
}

export interface ExecuteResult {
  attempted: boolean;
  committed: boolean;
  wasIdempotentReplay: boolean;
  transactionType: ExecutionOperationKind;
  createdOrUpdatedId?: string;
  createdOrUpdatedCode?: string;
  errorMessage?: string;
  otherConfirmedAppointmentsBefore: number;
  otherConfirmedAppointmentsAfter: number;
  otherConfirmedBookingsBefore: number;
  otherConfirmedBookingsAfter: number;
  verificationPassed: boolean;
  verificationNotes: string[];
  createdPatient?: Patient;
  resultingAppointment?: Appointment;
  resultingBooking?: DiagnosticBooking;
  resultingHandover?: HumanHandoverRequest;
}

export interface NotificationDispatchPayload {
  prepared: boolean;
  sendBookingSummaryEnabled: boolean;
  deskDisplayName: string;
  preferredLanguage: Patient['preferredLanguage'];
  recipientName: string;
  recipientPhone: string;
  subject: string;
  messageBody: string;
  deliveryMode: 'simulated_summary_preview';
}

export interface ConfirmResult {
  status: AutomationOutcomeStatus;
  confirmed: boolean;
  truthfulMessage: string;
  details: Record<string, unknown>;
  notification?: NotificationDispatchPayload;
}

export interface AutomationResponse {
  ok: boolean;
  requestId: string;
  idempotencyKey: string;
  clinicId: string;
  intent: AutomationIntent;
  outcomeStatus: AutomationOutcomeStatus;
  stagesExecuted: AutomationStageName[];
  stages: {
    understand: UnderstandResult;
    investigate: InvestigateResult;
    findAlternatives: AlternativesResult;
    execute: ExecuteResult;
    confirm: ConfirmResult;
  };
  operationLog: AutomationOperationLog;
  nextPlatform: PlatformState;
}
