export type NavSection =
  | 'overview'
  | 'patients'
  | 'doctors'
  | 'appointments'
  | 'diagnostics'
  | 'phlebotomists'
  | 'migration'
  | 'integrations'
  | 'settings';

export type OperatingMode = 'standalone' | 'connected';

export type WorkspaceMode = 'clinic_admin' | 'platform_admin' | 'onboarding';

export type ClinicType =
  | 'Independent Clinic'
  | 'Clinic with Diagnostic Centre';

export type SubscriptionStatus = 'Active' | 'Trial' | 'Inactive';

export type TenantUserRole =
  | 'Clinic Admin'
  | 'Receptionist'
  | 'Lab Coordinator';

export interface TenantUser {
  id: string;
  clinicId: string;
  branchIds: string[];
  fullName: string;
  email: string;
  phone: string;
  role: TenantUserRole;
  isActive: boolean;
  createdAt: string;
}

/**
 * Target backend authentication & tenant-isolation claim contract.
 * Production APIs must derive this from verified session tokens and enforce
 * clinic_id / branch_id row-level security on every query and mutation.
 */
export interface BackendTenantContext {
  authenticatedUserId: string;
  tenantClinicId: string;
  allowedBranchIds: string[] | 'ALL';
  role: TenantUserRole;
}

export interface ClinicCapabilities {
  doctorConsultations: boolean;
  diagnosticTests: boolean;
  homeSampleCollection: boolean;
}

export type DayOfWeek =
  | 'Monday'
  | 'Tuesday'
  | 'Wednesday'
  | 'Thursday'
  | 'Friday'
  | 'Saturday'
  | 'Sunday';

export interface WorkingDayConfig {
  day: DayOfWeek;
  isOpen: boolean;
  openTime: string;
  closeTime: string;
  breakStart: string;
  breakEnd: string;
}

export interface ClinicTenant {
  id: string;
  code: string;
  name: string;
  clinicType: ClinicType;
  operatingMode: OperatingMode;
  contactPhone: string;
  contactEmail: string;
  address: string;
  city: string;
  pincode: string;
  registrationNumber: string;
  subscriptionStatus: SubscriptionStatus;
  isActive: boolean;
  isDemo: boolean;
  onboardingCompleted: boolean;
  capabilities: ClinicCapabilities;
  operatingHours: WorkingDayConfig[];
  createdAt: string;
}

export interface ClinicBranch {
  id: string;
  clinicId: string;
  code: string;
  name: string;
  address: string;
  locality: string;
  city: string;
  pincode: string;
  phone: string;
  operatingHours: WorkingDayConfig[];
  offersDiagnosticServices: boolean;
  homeCollectionAvailable: boolean;
  isPrimary: boolean;
  isActive: boolean;
}

export interface ClinicProfile {
  name: string;
  branchLabel: string;
  centreCode: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  pincode: string;
  registrationNumber: string;
}

export interface AppointmentSettings {
  slotDurationMinutes: number;
  bufferMinutes: number;
  maxAdvanceBookingDays: number;
  walkInQuotaPercent: number;
  allowSameDayBooking: boolean;
  homeCollectionEnabled: boolean;
  homeCollectionRadiusKm: number;
  homeCollectionFeeInr: number;
  defaultVisitType: 'In-Clinic OPD' | 'Follow-Up';
}

export interface SimulatedLocality {
  id: string;
  name: string;
  xKm: number;
  yKm: number;
}

export interface AllocationSettings {
  simulatedCurrentTime: string;
  collectionDurationMinutes: number;
  turnaroundBufferMinutes: number;
  baseDispatchMinutes: number;
  travelMinutesPerKm: number;
  fallbackInterLocalityMinutes: number;
  travelTimeWeight: number;
  workloadBalanceWeight: number;
  preferredZoneBonusPoints: number;
  allowCrossZoneAllocation: boolean;
}

export interface TenantSettingsRecord {
  clinicId: string;
  appointmentSettings: AppointmentSettings;
  allocationSettings: AllocationSettings;
  simulatedLocalities: SimulatedLocality[];
}

export interface ConversationConfig {
  id: string;
  clinicId: string;
  branchId: string | null;
  deskDisplayName: string;
  supportedLanguages: Patient['preferredLanguage'][];
  greetingPrompt: string;
  afterHoursMessage: string;
  escalationPhone: string;
  sendBookingSummary: boolean;
}

export type DoctorStatus = 'Available' | 'In OPD' | 'On Leave';

export interface Doctor {
  id: string;
  clinicId: string;
  branchId: string;
  code: string;
  name: string;
  qualification: string;
  specialization: string;
  consultationFeeInr: number;
  roomNumber: string;
  workingDays: DayOfWeek[];
  opdStartTime: string;
  opdEndTime: string;
  slotDurationMinutes: number;
  status: DoctorStatus;
  phone: string;
}

export type Gender = 'Female' | 'Male' | 'Other';

export interface Patient {
  id: string;
  clinicId: string;
  primaryBranchId: string;
  uhid: string;
  externalMrn?: string;
  fullName: string;
  age: number;
  dateOfBirth?: string;
  gender: Gender;
  phone: string;
  address?: string;
  locality: string;
  city: string;
  bloodGroup: string;
  preferredLanguage: 'English' | 'Hindi' | 'Kannada' | 'Tamil' | 'Marathi';
  emergencyContactName: string;
  emergencyContactPhone: string;
  medicalHistory?: string;
  existingDiagnoses?: string;
  currentMedications?: string;
  allergies?: string;
  previousAppointmentsSummary?: string;
  importBatchId?: string;
  importSourceMethod?: ImportMethod;
  importSourceReference?: string;
  ocrConfidencePercent?: number;
  importRecordFingerprint?: string;
  registeredAt: string;
  notes: string;
}

export type AppointmentStatus =
  | 'Scheduled'
  | 'Checked In'
  | 'In Consultation'
  | 'Completed'
  | 'Cancelled';

export interface Appointment {
  id: string;
  clinicId: string;
  branchId: string;
  tokenNumber: string;
  patientId: string;
  doctorId: string;
  date: string;
  timeSlot: string;
  visitType: 'In-Clinic OPD' | 'Follow-Up' | 'Walk-In';
  reason: string;
  status: AppointmentStatus;
  feeInr: number;
  paymentStatus: 'Paid' | 'Pending';
}

export type CollectionMode = 'Walk-In Centre' | 'Home Collection';

export type DiagnosticStatus =
  | 'Booked'
  | 'Sample Collected'
  | 'Processing'
  | 'Report Ready'
  | 'Cancelled';

export interface DiagnosticTestCatalogItem {
  id: string;
  clinicId: string;
  branchIds: string[];
  code: string;
  name: string;
  category: 'Pathology' | 'Radiology' | 'Cardiology' | 'Preventive Panel';
  priceInr: number;
  fastingRequired: boolean;
  turnaroundHours: number;
  isActive: boolean;
}

export interface AllocationCandidateSummary {
  phlebotomistId: string;
  phlebotomistName: string;
  feasible: boolean;
  estimatedTravelMinutes: number;
  originLocation: string;
  expectedAvailableAt: string;
  assignedCount: number;
  preferredZoneMatch: boolean;
  score: number;
  reason: string;
}

export interface AllocationExplanation {
  mode: 'Auto' | 'Manual' | 'Rescheduled';
  selectedPhlebotomistId: string | null;
  selectedPhlebotomistName: string;
  targetLocality: string;
  targetTimeSlot: string;
  estimatedTravelMinutes: number;
  summary: string;
  evaluatedAt: string;
  candidates: AllocationCandidateSummary[];
}

export interface DiagnosticBooking {
  id: string;
  clinicId: string;
  branchId: string;
  bookingCode: string;
  patientId: string;
  testId: string;
  date: string;
  timeSlot: string;
  collectionMode: CollectionMode;
  address: string;
  locality: string;
  phlebotomistId: string | null;
  status: DiagnosticStatus;
  amountInr: number;
  paymentStatus: 'Paid' | 'Pending';
  allocationExplanation?: AllocationExplanation;
  travelStartedAt?: string;
  estimatedArrivalAt?: string;
  collectionStartedAt?: string;
  collectionCompletedAt?: string;
}

export type PhlebotomistStatus =
  | 'Available'
  | 'Assigned'
  | 'Travelling'
  | 'Collecting Sample'
  | 'Off Duty';

export type PhlebotomistActivity =
  | 'Available'
  | 'Booking Assigned'
  | 'Travelling to patient'
  | 'Collecting Sample'
  | 'Collection Completed'
  | 'Off Duty';

export interface Phlebotomist {
  id: string;
  clinicId: string;
  branchId: string;
  employeeCode: string;
  name: string;
  phone: string;
  /** Indicative/preferred service areas only — never a hard geographic restriction. */
  assignedZones: string[];
  currentLocation: string;
  lastConfirmedLocation: string;
  locationUpdatesActive: boolean;
  status: PhlebotomistStatus;
  currentActivity: PhlebotomistActivity;
  activeBookingId: string | null;
  expectedAvailableAt: string;
  lastCompletedAt?: string;
  lastCompletedBookingCode?: string;
  lastDispatchOutcome?: string;
  shiftStart: string;
  shiftEnd: string;
  vehicleType: 'Two-Wheeler' | 'Clinic Van' | 'On Foot';
  activeCollectionsToday: number;
}

export type PatientImportField =
  | 'externalMrn'
  | 'fullName'
  | 'phone'
  | 'dateOfBirth'
  | 'age'
  | 'gender'
  | 'address'
  | 'medicalHistory'
  | 'existingDiagnoses'
  | 'currentMedications'
  | 'allergies'
  | 'previousAppointmentsSummary'
  | 'notes'
  | 'registeredAt';

export type ImportMethod =
  | 'spreadsheet_xlsx'
  | 'spreadsheet_csv'
  | 'document_ocr'
  | 'software_connector'
  | 'manual_batch';

export type MigrationSourceType =
  | 'spreadsheet_xlsx'
  | 'spreadsheet_csv'
  | 'document_ocr'
  | 'manual_batch'
  | 'clinic_software_export'
  | 'diagnostic_lims'
  | 'abdm_records'
  | 'direct_api';

export interface ColumnMappingSuggestion {
  sourceColumn: string;
  targetField: PatientImportField | '';
  confidence: 'high' | 'medium' | 'low' | 'unmapped';
  score: number;
  reason: string;
  sampleValues: string[];
}

export type ValidationSeverity = 'error' | 'warning';

export interface ValidationIssue {
  field: string;
  message: string;
  severity: ValidationSeverity;
}

export interface DuplicateMatch {
  matchedAgainst: 'existing_clinic_patient' | 'in_file_row';
  matchedPatientId?: string;
  matchedPatientUhid?: string;
  matchedPatientName?: string;
  matchedPatientPhone?: string;
  matchedRowNumber?: number;
  matchedBy: Array<'mrn' | 'phone' | 'name'>;
  conflictingFields: string[];
  confidence: 'exact' | 'probable';
}

export type DuplicateResolutionAction =
  | 'skip'
  | 'create_new'
  | 'overwrite_existing';

export type MigrationRowStatus =
  | 'valid'
  | 'needs_review'
  | 'missing_info'
  | 'duplicate'
  | 'invalid';

export interface OcrExtractionMeta {
  sourceFileName: string;
  sourceMimeType: string;
  pageOrImageIndex: number;
  confidencePercent: number;
  rawExtractedText: string;
  uncertainFields: string[];
  requiresManualVerification: boolean;
  verifiedByAdmin?: boolean;
  handwritingOrLowConfidenceWarning?: string;
  previewDataUrl?: string;
}

export interface NormalizedPatientDraft {
  externalMrn?: string;
  fullName: string;
  phone: string;
  dateOfBirth?: string;
  age?: number;
  gender?: Gender;
  address?: string;
  medicalHistory?: string;
  existingDiagnoses?: string;
  currentMedications?: string;
  allergies?: string;
  previousAppointmentsSummary?: string;
  notes?: string;
  registeredAt?: string;
}

export interface ParsedMigrationRow {
  rowNumber: number;
  raw: Record<string, string>;
  normalized: NormalizedPatientDraft;
  status: MigrationRowStatus;
  issues: ValidationIssue[];
  duplicateMatch?: DuplicateMatch;
  ocrMeta?: OcrExtractionMeta;
  recordFingerprint: string;
}

export interface MigrationPreviewSummary {
  totalDetected: number;
  validCount: number;
  needsReviewCount: number;
  missingInfoCount: number;
  duplicateCount: number;
  invalidCount: number;
  readyForImportCount: number;
}

export interface OverwrittenPatientSnapshot {
  patientId: string;
  previousPatient: Patient;
}

export interface PatientImportBatch {
  id: string;
  clinicId: string;
  branchId: string;
  importMethod: ImportMethod;
  sourceReference: string;
  fileName: string;
  fileFormat: 'xlsx' | 'csv' | 'pdf_ocr' | 'image_ocr' | 'software_export' | 'manual';
  sourceType: MigrationSourceType;
  idempotencyKey: string;
  importedAt: string;
  importedBy: string;
  approvedByAdmin: boolean;
  status: 'Completed' | 'Rolled Back';
  rolledBackAt?: string;
  rolledBackBy?: string;
  totalDetected: number;
  acceptedCount: number;
  rejectedCount: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  invalidOrMissingSkippedCount: number;
  mappedFields: PatientImportField[];
  createdPatientIds: string[];
  overwrittenSnapshots: OverwrittenPatientSnapshot[];
}

export interface PendingMigrationCommit {
  branchTempId: string;
  importMethod: ImportMethod;
  sourceReference: string;
  fileName: string;
  fileFormat: PatientImportBatch['fileFormat'];
  idempotencyKey: string;
  sourceType: MigrationSourceType;
  administratorName: string;
  evaluatedRows: ParsedMigrationRow[];
  resolutions: Record<number, DuplicateResolutionAction>;
  mappedFields: PatientImportField[];
}

export type SoftwareConnectionMethod =
  | 'api_integration'
  | 'database_backup_export'
  | 'structured_data_export'
  | 'assisted_provider_migration';

export interface SoftwareMigrationRequest {
  id: string;
  clinicId: string;
  branchId: string;
  softwareName: string;
  preferredMethod: SoftwareConnectionMethod;
  estimatedPatientCount?: number;
  contactEmail: string;
  contactPhone: string;
  notes: string;
  requestedBy: string;
  requestedAt: string;
  status: 'Pending Coordinator Review';
}

export interface MigrationConnectorDescriptor {
  id: string;
  sourceType: MigrationSourceType;
  name: string;
  category:
    | 'Spreadsheet Import'
    | 'Scans & Document OCR'
    | 'Clinic Management Software'
    | 'Manual Entry'
    | 'Diagnostic LIMS'
    | 'ABDM-Compatible Systems'
    | 'Direct API Migration';
  availability: 'available_now' | 'architecture_ready';
  description: string;
  supportedEntities: string[];
  dataIsolationContract: string;
  implementationNote: string;
}

export type IntegrationCapabilityKey =
  | 'patientLookup'
  | 'patientRegistration'
  | 'patientRecordUpdates'
  | 'doctorDirectory'
  | 'doctorAvailability'
  | 'appointmentCreation'
  | 'appointmentRescheduling'
  | 'appointmentCancellation'
  | 'diagnosticTestCatalogue'
  | 'diagnosticBooking'
  | 'homeCollectionScheduling';

export type IntegrationConnectionMethod =
  | 'rest_api'
  | 'hl7_fhir_adapter'
  | 'webhook_bridge'
  | 'scheduled_export_sync';

export type IntegrationAuthScheme =
  | 'oauth2_client_credentials'
  | 'bearer_api_key'
  | 'hmac_signed_webhook'
  | 'mtls_certificate';

export type IntegrationSyncStatus =
  | 'Connected (Demo Simulation)'
  | 'Unavailable'
  | 'Degraded'
  | 'Not Tested'
  | 'Disabled';

export type IntegrationSimulatedHealth =
  | 'healthy'
  | 'unreachable'
  | 'auth_failed'
  | 'rate_limited';

export interface IntegrationCapabilityConfig {
  supported: boolean;
  notes?: string;
}

export interface IntegrationFieldMappingRule {
  id: string;
  entity: 'patient' | 'doctor' | 'appointment' | 'diagnostic';
  internalField: string;
  externalField: string;
  required: boolean;
  direction: 'read' | 'write' | 'bidirectional';
}

/**
 * Backend authentication reference placeholder ONLY.
 * Real credentials, client secrets, API tokens, and private keys must NEVER
 * be stored in frontend state or localStorage.
 */
export interface IntegrationAuthPlaceholder {
  authScheme: IntegrationAuthScheme;
  vaultSecretReference: string;
  tokenEndpointPlaceholder: string;
  headerName: string;
  scopes: string[];
  credentialConfigured: boolean;
  credentialNote: string;
}

export interface IntegrationReadPermissions {
  patientRecords: boolean;
  doctorDirectory: boolean;
  doctorAvailability: boolean;
  appointmentSchedule: boolean;
  diagnosticCatalogue: boolean;
  diagnosticBookings: boolean;
}

export interface IntegrationWritePermissions {
  registerPatients: boolean;
  updatePatientRecords: boolean;
  createAppointments: boolean;
  rescheduleAppointments: boolean;
  cancelAppointments: boolean;
  createDiagnosticBookings: boolean;
  scheduleHomeCollection: boolean;
}

export interface ClinicIntegrationConfig {
  id: string;
  clinicId: string;
  providerCategory: string;
  softwareName: string;
  connectorTemplateId: string;
  connectionMethod: IntegrationConnectionMethod;
  baseUrlPlaceholder: string;
  authPlaceholder: IntegrationAuthPlaceholder;
  readPermissions: IntegrationReadPermissions;
  writePermissions: IntegrationWritePermissions;
  declaredCapabilities: Record<
    IntegrationCapabilityKey,
    IntegrationCapabilityConfig
  >;
  fieldMappings: IntegrationFieldMappingRule[];
  syncStatus: IntegrationSyncStatus;
  simulatedHealth: IntegrationSimulatedHealth;
  lastTestedAt?: string;
  lastSuccessfulSyncAt?: string;
  lastErrorMessage?: string;
  isDemoSimulation: true;
  updatedAt: string;
}

export interface ExternalPatientMapping {
  id: string;
  clinicId: string;
  branchId: string;
  externalPatientId: string;
  externalMrn?: string;
  fullName: string;
  phone: string;
  dateOfBirth?: string;
  gender?: Gender;
  locality?: string;
  localPatientRefId?: string;
  sourceSoftwareName: string;
  lastSyncedAt: string;
}

export interface ConnectedRetryPayload {
  kind: 'appointment' | 'diagnostic';
  branchId: string;
  patientId?: string;
  externalPatientId?: string;
  patientName: string;
  patientPhone: string;
  doctorId?: string;
  doctorName?: string;
  testId?: string;
  testName?: string;
  date: string;
  timeSlot: string;
  visitType?: Appointment['visitType'];
  reason?: string;
  collectionMode?: CollectionMode;
  locality?: string;
  address?: string;
  feeOrAmountInr: number;
  paymentStatus: 'Paid' | 'Pending';
}

export interface IntegrationOperationLog {
  id: string;
  clinicId: string;
  integrationId: string;
  operation: IntegrationCapabilityKey | 'connection_test';
  direction: 'read' | 'write' | 'system';
  idempotencyKey: string;
  requestSummary: string;
  outcome:
    | 'Success'
    | 'Failed'
    | 'Blocked_Unsupported'
    | 'Blocked_Unauthorised'
    | 'Duplicate_Prevented'
    | 'Handover_Created';
  httpStatusSimulated?: number;
  errorMessage?: string;
  externalReferenceId?: string;
  timestamp: string;
  retryable: boolean;
  retryPayload?: ConnectedRetryPayload;
}

export interface HumanHandoverRequest {
  id: string;
  clinicId: string;
  branchId: string;
  sourceFlow:
    | 'appointment'
    | 'diagnostic'
    | 'patient_lookup'
    | 'patient_registration';
  patientName: string;
  patientPhone: string;
  externalPatientId?: string;
  requestedDetails: string;
  failureReason: string;
  recommendedAction: 'Callback' | 'Staff Handover';
  idempotencyKey: string;
  status: 'Pending Staff Action' | 'Resolved';
  createdAt: string;
  createdBy: string;
  resolvedAt?: string;
}

export type AutomationIntent =
  | 'new_doctor_appointment'
  | 'existing_appointment_lookup'
  | 'appointment_rescheduling'
  | 'appointment_cancellation'
  | 'diagnostic_test_enquiry'
  | 'diagnostic_booking'
  | 'home_sample_collection_booking'
  | 'home_collection_rescheduling'
  | 'general_clinic_enquiry'
  | 'callback_or_staff_handover';

export type AutomationStageName =
  | 'UNDERSTAND'
  | 'INVESTIGATE'
  | 'FIND_ALTERNATIVES'
  | 'EXECUTE'
  | 'CONFIRM';

export type AutomationOutcomeStatus =
  | 'confirmed'
  | 'alternatives_offered'
  | 'handover_required'
  | 'failed'
  | 'information_provided';

export interface AutomationOperationLog {
  id: string;
  clinicId: string;
  branchId: string | null;
  requestId: string;
  idempotencyKey: string;
  intent: AutomationIntent;
  channel: 'structured_api' | 'front_desk_simulation' | 'voice_future';
  patientSummary: string;
  requestSummary: string;
  stagesExecuted: AutomationStageName[];
  outcomeStatus: AutomationOutcomeStatus;
  executedAction: string;
  createdOrUpdatedRecordId?: string;
  createdOrUpdatedCode?: string;
  verificationPassed: boolean;
  errorMessage?: string;
  timestamp: string;
}

/**
 * Tenant-isolated projection consumed by Clinic Administration UI modules.
 * Records outside the active clinicId are never exposed to clinic modules.
 */
export interface ClinicState {
  clinic: ClinicTenant;
  branches: ClinicBranch[];
  users: TenantUser[];
  activeBranchId: string | 'ALL';
  activeBranch: ClinicBranch | null;
  profile: ClinicProfile;
  workingHours: WorkingDayConfig[];
  appointmentSettings: AppointmentSettings;
  allocationSettings: AllocationSettings;
  simulatedLocalities: SimulatedLocality[];
  conversationConfig: ConversationConfig;
  doctors: Doctor[];
  patients: Patient[];
  appointments: Appointment[];
  diagnosticCatalog: DiagnosticTestCatalogItem[];
  diagnosticBookings: DiagnosticBooking[];
  phlebotomists: Phlebotomist[];
  importBatches: PatientImportBatch[];
  softwareMigrationRequests: SoftwareMigrationRequest[];
  integrationConfig: ClinicIntegrationConfig | null;
  externalPatientMappings: ExternalPatientMapping[];
  integrationLogs: IntegrationOperationLog[];
  integrationHandovers: HumanHandoverRequest[];
  automationLogs: AutomationOperationLog[];
}

export interface PlatformState {
  clinics: ClinicTenant[];
  branches: ClinicBranch[];
  users: TenantUser[];
  activeClinicId: string;
  activeBranchId: string | 'ALL';
  doctors: Doctor[];
  patients: Patient[];
  appointments: Appointment[];
  diagnosticCatalog: DiagnosticTestCatalogItem[];
  diagnosticBookings: DiagnosticBooking[];
  phlebotomists: Phlebotomist[];
  clinicSettingsByTenant: Record<string, TenantSettingsRecord>;
  conversationConfigs: ConversationConfig[];
  importBatches: PatientImportBatch[];
  softwareMigrationRequests: SoftwareMigrationRequest[];
  clinicIntegrations: ClinicIntegrationConfig[];
  externalPatientMappings: ExternalPatientMapping[];
  integrationLogs: IntegrationOperationLog[];
  integrationHandovers: HumanHandoverRequest[];
  automationLogs: AutomationOperationLog[];
}
