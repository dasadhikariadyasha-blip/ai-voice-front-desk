import {
  MigrationConnectorDescriptor,
  MigrationSourceType,
  ParsedMigrationRow,
  SoftwareConnectionMethod,
} from '../../types/clinic';

/**
 * Modular Migration Connector Interface.
 *
 * Future external connectors implement this contract so external sources
 * (EHR/CMS exports, LIMS databases, ABDM HIE/HIP gateways, or partner APIs)
 * feed into the exact same common validation, duplicate-resolution,
 * tenant-isolation, idempotency, and rollback pipeline.
 *
 * NOTE: In this browser-only prototype, Spreadsheet Import (.xlsx / .csv),
 * local PDF text + browser Tesseract OCR scan parsing, Structured Data Exports
 * from existing clinic software, and Manual Batch Registration run locally.
 * Live external software APIs, direct SQL/backup ingestion, cloud storage, and
 * ABDM HIE/HIP integrations are NOT live and never pretend to connect.
 */
export interface MigrationConnectorContext {
  clinicId: string;
  branchId: string;
  initiatedBy: string;
}

export interface MigrationConnectorResult {
  sourceType: MigrationSourceType;
  sourceLabel: string;
  headers: string[];
  rawRows: Record<string, string>[];
  idempotencySeed: string;
  preEvaluatedRows?: ParsedMigrationRow[];
}

export interface MigrationConnector {
  readonly descriptor: MigrationConnectorDescriptor;
  extractRecords: (
    context: MigrationConnectorContext,
    payload: unknown
  ) => Promise<MigrationConnectorResult>;
}

export interface SoftwareConnectionMethodDescriptor {
  id: SoftwareConnectionMethod;
  title: string;
  implementedInPrototype: boolean;
  availabilityLabel: string;
  description: string;
  requirementNote: string;
}

export const COMMON_CLINIC_SOFTWARE_SUGGESTIONS: string[] = [
  'Practo Ray',
  'HealthPlix',
  'Eka Care',
  'MocDoc',
  'Halemind',
  'Caresoft / Medixcel',
  'Tally / Custom Excel Register',
  'Other Clinic Management Software',
];

export const SOFTWARE_CONNECTION_METHODS: SoftwareConnectionMethodDescriptor[] = [
  {
    id: 'structured_data_export',
    title: 'Structured Data Export from Existing Software',
    implementedInPrototype: true,
    availabilityLabel: 'Available Now (CSV / Excel)',
    description:
      'Export your patient directory as CSV (.csv) or Excel (.xlsx) from your existing software and process it through the common column mapping, validation, and duplicate review engine.',
    requirementNote:
      'Runs 100% locally in-browser with full audit attribution to your selected software name.',
  },
  {
    id: 'assisted_provider_migration',
    title: 'Assisted Migration through Authorised Provider',
    implementedInPrototype: true,
    availabilityLabel: 'Request Assistance',
    description:
      'Submit a verified migration assistance request for your clinic software so an authorised migration coordinator can arrange compliant data extraction.',
    requirementNote:
      'Records a request under your clinic audit log; does not access or bypass your existing software credentials.',
  },
  {
    id: 'api_integration',
    title: 'API Integration (where supported)',
    implementedInPrototype: false,
    availabilityLabel: 'Not Connected in Prototype',
    description:
      'Direct OAuth / REST API pull from supported clinic management systems.',
    requirementNote:
      'No live external software API integration exists in this frontend prototype. Backend OAuth token storage and signed API connectors are required before enabling.',
  },
  {
    id: 'database_backup_export',
    title: 'Supported Database or Backup Export',
    implementedInPrototype: false,
    availabilityLabel: 'Requires Backend Connector',
    description:
      'Direct ingestion of native SQL dumps, encrypted backups, or proprietary archive formats (.sql, .bak, .mdb).',
    requirementNote:
      'Not supported directly in this browser-only prototype. Export CSV/XLSX from your software or request assisted migration.',
  },
];

export const MIGRATION_CONNECTORS: MigrationConnectorDescriptor[] = [
  {
    id: 'conn-spreadsheet',
    sourceType: 'spreadsheet_xlsx',
    name: 'Excel (.xlsx) & CSV (.csv) Spreadsheet Import',
    category: 'Spreadsheet Import',
    availability: 'available_now',
    description:
      'Local parser for patient registers exported from spreadsheets, billing sheets, or legacy clinic folders.',
    supportedEntities: [
      'Patient Demographics',
      'MRN / UHID',
      'Medical History & Diagnoses',
      'Medications & Allergies',
      'Visit Summaries',
    ],
    dataIsolationContract:
      'Processed locally in-browser and committed strictly under active clinicId and selected branchId.',
    implementationNote:
      'Available now. No spreadsheet data is sent to external AI services.',
  },
  {
    id: 'conn-ocr-scans',
    sourceType: 'document_ocr',
    name: 'Scans, PDFs & Register Photos (Local OCR)',
    category: 'Scans & Document OCR',
    availability: 'available_now',
    description:
      'Extracts text from digital PDFs and scanned forms/register images locally, flagging low-confidence or handwritten entries for administrator verification.',
    supportedEntities: [
      'PDF Registration Sheets',
      'Scanned Forms & Photos',
      'Confidence-Flagged Review Rows',
    ],
    dataIsolationContract:
      'Processed locally via browser PDF/OCR workers and scoped strictly to active clinicId and branchId.',
    implementationNote:
      'Available as a local prototype engine. Cloud document storage and server-side handwriting OCR pipelines are not provisioned.',
  },
  {
    id: 'conn-clinic-software',
    sourceType: 'clinic_software_export',
    name: 'Existing Clinic Management Software Connectors',
    category: 'Clinic Management Software',
    availability: 'architecture_ready',
    description:
      'Supports structured CSV/XLSX exports immediately and defines connector contracts for future authorised API and database/backup bridges.',
    supportedEntities: [
      'Patient Master',
      'OPD Visit History',
      'Diagnosis & Prescription Logs',
    ],
    dataIsolationContract:
      'Requires server-verified tenant claim matching target clinicId prior to live API ingestion.',
    implementationNote:
      'Structured export upload and assistance requests work now; live third-party software APIs are not connected in this prototype.',
  },
  {
    id: 'conn-manual',
    sourceType: 'manual_batch',
    name: 'Quick Reception Manual Batch Entry',
    category: 'Manual Entry',
    availability: 'available_now',
    description:
      'Allows reception staff to register one or multiple initial patients cleanly through the common validation and duplicate review pipeline.',
    supportedEntities: ['Demographics', 'Contact & MRN', 'Basic Clinical Notes'],
    dataIsolationContract:
      'Scoped strictly to active clinicId and branchId.',
    implementationNote:
      'Available now for clinics starting fresh or digitising small batches.',
  },
  {
    id: 'conn-diagnostic-lims',
    sourceType: 'diagnostic_lims',
    name: 'Diagnostic LIMS Patient & Order Bridge',
    category: 'Diagnostic LIMS',
    availability: 'architecture_ready',
    description:
      'Connector schema for synchronising registered diagnostic patients and historical sample orders from laboratory systems.',
    supportedEntities: [
      'Lab Patient IDs',
      'Contact Directory',
      'Historical Test Summaries',
    ],
    dataIsolationContract:
      'Scoped to clinics with Diagnostic Tests enabled and verified branch authorisation.',
    implementationNote:
      'Architecture ready — not connected to an external LIMS yet.',
  },
  {
    id: 'conn-abdm',
    sourceType: 'abdm_records',
    name: 'Authorised ABDM-Compatible Health Record Exchange',
    category: 'ABDM-Compatible Systems',
    availability: 'architecture_ready',
    description:
      'Future consent-artefact-driven adapter for patient-authorised ABHA / ABDM-linked clinical summary imports.',
    supportedEntities: [
      'Consent-Approved Patient Profile',
      'Problem List & Allergies',
      'Medication Summary',
    ],
    dataIsolationContract:
      'Requires explicit patient consent artefact, signed backend HIE/HIP verification, and strict tenant boundary checks.',
    implementationNote:
      'Architecture ready — no live ABDM sandbox or production integration is active in this prototype.',
  },
];
