import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_ALLOCATION_SETTINGS,
  DEFAULT_APPOINTMENT_SETTINGS,
  DEFAULT_CLINIC_HOURS,
  INITIAL_PLATFORM_STATE,
} from '../data/seedData';
import {
  AllocationExplanation,
  AllocationSettings,
  Appointment,
  AppointmentSettings,
  AppointmentStatus,
  ClinicBranch,
  ClinicCapabilities,
  ClinicIntegrationConfig,
  ClinicProfile,
  ClinicState,
  ClinicTenant,
  ClinicType,
  CollectionMode,
  ConnectedRetryPayload,
  ConversationConfig,
  DiagnosticBooking,
  DiagnosticStatus,
  DiagnosticTestCatalogItem,
  Doctor,
  DoctorStatus,
  DuplicateResolutionAction,
  ExternalPatientMapping,
  HumanHandoverRequest,
  ImportMethod,
  IntegrationOperationLog,
  MigrationSourceType,
  OperatingMode,
  ParsedMigrationRow,
  Patient,
  PatientImportBatch,
  PatientImportField,
  PendingMigrationCommit,
  Phlebotomist,
  PhlebotomistActivity,
  PhlebotomistStatus,
  PlatformState,
  SimulatedLocality,
  SoftwareConnectionMethod,
  SoftwareMigrationRequest,
  SubscriptionStatus,
  TenantUser,
  TenantUserRole,
  WorkingDayConfig,
} from '../types/clinic';
import {
  AutomationRequest,
  AutomationResponse,
  runClinicAutomationPipeline,
} from '../services/automation';
import {
  createDefaultIntegrationConfig,
  sanitizeIntegrationConfigForStorage,
  SimulatedPrototypeConnector,
} from '../services/integrations/integrationEngine';
import {
  CommitPatientImportOutcome,
  executeBatchRollback,
  executePatientImportBatch,
  RollbackBatchOutcome,
} from '../services/migration/importExecutor';
import {
  estimateTravelMinutes,
  evaluateNextAssignmentForPhlebotomist,
  formatMinutesToTime,
  NextAssignmentResult,
  parseTimeToMinutes,
} from '../utils/phlebotomistAllocator';
import { belongsToClinic, projectClinicState } from '../utils/tenantScope';

const STORAGE_KEY = 'ai_voice_front_desk_saas_v3';

export interface ConnectedActionResult<T = unknown> {
  ok: boolean;
  outcome: IntegrationOperationLog['outcome'];
  idempotencyKey: string;
  externalReferenceId?: string;
  data?: T;
  errorMessage?: string;
  retryable: boolean;
  requiresHandover: boolean;
  logId?: string;
}

export interface StatusTransitionResult {
  ok: boolean;
  error?: string;
}

export function deriveActivityForStatus(
  status: PhlebotomistStatus
): PhlebotomistActivity {
  switch (status) {
    case 'Assigned':
      return 'Booking Assigned';
    case 'Travelling':
      return 'Travelling to patient';
    case 'Collecting Sample':
      return 'Collecting Sample';
    case 'Off Duty':
      return 'Off Duty';
    case 'Available':
    default:
      return 'Available';
  }
}

export function findActiveBookingForPhlebotomist(
  phlebotomist: Phlebotomist,
  bookings: DiagnosticBooking[],
  explicitBookingId?: string
): DiagnosticBooking | null {
  const clinicBookings = bookings.filter(
    (b) => b.clinicId === phlebotomist.clinicId
  );

  if (explicitBookingId) {
    const explicit = clinicBookings.find(
      (b) =>
        b.id === explicitBookingId &&
        b.collectionMode === 'Home Collection' &&
        b.status === 'Booked'
    );
    if (explicit) return explicit;
  }

  if (phlebotomist.activeBookingId) {
    const byId = clinicBookings.find(
      (b) =>
        b.id === phlebotomist.activeBookingId &&
        b.collectionMode === 'Home Collection' &&
        b.status === 'Booked'
    );
    if (byId) return byId;
  }

  const assignedBooked = clinicBookings
    .filter(
      (b) =>
        b.phlebotomistId === phlebotomist.id &&
        b.collectionMode === 'Home Collection' &&
        b.status === 'Booked'
    )
    .sort((a, b) => parseTimeToMinutes(a.timeSlot) - parseTimeToMinutes(b.timeSlot));

  return assignedBooked[0] ?? null;
}

function formatRecordedClock(): string {
  return new Date().toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function applyPhlebotomistStatusTransition(
  prev: PlatformState,
  clinicId: string,
  phlebotomistId: string,
  nextStatus: PhlebotomistStatus,
  explicitBookingId?: string
): { nextState?: PlatformState; result: StatusTransitionResult } {
  const phleb = prev.phlebotomists.find(
    (p) => p.id === phlebotomistId && p.clinicId === clinicId
  );
  if (!phleb) {
    return {
      result: {
        ok: false,
        error: 'Selected phlebotomist was not found in this clinic.',
      },
    };
  }

  const tenantSettings = prev.clinicSettingsByTenant[clinicId];
  const allocationSettings =
    tenantSettings?.allocationSettings ?? DEFAULT_ALLOCATION_SETTINGS;
  const simulatedLocalities = tenantSettings?.simulatedLocalities ?? [];

  const targetBooking = findActiveBookingForPhlebotomist(
    phleb,
    prev.diagnosticBookings,
    explicitBookingId
  );

  if (nextStatus === 'Travelling') {
    if (!targetBooking) {
      return {
        result: {
          ok: false,
          error: `Cannot switch ${phleb.name} to Travelling without an assigned booking. Please accept or assign an assignment first.`,
        },
      };
    }

    const travelMinutes = estimateTravelMinutes(
      phleb.currentLocation,
      targetBooking.locality || targetBooking.address,
      simulatedLocalities,
      allocationSettings
    );
    const etaMinutes =
      parseTimeToMinutes(allocationSettings.simulatedCurrentTime) +
      travelMinutes;
    const estimatedArrivalAt = formatMinutesToTime(etaMinutes);
    const expectedAvailableAt = formatMinutesToTime(
      etaMinutes + allocationSettings.collectionDurationMinutes
    );
    const travelStartedAt =
      targetBooking.travelStartedAt || formatRecordedClock();

    return {
      result: { ok: true },
      nextState: {
        ...prev,
        phlebotomists: prev.phlebotomists.map((p) =>
          p.id === phlebotomistId && p.clinicId === clinicId
            ? {
                ...p,
                status: 'Travelling',
                currentActivity: 'Travelling to patient',
                locationUpdatesActive: true,
                activeBookingId: targetBooking.id,
                expectedAvailableAt,
              }
            : p
        ),
        diagnosticBookings: prev.diagnosticBookings.map((b) =>
          b.id === targetBooking.id && b.clinicId === clinicId
            ? {
                ...b,
                phlebotomistId,
                travelStartedAt,
                estimatedArrivalAt,
              }
            : b
        ),
      },
    };
  }

  if (nextStatus === 'Collecting Sample') {
    if (!targetBooking) {
      return {
        result: {
          ok: false,
          error: `Cannot switch ${phleb.name} to Collecting Sample without an assigned booking. Please accept or assign an assignment first.`,
        },
      };
    }

    const collectionStartedAt =
      targetBooking.collectionStartedAt || formatRecordedClock();
    const arrivalLoc = targetBooking.locality || phleb.currentLocation;
    const expectedAvailableAt = formatMinutesToTime(
      parseTimeToMinutes(allocationSettings.simulatedCurrentTime) +
        allocationSettings.collectionDurationMinutes
    );

    return {
      result: { ok: true },
      nextState: {
        ...prev,
        phlebotomists: prev.phlebotomists.map((p) =>
          p.id === phlebotomistId && p.clinicId === clinicId
            ? {
                ...p,
                status: 'Collecting Sample',
                currentActivity: 'Collecting Sample',
                currentLocation: arrivalLoc,
                lastConfirmedLocation: arrivalLoc,
                locationUpdatesActive: false,
                activeBookingId: targetBooking.id,
                expectedAvailableAt,
              }
            : p
        ),
        diagnosticBookings: prev.diagnosticBookings.map((b) =>
          b.id === targetBooking.id && b.clinicId === clinicId
            ? {
                ...b,
                phlebotomistId,
                collectionStartedAt,
              }
            : b
        ),
      },
    };
  }

  if (nextStatus === 'Assigned') {
    if (!targetBooking) {
      return {
        result: {
          ok: false,
          error: `Cannot set ${phleb.name} to Assigned without a booking. Assign a home collection booking or evaluate pending bookings first.`,
        },
      };
    }

    const expectedAvailableAt = formatMinutesToTime(
      parseTimeToMinutes(targetBooking.timeSlot) +
        allocationSettings.collectionDurationMinutes
    );

    return {
      result: { ok: true },
      nextState: {
        ...prev,
        phlebotomists: prev.phlebotomists.map((p) =>
          p.id === phlebotomistId && p.clinicId === clinicId
            ? {
                ...p,
                status: 'Assigned',
                currentActivity: 'Booking Assigned',
                locationUpdatesActive: false,
                activeBookingId: targetBooking.id,
                expectedAvailableAt,
              }
            : p
        ),
        diagnosticBookings: prev.diagnosticBookings.map((b) =>
          b.id === targetBooking.id && b.clinicId === clinicId
            ? {
                ...b,
                phlebotomistId,
              }
            : b
        ),
      },
    };
  }

  const releasedBookingId = phleb.activeBookingId;
  const nextActivity: PhlebotomistActivity =
    nextStatus === 'Off Duty' ? 'Off Duty' : 'Available';
  const nextExpectedAvailableAt =
    nextStatus === 'Off Duty'
      ? phleb.shiftStart
      : allocationSettings.simulatedCurrentTime;

  return {
    result: { ok: true },
    nextState: {
      ...prev,
      phlebotomists: prev.phlebotomists.map((p) =>
        p.id === phlebotomistId && p.clinicId === clinicId
          ? {
              ...p,
              status: nextStatus,
              currentActivity: nextActivity,
              locationUpdatesActive: false,
              activeBookingId: null,
              expectedAvailableAt: nextExpectedAvailableAt,
            }
          : p
      ),
      diagnosticBookings: releasedBookingId
        ? prev.diagnosticBookings.map((b) =>
            b.id === releasedBookingId &&
            b.clinicId === clinicId &&
            b.status === 'Booked'
              ? {
                  ...b,
                  phlebotomistId: null,
                }
              : b
          )
        : prev.diagnosticBookings,
    },
  };
}

export interface OnboardingBranchDraft {
  tempId: string;
  code: string;
  name: string;
  address: string;
  locality: string;
  city: string;
  pincode: string;
  phone: string;
  offersDiagnosticServices: boolean;
  homeCollectionAvailable: boolean;
  isPrimary: boolean;
  operatingHours: WorkingDayConfig[];
}

export interface OnboardingDoctorDraft {
  branchTempId: string;
  name: string;
  qualification: string;
  specialization: string;
  consultationFeeInr: number;
  roomNumber: string;
  workingDays: Doctor['workingDays'];
  opdStartTime: string;
  opdEndTime: string;
  slotDurationMinutes: number;
  phone: string;
}

export interface OnboardingTestDraft {
  code: string;
  name: string;
  category: DiagnosticTestCatalogItem['category'];
  priceInr: number;
  fastingRequired: boolean;
  turnaroundHours: number;
  branchTempIds: string[];
}

export interface OnboardingPhlebotomistDraft {
  branchTempId: string;
  name: string;
  phone: string;
  assignedZones: string[];
  currentLocation: string;
  shiftStart: string;
  shiftEnd: string;
  vehicleType: Phlebotomist['vehicleType'];
}

export interface CreateCustomerClinicInput {
  name: string;
  clinicType: ClinicType;
  operatingMode?: OperatingMode;
  contactPhone: string;
  contactEmail: string;
  address: string;
  city: string;
  pincode: string;
  registrationNumber?: string;
  subscriptionStatus: SubscriptionStatus;
  capabilities: ClinicCapabilities;
  onboardingCompleted: boolean;
  adminUser: {
    fullName: string;
    email: string;
    phone: string;
  };
  branches: OnboardingBranchDraft[];
  appointmentSettings?: AppointmentSettings;
  doctors?: OnboardingDoctorDraft[];
  diagnosticCatalog?: OnboardingTestDraft[];
  phlebotomists?: OnboardingPhlebotomistDraft[];
  conversationConfig?: {
    deskDisplayName: string;
    supportedLanguages: Patient['preferredLanguage'][];
    greetingPrompt: string;
    afterHoursMessage: string;
    escalationPhone: string;
    sendBookingSummary: boolean;
  };
  initialMigration?: PendingMigrationCommit;
  initialSoftwareMigrationRequest?: {
    branchTempId: string;
    softwareName: string;
    preferredMethod: SoftwareConnectionMethod;
    estimatedPatientCount?: number;
    contactEmail: string;
    contactPhone: string;
    notes: string;
    requestedBy: string;
  };
  initialIntegrationConfig?: ClinicIntegrationConfig;
}

interface ClinicContextValue {
  /** Tenant-isolated projection for the currently selected clinic (and branch filter). */
  state: ClinicState;
  /** Account-level platform registry (for Platform Administration area only). */
  platform: PlatformState;

  // Platform Administration & Tenant Switching
  switchClinic: (clinicId: string) => void;
  selectBranch: (branchId: string | 'ALL') => void;
  setClinicActiveStatus: (clinicId: string, isActive: boolean) => void;
  setClinicSubscriptionStatus: (
    clinicId: string,
    subscriptionStatus: SubscriptionStatus
  ) => void;
  createCustomerClinic: (input: CreateCustomerClinicInput) => ClinicTenant;
  completeClinicOnboarding: (
    clinicId: string,
    input: CreateCustomerClinicInput
  ) => void;

  // Clinic & Branch Configuration
  updateProfile: (profile: ClinicProfile) => void;
  updateClinicType: (clinicType: ClinicType) => void;
  updateClinicCapabilities: (capabilities: ClinicCapabilities) => void;
  updateWorkingHours: (hours: WorkingDayConfig[], branchId?: string) => void;
  addBranch: (branch: Omit<ClinicBranch, 'id' | 'clinicId'>) => ClinicBranch;
  updateBranch: (branch: ClinicBranch) => void;
  addTenantUser: (user: {
    fullName: string;
    email: string;
    phone: string;
    role: TenantUserRole;
    branchIds: string[];
  }) => void;
  toggleTenantUserStatus: (userId: string) => void;
  updateAppointmentSettings: (settings: AppointmentSettings) => void;
  updateAllocationSettings: (settings: AllocationSettings) => void;
  updateConversationConfig: (config: ConversationConfig) => void;
  addSimulatedLocality: (locality: Omit<SimulatedLocality, 'id'>) => void;
  removeSimulatedLocality: (localityId: string) => void;

  // Clinic-scoped CRUD
  addPatient: (
    patient: Omit<Patient, 'id' | 'uhid' | 'registeredAt' | 'clinicId'>
  ) => Patient;
  updatePatient: (patient: Patient) => void;
  addDoctor: (doctor: Omit<Doctor, 'id' | 'code' | 'clinicId'>) => void;
  updateDoctor: (doctor: Doctor) => void;
  updateDoctorStatus: (doctorId: string, status: DoctorStatus) => void;
  addAppointment: (
    appointment: Omit<Appointment, 'id' | 'tokenNumber' | 'clinicId'>
  ) => void;
  updateAppointmentStatus: (
    appointmentId: string,
    status: AppointmentStatus
  ) => void;
  toggleAppointmentPayment: (appointmentId: string) => void;
  addDiagnosticBooking: (
    booking: Omit<DiagnosticBooking, 'id' | 'bookingCode' | 'clinicId'>
  ) => DiagnosticBooking;
  updateDiagnosticStatus: (
    bookingId: string,
    status: DiagnosticStatus
  ) => void;
  assignPhlebotomist: (
    bookingId: string,
    phlebotomistId: string | null,
    allocationExplanation?: AllocationExplanation
  ) => void;
  rescheduleDiagnosticBooking: (
    bookingId: string,
    newTimeSlot: string,
    newPhlebotomistId: string | null,
    allocationExplanation: AllocationExplanation
  ) => void;
  toggleDiagnosticPayment: (bookingId: string) => void;
  addDiagnosticCatalogItem: (
    item: Omit<DiagnosticTestCatalogItem, 'id' | 'clinicId'>
  ) => void;
  toggleDiagnosticCatalogActive: (testId: string) => void;
  addPhlebotomist: (
    phlebotomist: Omit<
      Phlebotomist,
      | 'id'
      | 'clinicId'
      | 'employeeCode'
      | 'activeCollectionsToday'
      | 'currentActivity'
    >
  ) => StatusTransitionResult;
  updatePhlebotomist: (phlebotomist: Phlebotomist) => StatusTransitionResult;
  transitionPhlebotomistStatus: (
    phlebotomistId: string,
    nextStatus: PhlebotomistStatus
  ) => StatusTransitionResult;
  updatePhlebotomistLocation: (
    phlebotomistId: string,
    location: string
  ) => void;
  startPhlebotomistTravel: (
    phlebotomistId: string,
    bookingId?: string
  ) => StatusTransitionResult;
  startPhlebotomistCollection: (
    phlebotomistId: string,
    bookingId?: string
  ) => StatusTransitionResult;
  completePhlebotomistCollection: (
    phlebotomistId: string,
    bookingId: string
  ) => NextAssignmentResult | null;
  commitPatientImportBatch: (input: {
    branchId: string;
    importMethod: ImportMethod;
    sourceReference: string;
    fileName: string;
    fileFormat: PatientImportBatch['fileFormat'];
    idempotencyKey: string;
    sourceType: MigrationSourceType;
    administratorName: string;
    approvedByAdmin: boolean;
    evaluatedRows: ParsedMigrationRow[];
    resolutions: Record<number, DuplicateResolutionAction>;
    mappedFields: PatientImportField[];
  }) => CommitPatientImportOutcome;
  rollbackPatientImportBatch: (
    batchId: string,
    administratorName?: string
  ) => RollbackBatchOutcome;
  submitSoftwareMigrationRequest: (input: {
    branchId: string;
    softwareName: string;
    preferredMethod: SoftwareConnectionMethod;
    estimatedPatientCount?: number;
    contactEmail: string;
    contactPhone: string;
    notes: string;
    requestedBy: string;
  }) => SoftwareMigrationRequest;
  updateClinicOperatingMode: (mode: OperatingMode) => void;
  saveIntegrationConfig: (config: ClinicIntegrationConfig) => void;
  runManualIntegrationTest: () => ConnectedActionResult<{
    softwareName: string;
    latencyMsSimulated: number;
    supportedCount: number;
  }>;
  executeConnectedPatientLookup: (
    query: string
  ) => ConnectedActionResult<ExternalPatientMapping[]>;
  executeConnectedPatientRegistration: (input: {
    branchId: string;
    fullName: string;
    phone: string;
    locality?: string;
    idempotencyKey?: string;
  }) => ConnectedActionResult<ExternalPatientMapping>;
  executeConnectedAppointmentBooking: (input: {
    branchId: string;
    patientId?: string;
    externalPatientId?: string;
    patientName: string;
    patientPhone: string;
    doctorId: string;
    date: string;
    timeSlot: string;
    visitType: Appointment['visitType'];
    reason: string;
    paymentStatus: Appointment['paymentStatus'];
    idempotencyKey?: string;
  }) => ConnectedActionResult<{
    externalAppointmentId: string;
    localAppointment?: Appointment;
  }>;
  executeConnectedDiagnosticBooking: (input: {
    branchId: string;
    patientId?: string;
    externalPatientId?: string;
    patientName: string;
    patientPhone: string;
    testId: string;
    date: string;
    timeSlot: string;
    collectionMode: CollectionMode;
    locality: string;
    address: string;
    paymentStatus: DiagnosticBooking['paymentStatus'];
    phlebotomistId: string | null;
    allocationExplanation?: AllocationExplanation;
    idempotencyKey?: string;
  }) => ConnectedActionResult<{
    externalOrderId: string;
    localBooking?: DiagnosticBooking;
  }>;
  retryIntegrationOperation: (logId: string) => ConnectedActionResult<unknown>;
  createHumanHandoverRequest: (input: {
    branchId: string;
    sourceFlow: HumanHandoverRequest['sourceFlow'];
    patientName: string;
    patientPhone: string;
    externalPatientId?: string;
    requestedDetails: string;
    failureReason: string;
    recommendedAction: 'Callback' | 'Staff Handover';
    idempotencyKey: string;
  }) => HumanHandoverRequest;
  resolveHumanHandoverRequest: (handoverId: string) => void;
  runAutomationRequest: (request: AutomationRequest) => AutomationResponse;
  resetDemoEnvironment: () => void;
}

const ClinicContext = createContext<ClinicContextValue | undefined>(undefined);

function loadInitialPlatformState(): PlatformState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_PLATFORM_STATE;
    const parsed = JSON.parse(raw) as Partial<PlatformState>;
    if (
      !parsed ||
      !Array.isArray(parsed.clinics) ||
      parsed.clinics.length === 0 ||
      !Array.isArray(parsed.branches)
    ) {
      return INITIAL_PLATFORM_STATE;
    }

    const hydratedClinics = parsed.clinics.map((c) => ({
      ...c,
      operatingMode: c.operatingMode ?? 'standalone',
      isDemo: c.isDemo ?? c.id === 'clinic-arogya',
      onboardingCompleted: c.onboardingCompleted ?? true,
    }));

    const sanitizedIntegrations = Array.isArray(parsed.clinicIntegrations)
      ? parsed.clinicIntegrations.map(sanitizeIntegrationConfigForStorage)
      : [];

    return {
      ...INITIAL_PLATFORM_STATE,
      ...parsed,
      clinics: hydratedClinics,
      users: Array.isArray(parsed.users)
        ? parsed.users
        : INITIAL_PLATFORM_STATE.users,
      importBatches: Array.isArray(parsed.importBatches)
        ? parsed.importBatches
        : [],
      softwareMigrationRequests: Array.isArray(parsed.softwareMigrationRequests)
        ? parsed.softwareMigrationRequests
        : [],
      clinicIntegrations: sanitizedIntegrations,
      externalPatientMappings: Array.isArray(parsed.externalPatientMappings)
        ? parsed.externalPatientMappings
        : [],
      integrationLogs: Array.isArray(parsed.integrationLogs)
        ? parsed.integrationLogs
        : [],
      integrationHandovers: Array.isArray(parsed.integrationHandovers)
        ? parsed.integrationHandovers
        : [],
      automationLogs: Array.isArray(parsed.automationLogs)
        ? parsed.automationLogs
        : [],
      activeClinicId: parsed.activeClinicId || hydratedClinics[0].id,
      activeBranchId: parsed.activeBranchId || 'ALL',
      clinicSettingsByTenant: {
        ...INITIAL_PLATFORM_STATE.clinicSettingsByTenant,
        ...(parsed.clinicSettingsByTenant ?? {}),
      },
    };
  } catch {
    return INITIAL_PLATFORM_STATE;
  }
}

export function ClinicProvider({ children }: { children: React.ReactNode }) {
  const [platform, setPlatform] = useState<PlatformState>(
    loadInitialPlatformState
  );

  useEffect(() => {
    try {
      const safeToPersist: PlatformState = {
        ...platform,
        clinicIntegrations: (platform.clinicIntegrations ?? []).map(
          sanitizeIntegrationConfigForStorage
        ),
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(safeToPersist));
    } catch {
      // Ignore storage quota errors in restricted browser environments
    }
  }, [platform]);

  const state = useMemo(() => projectClinicState(platform), [platform]);
  const activeClinicId = state.clinic.id;

  const getDefaultBranchId = (): string => {
    if (state.activeBranchId !== 'ALL') return state.activeBranchId;
    return (
      state.branches.find((b) => b.isPrimary)?.id ??
      state.branches[0]?.id ??
      ''
    );
  };

  // --- Platform Administration Actions ---
  const switchClinic = (clinicId: string) => {
    setPlatform((prev) => {
      if (!prev.clinics.some((c) => c.id === clinicId)) return prev;
      return {
        ...prev,
        activeClinicId: clinicId,
        activeBranchId: 'ALL',
      };
    });
  };

  const selectBranch = (branchId: string | 'ALL') => {
    setPlatform((prev) => {
      if (branchId === 'ALL') {
        return { ...prev, activeBranchId: 'ALL' };
      }
      const valid = prev.branches.some(
        (b) => b.id === branchId && b.clinicId === prev.activeClinicId
      );
      if (!valid) return prev;
      return { ...prev, activeBranchId: branchId };
    });
  };

  const setClinicActiveStatus = (clinicId: string, isActive: boolean) => {
    setPlatform((prev) => ({
      ...prev,
      clinics: prev.clinics.map((c) =>
        c.id === clinicId
          ? {
              ...c,
              isActive,
              subscriptionStatus: isActive
                ? c.subscriptionStatus === 'Inactive'
                  ? 'Active'
                  : c.subscriptionStatus
                : 'Inactive',
            }
          : c
      ),
    }));
  };

  const setClinicSubscriptionStatus = (
    clinicId: string,
    subscriptionStatus: SubscriptionStatus
  ) => {
    setPlatform((prev) => ({
      ...prev,
      clinics: prev.clinics.map((c) =>
        c.id === clinicId
          ? {
              ...c,
              subscriptionStatus,
              isActive: subscriptionStatus !== 'Inactive',
            }
          : c
      ),
    }));
  };

  const createCustomerClinic = (
    input: CreateCustomerClinicInput
  ): ClinicTenant => {
    const timestamp = Date.now();
    const id = `clinic-${timestamp}`;
    const customerCount =
      platform.clinics.filter((c) => !c.isDemo).length + 1;
    const codeSuffix = String(customerCount).padStart(2, '0');
    const normalizedCapabilities: ClinicCapabilities = {
      doctorConsultations: input.capabilities.doctorConsultations,
      diagnosticTests: input.capabilities.diagnosticTests,
      homeSampleCollection:
        input.capabilities.diagnosticTests &&
        input.capabilities.homeSampleCollection,
    };

    const primaryInputBranch =
      input.branches.find((b) => b.isPrimary) ?? input.branches[0];

    const newClinic: ClinicTenant = {
      id,
      code: `CLN-CUST-${codeSuffix}`,
      name: input.name.trim(),
      clinicType: normalizedCapabilities.diagnosticTests
        ? 'Clinic with Diagnostic Centre'
        : 'Independent Clinic',
      operatingMode: input.operatingMode ?? 'standalone',
      contactPhone: input.contactPhone.trim(),
      contactEmail: input.contactEmail.trim(),
      address: input.address.trim(),
      city: input.city.trim(),
      pincode: input.pincode.trim(),
      registrationNumber:
        input.registrationNumber?.trim() || `CLN-REG-${codeSuffix}`,
      subscriptionStatus: input.subscriptionStatus,
      isActive: input.subscriptionStatus !== 'Inactive',
      isDemo: false,
      onboardingCompleted: input.onboardingCompleted,
      capabilities: normalizedCapabilities,
      operatingHours:
        primaryInputBranch?.operatingHours.map((d) => ({ ...d })) ??
        DEFAULT_CLINIC_HOURS.map((d) => ({ ...d })),
      createdAt: new Date().toISOString().slice(0, 10),
    };

    const branchIdMap = new Map<string, string>();
    const createdBranches: ClinicBranch[] = (
      input.branches.length > 0
        ? input.branches
        : [
            {
              tempId: 'primary',
              code: `BR-${codeSuffix}-01`,
              name: `${input.city.trim() || 'Main'} Branch`,
              address: input.address.trim(),
              locality: input.city.trim() || 'Main Area',
              city: input.city.trim(),
              pincode: input.pincode.trim(),
              phone: input.contactPhone.trim(),
              offersDiagnosticServices: normalizedCapabilities.diagnosticTests,
              homeCollectionAvailable:
                normalizedCapabilities.homeSampleCollection,
              isPrimary: true,
              operatingHours: DEFAULT_CLINIC_HOURS.map((d) => ({ ...d })),
            },
          ]
    ).map((branchDraft, idx) => {
      const realId = `branch-${timestamp}-${idx + 1}`;
      branchIdMap.set(branchDraft.tempId, realId);
      const offersDiag =
        normalizedCapabilities.diagnosticTests &&
        branchDraft.offersDiagnosticServices;
      return {
        id: realId,
        clinicId: id,
        code:
          branchDraft.code.trim() ||
          `BR-${codeSuffix}-${String(idx + 1).padStart(2, '0')}`,
        name: branchDraft.name.trim(),
        address: branchDraft.address.trim() || input.address.trim(),
        locality:
          branchDraft.locality.trim() ||
          branchDraft.city.trim() ||
          input.city.trim(),
        city: branchDraft.city.trim() || input.city.trim(),
        pincode: branchDraft.pincode.trim() || input.pincode.trim(),
        phone: branchDraft.phone.trim() || input.contactPhone.trim(),
        operatingHours: branchDraft.operatingHours.map((d) => ({ ...d })),
        offersDiagnosticServices: offersDiag,
        homeCollectionAvailable:
          offersDiag &&
          normalizedCapabilities.homeSampleCollection &&
          branchDraft.homeCollectionAvailable,
        isPrimary: idx === 0 ? true : branchDraft.isPrimary,
        isActive: true,
      };
    });

    const defaultBranchId = createdBranches[0].id;

    // Build simulated localities strictly from clinic-entered branch localities & staff locations
    const seenLocalities = new Set<string>();
    const clinicLocalities: SimulatedLocality[] = [];
    createdBranches.forEach((b, idx) => {
      const locName = b.locality || b.city;
      if (locName && !seenLocalities.has(locName.toLowerCase())) {
        seenLocalities.add(locName.toLowerCase());
        clinicLocalities.push({
          id: `loc-${timestamp}-${clinicLocalities.length + 1}`,
          name: locName,
          xKm: idx === 0 ? 0 : idx * 2.5,
          yKm: idx === 0 ? 0 : idx * 1.2,
        });
      }
    });

    (input.phlebotomists ?? []).forEach((phl) => {
      const candidates = [phl.currentLocation, ...phl.assignedZones];
      candidates.forEach((locName) => {
        const clean = locName.trim();
        if (clean && !seenLocalities.has(clean.toLowerCase())) {
          seenLocalities.add(clean.toLowerCase());
          clinicLocalities.push({
            id: `loc-${timestamp}-${clinicLocalities.length + 1}`,
            name: clean,
            xKm: clinicLocalities.length * 1.6,
            yKm: (clinicLocalities.length % 2 === 0 ? 1 : -1) * 1.1,
          });
        }
      });
    });

    const primaryAdmin: TenantUser = {
      id: `user-${timestamp}-1`,
      clinicId: id,
      branchIds: createdBranches.map((b) => b.id),
      fullName: input.adminUser.fullName.trim() || `${newClinic.name} Admin`,
      email: input.adminUser.email.trim() || newClinic.contactEmail,
      phone: input.adminUser.phone.trim() || newClinic.contactPhone,
      role: 'Clinic Admin',
      isActive: true,
      createdAt: new Date().toISOString().slice(0, 10),
    };

    const createdDoctors: Doctor[] = normalizedCapabilities.doctorConsultations
      ? (input.doctors ?? []).map((doc, idx) => ({
          id: `doc-${timestamp}-${idx + 1}`,
          clinicId: id,
          branchId: branchIdMap.get(doc.branchTempId) ?? defaultBranchId,
          code: `DR-${101 + idx}`,
          name: doc.name.trim(),
          qualification: doc.qualification.trim(),
          specialization: doc.specialization.trim(),
          consultationFeeInr: Math.max(0, doc.consultationFeeInr),
          roomNumber: doc.roomNumber.trim() || `OPD ${idx + 1}`,
          workingDays:
            doc.workingDays.length > 0 ? doc.workingDays : ['Monday'],
          opdStartTime: doc.opdStartTime,
          opdEndTime: doc.opdEndTime,
          slotDurationMinutes: doc.slotDurationMinutes || 15,
          status: 'Available',
          phone: doc.phone.trim(),
        }))
      : [];

    const createdTests: DiagnosticTestCatalogItem[] =
      normalizedCapabilities.diagnosticTests
        ? (input.diagnosticCatalog ?? []).map((tst, idx) => {
            const mappedBranches = tst.branchTempIds
              .map((tid) => branchIdMap.get(tid))
              .filter((val): val is string => Boolean(val));
            return {
              id: `tst-${timestamp}-${idx + 1}`,
              clinicId: id,
              branchIds:
                mappedBranches.length > 0
                  ? mappedBranches
                  : createdBranches.map((b) => b.id),
              code: tst.code.trim().toUpperCase(),
              name: tst.name.trim(),
              category: tst.category,
              priceInr: Math.max(0, tst.priceInr),
              fastingRequired: tst.fastingRequired,
              turnaroundHours: Math.max(1, tst.turnaroundHours || 6),
              isActive: true,
            };
          })
        : [];

    const createdPhlebotomists: Phlebotomist[] =
      normalizedCapabilities.diagnosticTests &&
      normalizedCapabilities.homeSampleCollection
        ? (input.phlebotomists ?? []).map((phl, idx) => {
            const startLoc =
              phl.currentLocation.trim() ||
              createdBranches[0].locality ||
              newClinic.city;
            return {
              id: `phl-${timestamp}-${idx + 1}`,
              clinicId: id,
              branchId: branchIdMap.get(phl.branchTempId) ?? defaultBranchId,
              employeeCode: `PHL-${String(idx + 1).padStart(2, '0')}`,
              name: phl.name.trim(),
              phone: phl.phone.trim(),
              assignedZones:
                phl.assignedZones.length > 0 ? phl.assignedZones : [startLoc],
              currentLocation: startLoc,
              lastConfirmedLocation: startLoc,
              locationUpdatesActive: false,
              status: 'Available',
              currentActivity: 'Available',
              activeBookingId: null,
              expectedAvailableAt: DEFAULT_ALLOCATION_SETTINGS.simulatedCurrentTime,
              shiftStart: phl.shiftStart || '07:00',
              shiftEnd: phl.shiftEnd || '15:00',
              vehicleType: phl.vehicleType,
              activeCollectionsToday: 0,
            };
          })
        : [];

    const apptSettings: AppointmentSettings = input.appointmentSettings
      ? {
          ...input.appointmentSettings,
          homeCollectionEnabled:
            normalizedCapabilities.diagnosticTests &&
            normalizedCapabilities.homeSampleCollection &&
            input.appointmentSettings.homeCollectionEnabled,
        }
      : {
          ...DEFAULT_APPOINTMENT_SETTINGS,
          homeCollectionEnabled:
            normalizedCapabilities.diagnosticTests &&
            normalizedCapabilities.homeSampleCollection,
        };

    const convConfig: ConversationConfig = {
      id: `conv-${id}`,
      clinicId: id,
      branchId: null,
      deskDisplayName:
        input.conversationConfig?.deskDisplayName.trim() ||
        `${newClinic.name} Front Desk`,
      supportedLanguages:
        input.conversationConfig &&
        input.conversationConfig.supportedLanguages.length > 0
          ? input.conversationConfig.supportedLanguages
          : ['English', 'Hindi'],
      greetingPrompt:
        input.conversationConfig?.greetingPrompt.trim() ||
        `Namaste, welcome to ${newClinic.name}. How may we help you today?`,
      afterHoursMessage:
        input.conversationConfig?.afterHoursMessage.trim() ||
        `${newClinic.name} reception is currently closed. Please reach out during clinic hours.`,
      escalationPhone:
        input.conversationConfig?.escalationPhone.trim() ||
        newClinic.contactPhone,
      sendBookingSummary:
        input.conversationConfig?.sendBookingSummary ?? true,
    };

    // Customer clinics start with ZERO preloaded patients, appointments, or bookings — only customer-imported or entered data.
    setPlatform((prev) => {
      let nextState: PlatformState = {
        ...prev,
        activeClinicId: id,
        activeBranchId: 'ALL',
        clinics: [...prev.clinics, newClinic],
        branches: [...prev.branches, ...createdBranches],
        users: [...prev.users, primaryAdmin],
        doctors: [...prev.doctors, ...createdDoctors],
        diagnosticCatalog: [...prev.diagnosticCatalog, ...createdTests],
        phlebotomists: [...prev.phlebotomists, ...createdPhlebotomists],
        clinicSettingsByTenant: {
          ...prev.clinicSettingsByTenant,
          [id]: {
            clinicId: id,
            appointmentSettings: apptSettings,
            allocationSettings: { ...DEFAULT_ALLOCATION_SETTINGS },
            simulatedLocalities: clinicLocalities,
          },
        },
        conversationConfigs: [...prev.conversationConfigs, convConfig],
      };

      if (input.initialMigration && input.initialMigration.evaluatedRows.length > 0) {
        const targetBranchId =
          branchIdMap.get(input.initialMigration.branchTempId) ?? defaultBranchId;
        const outcome = executePatientImportBatch(nextState, {
          clinicId: id,
          branchId: targetBranchId,
          importMethod: input.initialMigration.importMethod,
          sourceReference: input.initialMigration.sourceReference,
          fileName: input.initialMigration.fileName,
          fileFormat: input.initialMigration.fileFormat,
          idempotencyKey: input.initialMigration.idempotencyKey,
          sourceType: input.initialMigration.sourceType,
          administratorName:
            input.initialMigration.administratorName || primaryAdmin.fullName,
          approvedByAdmin: true,
          evaluatedRows: input.initialMigration.evaluatedRows,
          resolutions: input.initialMigration.resolutions,
          mappedFields: input.initialMigration.mappedFields,
        });
        nextState = outcome.nextPlatform;
      }

      if (input.initialSoftwareMigrationRequest) {
        const targetBranchId =
          branchIdMap.get(input.initialSoftwareMigrationRequest.branchTempId) ??
          defaultBranchId;
        const reqRecord: SoftwareMigrationRequest = {
          id: `swreq-${timestamp}`,
          clinicId: id,
          branchId: targetBranchId,
          softwareName:
            input.initialSoftwareMigrationRequest.softwareName.trim(),
          preferredMethod:
            input.initialSoftwareMigrationRequest.preferredMethod,
          ...(input.initialSoftwareMigrationRequest.estimatedPatientCount !==
          undefined
            ? {
                estimatedPatientCount:
                  input.initialSoftwareMigrationRequest.estimatedPatientCount,
              }
            : {}),
          contactEmail:
            input.initialSoftwareMigrationRequest.contactEmail.trim() ||
            newClinic.contactEmail,
          contactPhone:
            input.initialSoftwareMigrationRequest.contactPhone.trim() ||
            newClinic.contactPhone,
          notes: input.initialSoftwareMigrationRequest.notes.trim(),
          requestedBy:
            input.initialSoftwareMigrationRequest.requestedBy.trim() ||
            primaryAdmin.fullName,
          requestedAt: new Date().toISOString(),
          status: 'Pending Coordinator Review',
        };
        nextState = {
          ...nextState,
          softwareMigrationRequests: [
            reqRecord,
            ...(nextState.softwareMigrationRequests ?? []),
          ],
        };
      }

      if (input.initialIntegrationConfig) {
        const sanitizedIntegration = sanitizeIntegrationConfigForStorage({
          ...input.initialIntegrationConfig,
          id: `int-${id}`,
          clinicId: id,
          updatedAt: new Date().toISOString(),
        });
        nextState = {
          ...nextState,
          clinicIntegrations: [
            ...(nextState.clinicIntegrations ?? []),
            sanitizedIntegration,
          ],
        };
      }

      return nextState;
    });

    return newClinic;
  };

  const completeClinicOnboarding = (
    clinicId: string,
    input: CreateCustomerClinicInput
  ) => {
    const target = platform.clinics.find((c) => c.id === clinicId);
    if (!target || target.isDemo) return;

    const timestamp = Date.now();
    const normalizedCapabilities: ClinicCapabilities = {
      doctorConsultations: input.capabilities.doctorConsultations,
      diagnosticTests: input.capabilities.diagnosticTests,
      homeSampleCollection:
        input.capabilities.diagnosticTests &&
        input.capabilities.homeSampleCollection,
    };

    const existingBranches = platform.branches.filter(
      (b) => b.clinicId === clinicId
    );
    const branchIdMap = new Map<string, string>();
    const updatedBranches: ClinicBranch[] = input.branches.map((draft, idx) => {
      const existingMatch = existingBranches.find(
        (b) => b.id === draft.tempId
      );
      const realId = existingMatch?.id ?? `branch-${timestamp}-${idx + 1}`;
      branchIdMap.set(draft.tempId, realId);
      const offersDiag =
        normalizedCapabilities.diagnosticTests &&
        draft.offersDiagnosticServices;
      return {
        id: realId,
        clinicId,
        code: draft.code.trim() || `BR-${String(idx + 1).padStart(2, '0')}`,
        name: draft.name.trim(),
        address: draft.address.trim() || input.address.trim(),
        locality:
          draft.locality.trim() || draft.city.trim() || input.city.trim(),
        city: draft.city.trim() || input.city.trim(),
        pincode: draft.pincode.trim() || input.pincode.trim(),
        phone: draft.phone.trim() || input.contactPhone.trim(),
        operatingHours: draft.operatingHours.map((d) => ({ ...d })),
        offersDiagnosticServices: offersDiag,
        homeCollectionAvailable:
          offersDiag &&
          normalizedCapabilities.homeSampleCollection &&
          draft.homeCollectionAvailable,
        isPrimary: idx === 0 ? true : draft.isPrimary,
        isActive: true,
      };
    });

    const fallbackBranchId = updatedBranches[0]?.id ?? '';
    const seenLocalities = new Set<string>();
    const clinicLocalities: SimulatedLocality[] = [];
    updatedBranches.forEach((b, idx) => {
      const locName = b.locality || b.city;
      if (locName && !seenLocalities.has(locName.toLowerCase())) {
        seenLocalities.add(locName.toLowerCase());
        clinicLocalities.push({
          id: `loc-${timestamp}-${clinicLocalities.length + 1}`,
          name: locName,
          xKm: idx === 0 ? 0 : idx * 2.5,
          yKm: idx === 0 ? 0 : idx * 1.2,
        });
      }
    });

    const addedDoctors: Doctor[] = normalizedCapabilities.doctorConsultations
      ? (input.doctors ?? []).map((doc, idx) => ({
          id: `doc-${timestamp}-${idx + 1}`,
          clinicId,
          branchId: branchIdMap.get(doc.branchTempId) ?? fallbackBranchId,
          code: `DR-${101 + idx}`,
          name: doc.name.trim(),
          qualification: doc.qualification.trim(),
          specialization: doc.specialization.trim(),
          consultationFeeInr: Math.max(0, doc.consultationFeeInr),
          roomNumber: doc.roomNumber.trim() || `OPD ${idx + 1}`,
          workingDays:
            doc.workingDays.length > 0 ? doc.workingDays : ['Monday'],
          opdStartTime: doc.opdStartTime,
          opdEndTime: doc.opdEndTime,
          slotDurationMinutes: doc.slotDurationMinutes || 15,
          status: 'Available',
          phone: doc.phone.trim(),
        }))
      : [];

    const addedTests: DiagnosticTestCatalogItem[] =
      normalizedCapabilities.diagnosticTests
        ? (input.diagnosticCatalog ?? []).map((tst, idx) => {
            const mapped = tst.branchTempIds
              .map((tid) => branchIdMap.get(tid))
              .filter((v): v is string => Boolean(v));
            return {
              id: `tst-${timestamp}-${idx + 1}`,
              clinicId,
              branchIds:
                mapped.length > 0
                  ? mapped
                  : updatedBranches.map((b) => b.id),
              code: tst.code.trim().toUpperCase(),
              name: tst.name.trim(),
              category: tst.category,
              priceInr: Math.max(0, tst.priceInr),
              fastingRequired: tst.fastingRequired,
              turnaroundHours: Math.max(1, tst.turnaroundHours || 6),
              isActive: true,
            };
          })
        : [];

    const addedPhlebs: Phlebotomist[] =
      normalizedCapabilities.diagnosticTests &&
      normalizedCapabilities.homeSampleCollection
        ? (input.phlebotomists ?? []).map((phl, idx) => {
            const loc =
              phl.currentLocation.trim() ||
              updatedBranches[0]?.locality ||
              input.city.trim();
            return {
              id: `phl-${timestamp}-${idx + 1}`,
              clinicId,
              branchId: branchIdMap.get(phl.branchTempId) ?? fallbackBranchId,
              employeeCode: `PHL-${String(idx + 1).padStart(2, '0')}`,
              name: phl.name.trim(),
              phone: phl.phone.trim(),
              assignedZones:
                phl.assignedZones.length > 0 ? phl.assignedZones : [loc],
              currentLocation: loc,
              lastConfirmedLocation: loc,
              locationUpdatesActive: false,
              status: 'Available',
              currentActivity: 'Available',
              activeBookingId: null,
              expectedAvailableAt: DEFAULT_ALLOCATION_SETTINGS.simulatedCurrentTime,
              shiftStart: phl.shiftStart || '07:00',
              shiftEnd: phl.shiftEnd || '15:00',
              vehicleType: phl.vehicleType,
              activeCollectionsToday: 0,
            };
          })
        : [];

    setPlatform((prev) => {
      let nextState: PlatformState = {
        ...prev,
        activeClinicId: clinicId,
        activeBranchId: 'ALL',
        clinics: prev.clinics.map((c) =>
          c.id === clinicId
            ? {
                ...c,
                name: input.name.trim(),
                clinicType: normalizedCapabilities.diagnosticTests
                  ? 'Clinic with Diagnostic Centre'
                  : 'Independent Clinic',
                operatingMode: input.operatingMode ?? c.operatingMode ?? 'standalone',
                contactPhone: input.contactPhone.trim(),
                contactEmail: input.contactEmail.trim(),
                address: input.address.trim(),
                city: input.city.trim(),
                pincode: input.pincode.trim(),
                registrationNumber:
                  input.registrationNumber?.trim() || c.registrationNumber,
                capabilities: normalizedCapabilities,
                onboardingCompleted: true,
              }
            : c
        ),
        branches: [
          ...prev.branches.filter((b) => b.clinicId !== clinicId),
          ...updatedBranches,
        ],
        doctors: [
          ...prev.doctors.filter((d) => d.clinicId !== clinicId),
          ...addedDoctors,
        ],
        diagnosticCatalog: [
          ...prev.diagnosticCatalog.filter((t) => t.clinicId !== clinicId),
          ...addedTests,
        ],
        phlebotomists: [
          ...prev.phlebotomists.filter((p) => p.clinicId !== clinicId),
          ...addedPhlebs,
        ],
        clinicSettingsByTenant: {
          ...prev.clinicSettingsByTenant,
          [clinicId]: {
            clinicId,
            appointmentSettings:
              input.appointmentSettings ?? DEFAULT_APPOINTMENT_SETTINGS,
            allocationSettings:
              prev.clinicSettingsByTenant[clinicId]?.allocationSettings ??
              DEFAULT_ALLOCATION_SETTINGS,
            simulatedLocalities:
              clinicLocalities.length > 0
                ? clinicLocalities
                : prev.clinicSettingsByTenant[clinicId]?.simulatedLocalities ??
                  [],
          },
        },
        conversationConfigs: prev.conversationConfigs.map((cfg) =>
          cfg.clinicId === clinicId && input.conversationConfig
            ? {
                ...cfg,
                ...input.conversationConfig,
              }
            : cfg
        ),
      };

      if (input.initialMigration && input.initialMigration.evaluatedRows.length > 0) {
        const targetBranchId =
          branchIdMap.get(input.initialMigration.branchTempId) ??
          fallbackBranchId;
        const outcome = executePatientImportBatch(nextState, {
          clinicId,
          branchId: targetBranchId,
          importMethod: input.initialMigration.importMethod,
          sourceReference: input.initialMigration.sourceReference,
          fileName: input.initialMigration.fileName,
          fileFormat: input.initialMigration.fileFormat,
          idempotencyKey: input.initialMigration.idempotencyKey,
          sourceType: input.initialMigration.sourceType,
          administratorName:
            input.initialMigration.administratorName ||
            input.adminUser.fullName.trim() ||
            'Clinic Admin',
          approvedByAdmin: true,
          evaluatedRows: input.initialMigration.evaluatedRows,
          resolutions: input.initialMigration.resolutions,
          mappedFields: input.initialMigration.mappedFields,
        });
        nextState = outcome.nextPlatform;
      }

      if (input.initialSoftwareMigrationRequest) {
        const targetBranchId =
          branchIdMap.get(input.initialSoftwareMigrationRequest.branchTempId) ??
          fallbackBranchId;
        const reqRecord: SoftwareMigrationRequest = {
          id: `swreq-${timestamp}`,
          clinicId,
          branchId: targetBranchId,
          softwareName:
            input.initialSoftwareMigrationRequest.softwareName.trim(),
          preferredMethod:
            input.initialSoftwareMigrationRequest.preferredMethod,
          ...(input.initialSoftwareMigrationRequest.estimatedPatientCount !==
          undefined
            ? {
                estimatedPatientCount:
                  input.initialSoftwareMigrationRequest.estimatedPatientCount,
              }
            : {}),
          contactEmail:
            input.initialSoftwareMigrationRequest.contactEmail.trim() ||
            input.contactEmail.trim(),
          contactPhone:
            input.initialSoftwareMigrationRequest.contactPhone.trim() ||
            input.contactPhone.trim(),
          notes: input.initialSoftwareMigrationRequest.notes.trim(),
          requestedBy:
            input.initialSoftwareMigrationRequest.requestedBy.trim() ||
            input.adminUser.fullName.trim() ||
            'Clinic Admin',
          requestedAt: new Date().toISOString(),
          status: 'Pending Coordinator Review',
        };
        nextState = {
          ...nextState,
          softwareMigrationRequests: [
            reqRecord,
            ...(nextState.softwareMigrationRequests ?? []),
          ],
        };
      }

      if (input.initialIntegrationConfig) {
        const sanitizedIntegration = sanitizeIntegrationConfigForStorage({
          ...input.initialIntegrationConfig,
          id: `int-${clinicId}`,
          clinicId,
          updatedAt: new Date().toISOString(),
        });
        nextState = {
          ...nextState,
          clinicIntegrations: [
            ...(nextState.clinicIntegrations ?? []).filter(
              (cfg) => cfg.clinicId !== clinicId
            ),
            sanitizedIntegration,
          ],
        };
      }

      return nextState;
    });
  };

  const addTenantUser = (userInput: {
    fullName: string;
    email: string;
    phone: string;
    role: TenantUserRole;
    branchIds: string[];
  }) => {
    const created: TenantUser = {
      id: `user-${Date.now()}`,
      clinicId: activeClinicId,
      branchIds:
        userInput.branchIds.length > 0
          ? userInput.branchIds
          : state.branches.map((b) => b.id),
      fullName: userInput.fullName.trim(),
      email: userInput.email.trim(),
      phone: userInput.phone.trim(),
      role: userInput.role,
      isActive: true,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    setPlatform((prev) => ({
      ...prev,
      users: [...prev.users, created],
    }));
  };

  const toggleTenantUserStatus = (userId: string) => {
    setPlatform((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === userId && u.clinicId === activeClinicId
          ? { ...u, isActive: !u.isActive }
          : u
      ),
    }));
  };

  // --- Clinic & Branch Configuration ---
  const updateProfile = (profile: ClinicProfile) => {
    setPlatform((prev) => ({
      ...prev,
      clinics: prev.clinics.map((c) =>
        c.id === activeClinicId
          ? {
              ...c,
              name: profile.name,
              contactPhone: profile.phone,
              contactEmail: profile.email,
              address: profile.address,
              city: profile.city,
              pincode: profile.pincode,
              registrationNumber: profile.registrationNumber,
            }
          : c
      ),
      branches: prev.branches.map((b) => {
        if (b.clinicId !== activeClinicId) return b;
        const targetBranchId =
          prev.activeBranchId !== 'ALL'
            ? prev.activeBranchId
            : prev.branches.find((x) => x.clinicId === activeClinicId && x.isPrimary)
                ?.id;
        if (b.id !== targetBranchId) return b;
        return {
          ...b,
          name: profile.branchLabel,
          code: profile.centreCode,
          phone: profile.phone,
          address: profile.address,
          city: profile.city,
          pincode: profile.pincode,
        };
      }),
    }));
  };

  const updateClinicType = (clinicType: ClinicType) => {
    setPlatform((prev) => ({
      ...prev,
      clinics: prev.clinics.map((c) =>
        c.id === activeClinicId ? { ...c, clinicType } : c
      ),
    }));
  };

  const updateClinicCapabilities = (capabilities: ClinicCapabilities) => {
    const normalized: ClinicCapabilities = {
      ...capabilities,
      homeSampleCollection:
        capabilities.diagnosticTests && capabilities.homeSampleCollection,
    };

    setPlatform((prev) => {
      const existingSettings = prev.clinicSettingsByTenant[activeClinicId];
      return {
        ...prev,
        clinics: prev.clinics.map((c) =>
          c.id === activeClinicId
            ? {
                ...c,
                capabilities: normalized,
                clinicType: normalized.diagnosticTests
                  ? 'Clinic with Diagnostic Centre'
                  : 'Independent Clinic',
              }
            : c
        ),
        clinicSettingsByTenant: existingSettings
          ? {
              ...prev.clinicSettingsByTenant,
              [activeClinicId]: {
                ...existingSettings,
                appointmentSettings: {
                  ...existingSettings.appointmentSettings,
                  homeCollectionEnabled: normalized.homeSampleCollection,
                },
              },
            }
          : prev.clinicSettingsByTenant,
      };
    });
  };

  const updateWorkingHours = (hours: WorkingDayConfig[], branchId?: string) => {
    setPlatform((prev) => {
      const targetBranchId =
        branchId ??
        (prev.activeBranchId !== 'ALL' ? prev.activeBranchId : null);

      return {
        ...prev,
        clinics:
          !targetBranchId
            ? prev.clinics.map((c) =>
                c.id === activeClinicId ? { ...c, operatingHours: hours } : c
              )
            : prev.clinics,
        branches: prev.branches.map((b) => {
          if (b.clinicId !== activeClinicId) return b;
          if (targetBranchId) {
            return b.id === targetBranchId ? { ...b, operatingHours: hours } : b;
          }
          return b.isPrimary ? { ...b, operatingHours: hours } : b;
        }),
      };
    });
  };

  const addBranch = (
    branchInput: Omit<ClinicBranch, 'id' | 'clinicId'>
  ): ClinicBranch => {
    const created: ClinicBranch = {
      ...branchInput,
      id: `branch-${Date.now()}`,
      clinicId: activeClinicId,
    };

    setPlatform((prev) => {
      const hasLoc = prev.clinicSettingsByTenant[
        activeClinicId
      ]?.simulatedLocalities.some(
        (l) => l.name.toLowerCase() === created.locality.toLowerCase()
      );
      const existingTenantSettings = prev.clinicSettingsByTenant[activeClinicId];

      return {
        ...prev,
        branches: [...prev.branches, created],
        clinicSettingsByTenant:
          !hasLoc && existingTenantSettings && created.locality
            ? {
                ...prev.clinicSettingsByTenant,
                [activeClinicId]: {
                  ...existingTenantSettings,
                  simulatedLocalities: [
                    ...existingTenantSettings.simulatedLocalities,
                    {
                      id: `loc-${Date.now()}`,
                      name: created.locality,
                      xKm: 2.5,
                      yKm: 1.5,
                    },
                  ],
                },
              }
            : prev.clinicSettingsByTenant,
      };
    });

    return created;
  };

  const updateBranch = (branch: ClinicBranch) => {
    if (!belongsToClinic(branch, activeClinicId)) return;
    setPlatform((prev) => ({
      ...prev,
      branches: prev.branches.map((b) =>
        b.id === branch.id && b.clinicId === activeClinicId ? branch : b
      ),
    }));
  };

  const updateAppointmentSettings = (
    appointmentSettings: AppointmentSettings
  ) => {
    setPlatform((prev) => {
      const current = prev.clinicSettingsByTenant[activeClinicId];
      if (!current) return prev;
      return {
        ...prev,
        clinicSettingsByTenant: {
          ...prev.clinicSettingsByTenant,
          [activeClinicId]: {
            ...current,
            appointmentSettings,
          },
        },
      };
    });
  };

  const updateAllocationSettings = (allocationSettings: AllocationSettings) => {
    setPlatform((prev) => {
      const current = prev.clinicSettingsByTenant[activeClinicId];
      if (!current) return prev;
      return {
        ...prev,
        clinicSettingsByTenant: {
          ...prev.clinicSettingsByTenant,
          [activeClinicId]: {
            ...current,
            allocationSettings,
          },
        },
      };
    });
  };

  const updateConversationConfig = (config: ConversationConfig) => {
    if (!belongsToClinic(config, activeClinicId)) return;
    setPlatform((prev) => {
      const exists = prev.conversationConfigs.some(
        (c) => c.id === config.id && c.clinicId === activeClinicId
      );
      return {
        ...prev,
        conversationConfigs: exists
          ? prev.conversationConfigs.map((c) =>
              c.id === config.id && c.clinicId === activeClinicId ? config : c
            )
          : [...prev.conversationConfigs, { ...config, clinicId: activeClinicId }],
      };
    });
  };

  const addSimulatedLocality = (
    localityInput: Omit<SimulatedLocality, 'id'>
  ) => {
    const created: SimulatedLocality = {
      ...localityInput,
      id: `loc-${Date.now()}`,
    };
    setPlatform((prev) => {
      const current = prev.clinicSettingsByTenant[activeClinicId];
      if (!current) return prev;
      return {
        ...prev,
        clinicSettingsByTenant: {
          ...prev.clinicSettingsByTenant,
          [activeClinicId]: {
            ...current,
            simulatedLocalities: [...current.simulatedLocalities, created],
          },
        },
      };
    });
  };

  const removeSimulatedLocality = (localityId: string) => {
    setPlatform((prev) => {
      const current = prev.clinicSettingsByTenant[activeClinicId];
      if (!current) return prev;
      return {
        ...prev,
        clinicSettingsByTenant: {
          ...prev.clinicSettingsByTenant,
          [activeClinicId]: {
            ...current,
            simulatedLocalities: current.simulatedLocalities.filter(
              (l) => l.id !== localityId
            ),
          },
        },
      };
    });
  };

  // --- Tenant-Scoped CRUD ---
  const addPatient = (
    patientInput: Omit<Patient, 'id' | 'uhid' | 'registeredAt' | 'clinicId'>
  ): Patient => {
    const clinicPatientCount = platform.patients.filter(
      (p) => p.clinicId === activeClinicId
    ).length;
    const prefix = state.clinic.code.slice(-2);
    const nextNumber = 401 + clinicPatientCount + 1;
    const created: Patient = {
      ...patientInput,
      primaryBranchId: patientInput.primaryBranchId || getDefaultBranchId(),
      clinicId: activeClinicId,
      id: `pat-${Date.now()}`,
      uhid: `${prefix}-2026-0${nextNumber}`,
      registeredAt: new Date().toISOString().slice(0, 10),
    };
    setPlatform((prev) => ({
      ...prev,
      patients: [created, ...prev.patients],
    }));
    return created;
  };

  const updatePatient = (patient: Patient) => {
    if (!belongsToClinic(patient, activeClinicId)) return;
    setPlatform((prev) => ({
      ...prev,
      patients: prev.patients.map((p) =>
        p.id === patient.id && p.clinicId === activeClinicId ? patient : p
      ),
    }));
  };

  const addDoctor = (
    doctorInput: Omit<Doctor, 'id' | 'code' | 'clinicId'>
  ) => {
    const clinicDocCount = platform.doctors.filter(
      (d) => d.clinicId === activeClinicId
    ).length;
    const nextCode = 101 + clinicDocCount;
    const created: Doctor = {
      ...doctorInput,
      branchId: doctorInput.branchId || getDefaultBranchId(),
      clinicId: activeClinicId,
      id: `doc-${Date.now()}`,
      code: `DR-${nextCode}`,
    };
    setPlatform((prev) => ({
      ...prev,
      doctors: [...prev.doctors, created],
    }));
  };

  const updateDoctor = (doctor: Doctor) => {
    if (!belongsToClinic(doctor, activeClinicId)) return;
    setPlatform((prev) => ({
      ...prev,
      doctors: prev.doctors.map((d) =>
        d.id === doctor.id && d.clinicId === activeClinicId ? doctor : d
      ),
    }));
  };

  const updateDoctorStatus = (doctorId: string, status: DoctorStatus) => {
    setPlatform((prev) => ({
      ...prev,
      doctors: prev.doctors.map((d) =>
        d.id === doctorId && d.clinicId === activeClinicId
          ? { ...d, status }
          : d
      ),
    }));
  };

  const addAppointment = (
    appointmentInput: Omit<Appointment, 'id' | 'tokenNumber' | 'clinicId'>
  ) => {
    const clinicAptCount = platform.appointments.filter(
      (a) => a.clinicId === activeClinicId
    ).length;
    const nextToken = String(clinicAptCount + 1).padStart(2, '0');
    const created: Appointment = {
      ...appointmentInput,
      branchId: appointmentInput.branchId || getDefaultBranchId(),
      clinicId: activeClinicId,
      id: `apt-${Date.now()}`,
      tokenNumber: `OPD-${nextToken}`,
    };
    setPlatform((prev) => ({
      ...prev,
      appointments: [created, ...prev.appointments],
    }));
  };

  const updateAppointmentStatus = (
    appointmentId: string,
    status: AppointmentStatus
  ) => {
    setPlatform((prev) => ({
      ...prev,
      appointments: prev.appointments.map((a) =>
        a.id === appointmentId && a.clinicId === activeClinicId
          ? { ...a, status }
          : a
      ),
    }));
  };

  const toggleAppointmentPayment = (appointmentId: string) => {
    setPlatform((prev) => ({
      ...prev,
      appointments: prev.appointments.map((a) =>
        a.id === appointmentId && a.clinicId === activeClinicId
          ? { ...a, paymentStatus: a.paymentStatus === 'Paid' ? 'Pending' : 'Paid' }
          : a
      ),
    }));
  };

  const addDiagnosticBooking = (
    bookingInput: Omit<DiagnosticBooking, 'id' | 'bookingCode' | 'clinicId'>
  ): DiagnosticBooking => {
    const clinicBookingCount = platform.diagnosticBookings.filter(
      (b) => b.clinicId === activeClinicId
    ).length;
    const nextCode = 2041 + clinicBookingCount;
    const created: DiagnosticBooking = {
      ...bookingInput,
      branchId: bookingInput.branchId || getDefaultBranchId(),
      clinicId: activeClinicId,
      id: `diag-${Date.now()}`,
      bookingCode: `DX-${nextCode}`,
    };
    setPlatform((prev) => {
      const updatedPhlebotomists = created.phlebotomistId
        ? prev.phlebotomists.map((phl) =>
            phl.id === created.phlebotomistId &&
            phl.clinicId === activeClinicId &&
            phl.status === 'Available' &&
            !phl.activeBookingId
              ? {
                  ...phl,
                  status: 'Assigned' as PhlebotomistStatus,
                  currentActivity: 'Booking Assigned' as PhlebotomistActivity,
                  locationUpdatesActive: false,
                  activeBookingId: created.id,
                  expectedAvailableAt: formatMinutesToTime(
                    parseTimeToMinutes(created.timeSlot) +
                      state.allocationSettings.collectionDurationMinutes
                  ),
                }
              : phl
          )
        : prev.phlebotomists;

      return {
        ...prev,
        diagnosticBookings: [created, ...prev.diagnosticBookings],
        phlebotomists: updatedPhlebotomists,
      };
    });
    return created;
  };

  const updateDiagnosticStatus = (
    bookingId: string,
    status: DiagnosticStatus
  ) => {
    setPlatform((prev) => {
      const updatedBookings = prev.diagnosticBookings.map((b) =>
        b.id === bookingId && b.clinicId === activeClinicId
          ? { ...b, status }
          : b
      );

      const shouldReleaseActive =
        status === 'Sample Collected' ||
        status === 'Processing' ||
        status === 'Report Ready' ||
        status === 'Cancelled';

      const updatedPhlebotomists = shouldReleaseActive
        ? prev.phlebotomists.map((phl) => {
            if (
              phl.clinicId !== activeClinicId ||
              phl.activeBookingId !== bookingId
            ) {
              return phl;
            }

            const nextQueued = findActiveBookingForPhlebotomist(
              { ...phl, activeBookingId: null },
              updatedBookings
            );

            if (nextQueued) {
              return {
                ...phl,
                status: 'Assigned' as PhlebotomistStatus,
                currentActivity: 'Booking Assigned' as PhlebotomistActivity,
                locationUpdatesActive: false,
                activeBookingId: nextQueued.id,
                expectedAvailableAt: formatMinutesToTime(
                  parseTimeToMinutes(nextQueued.timeSlot) +
                    state.allocationSettings.collectionDurationMinutes
                ),
              };
            }

            const isCompleted = status === 'Sample Collected';
            return {
              ...phl,
              status: 'Available' as PhlebotomistStatus,
              currentActivity: (isCompleted
                ? 'Collection Completed'
                : 'Available') as PhlebotomistActivity,
              locationUpdatesActive: false,
              activeBookingId: null,
              expectedAvailableAt: state.allocationSettings.simulatedCurrentTime,
            };
          })
        : prev.phlebotomists;

      return {
        ...prev,
        diagnosticBookings: updatedBookings,
        phlebotomists: updatedPhlebotomists,
      };
    });
  };

  const assignPhlebotomist = (
    bookingId: string,
    phlebotomistId: string | null,
    allocationExplanation?: AllocationExplanation
  ) => {
    setPlatform((prev) => {
      const targetBooking = prev.diagnosticBookings.find(
        (b) => b.id === bookingId && b.clinicId === activeClinicId
      );
      if (!targetBooking) return prev;

      const updatedPhlebotomists = prev.phlebotomists.map((phl) => {
        if (phl.clinicId !== activeClinicId) return phl;
        if (phl.activeBookingId === bookingId && phl.id !== phlebotomistId) {
          return {
            ...phl,
            status: 'Available' as PhlebotomistStatus,
            currentActivity: 'Available' as PhlebotomistActivity,
            locationUpdatesActive: false,
            activeBookingId: null,
            expectedAvailableAt: state.allocationSettings.simulatedCurrentTime,
          };
        }
        if (
          phl.id === phlebotomistId &&
          targetBooking.status === 'Booked' &&
          phl.status === 'Available' &&
          !phl.activeBookingId
        ) {
          return {
            ...phl,
            status: 'Assigned' as PhlebotomistStatus,
            currentActivity: 'Booking Assigned' as PhlebotomistActivity,
            locationUpdatesActive: false,
            activeBookingId: bookingId,
            expectedAvailableAt: formatMinutesToTime(
              parseTimeToMinutes(targetBooking.timeSlot) +
                state.allocationSettings.collectionDurationMinutes
            ),
          };
        }
        return phl;
      });

      return {
        ...prev,
        diagnosticBookings: prev.diagnosticBookings.map((b) =>
          b.id === bookingId && b.clinicId === activeClinicId
            ? {
                ...b,
                phlebotomistId,
                allocationExplanation:
                  allocationExplanation ?? b.allocationExplanation,
              }
            : b
        ),
        phlebotomists: updatedPhlebotomists,
      };
    });
  };

  const rescheduleDiagnosticBooking = (
    bookingId: string,
    newTimeSlot: string,
    newPhlebotomistId: string | null,
    allocationExplanation: AllocationExplanation
  ) => {
    setPlatform((prev) => {
      const updatedBookings = prev.diagnosticBookings.map((b) =>
        b.id === bookingId && b.clinicId === activeClinicId
          ? {
              ...b,
              timeSlot: newTimeSlot,
              phlebotomistId: newPhlebotomistId,
              allocationExplanation,
            }
          : b
      );

      const updatedPhlebotomists = prev.phlebotomists.map((phl) => {
        if (phl.clinicId !== activeClinicId) return phl;
        if (phl.activeBookingId === bookingId && phl.id !== newPhlebotomistId) {
          const fallback = findActiveBookingForPhlebotomist(
            { ...phl, activeBookingId: null },
            updatedBookings
          );
          if (fallback) {
            return {
              ...phl,
              status: 'Assigned' as PhlebotomistStatus,
              currentActivity: 'Booking Assigned' as PhlebotomistActivity,
              locationUpdatesActive: false,
              activeBookingId: fallback.id,
            };
          }
          return {
            ...phl,
            status: 'Available' as PhlebotomistStatus,
            currentActivity: 'Available' as PhlebotomistActivity,
            locationUpdatesActive: false,
            activeBookingId: null,
            expectedAvailableAt: state.allocationSettings.simulatedCurrentTime,
          };
        }
        if (
          phl.id === newPhlebotomistId &&
          phl.status === 'Available' &&
          !phl.activeBookingId
        ) {
          return {
            ...phl,
            status: 'Assigned' as PhlebotomistStatus,
            currentActivity: 'Booking Assigned' as PhlebotomistActivity,
            locationUpdatesActive: false,
            activeBookingId: bookingId,
            expectedAvailableAt: formatMinutesToTime(
              parseTimeToMinutes(newTimeSlot) +
                state.allocationSettings.collectionDurationMinutes
            ),
          };
        }
        return phl;
      });

      return {
        ...prev,
        diagnosticBookings: updatedBookings,
        phlebotomists: updatedPhlebotomists,
      };
    });
  };

  const toggleDiagnosticPayment = (bookingId: string) => {
    setPlatform((prev) => ({
      ...prev,
      diagnosticBookings: prev.diagnosticBookings.map((b) =>
        b.id === bookingId && b.clinicId === activeClinicId
          ? { ...b, paymentStatus: b.paymentStatus === 'Paid' ? 'Pending' : 'Paid' }
          : b
      ),
    }));
  };

  const addDiagnosticCatalogItem = (
    itemInput: Omit<DiagnosticTestCatalogItem, 'id' | 'clinicId'>
  ) => {
    const created: DiagnosticTestCatalogItem = {
      ...itemInput,
      clinicId: activeClinicId,
      branchIds:
        itemInput.branchIds.length > 0
          ? itemInput.branchIds
          : state.branches.map((b) => b.id),
      id: `tst-${Date.now()}`,
    };
    setPlatform((prev) => ({
      ...prev,
      diagnosticCatalog: [...prev.diagnosticCatalog, created],
    }));
  };

  const toggleDiagnosticCatalogActive = (testId: string) => {
    setPlatform((prev) => ({
      ...prev,
      diagnosticCatalog: prev.diagnosticCatalog.map((t) =>
        t.id === testId && t.clinicId === activeClinicId
          ? { ...t, isActive: !t.isActive }
          : t
      ),
    }));
  };

  const addPhlebotomist = (
    input: Omit<
      Phlebotomist,
      | 'id'
      | 'clinicId'
      | 'employeeCode'
      | 'activeCollectionsToday'
      | 'currentActivity'
    >
  ): StatusTransitionResult => {
    if (
      input.status === 'Travelling' ||
      input.status === 'Collecting Sample' ||
      input.status === 'Assigned'
    ) {
      return {
        ok: false,
        error: `New phlebotomists without an assigned booking cannot start in ${input.status} status. Select Available or Off Duty first, then assign a booking.`,
      };
    }

    const clinicStaffCount = platform.phlebotomists.filter(
      (p) => p.clinicId === activeClinicId
    ).length;
    const nextNum = String(clinicStaffCount + 1).padStart(2, '0');
    const created: Phlebotomist = {
      ...input,
      branchId: input.branchId || getDefaultBranchId(),
      clinicId: activeClinicId,
      id: `phl-${Date.now()}`,
      employeeCode: `PHL-${nextNum}`,
      activeBookingId: null,
      locationUpdatesActive: false,
      currentActivity: deriveActivityForStatus(input.status),
      activeCollectionsToday: 0,
    };
    setPlatform((prev) => ({
      ...prev,
      phlebotomists: [...prev.phlebotomists, created],
    }));
    return { ok: true };
  };

  const updatePhlebotomist = (
    phlebotomist: Phlebotomist
  ): StatusTransitionResult => {
    if (!belongsToClinic(phlebotomist, activeClinicId)) {
      return {
        ok: false,
        error: 'Tenant isolation check failed: record belongs to a different clinic.',
      };
    }

    const existing = platform.phlebotomists.find(
      (p) => p.id === phlebotomist.id && p.clinicId === activeClinicId
    );
    if (!existing) {
      return { ok: false, error: 'Phlebotomist record not found.' };
    }

    const nextWithProfile: PlatformState = {
      ...platform,
      phlebotomists: platform.phlebotomists.map((p) =>
        p.id === phlebotomist.id && p.clinicId === activeClinicId
          ? {
              ...p,
              branchId: phlebotomist.branchId,
              name: phlebotomist.name,
              phone: phlebotomist.phone,
              assignedZones: phlebotomist.assignedZones,
              currentLocation: phlebotomist.currentLocation,
              lastConfirmedLocation: phlebotomist.lastConfirmedLocation,
              shiftStart: phlebotomist.shiftStart,
              shiftEnd: phlebotomist.shiftEnd,
              vehicleType: phlebotomist.vehicleType,
              expectedAvailableAt: phlebotomist.expectedAvailableAt,
            }
          : p
      ),
    };

    if (phlebotomist.status !== existing.status) {
      const check = applyPhlebotomistStatusTransition(
        nextWithProfile,
        activeClinicId,
        phlebotomist.id,
        phlebotomist.status
      );
      if (!check.result.ok) {
        return check.result;
      }
      if (check.nextState) {
        setPlatform(check.nextState);
      }
      return check.result;
    }

    setPlatform(nextWithProfile);
    return { ok: true };
  };

  const transitionPhlebotomistStatus = (
    phlebotomistId: string,
    nextStatus: PhlebotomistStatus
  ): StatusTransitionResult => {
    const evaluation = applyPhlebotomistStatusTransition(
      platform,
      activeClinicId,
      phlebotomistId,
      nextStatus
    );
    if (!evaluation.result.ok) {
      return evaluation.result;
    }
    setPlatform((prev) => {
      const latest = applyPhlebotomistStatusTransition(
        prev,
        activeClinicId,
        phlebotomistId,
        nextStatus
      );
      return latest.nextState ?? prev;
    });
    return { ok: true };
  };

  const updatePhlebotomistLocation = (
    phlebotomistId: string,
    location: string
  ) => {
    setPlatform((prev) => ({
      ...prev,
      phlebotomists: prev.phlebotomists.map((p) =>
        p.id === phlebotomistId && p.clinicId === activeClinicId
          ? {
              ...p,
              currentLocation: location,
              lastConfirmedLocation: location,
            }
          : p
      ),
    }));
  };

  const startPhlebotomistTravel = (
    phlebotomistId: string,
    bookingId?: string
  ): StatusTransitionResult => {
    const evaluation = applyPhlebotomistStatusTransition(
      platform,
      activeClinicId,
      phlebotomistId,
      'Travelling',
      bookingId
    );
    if (!evaluation.result.ok) {
      return evaluation.result;
    }
    setPlatform((prev) => {
      const latest = applyPhlebotomistStatusTransition(
        prev,
        activeClinicId,
        phlebotomistId,
        'Travelling',
        bookingId
      );
      return latest.nextState ?? prev;
    });
    return { ok: true };
  };

  const startPhlebotomistCollection = (
    phlebotomistId: string,
    bookingId?: string
  ): StatusTransitionResult => {
    const evaluation = applyPhlebotomistStatusTransition(
      platform,
      activeClinicId,
      phlebotomistId,
      'Collecting Sample',
      bookingId
    );
    if (!evaluation.result.ok) {
      return evaluation.result;
    }
    setPlatform((prev) => {
      const latest = applyPhlebotomistStatusTransition(
        prev,
        activeClinicId,
        phlebotomistId,
        'Collecting Sample',
        bookingId
      );
      return latest.nextState ?? prev;
    });
    return { ok: true };
  };

  const completePhlebotomistCollection = (
    phlebotomistId: string,
    bookingId: string
  ): NextAssignmentResult | null => {
    const phleb = platform.phlebotomists.find(
      (p) => p.id === phlebotomistId && p.clinicId === activeClinicId
    );
    const booking = platform.diagnosticBookings.find(
      (b) => b.id === bookingId && b.clinicId === activeClinicId
    );
    if (!phleb || !booking) return null;

    const completedAtClock = formatRecordedClock();
    const lastConfirmedLocation =
      booking.locality || phleb.currentLocation || phleb.lastConfirmedLocation;

    const updatedBookingsAll = platform.diagnosticBookings.map((b) =>
      b.id === bookingId && b.clinicId === activeClinicId
        ? {
            ...b,
            status: 'Sample Collected' as DiagnosticStatus,
            collectionCompletedAt: completedAtClock,
          }
        : b
    );

    const tenantBookingsOnly = updatedBookingsAll.filter(
      (b) => b.clinicId === activeClinicId
    );

    const nextResult = evaluateNextAssignmentForPhlebotomist({
      phlebotomist: {
        ...phleb,
        currentLocation: lastConfirmedLocation,
        lastConfirmedLocation,
      },
      completedBookingId: bookingId,
      lastConfirmedLocation,
      completedAtTime: state.allocationSettings.simulatedCurrentTime,
      date: booking.date,
      bookings: tenantBookingsOnly,
      localities: state.simulatedLocalities,
      settings: state.allocationSettings,
    });

    const nextBooking = nextResult.assignedBooking;
    const finalBookings = nextBooking
      ? updatedBookingsAll.map((b) =>
          b.id === nextBooking.id && b.clinicId === activeClinicId
            ? {
                ...b,
                phlebotomistId: phleb.id,
                allocationExplanation:
                  nextResult.explanation ?? b.allocationExplanation,
              }
            : b
        )
      : updatedBookingsAll;

    const dispatchOutcome = `Collection Completed (${booking.bookingCode} at ${completedAtClock}). ${nextResult.summary}`;

    setPlatform((prev) => ({
      ...prev,
      diagnosticBookings: finalBookings,
      phlebotomists: prev.phlebotomists.map((p) =>
        p.id === phlebotomistId && p.clinicId === activeClinicId
          ? nextBooking
            ? {
                ...p,
                status: 'Assigned',
                currentActivity: 'Booking Assigned',
                currentLocation: lastConfirmedLocation,
                lastConfirmedLocation,
                locationUpdatesActive: false,
                activeBookingId: nextBooking.id,
                expectedAvailableAt: formatMinutesToTime(
                  parseTimeToMinutes(nextBooking.timeSlot) +
                    state.allocationSettings.collectionDurationMinutes
                ),
                lastCompletedAt: completedAtClock,
                lastCompletedBookingCode: booking.bookingCode,
                lastDispatchOutcome: dispatchOutcome,
                activeCollectionsToday: p.activeCollectionsToday + 1,
              }
            : {
                ...p,
                status: 'Available',
                currentActivity: 'Collection Completed',
                currentLocation: lastConfirmedLocation,
                lastConfirmedLocation,
                locationUpdatesActive: false,
                activeBookingId: null,
                expectedAvailableAt:
                  state.allocationSettings.simulatedCurrentTime,
                lastCompletedAt: completedAtClock,
                lastCompletedBookingCode: booking.bookingCode,
                lastDispatchOutcome: dispatchOutcome,
                activeCollectionsToday: p.activeCollectionsToday + 1,
              }
          : p
      ),
    }));

    return nextResult;
  };

  const commitPatientImportBatch = (input: {
    branchId: string;
    importMethod: ImportMethod;
    sourceReference: string;
    fileName: string;
    fileFormat: PatientImportBatch['fileFormat'];
    idempotencyKey: string;
    sourceType: MigrationSourceType;
    administratorName: string;
    approvedByAdmin: boolean;
    evaluatedRows: ParsedMigrationRow[];
    resolutions: Record<number, DuplicateResolutionAction>;
    mappedFields: PatientImportField[];
  }): CommitPatientImportOutcome => {
    const outcome = executePatientImportBatch(platform, {
      ...input,
      clinicId: activeClinicId,
      branchId: input.branchId || getDefaultBranchId(),
    });
    if (!outcome.wasIdempotentReplay) {
      setPlatform((prev) => {
        const latest = executePatientImportBatch(prev, {
          ...input,
          clinicId: activeClinicId,
          branchId: input.branchId || getDefaultBranchId(),
        });
        return latest.nextPlatform;
      });
    }
    return outcome;
  };

  const rollbackPatientImportBatch = (
    batchId: string,
    administratorName?: string
  ): RollbackBatchOutcome => {
    const outcome = executeBatchRollback(
      platform,
      activeClinicId,
      batchId,
      administratorName
    );
    if (outcome.batch && outcome.batch.status === 'Rolled Back') {
      setPlatform((prev) =>
        executeBatchRollback(prev, activeClinicId, batchId, administratorName)
          .nextPlatform
      );
    }
    return outcome;
  };

  const submitSoftwareMigrationRequest = (input: {
    branchId: string;
    softwareName: string;
    preferredMethod: SoftwareConnectionMethod;
    estimatedPatientCount?: number;
    contactEmail: string;
    contactPhone: string;
    notes: string;
    requestedBy: string;
  }): SoftwareMigrationRequest => {
    const resolvedBranchId = input.branchId || getDefaultBranchId();
    const record: SoftwareMigrationRequest = {
      id: `swreq-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      clinicId: activeClinicId,
      branchId: resolvedBranchId,
      softwareName: input.softwareName.trim(),
      preferredMethod: input.preferredMethod,
      ...(input.estimatedPatientCount !== undefined
        ? { estimatedPatientCount: input.estimatedPatientCount }
        : {}),
      contactEmail: input.contactEmail.trim() || state.profile.email,
      contactPhone: input.contactPhone.trim() || state.profile.phone,
      notes: input.notes.trim(),
      requestedBy: input.requestedBy.trim() || 'Clinic Administrator',
      requestedAt: new Date().toISOString(),
      status: 'Pending Coordinator Review',
    };
    setPlatform((prev) => ({
      ...prev,
      softwareMigrationRequests: [
        record,
        ...(prev.softwareMigrationRequests ?? []),
      ],
    }));
    return record;
  };

  const updateClinicOperatingMode = (mode: OperatingMode) => {
    setPlatform((prev) => {
      const hasIntegration = (prev.clinicIntegrations ?? []).some(
        (cfg) => cfg.clinicId === activeClinicId
      );
      const nextIntegrations =
        mode === 'connected' && !hasIntegration
          ? [
              ...(prev.clinicIntegrations ?? []),
              createDefaultIntegrationConfig(activeClinicId),
            ]
          : prev.clinicIntegrations ?? [];

      return {
        ...prev,
        clinics: prev.clinics.map((c) =>
          c.id === activeClinicId ? { ...c, operatingMode: mode } : c
        ),
        clinicIntegrations: nextIntegrations,
      };
    });
  };

  const saveIntegrationConfig = (config: ClinicIntegrationConfig) => {
    if (config.clinicId !== activeClinicId) return;
    const sanitized = sanitizeIntegrationConfigForStorage({
      ...config,
      updatedAt: new Date().toISOString(),
    });
    setPlatform((prev) => {
      const exists = (prev.clinicIntegrations ?? []).some(
        (c) => c.clinicId === activeClinicId
      );
      return {
        ...prev,
        clinicIntegrations: exists
          ? (prev.clinicIntegrations ?? []).map((c) =>
              c.clinicId === activeClinicId ? sanitized : c
            )
          : [...(prev.clinicIntegrations ?? []), sanitized],
      };
    });
  };

  const runManualIntegrationTest = (): ConnectedActionResult<{
    softwareName: string;
    latencyMsSimulated: number;
    supportedCount: number;
  }> => {
    const config =
      (platform.clinicIntegrations ?? []).find(
        (c) => c.clinicId === activeClinicId
      ) ?? createDefaultIntegrationConfig(activeClinicId);

    const idempotencyKey = `test-${activeClinicId}-${Date.now()}`;
    const res = SimulatedPrototypeConnector.testConnection(config);
    const nowIso = new Date().toISOString();

    const logEntry: IntegrationOperationLog = {
      id: `ilog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      clinicId: activeClinicId,
      integrationId: config.id,
      operation: 'connection_test',
      direction: 'system',
      idempotencyKey,
      requestSummary: `Manual connection test -> ${config.softwareName || 'Unnamed software'} (${config.connectionMethod})`,
      outcome: res.outcome,
      httpStatusSimulated: res.httpStatusSimulated,
      errorMessage: res.errorMessage,
      externalReferenceId: res.externalReferenceId,
      timestamp: nowIso,
      retryable: false,
    };

    const updatedConfig: ClinicIntegrationConfig = sanitizeIntegrationConfigForStorage({
      ...config,
      syncStatus: res.ok ? 'Connected (Demo Simulation)' : 'Unavailable',
      lastTestedAt: nowIso,
      lastSuccessfulSyncAt: res.ok ? nowIso : config.lastSuccessfulSyncAt,
      lastErrorMessage: res.ok ? undefined : res.errorMessage,
      updatedAt: nowIso,
    });

    setPlatform((prev) => {
      const exists = (prev.clinicIntegrations ?? []).some(
        (c) => c.clinicId === activeClinicId
      );
      return {
        ...prev,
        clinicIntegrations: exists
          ? (prev.clinicIntegrations ?? []).map((c) =>
              c.clinicId === activeClinicId ? updatedConfig : c
            )
          : [...(prev.clinicIntegrations ?? []), updatedConfig],
        integrationLogs: [logEntry, ...(prev.integrationLogs ?? [])].slice(
          0,
          100
        ),
      };
    });

    return {
      ok: res.ok,
      outcome: res.outcome,
      idempotencyKey,
      externalReferenceId: res.externalReferenceId,
      data: res.data,
      errorMessage: res.errorMessage,
      retryable: res.retryable,
      requiresHandover: res.requiresHandover,
      logId: logEntry.id,
    };
  };

  const executeConnectedPatientLookup = (
    query: string
  ): ConnectedActionResult<ExternalPatientMapping[]> => {
    const config =
      (platform.clinicIntegrations ?? []).find(
        (c) => c.clinicId === activeClinicId
      ) ?? createDefaultIntegrationConfig(activeClinicId);

    const idempotencyKey = `lookup-${activeClinicId}-${Date.now()}`;
    const clinicMappings = (platform.externalPatientMappings ?? []).filter(
      (m) => m.clinicId === activeClinicId
    );
    const res = SimulatedPrototypeConnector.lookupPatient(
      config,
      query,
      clinicMappings
    );
    const nowIso = new Date().toISOString();
    const branchId = getDefaultBranchId();

    const upsertedMappings: ExternalPatientMapping[] = (res.data ?? []).map(
      (match) => {
        const existing = clinicMappings.find(
          (m) => m.externalPatientId === match.externalPatientId
        );
        return {
          id:
            existing?.id ??
            `extpat-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          clinicId: activeClinicId,
          branchId: existing?.branchId ?? branchId,
          externalPatientId: match.externalPatientId,
          externalMrn: match.externalMrn,
          fullName: match.fullName,
          phone: match.phone,
          dateOfBirth: match.dateOfBirth,
          gender: match.gender,
          locality: match.locality,
          localPatientRefId: existing?.localPatientRefId,
          sourceSoftwareName:
            config.softwareName || 'External Clinic Software',
          lastSyncedAt: nowIso,
        };
      }
    );

    const logEntry: IntegrationOperationLog = {
      id: `ilog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      clinicId: activeClinicId,
      integrationId: config.id,
      operation: 'patientLookup',
      direction: 'read',
      idempotencyKey,
      requestSummary: `Patient lookup query "${query.trim() || 'all'}" (${upsertedMappings.length} matched)`,
      outcome: res.outcome,
      httpStatusSimulated: res.httpStatusSimulated,
      errorMessage: res.errorMessage,
      externalReferenceId: res.externalReferenceId,
      timestamp: nowIso,
      retryable: res.retryable,
    };

    setPlatform((prev) => {
      const merged = [...(prev.externalPatientMappings ?? [])];
      if (res.ok) {
        for (const item of upsertedMappings) {
          const idx = merged.findIndex(
            (m) =>
              m.clinicId === activeClinicId &&
              m.externalPatientId === item.externalPatientId
          );
          if (idx >= 0) {
            merged[idx] = item;
          } else {
            merged.unshift(item);
          }
        }
      }

      return {
        ...prev,
        clinicIntegrations: (prev.clinicIntegrations ?? []).map((c) =>
          c.clinicId === activeClinicId
            ? {
                ...c,
                syncStatus: res.ok
                  ? 'Connected (Demo Simulation)'
                  : res.outcome === 'Failed'
                    ? 'Unavailable'
                    : c.syncStatus,
                lastSuccessfulSyncAt: res.ok
                  ? nowIso
                  : c.lastSuccessfulSyncAt,
                lastErrorMessage: res.ok ? undefined : res.errorMessage,
              }
            : c
        ),
        externalPatientMappings: merged,
        integrationLogs: [logEntry, ...(prev.integrationLogs ?? [])].slice(
          0,
          100
        ),
      };
    });

    return {
      ok: res.ok,
      outcome: res.outcome,
      idempotencyKey,
      externalReferenceId: res.externalReferenceId,
      data: upsertedMappings,
      errorMessage: res.errorMessage,
      retryable: res.retryable,
      requiresHandover: res.requiresHandover,
      logId: logEntry.id,
    };
  };

  const executeConnectedPatientRegistration = (input: {
    branchId: string;
    fullName: string;
    phone: string;
    locality?: string;
    idempotencyKey?: string;
  }): ConnectedActionResult<ExternalPatientMapping> => {
    const config =
      (platform.clinicIntegrations ?? []).find(
        (c) => c.clinicId === activeClinicId
      ) ?? createDefaultIntegrationConfig(activeClinicId);
    const idempotencyKey =
      input.idempotencyKey ?? `patreg-${activeClinicId}-${Date.now()}`;
    const clinicLogs = (platform.integrationLogs ?? []).filter(
      (l) => l.clinicId === activeClinicId
    );
    const res = SimulatedPrototypeConnector.registerPatient(
      config,
      input,
      clinicLogs,
      idempotencyKey
    );
    const nowIso = new Date().toISOString();

    const mapping: ExternalPatientMapping | undefined =
      res.ok && res.data
        ? {
            id: `extpat-${Date.now()}`,
            clinicId: activeClinicId,
            branchId: input.branchId || getDefaultBranchId(),
            externalPatientId: res.data.externalPatientId,
            externalMrn: res.data.externalMrn,
            fullName: res.data.fullName,
            phone: res.data.phone,
            locality: res.data.locality,
            sourceSoftwareName:
              config.softwareName || 'External Clinic Software',
            lastSyncedAt: nowIso,
          }
        : undefined;

    const logEntry: IntegrationOperationLog = {
      id: `ilog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      clinicId: activeClinicId,
      integrationId: config.id,
      operation: 'patientRegistration',
      direction: 'write',
      idempotencyKey,
      requestSummary: `Register external patient ${input.fullName} (${input.phone})`,
      outcome: res.outcome,
      httpStatusSimulated: res.httpStatusSimulated,
      errorMessage: res.errorMessage,
      externalReferenceId: res.externalReferenceId,
      timestamp: nowIso,
      retryable: res.retryable,
    };

    setPlatform((prev) => ({
      ...prev,
      clinicIntegrations: (prev.clinicIntegrations ?? []).map((c) =>
        c.clinicId === activeClinicId
          ? {
              ...c,
              syncStatus: res.ok
                ? 'Connected (Demo Simulation)'
                : res.outcome === 'Failed'
                  ? 'Unavailable'
                  : c.syncStatus,
              lastErrorMessage: res.ok ? undefined : res.errorMessage,
            }
          : c
      ),
      externalPatientMappings:
        mapping && res.outcome === 'Success'
          ? [mapping, ...(prev.externalPatientMappings ?? [])]
          : prev.externalPatientMappings ?? [],
      integrationLogs: [logEntry, ...(prev.integrationLogs ?? [])].slice(
        0,
        100
      ),
    }));

    return {
      ok: res.ok,
      outcome: res.outcome,
      idempotencyKey,
      externalReferenceId: res.externalReferenceId,
      data: mapping,
      errorMessage: res.errorMessage,
      retryable: res.retryable,
      requiresHandover: res.requiresHandover,
      logId: logEntry.id,
    };
  };

  const executeConnectedAppointmentBooking = (input: {
    branchId: string;
    patientId?: string;
    externalPatientId?: string;
    patientName: string;
    patientPhone: string;
    doctorId: string;
    date: string;
    timeSlot: string;
    visitType: Appointment['visitType'];
    reason: string;
    paymentStatus: Appointment['paymentStatus'];
    idempotencyKey?: string;
  }): ConnectedActionResult<{
    externalAppointmentId: string;
    localAppointment?: Appointment;
  }> => {
    const config =
      (platform.clinicIntegrations ?? []).find(
        (c) => c.clinicId === activeClinicId
      ) ?? createDefaultIntegrationConfig(activeClinicId);

    const doctor = platform.doctors.find(
      (d) => d.id === input.doctorId && d.clinicId === activeClinicId
    );
    const doctorName = doctor?.name ?? 'Consultant Doctor';
    const feeInr = doctor?.consultationFeeInr ?? 500;
    const idempotencyKey =
      input.idempotencyKey ??
      `apt-${activeClinicId}-${input.doctorId}-${input.date}-${input.timeSlot}-${Date.now()}`;
    const nowIso = new Date().toISOString();

    const retryPayload: ConnectedRetryPayload = {
      kind: 'appointment',
      branchId: input.branchId || getDefaultBranchId(),
      patientId: input.patientId,
      externalPatientId: input.externalPatientId,
      patientName: input.patientName,
      patientPhone: input.patientPhone,
      doctorId: input.doctorId,
      doctorName,
      date: input.date,
      timeSlot: input.timeSlot,
      visitType: input.visitType,
      reason: input.reason,
      feeOrAmountInr: feeInr,
      paymentStatus: input.paymentStatus,
    };

    const clinicLogs = (platform.integrationLogs ?? []).filter(
      (l) => l.clinicId === activeClinicId
    );

    // Step 1: Verify doctor availability in external software first
    const availRes = SimulatedPrototypeConnector.checkDoctorAvailability(
      config,
      { doctorName, date: input.date, timeSlot: input.timeSlot }
    );
    const availLog: IntegrationOperationLog = {
      id: `ilog-${Date.now()}-av`,
      clinicId: activeClinicId,
      integrationId: config.id,
      operation: 'doctorAvailability',
      direction: 'read',
      idempotencyKey: `${idempotencyKey}-avail`,
      requestSummary: `Check slot availability: ${doctorName} on ${input.date} ${input.timeSlot}`,
      outcome: availRes.outcome,
      httpStatusSimulated: availRes.httpStatusSimulated,
      errorMessage: availRes.errorMessage,
      externalReferenceId: availRes.externalReferenceId,
      timestamp: nowIso,
      retryable: false,
    };

    if (!availRes.ok) {
      const blockedBookingLog: IntegrationOperationLog = {
        id: `ilog-${Date.now() + 1}-bk`,
        clinicId: activeClinicId,
        integrationId: config.id,
        operation: 'appointmentCreation',
        direction: 'write',
        idempotencyKey,
        requestSummary: `Appointment ${input.patientName} with ${doctorName} (${input.date} ${input.timeSlot}) — blocked before confirmation`,
        outcome: availRes.outcome,
        httpStatusSimulated: availRes.httpStatusSimulated,
        errorMessage: availRes.errorMessage,
        timestamp: nowIso,
        retryable: availRes.retryable,
        retryPayload,
      };

      setPlatform((prev) => ({
        ...prev,
        clinicIntegrations: (prev.clinicIntegrations ?? []).map((c) =>
          c.clinicId === activeClinicId
            ? {
                ...c,
                syncStatus:
                  availRes.outcome === 'Failed' ? 'Unavailable' : c.syncStatus,
                lastErrorMessage: availRes.errorMessage,
              }
            : c
        ),
        integrationLogs: [
          blockedBookingLog,
          availLog,
          ...(prev.integrationLogs ?? []),
        ].slice(0, 100),
      }));

      // CRITICAL: Never silently fall back to standalone local appointment creation!
      return {
        ok: false,
        outcome: availRes.outcome,
        idempotencyKey,
        errorMessage: availRes.errorMessage,
        retryable: availRes.retryable,
        requiresHandover: true,
        logId: blockedBookingLog.id,
      };
    }

    // Step 2: Create appointment in external software & wait for acknowledgment
    const createRes = SimulatedPrototypeConnector.createAppointment(
      config,
      {
        patientName: input.patientName,
        externalPatientId: input.externalPatientId,
        doctorName,
        date: input.date,
        timeSlot: input.timeSlot,
      },
      clinicLogs,
      idempotencyKey
    );

    const createLog: IntegrationOperationLog = {
      id: `ilog-${Date.now() + 2}-cr`,
      clinicId: activeClinicId,
      integrationId: config.id,
      operation: 'appointmentCreation',
      direction: 'write',
      idempotencyKey,
      requestSummary: `Create appointment for ${input.patientName} with ${doctorName} (${input.date} ${input.timeSlot})`,
      outcome: createRes.outcome,
      httpStatusSimulated: createRes.httpStatusSimulated,
      errorMessage: createRes.errorMessage,
      externalReferenceId: createRes.externalReferenceId,
      timestamp: nowIso,
      retryable: createRes.retryable,
      retryPayload,
    };

    if (!createRes.ok || !createRes.data?.externalAppointmentId) {
      setPlatform((prev) => ({
        ...prev,
        clinicIntegrations: (prev.clinicIntegrations ?? []).map((c) =>
          c.clinicId === activeClinicId
            ? {
                ...c,
                syncStatus:
                  createRes.outcome === 'Failed'
                    ? 'Unavailable'
                    : c.syncStatus,
                lastErrorMessage: createRes.errorMessage,
              }
            : c
        ),
        integrationLogs: [
          createLog,
          availLog,
          ...(prev.integrationLogs ?? []),
        ].slice(0, 100),
      }));

      return {
        ok: false,
        outcome: createRes.outcome,
        idempotencyKey,
        errorMessage: createRes.errorMessage,
        retryable: createRes.retryable,
        requiresHandover: true,
        logId: createLog.id,
      };
    }

    // Confirmed by external software — only insert mirror row if NOT a duplicate replay
    let createdAppointment: Appointment | undefined;
    setPlatform((prev) => {
      const isDuplicate = createRes.outcome === 'Duplicate_Prevented';
      let nextAppointments = prev.appointments;
      if (!isDuplicate && input.patientId) {
        const clinicAptCount = prev.appointments.filter(
          (a) => a.clinicId === activeClinicId
        ).length;
        const nextToken = String(clinicAptCount + 1).padStart(2, '0');
        createdAppointment = {
          id: `apt-${Date.now()}`,
          clinicId: activeClinicId,
          branchId: input.branchId || getDefaultBranchId(),
          tokenNumber: createRes.data!.externalAppointmentId || `OPD-${nextToken}`,
          patientId: input.patientId,
          doctorId: input.doctorId,
          date: input.date,
          timeSlot: input.timeSlot,
          visitType: input.visitType,
          reason: `${input.reason.trim() || 'General OPD consultation'} [External Sync]`,
          status: 'Scheduled',
          feeInr,
          paymentStatus: input.paymentStatus,
        };
        nextAppointments = [createdAppointment, ...prev.appointments];
      }

      return {
        ...prev,
        appointments: nextAppointments,
        clinicIntegrations: (prev.clinicIntegrations ?? []).map((c) =>
          c.clinicId === activeClinicId
            ? {
                ...c,
                syncStatus: 'Connected (Demo Simulation)',
                lastSuccessfulSyncAt: nowIso,
                lastErrorMessage: undefined,
              }
            : c
        ),
        integrationLogs: [
          createLog,
          availLog,
          ...(prev.integrationLogs ?? []),
        ].slice(0, 100),
      };
    });

    return {
      ok: true,
      outcome: createRes.outcome,
      idempotencyKey,
      externalReferenceId: createRes.externalReferenceId,
      data: {
        externalAppointmentId: createRes.data.externalAppointmentId,
        localAppointment: createdAppointment,
      },
      retryable: false,
      requiresHandover: false,
      logId: createLog.id,
    };
  };

  const executeConnectedDiagnosticBooking = (input: {
    branchId: string;
    patientId?: string;
    externalPatientId?: string;
    patientName: string;
    patientPhone: string;
    testId: string;
    date: string;
    timeSlot: string;
    collectionMode: CollectionMode;
    locality: string;
    address: string;
    paymentStatus: DiagnosticBooking['paymentStatus'];
    phlebotomistId: string | null;
    allocationExplanation?: AllocationExplanation;
    idempotencyKey?: string;
  }): ConnectedActionResult<{
    externalOrderId: string;
    localBooking?: DiagnosticBooking;
  }> => {
    const config =
      (platform.clinicIntegrations ?? []).find(
        (c) => c.clinicId === activeClinicId
      ) ?? createDefaultIntegrationConfig(activeClinicId);

    const testItem = platform.diagnosticCatalog.find(
      (t) => t.id === input.testId && t.clinicId === activeClinicId
    );
    const testName = testItem?.name ?? 'Diagnostic Test';
    const pickupFee =
      input.collectionMode === 'Home Collection'
        ? state.appointmentSettings.homeCollectionFeeInr
        : 0;
    const totalInr = (testItem?.priceInr ?? 0) + pickupFee;
    const idempotencyKey =
      input.idempotencyKey ??
      `diag-${activeClinicId}-${input.testId}-${input.date}-${input.timeSlot}-${Date.now()}`;
    const nowIso = new Date().toISOString();

    const retryPayload: ConnectedRetryPayload = {
      kind: 'diagnostic',
      branchId: input.branchId || getDefaultBranchId(),
      patientId: input.patientId,
      externalPatientId: input.externalPatientId,
      patientName: input.patientName,
      patientPhone: input.patientPhone,
      testId: input.testId,
      testName,
      date: input.date,
      timeSlot: input.timeSlot,
      collectionMode: input.collectionMode,
      locality: input.locality,
      address: input.address,
      feeOrAmountInr: totalInr,
      paymentStatus: input.paymentStatus,
    };

    const clinicLogs = (platform.integrationLogs ?? []).filter(
      (l) => l.clinicId === activeClinicId
    );
    const res = SimulatedPrototypeConnector.createDiagnosticBooking(
      config,
      {
        patientName: input.patientName,
        testName,
        collectionMode: input.collectionMode,
        date: input.date,
        timeSlot: input.timeSlot,
      },
      clinicLogs,
      idempotencyKey
    );

    const logEntry: IntegrationOperationLog = {
      id: `ilog-${Date.now()}-dx`,
      clinicId: activeClinicId,
      integrationId: config.id,
      operation:
        input.collectionMode === 'Home Collection'
          ? 'homeCollectionScheduling'
          : 'diagnosticBooking',
      direction: 'write',
      idempotencyKey,
      requestSummary: `${input.collectionMode} for ${input.patientName} — ${testName} (${input.date} ${input.timeSlot})`,
      outcome: res.outcome,
      httpStatusSimulated: res.httpStatusSimulated,
      errorMessage: res.errorMessage,
      externalReferenceId: res.externalReferenceId,
      timestamp: nowIso,
      retryable: res.retryable,
      retryPayload,
    };

    if (!res.ok || !res.data?.externalOrderId) {
      setPlatform((prev) => ({
        ...prev,
        clinicIntegrations: (prev.clinicIntegrations ?? []).map((c) =>
          c.clinicId === activeClinicId
            ? {
                ...c,
                syncStatus:
                  res.outcome === 'Failed' ? 'Unavailable' : c.syncStatus,
                lastErrorMessage: res.errorMessage,
              }
            : c
        ),
        integrationLogs: [logEntry, ...(prev.integrationLogs ?? [])].slice(
          0,
          100
        ),
      }));

      // CRITICAL: Never silently fall back to standalone diagnostic booking!
      return {
        ok: false,
        outcome: res.outcome,
        idempotencyKey,
        errorMessage: res.errorMessage,
        retryable: res.retryable,
        requiresHandover: true,
        logId: logEntry.id,
      };
    }

    let createdBooking: DiagnosticBooking | undefined;
    setPlatform((prev) => {
      const isDuplicate = res.outcome === 'Duplicate_Prevented';
      let nextBookings = prev.diagnosticBookings;
      if (!isDuplicate && input.patientId) {
        createdBooking = {
          id: `diag-${Date.now()}`,
          clinicId: activeClinicId,
          branchId: input.branchId || getDefaultBranchId(),
          bookingCode: res.data!.externalOrderId,
          patientId: input.patientId,
          testId: input.testId,
          date: input.date,
          timeSlot: input.timeSlot,
          collectionMode: input.collectionMode,
          address: input.address,
          locality: input.locality,
          phlebotomistId: input.phlebotomistId,
          status: 'Booked',
          amountInr: totalInr,
          paymentStatus: input.paymentStatus,
          allocationExplanation: input.allocationExplanation,
        };
        nextBookings = [createdBooking, ...prev.diagnosticBookings];
      }

      return {
        ...prev,
        diagnosticBookings: nextBookings,
        clinicIntegrations: (prev.clinicIntegrations ?? []).map((c) =>
          c.clinicId === activeClinicId
            ? {
                ...c,
                syncStatus: 'Connected (Demo Simulation)',
                lastSuccessfulSyncAt: nowIso,
                lastErrorMessage: undefined,
              }
            : c
        ),
        integrationLogs: [logEntry, ...(prev.integrationLogs ?? [])].slice(
          0,
          100
        ),
      };
    });

    return {
      ok: true,
      outcome: res.outcome,
      idempotencyKey,
      externalReferenceId: res.externalReferenceId,
      data: {
        externalOrderId: res.data.externalOrderId,
        localBooking: createdBooking,
      },
      retryable: false,
      requiresHandover: false,
      logId: logEntry.id,
    };
  };

  const retryIntegrationOperation = (
    logId: string
  ): ConnectedActionResult<unknown> => {
    const targetLog = (platform.integrationLogs ?? []).find(
      (l) => l.id === logId && l.clinicId === activeClinicId
    );
    if (!targetLog || !targetLog.retryPayload) {
      return {
        ok: false,
        outcome: 'Failed',
        idempotencyKey: targetLog?.idempotencyKey ?? '',
        errorMessage: 'This log entry has no replayable booking payload.',
        retryable: false,
        requiresHandover: false,
      };
    }

    const payload = targetLog.retryPayload;
    if (payload.kind === 'appointment' && payload.doctorId) {
      return executeConnectedAppointmentBooking({
        branchId: payload.branchId,
        patientId: payload.patientId,
        externalPatientId: payload.externalPatientId,
        patientName: payload.patientName,
        patientPhone: payload.patientPhone,
        doctorId: payload.doctorId,
        date: payload.date,
        timeSlot: payload.timeSlot,
        visitType: payload.visitType ?? 'In-Clinic OPD',
        reason: payload.reason ?? 'OPD Consultation',
        paymentStatus: payload.paymentStatus,
        idempotencyKey: targetLog.idempotencyKey,
      });
    }

    if (payload.kind === 'diagnostic' && payload.testId) {
      return executeConnectedDiagnosticBooking({
        branchId: payload.branchId,
        patientId: payload.patientId,
        externalPatientId: payload.externalPatientId,
        patientName: payload.patientName,
        patientPhone: payload.patientPhone,
        testId: payload.testId,
        date: payload.date,
        timeSlot: payload.timeSlot,
        collectionMode: payload.collectionMode ?? 'Walk-In Centre',
        locality: payload.locality ?? state.profile.city,
        address: payload.address ?? state.profile.branchLabel,
        paymentStatus: payload.paymentStatus,
        phlebotomistId: null,
        idempotencyKey: targetLog.idempotencyKey,
      });
    }

    return {
      ok: false,
      outcome: 'Failed',
      idempotencyKey: targetLog.idempotencyKey,
      errorMessage: 'Incomplete retry payload.',
      retryable: false,
      requiresHandover: true,
    };
  };

  const createHumanHandoverRequest = (input: {
    branchId: string;
    sourceFlow: HumanHandoverRequest['sourceFlow'];
    patientName: string;
    patientPhone: string;
    externalPatientId?: string;
    requestedDetails: string;
    failureReason: string;
    recommendedAction: 'Callback' | 'Staff Handover';
    idempotencyKey: string;
  }): HumanHandoverRequest => {
    const nowIso = new Date().toISOString();
    const record: HumanHandoverRequest = {
      id: `hnd-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      clinicId: activeClinicId,
      branchId: input.branchId || getDefaultBranchId(),
      sourceFlow: input.sourceFlow,
      patientName: input.patientName.trim() || 'Patient',
      patientPhone: input.patientPhone.trim() || state.profile.phone,
      externalPatientId: input.externalPatientId,
      requestedDetails: input.requestedDetails.trim(),
      failureReason: input.failureReason.trim(),
      recommendedAction: input.recommendedAction,
      idempotencyKey: input.idempotencyKey,
      status: 'Pending Staff Action',
      createdAt: nowIso,
      createdBy:
        state.users.find((u) => u.isActive)?.fullName ?? 'Front Desk Staff',
    };

    const config = (platform.clinicIntegrations ?? []).find(
      (c) => c.clinicId === activeClinicId
    );
    const handoverLog: IntegrationOperationLog = {
      id: `ilog-${Date.now()}-hnd`,
      clinicId: activeClinicId,
      integrationId: config?.id ?? `int-${activeClinicId}`,
      operation:
        input.sourceFlow === 'appointment'
          ? 'appointmentCreation'
          : input.sourceFlow === 'diagnostic'
            ? 'diagnosticBooking'
            : 'patientLookup',
      direction: 'system',
      idempotencyKey: input.idempotencyKey,
      requestSummary: `${input.recommendedAction} logged for ${record.patientName}: ${record.requestedDetails}`,
      outcome: 'Handover_Created',
      timestamp: nowIso,
      retryable: false,
    };

    setPlatform((prev) => ({
      ...prev,
      integrationHandovers: [record, ...(prev.integrationHandovers ?? [])],
      integrationLogs: [handoverLog, ...(prev.integrationLogs ?? [])].slice(
        0,
        100
      ),
    }));

    return record;
  };

  const resolveHumanHandoverRequest = (handoverId: string) => {
    setPlatform((prev) => ({
      ...prev,
      integrationHandovers: (prev.integrationHandovers ?? []).map((h) =>
        h.id === handoverId && h.clinicId === activeClinicId
          ? {
              ...h,
              status: 'Resolved',
              resolvedAt: new Date().toISOString(),
            }
          : h
      ),
    }));
  };

  // Resets only the clearly labelled Demo Environment (clinic-arogya), preserving customer clinic accounts.
  const resetDemoEnvironment = () => {
    const demoId = 'clinic-arogya';
    setPlatform((prev) => ({
      ...prev,
      activeClinicId: demoId,
      activeBranchId: 'ALL',
      clinics: [
        ...INITIAL_PLATFORM_STATE.clinics,
        ...prev.clinics.filter((c) => c.id !== demoId),
      ],
      branches: [
        ...INITIAL_PLATFORM_STATE.branches,
        ...prev.branches.filter((b) => b.clinicId !== demoId),
      ],
      users: [
        ...INITIAL_PLATFORM_STATE.users,
        ...prev.users.filter((u) => u.clinicId !== demoId),
      ],
      doctors: [
        ...INITIAL_PLATFORM_STATE.doctors,
        ...prev.doctors.filter((d) => d.clinicId !== demoId),
      ],
      patients: [
        ...INITIAL_PLATFORM_STATE.patients,
        ...prev.patients.filter((p) => p.clinicId !== demoId),
      ],
      appointments: [
        ...INITIAL_PLATFORM_STATE.appointments,
        ...prev.appointments.filter((a) => a.clinicId !== demoId),
      ],
      diagnosticCatalog: [
        ...INITIAL_PLATFORM_STATE.diagnosticCatalog,
        ...prev.diagnosticCatalog.filter((t) => t.clinicId !== demoId),
      ],
      diagnosticBookings: [
        ...INITIAL_PLATFORM_STATE.diagnosticBookings,
        ...prev.diagnosticBookings.filter((b) => b.clinicId !== demoId),
      ],
      phlebotomists: [
        ...INITIAL_PLATFORM_STATE.phlebotomists,
        ...prev.phlebotomists.filter((p) => p.clinicId !== demoId),
      ],
      clinicSettingsByTenant: {
        ...prev.clinicSettingsByTenant,
        [demoId]: INITIAL_PLATFORM_STATE.clinicSettingsByTenant[demoId],
      },
      conversationConfigs: [
        ...INITIAL_PLATFORM_STATE.conversationConfigs,
        ...prev.conversationConfigs.filter((c) => c.clinicId !== demoId),
      ],
      importBatches: (prev.importBatches ?? []).filter(
        (batch) => batch.clinicId !== demoId
      ),
      softwareMigrationRequests: (
        prev.softwareMigrationRequests ?? []
      ).filter((req) => req.clinicId !== demoId),
      clinicIntegrations: (prev.clinicIntegrations ?? []).filter(
        (cfg) => cfg.clinicId !== demoId
      ),
      externalPatientMappings: (prev.externalPatientMappings ?? []).filter(
        (m) => m.clinicId !== demoId
      ),
      integrationLogs: (prev.integrationLogs ?? []).filter(
        (log) => log.clinicId !== demoId
      ),
      integrationHandovers: (prev.integrationHandovers ?? []).filter(
        (h) => h.clinicId !== demoId
      ),
      automationLogs: (prev.automationLogs ?? []).filter(
        (log) => log.clinicId !== demoId
      ),
    }));
  };

  const runAutomationRequest = (
    request: AutomationRequest
  ): AutomationResponse => {
    const scopedRequest: AutomationRequest = {
      ...request,
      clinicId: request.clinicId ?? activeClinicId,
      branchId:
        request.branchId ??
        (state.activeBranchId !== 'ALL' ? state.activeBranchId : undefined),
    };
    const outcome = runClinicAutomationPipeline(platform, scopedRequest);
    setPlatform((prev) => {
      if (prev === platform) return outcome.nextPlatform;
      return runClinicAutomationPipeline(prev, {
        ...scopedRequest,
        requestId: outcome.requestId,
        idempotencyKey: outcome.idempotencyKey,
      }).nextPlatform;
    });
    return outcome;
  };

  return (
    <ClinicContext.Provider
      value={{
        state,
        platform,
        switchClinic,
        selectBranch,
        setClinicActiveStatus,
        setClinicSubscriptionStatus,
        createCustomerClinic,
        completeClinicOnboarding,
        updateProfile,
        updateClinicType,
        updateClinicCapabilities,
        updateWorkingHours,
        addBranch,
        updateBranch,
        addTenantUser,
        toggleTenantUserStatus,
        updateAppointmentSettings,
        updateAllocationSettings,
        updateConversationConfig,
        addSimulatedLocality,
        removeSimulatedLocality,
        addPatient,
        updatePatient,
        addDoctor,
        updateDoctor,
        updateDoctorStatus,
        addAppointment,
        updateAppointmentStatus,
        toggleAppointmentPayment,
        addDiagnosticBooking,
        updateDiagnosticStatus,
        assignPhlebotomist,
        rescheduleDiagnosticBooking,
        toggleDiagnosticPayment,
        addDiagnosticCatalogItem,
        toggleDiagnosticCatalogActive,
        addPhlebotomist,
        updatePhlebotomist,
        transitionPhlebotomistStatus,
        updatePhlebotomistLocation,
        startPhlebotomistTravel,
        startPhlebotomistCollection,
        completePhlebotomistCollection,
        commitPatientImportBatch,
        rollbackPatientImportBatch,
        submitSoftwareMigrationRequest,
        updateClinicOperatingMode,
        saveIntegrationConfig,
        runManualIntegrationTest,
        executeConnectedPatientLookup,
        executeConnectedPatientRegistration,
        executeConnectedAppointmentBooking,
        executeConnectedDiagnosticBooking,
        retryIntegrationOperation,
        createHumanHandoverRequest,
        resolveHumanHandoverRequest,
        runAutomationRequest,
        resetDemoEnvironment,
      }}
    >
      {children}
    </ClinicContext.Provider>
  );
}

export function useClinic() {
  const ctx = useContext(ClinicContext);
  if (!ctx) {
    throw new Error('useClinic must be used within a ClinicProvider');
  }
  return ctx;
}
