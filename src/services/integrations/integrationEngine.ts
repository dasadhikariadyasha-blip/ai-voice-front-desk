import {
  ClinicIntegrationConfig,
  ExternalPatientMapping,
  Gender,
  IntegrationAuthScheme,
  IntegrationCapabilityConfig,
  IntegrationCapabilityKey,
  IntegrationConnectionMethod,
  IntegrationFieldMappingRule,
  IntegrationOperationLog,
  IntegrationReadPermissions,
  IntegrationWritePermissions,
} from '../../types/clinic';

export interface CapabilityDescriptor {
  key: IntegrationCapabilityKey;
  label: string;
  category: 'Patient' | 'Doctors & OPD' | 'Diagnostics';
  direction: 'read' | 'write';
  description: string;
}

export const INTEGRATION_CAPABILITY_METADATA: CapabilityDescriptor[] = [
  {
    key: 'patientLookup',
    label: 'Patient lookup',
    category: 'Patient',
    direction: 'read',
    description:
      'Search patient profiles by phone number, MRN, or name in the external clinic software.',
  },
  {
    key: 'patientRegistration',
    label: 'Patient registration',
    category: 'Patient',
    direction: 'write',
    description:
      'Create a new patient profile in the external clinic software and obtain an external patient ID.',
  },
  {
    key: 'patientRecordUpdates',
    label: 'Patient record updates',
    category: 'Patient',
    direction: 'write',
    description:
      'Update demographic details or phone numbers against an existing external patient identifier.',
  },
  {
    key: 'doctorDirectory',
    label: 'Doctor directory',
    category: 'Doctors & OPD',
    direction: 'read',
    description:
      'Retrieve consultant doctor profiles, specializations, and branch assignments from external software.',
  },
  {
    key: 'doctorAvailability',
    label: 'Doctor availability',
    category: 'Doctors & OPD',
    direction: 'read',
    description:
      'Query real-time OPD slot availability before offering consultation times to patients.',
  },
  {
    key: 'appointmentCreation',
    label: 'Appointment creation',
    category: 'Doctors & OPD',
    direction: 'write',
    description:
      'Book an OPD consultation in the external system and confirm only after external acknowledgement.',
  },
  {
    key: 'appointmentRescheduling',
    label: 'Appointment rescheduling',
    category: 'Doctors & OPD',
    direction: 'write',
    description:
      'Move an existing external appointment to a verified open slot.',
  },
  {
    key: 'appointmentCancellation',
    label: 'Appointment cancellation',
    category: 'Doctors & OPD',
    direction: 'write',
    description:
      'Cancel an external appointment reference and release the slot in the clinic software.',
  },
  {
    key: 'diagnosticTestCatalogue',
    label: 'Diagnostic test catalogue',
    category: 'Diagnostics',
    direction: 'read',
    description:
      'Read active pathology/radiology test codes, fees, and fasting rules from external LIMS/CMS.',
  },
  {
    key: 'diagnosticBooking',
    label: 'Diagnostic booking',
    category: 'Diagnostics',
    direction: 'write',
    description:
      'Create a diagnostic test order in the external software and obtain a confirmed order reference.',
  },
  {
    key: 'homeCollectionScheduling',
    label: 'Home collection scheduling',
    category: 'Diagnostics',
    direction: 'write',
    description:
      'Schedule a home sample collection slot and dispatch reference inside external software.',
  },
];

export interface GenericConnectorTemplate {
  id: string;
  title: string;
  providerCategory: string;
  defaultMethod: IntegrationConnectionMethod;
  defaultAuthScheme: IntegrationAuthScheme;
  description: string;
  supportedByDefault: IntegrationCapabilityKey[];
}

/**
 * Strictly vendor-agnostic connector templates.
 * Specific commercial clinic software brands are never hardcoded into integration logic;
 * clinics select a generic architectural template and enter their own software provider/name.
 */
export const GENERIC_CONNECTOR_TEMPLATES: GenericConnectorTemplate[] = [
  {
    id: 'template-fhir-opd-lims',
    title: 'Full Clinic & Diagnostics REST / FHIR Adapter (Generic Template)',
    providerCategory: 'Clinic Management + LIMS Suite',
    defaultMethod: 'hl7_fhir_adapter',
    defaultAuthScheme: 'oauth2_client_credentials',
    description:
      'Standardised bidirectional connector template supporting patient lookup, OPD scheduling, and diagnostic order sync.',
    supportedByDefault: [
      'patientLookup',
      'patientRegistration',
      'patientRecordUpdates',
      'doctorDirectory',
      'doctorAvailability',
      'appointmentCreation',
      'appointmentRescheduling',
      'appointmentCancellation',
      'diagnosticTestCatalogue',
      'diagnosticBooking',
      'homeCollectionScheduling',
    ],
  },
  {
    id: 'template-opd-rest',
    title: 'OPD Practice Management REST Connector (Generic Template)',
    providerCategory: 'OPD Clinic Software',
    defaultMethod: 'rest_api',
    defaultAuthScheme: 'bearer_api_key',
    description:
      'Practice management adapter focused on patient lookup, doctor slots, and OPD appointment lifecycle without LIMS endpoints.',
    supportedByDefault: [
      'patientLookup',
      'patientRegistration',
      'doctorDirectory',
      'doctorAvailability',
      'appointmentCreation',
      'appointmentRescheduling',
      'appointmentCancellation',
    ],
  },
  {
    id: 'template-lims-bridge',
    title: 'Diagnostic LIMS Order & Catalogue Bridge (Generic Template)',
    providerCategory: 'Diagnostic Laboratory System (LIMS)',
    defaultMethod: 'rest_api',
    defaultAuthScheme: 'oauth2_client_credentials',
    description:
      'Diagnostic-focused connector supporting patient lookup, lab test catalogue, lab bookings, and home collection slots.',
    supportedByDefault: [
      'patientLookup',
      'diagnosticTestCatalogue',
      'diagnosticBooking',
      'homeCollectionScheduling',
    ],
  },
  {
    id: 'template-webhook-sync',
    title: 'Webhook & Scheduled Sync Bridge (Limited Write Support)',
    providerCategory: 'Legacy / Custom Clinic Software',
    defaultMethod: 'webhook_bridge',
    defaultAuthScheme: 'hmac_signed_webhook',
    description:
      'Read-first bridge for legacy software where write actions may be partially supported and unsupported requests route to staff handover.',
    supportedByDefault: [
      'patientLookup',
      'doctorDirectory',
      'doctorAvailability',
      'diagnosticTestCatalogue',
    ],
  },
];

export const CONNECTION_METHOD_OPTIONS: Array<{
  id: IntegrationConnectionMethod;
  label: string;
  note: string;
}> = [
  {
    id: 'rest_api',
    label: 'Authorised REST API',
    note: 'JSON over HTTPS using backend-managed OAuth2 or Bearer secret reference.',
  },
  {
    id: 'hl7_fhir_adapter',
    label: 'HL7 / FHIR R4 Adapter',
    note: 'Resource-mapped clinical exchange for Patient, Practitioner, Schedule, and ServiceRequest.',
  },
  {
    id: 'webhook_bridge',
    label: 'Signed Webhook & Pull Bridge',
    note: 'Event notifications paired with HMAC-verified read/write sync gateway.',
  },
  {
    id: 'scheduled_export_sync',
    label: 'Scheduled Export / Sync Agent',
    note: 'Periodic encrypted sync for on-premise clinic installations; live bookings may require callback handover.',
  },
];

export const AUTH_SCHEME_OPTIONS: Array<{
  id: IntegrationAuthScheme;
  label: string;
  headerDefault: string;
}> = [
  {
    id: 'oauth2_client_credentials',
    label: 'OAuth 2.0 Client Credentials (Backend Token Vault)',
    headerDefault: 'Authorization',
  },
  {
    id: 'bearer_api_key',
    label: 'Scoped API Key / Bearer Header (Backend Secret Ref)',
    headerDefault: 'X-API-Key',
  },
  {
    id: 'hmac_signed_webhook',
    label: 'HMAC-SHA256 Signed Requests',
    headerDefault: 'X-Signature-256',
  },
  {
    id: 'mtls_certificate',
    label: 'Mutual TLS Client Certificate (HSM / Vault Alias)',
    headerDefault: 'X-Client-Cert-Thumbprint',
  },
];

export const DEFAULT_FIELD_MAPPINGS: IntegrationFieldMappingRule[] = [
  {
    id: 'map-pat-id',
    entity: 'patient',
    internalField: 'externalMrn',
    externalField: 'patient_id',
    required: true,
    direction: 'bidirectional',
  },
  {
    id: 'map-pat-name',
    entity: 'patient',
    internalField: 'fullName',
    externalField: 'patient_full_name',
    required: true,
    direction: 'bidirectional',
  },
  {
    id: 'map-pat-phone',
    entity: 'patient',
    internalField: 'phone',
    externalField: 'mobile_number',
    required: true,
    direction: 'bidirectional',
  },
  {
    id: 'map-doc-id',
    entity: 'doctor',
    internalField: 'code',
    externalField: 'practitioner_code',
    required: true,
    direction: 'read',
  },
  {
    id: 'map-apt-slot',
    entity: 'appointment',
    internalField: 'timeSlot',
    externalField: 'slot_start_iso',
    required: true,
    direction: 'bidirectional',
  },
  {
    id: 'map-apt-status',
    entity: 'appointment',
    internalField: 'status',
    externalField: 'visit_status',
    required: true,
    direction: 'bidirectional',
  },
  {
    id: 'map-diag-code',
    entity: 'diagnostic',
    internalField: 'testId',
    externalField: 'lims_test_code',
    required: true,
    direction: 'bidirectional',
  },
];

export function buildCapabilitiesMap(
  supportedKeys: IntegrationCapabilityKey[]
): Record<IntegrationCapabilityKey, IntegrationCapabilityConfig> {
  const set = new Set(supportedKeys);
  return {
    patientLookup: { supported: set.has('patientLookup') },
    patientRegistration: { supported: set.has('patientRegistration') },
    patientRecordUpdates: { supported: set.has('patientRecordUpdates') },
    doctorDirectory: { supported: set.has('doctorDirectory') },
    doctorAvailability: { supported: set.has('doctorAvailability') },
    appointmentCreation: { supported: set.has('appointmentCreation') },
    appointmentRescheduling: {
      supported: set.has('appointmentRescheduling'),
    },
    appointmentCancellation: {
      supported: set.has('appointmentCancellation'),
    },
    diagnosticTestCatalogue: {
      supported: set.has('diagnosticTestCatalogue'),
    },
    diagnosticBooking: { supported: set.has('diagnosticBooking') },
    homeCollectionScheduling: {
      supported: set.has('homeCollectionScheduling'),
    },
  };
}

export function createDefaultIntegrationConfig(
  clinicId: string,
  overrides?: Partial<ClinicIntegrationConfig>
): ClinicIntegrationConfig {
  const template =
    GENERIC_CONNECTOR_TEMPLATES.find(
      (t) => t.id === overrides?.connectorTemplateId
    ) ?? GENERIC_CONNECTOR_TEMPLATES[0];

  const defaultRead: IntegrationReadPermissions = {
    patientRecords: true,
    doctorDirectory: true,
    doctorAvailability: true,
    appointmentSchedule: true,
    diagnosticCatalogue: true,
    diagnosticBookings: true,
  };

  const defaultWrite: IntegrationWritePermissions = {
    registerPatients: template.supportedByDefault.includes(
      'patientRegistration'
    ),
    updatePatientRecords: template.supportedByDefault.includes(
      'patientRecordUpdates'
    ),
    createAppointments: template.supportedByDefault.includes(
      'appointmentCreation'
    ),
    rescheduleAppointments: template.supportedByDefault.includes(
      'appointmentRescheduling'
    ),
    cancelAppointments: template.supportedByDefault.includes(
      'appointmentCancellation'
    ),
    createDiagnosticBookings:
      template.supportedByDefault.includes('diagnosticBooking'),
    scheduleHomeCollection: template.supportedByDefault.includes(
      'homeCollectionScheduling'
    ),
  };

  return {
    id: overrides?.id ?? `int-${clinicId}`,
    clinicId,
    providerCategory: overrides?.providerCategory ?? template.providerCategory,
    softwareName: overrides?.softwareName ?? '',
    connectorTemplateId: overrides?.connectorTemplateId ?? template.id,
    connectionMethod: overrides?.connectionMethod ?? template.defaultMethod,
    baseUrlPlaceholder:
      overrides?.baseUrlPlaceholder ??
      'https://connector-gateway.internal/v1/clinic-sync',
    authPlaceholder: overrides?.authPlaceholder ?? {
      authScheme: template.defaultAuthScheme,
      vaultSecretReference: `vault://tenants/${clinicId}/external-software-secret`,
      tokenEndpointPlaceholder: 'https://auth.external-clinic.example/oauth/token',
      headerName:
        AUTH_SCHEME_OPTIONS.find((a) => a.id === template.defaultAuthScheme)
          ?.headerDefault ?? 'Authorization',
      scopes: ['patient.read', 'appointment.read', 'appointment.write'],
      credentialConfigured: true,
      credentialNote:
        'Credential reference stored in backend secret manager placeholder only; zero secret values kept in browser.',
    },
    readPermissions: overrides?.readPermissions ?? defaultRead,
    writePermissions: overrides?.writePermissions ?? defaultWrite,
    declaredCapabilities:
      overrides?.declaredCapabilities ??
      buildCapabilitiesMap(template.supportedByDefault),
    fieldMappings:
      overrides?.fieldMappings ??
      DEFAULT_FIELD_MAPPINGS.map((rule) => ({ ...rule })),
    syncStatus: overrides?.syncStatus ?? 'Not Tested',
    simulatedHealth: overrides?.simulatedHealth ?? 'healthy',
    lastTestedAt: overrides?.lastTestedAt,
    lastSuccessfulSyncAt: overrides?.lastSuccessfulSyncAt,
    lastErrorMessage: overrides?.lastErrorMessage,
    isDemoSimulation: true,
    updatedAt: overrides?.updatedAt ?? new Date().toISOString(),
  };
}

/**
 * Security guardrail: removes any accidental raw credential properties before
 * storing integration configs in React state or localStorage.
 */
const FORBIDDEN_SECRET_KEYS = new Set([
  'apiKey',
  'apikey',
  'api_key',
  'clientSecret',
  'client_secret',
  'password',
  'secret',
  'bearerToken',
  'accessToken',
  'refreshToken',
  'privateKey',
  'rawToken',
]);

export function sanitizeIntegrationConfigForStorage(
  config: ClinicIntegrationConfig
): ClinicIntegrationConfig {
  const cleanAuth: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(config.authPlaceholder)) {
    if (!FORBIDDEN_SECRET_KEYS.has(k)) {
      cleanAuth[k] = v;
    }
  }
  const cleanRoot: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(config)) {
    if (!FORBIDDEN_SECRET_KEYS.has(k)) {
      cleanRoot[k] = v;
    }
  }
  return {
    ...(cleanRoot as unknown as ClinicIntegrationConfig),
    authPlaceholder:
      cleanAuth as unknown as ClinicIntegrationConfig['authPlaceholder'],
    isDemoSimulation: true,
  };
}

export function isCapabilityAuthorised(
  config: ClinicIntegrationConfig,
  capability: IntegrationCapabilityKey
): { allowed: boolean; reason?: string; code?: 'unsupported' | 'unauthorised' } {
  const declared = config.declaredCapabilities[capability];
  if (!declared || !declared.supported) {
    return {
      allowed: false,
      code: 'unsupported',
      reason: `Configured software "${config.softwareName || 'External Clinic Software'}" does not declare support for ${capability}.`,
    };
  }

  const permissionOk = (() => {
    switch (capability) {
      case 'patientLookup':
        return config.readPermissions.patientRecords;
      case 'patientRegistration':
        return config.writePermissions.registerPatients;
      case 'patientRecordUpdates':
        return config.writePermissions.updatePatientRecords;
      case 'doctorDirectory':
        return config.readPermissions.doctorDirectory;
      case 'doctorAvailability':
        return config.readPermissions.doctorAvailability;
      case 'appointmentCreation':
        return config.writePermissions.createAppointments;
      case 'appointmentRescheduling':
        return config.writePermissions.rescheduleAppointments;
      case 'appointmentCancellation':
        return config.writePermissions.cancelAppointments;
      case 'diagnosticTestCatalogue':
        return config.readPermissions.diagnosticCatalogue;
      case 'diagnosticBooking':
        return config.writePermissions.createDiagnosticBookings;
      case 'homeCollectionScheduling':
        return config.writePermissions.scheduleHomeCollection;
      default:
        return false;
    }
  })();

  if (!permissionOk) {
    return {
      allowed: false,
      code: 'unauthorised',
      reason: `Granular integration permission for ${capability} is disabled in Integration Management.`,
    };
  }

  return { allowed: true };
}

export interface ConnectorExecutionResult<TData = unknown> {
  ok: boolean;
  isSimulatedPrototype: true;
  outcome: IntegrationOperationLog['outcome'];
  httpStatusSimulated: number;
  externalReferenceId?: string;
  data?: TData;
  errorMessage?: string;
  retryable: boolean;
  requiresHandover: boolean;
}

export interface ExternalPatientLookupMatch {
  externalPatientId: string;
  externalMrn: string;
  fullName: string;
  phone: string;
  dateOfBirth?: string;
  gender?: Gender;
  locality?: string;
}

export interface ClinicIntegrationConnector {
  testConnection: (
    config: ClinicIntegrationConfig
  ) => ConnectorExecutionResult<{
    softwareName: string;
    latencyMsSimulated: number;
    supportedCount: number;
  }>;
  lookupPatient: (
    config: ClinicIntegrationConfig,
    query: string,
    existingMappings: ExternalPatientMapping[]
  ) => ConnectorExecutionResult<ExternalPatientLookupMatch[]>;
  registerPatient: (
    config: ClinicIntegrationConfig,
    payload: { fullName: string; phone: string; locality?: string },
    existingLogs: IntegrationOperationLog[],
    idempotencyKey: string
  ) => ConnectorExecutionResult<ExternalPatientLookupMatch>;
  checkDoctorAvailability: (
    config: ClinicIntegrationConfig,
    input: { doctorName: string; date: string; timeSlot: string }
  ) => ConnectorExecutionResult<{ slotAvailable: boolean; slotCode: string }>;
  createAppointment: (
    config: ClinicIntegrationConfig,
    payload: {
      patientName: string;
      externalPatientId?: string;
      doctorName: string;
      date: string;
      timeSlot: string;
    },
    existingLogs: IntegrationOperationLog[],
    idempotencyKey: string
  ) => ConnectorExecutionResult<{ externalAppointmentId: string }>;
  rescheduleAppointment: (
    config: ClinicIntegrationConfig,
    payload: { externalAppointmentId: string; newTimeSlot: string },
    existingLogs: IntegrationOperationLog[],
    idempotencyKey: string
  ) => ConnectorExecutionResult<{ externalAppointmentId: string }>;
  cancelAppointment: (
    config: ClinicIntegrationConfig,
    payload: { externalAppointmentId: string },
    existingLogs: IntegrationOperationLog[],
    idempotencyKey: string
  ) => ConnectorExecutionResult<{ cancelled: boolean }>;
  createDiagnosticBooking: (
    config: ClinicIntegrationConfig,
    payload: {
      patientName: string;
      testName: string;
      collectionMode: 'Walk-In Centre' | 'Home Collection';
      date: string;
      timeSlot: string;
    },
    existingLogs: IntegrationOperationLog[],
    idempotencyKey: string
  ) => ConnectorExecutionResult<{ externalOrderId: string }>;
}

function evaluateHealthFailure(config: ClinicIntegrationConfig): {
  failed: boolean;
  httpStatus: number;
  message: string;
} {
  if (!config.authPlaceholder.credentialConfigured) {
    return {
      failed: true,
      httpStatus: 401,
      message:
        'Authorisation credentials are not provisioned in the backend secret vault reference yet.',
    };
  }
  switch (config.simulatedHealth) {
    case 'unreachable':
      return {
        failed: true,
        httpStatus: 503,
        message: `External clinic software (${config.softwareName || 'Configured Connector'}) is unreachable (Simulated 503 Service Unavailable).`,
      };
    case 'auth_failed':
      return {
        failed: true,
        httpStatus: 401,
        message: `External connector rejected token reference ${config.authPlaceholder.vaultSecretReference} (Simulated 401 Unauthorized).`,
      };
    case 'rate_limited':
      return {
        failed: true,
        httpStatus: 429,
        message: `External clinic software API rate limit exceeded (Simulated 429 Too Many Requests).`,
      };
    case 'healthy':
    default:
      if (config.syncStatus === 'Disabled') {
        return {
          failed: true,
          httpStatus: 503,
          message: 'Integration connector is currently disabled.',
        };
      }
      return { failed: false, httpStatus: 200, message: '' };
  }
}

function findIdempotentSuccess(
  existingLogs: IntegrationOperationLog[],
  clinicId: string,
  idempotencyKey: string
): IntegrationOperationLog | undefined {
  if (!idempotencyKey) return undefined;
  return existingLogs.find(
    (log) =>
      log.clinicId === clinicId &&
      log.idempotencyKey === idempotencyKey &&
      log.outcome === 'Success' &&
      Boolean(log.externalReferenceId)
  );
}

/**
 * Deterministic Fictional/Demo Simulation Adapter.
 * Clearly marks every execution as simulated and NEVER silently falls back
 * to local/standalone persistence when external checks or writes fail.
 */
export const SimulatedPrototypeConnector: ClinicIntegrationConnector = {
  testConnection(config) {
    if (!config.softwareName.trim()) {
      return {
        ok: false,
        isSimulatedPrototype: true,
        outcome: 'Failed',
        httpStatusSimulated: 400,
        errorMessage: 'Enter the external software name before testing connection.',
        retryable: false,
        requiresHandover: false,
      };
    }

    const health = evaluateHealthFailure(config);
    if (health.failed) {
      return {
        ok: false,
        isSimulatedPrototype: true,
        outcome: 'Failed',
        httpStatusSimulated: health.httpStatus,
        errorMessage: health.message,
        retryable: health.httpStatus !== 401,
        requiresHandover: true,
      };
    }

    const supportedCount = Object.values(config.declaredCapabilities).filter(
      (c) => c.supported
    ).length;

    return {
      ok: true,
      isSimulatedPrototype: true,
      outcome: 'Success',
      httpStatusSimulated: 200,
      externalReferenceId: `SIM-HANDSHAKE-${config.clinicId.slice(-4).toUpperCase()}`,
      data: {
        softwareName: config.softwareName.trim(),
        latencyMsSimulated: 142,
        supportedCount,
      },
      retryable: false,
      requiresHandover: false,
    };
  },

  lookupPatient(config, query, existingMappings) {
    const auth = isCapabilityAuthorised(config, 'patientLookup');
    if (!auth.allowed) {
      return {
        ok: false,
        isSimulatedPrototype: true,
        outcome:
          auth.code === 'unsupported'
            ? 'Blocked_Unsupported'
            : 'Blocked_Unauthorised',
        httpStatusSimulated: 403,
        errorMessage: auth.reason,
        retryable: false,
        requiresHandover: true,
      };
    }

    const health = evaluateHealthFailure(config);
    if (health.failed) {
      return {
        ok: false,
        isSimulatedPrototype: true,
        outcome: 'Failed',
        httpStatusSimulated: health.httpStatus,
        errorMessage: health.message,
        retryable: true,
        requiresHandover: true,
      };
    }

    const q = query.trim().toLowerCase();
    const mappedMatches: ExternalPatientLookupMatch[] = existingMappings
      .filter(
        (m) =>
          m.clinicId === config.clinicId &&
          (!q ||
            m.fullName.toLowerCase().includes(q) ||
            m.phone.toLowerCase().includes(q) ||
            m.externalPatientId.toLowerCase().includes(q) ||
            (m.externalMrn ?? '').toLowerCase().includes(q))
      )
      .map((m) => ({
        externalPatientId: m.externalPatientId,
        externalMrn: m.externalMrn ?? m.externalPatientId,
        fullName: m.fullName,
        phone: m.phone,
        dateOfBirth: m.dateOfBirth,
        gender: m.gender,
        locality: m.locality,
      }));

    if (mappedMatches.length > 0) {
      return {
        ok: true,
        isSimulatedPrototype: true,
        outcome: 'Success',
        httpStatusSimulated: 200,
        externalReferenceId: `SIM-LOOKUP-${Date.now().toString().slice(-5)}`,
        data: mappedMatches,
        retryable: false,
        requiresHandover: false,
      };
    }

    if (!q) {
      const sampleExternalDirectory: ExternalPatientLookupMatch[] = [
        {
          externalPatientId: 'EXT-PAT-1042',
          externalMrn: 'EXT-MRN-1042',
          fullName: 'Meera Deshmukh (External Sample)',
          phone: '+91 98100 01042',
          gender: 'Female',
          locality: 'Simulated External Directory',
        },
        {
          externalPatientId: 'EXT-PAT-1087',
          externalMrn: 'EXT-MRN-1087',
          fullName: 'Arvind Krishnan (External Sample)',
          phone: '+91 98100 01087',
          gender: 'Male',
          locality: 'Simulated External Directory',
        },
      ];
      return {
        ok: true,
        isSimulatedPrototype: true,
        outcome: 'Success',
        httpStatusSimulated: 200,
        externalReferenceId: 'EXT-PAT-1042',
        data: sampleExternalDirectory,
        retryable: false,
        requiresHandover: false,
      };
    }

    // Deterministic simulated match from external software directory for demo search queries
    const digits = query.replace(/\D/g, '');
    const isPhoneQuery = digits.length >= 6;
    const suffix = (digits.slice(-4) || String(q.length * 137)).padStart(
      4,
      '0'
    );
    const simulatedExternalMatch: ExternalPatientLookupMatch = {
      externalPatientId: `EXT-PAT-${suffix}`,
      externalMrn: `EXT-MRN-${suffix}`,
      fullName: isPhoneQuery
        ? `External Record (${digits.slice(-4)})`
        : query.trim(),
      phone: isPhoneQuery ? query.trim() : `+91 98${suffix.slice(0, 3)} ${suffix}1`,
      gender: 'Female',
      locality: 'External Directory Profile',
    };

    return {
      ok: true,
      isSimulatedPrototype: true,
      outcome: 'Success',
      httpStatusSimulated: 200,
      externalReferenceId: simulatedExternalMatch.externalPatientId,
      data: [simulatedExternalMatch],
      retryable: false,
      requiresHandover: false,
    };
  },

  registerPatient(config, payload, existingLogs, idempotencyKey) {
    const auth = isCapabilityAuthorised(config, 'patientRegistration');
    if (!auth.allowed) {
      return {
        ok: false,
        isSimulatedPrototype: true,
        outcome:
          auth.code === 'unsupported'
            ? 'Blocked_Unsupported'
            : 'Blocked_Unauthorised',
        httpStatusSimulated: 403,
        errorMessage: auth.reason,
        retryable: false,
        requiresHandover: true,
      };
    }

    const prior = findIdempotentSuccess(
      existingLogs,
      config.clinicId,
      idempotencyKey
    );
    if (prior?.externalReferenceId) {
      return {
        ok: true,
        isSimulatedPrototype: true,
        outcome: 'Duplicate_Prevented',
        httpStatusSimulated: 200,
        externalReferenceId: prior.externalReferenceId,
        data: {
          externalPatientId: prior.externalReferenceId,
          externalMrn: prior.externalReferenceId,
          fullName: payload.fullName,
          phone: payload.phone,
          locality: payload.locality,
        },
        retryable: false,
        requiresHandover: false,
      };
    }

    const health = evaluateHealthFailure(config);
    if (health.failed) {
      return {
        ok: false,
        isSimulatedPrototype: true,
        outcome: 'Failed',
        httpStatusSimulated: health.httpStatus,
        errorMessage: health.message,
        retryable: true,
        requiresHandover: true,
      };
    }

    const extId = `EXT-PAT-${String(Date.now()).slice(-6)}`;
    return {
      ok: true,
      isSimulatedPrototype: true,
      outcome: 'Success',
      httpStatusSimulated: 201,
      externalReferenceId: extId,
      data: {
        externalPatientId: extId,
        externalMrn: extId,
        fullName: payload.fullName,
        phone: payload.phone,
        locality: payload.locality,
      },
      retryable: false,
      requiresHandover: false,
    };
  },

  checkDoctorAvailability(config, input) {
    const auth = isCapabilityAuthorised(config, 'doctorAvailability');
    if (!auth.allowed) {
      return {
        ok: false,
        isSimulatedPrototype: true,
        outcome:
          auth.code === 'unsupported'
            ? 'Blocked_Unsupported'
            : 'Blocked_Unauthorised',
        httpStatusSimulated: 403,
        errorMessage: auth.reason,
        retryable: false,
        requiresHandover: true,
      };
    }

    const health = evaluateHealthFailure(config);
    if (health.failed) {
      return {
        ok: false,
        isSimulatedPrototype: true,
        outcome: 'Failed',
        httpStatusSimulated: health.httpStatus,
        errorMessage: health.message,
        retryable: true,
        requiresHandover: true,
      };
    }

    return {
      ok: true,
      isSimulatedPrototype: true,
      outcome: 'Success',
      httpStatusSimulated: 200,
      externalReferenceId: `SIM-SLOT-${input.date}-${input.timeSlot.replace(':', '')}`,
      data: {
        slotAvailable: true,
        slotCode: `${input.date}@${input.timeSlot}`,
      },
      retryable: false,
      requiresHandover: false,
    };
  },

  createAppointment(config, _payload, existingLogs, idempotencyKey) {
    const auth = isCapabilityAuthorised(config, 'appointmentCreation');
    if (!auth.allowed) {
      return {
        ok: false,
        isSimulatedPrototype: true,
        outcome:
          auth.code === 'unsupported'
            ? 'Blocked_Unsupported'
            : 'Blocked_Unauthorised',
        httpStatusSimulated: 403,
        errorMessage: auth.reason,
        retryable: false,
        requiresHandover: true,
      };
    }

    const prior = findIdempotentSuccess(
      existingLogs,
      config.clinicId,
      idempotencyKey
    );
    if (prior?.externalReferenceId) {
      return {
        ok: true,
        isSimulatedPrototype: true,
        outcome: 'Duplicate_Prevented',
        httpStatusSimulated: 200,
        externalReferenceId: prior.externalReferenceId,
        data: { externalAppointmentId: prior.externalReferenceId },
        retryable: false,
        requiresHandover: false,
      };
    }

    const health = evaluateHealthFailure(config);
    if (health.failed) {
      return {
        ok: false,
        isSimulatedPrototype: true,
        outcome: 'Failed',
        httpStatusSimulated: health.httpStatus,
        errorMessage: health.message,
        retryable: true,
        requiresHandover: true,
      };
    }

    const extAptId = `EXT-APT-${String(Date.now()).slice(-6)}`;
    return {
      ok: true,
      isSimulatedPrototype: true,
      outcome: 'Success',
      httpStatusSimulated: 201,
      externalReferenceId: extAptId,
      data: { externalAppointmentId: extAptId },
      retryable: false,
      requiresHandover: false,
    };
  },

  rescheduleAppointment(config, payload, existingLogs, idempotencyKey) {
    const auth = isCapabilityAuthorised(config, 'appointmentRescheduling');
    if (!auth.allowed) {
      return {
        ok: false,
        isSimulatedPrototype: true,
        outcome:
          auth.code === 'unsupported'
            ? 'Blocked_Unsupported'
            : 'Blocked_Unauthorised',
        httpStatusSimulated: 403,
        errorMessage: auth.reason,
        retryable: false,
        requiresHandover: true,
      };
    }

    const prior = findIdempotentSuccess(
      existingLogs,
      config.clinicId,
      idempotencyKey
    );
    if (prior?.externalReferenceId) {
      return {
        ok: true,
        isSimulatedPrototype: true,
        outcome: 'Duplicate_Prevented',
        httpStatusSimulated: 200,
        externalReferenceId: prior.externalReferenceId,
        data: { externalAppointmentId: prior.externalReferenceId },
        retryable: false,
        requiresHandover: false,
      };
    }

    const health = evaluateHealthFailure(config);
    if (health.failed) {
      return {
        ok: false,
        isSimulatedPrototype: true,
        outcome: 'Failed',
        httpStatusSimulated: health.httpStatus,
        errorMessage: health.message,
        retryable: true,
        requiresHandover: true,
      };
    }

    return {
      ok: true,
      isSimulatedPrototype: true,
      outcome: 'Success',
      httpStatusSimulated: 200,
      externalReferenceId: payload.externalAppointmentId,
      data: { externalAppointmentId: payload.externalAppointmentId },
      retryable: false,
      requiresHandover: false,
    };
  },

  cancelAppointment(config, payload, existingLogs, idempotencyKey) {
    const auth = isCapabilityAuthorised(config, 'appointmentCancellation');
    if (!auth.allowed) {
      return {
        ok: false,
        isSimulatedPrototype: true,
        outcome:
          auth.code === 'unsupported'
            ? 'Blocked_Unsupported'
            : 'Blocked_Unauthorised',
        httpStatusSimulated: 403,
        errorMessage: auth.reason,
        retryable: false,
        requiresHandover: true,
      };
    }

    const prior = findIdempotentSuccess(
      existingLogs,
      config.clinicId,
      idempotencyKey
    );
    if (prior?.externalReferenceId) {
      return {
        ok: true,
        isSimulatedPrototype: true,
        outcome: 'Duplicate_Prevented',
        httpStatusSimulated: 200,
        externalReferenceId: prior.externalReferenceId,
        data: { cancelled: true },
        retryable: false,
        requiresHandover: false,
      };
    }

    const health = evaluateHealthFailure(config);
    if (health.failed) {
      return {
        ok: false,
        isSimulatedPrototype: true,
        outcome: 'Failed',
        httpStatusSimulated: health.httpStatus,
        errorMessage: health.message,
        retryable: true,
        requiresHandover: true,
      };
    }

    return {
      ok: true,
      isSimulatedPrototype: true,
      outcome: 'Success',
      httpStatusSimulated: 200,
      externalReferenceId: payload.externalAppointmentId,
      data: { cancelled: true },
      retryable: false,
      requiresHandover: false,
    };
  },

  createDiagnosticBooking(config, payload, existingLogs, idempotencyKey) {
    const capabilityKey: IntegrationCapabilityKey =
      payload.collectionMode === 'Home Collection'
        ? 'homeCollectionScheduling'
        : 'diagnosticBooking';

    const authMain = isCapabilityAuthorised(config, 'diagnosticBooking');
    if (!authMain.allowed) {
      return {
        ok: false,
        isSimulatedPrototype: true,
        outcome:
          authMain.code === 'unsupported'
            ? 'Blocked_Unsupported'
            : 'Blocked_Unauthorised',
        httpStatusSimulated: 403,
        errorMessage: authMain.reason,
        retryable: false,
        requiresHandover: true,
      };
    }

    if (capabilityKey === 'homeCollectionScheduling') {
      const authHome = isCapabilityAuthorised(
        config,
        'homeCollectionScheduling'
      );
      if (!authHome.allowed) {
        return {
          ok: false,
          isSimulatedPrototype: true,
          outcome:
            authHome.code === 'unsupported'
              ? 'Blocked_Unsupported'
              : 'Blocked_Unauthorised',
          httpStatusSimulated: 403,
          errorMessage: authHome.reason,
          retryable: false,
          requiresHandover: true,
        };
      }
    }

    const prior = findIdempotentSuccess(
      existingLogs,
      config.clinicId,
      idempotencyKey
    );
    if (prior?.externalReferenceId) {
      return {
        ok: true,
        isSimulatedPrototype: true,
        outcome: 'Duplicate_Prevented',
        httpStatusSimulated: 200,
        externalReferenceId: prior.externalReferenceId,
        data: { externalOrderId: prior.externalReferenceId },
        retryable: false,
        requiresHandover: false,
      };
    }

    const health = evaluateHealthFailure(config);
    if (health.failed) {
      return {
        ok: false,
        isSimulatedPrototype: true,
        outcome: 'Failed',
        httpStatusSimulated: health.httpStatus,
        errorMessage: health.message,
        retryable: true,
        requiresHandover: true,
      };
    }

    const extOrderId = `EXT-DX-${String(Date.now()).slice(-6)}`;
    return {
      ok: true,
      isSimulatedPrototype: true,
      outcome: 'Success',
      httpStatusSimulated: 201,
      externalReferenceId: extOrderId,
      data: { externalOrderId: extOrderId },
      retryable: false,
      requiresHandover: false,
    };
  },
};
