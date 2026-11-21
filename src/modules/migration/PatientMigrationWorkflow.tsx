import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Database,
  Edit3,
  FileSpreadsheet,
  FileText,
  Lock,
  RefreshCw,
  ScanText,
  Search,
  ShieldCheck,
  Upload,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { useClinic } from '../../context/ClinicContext';
import {
  ColumnMappingSuggestion,
  DuplicateResolutionAction,
  Gender,
  ImportMethod,
  MigrationRowStatus,
  MigrationSourceType,
  OcrExtractionMeta,
  ParsedMigrationRow,
  Patient,
  PatientImportBatch,
  PatientImportField,
  PendingMigrationCommit,
  SoftwareConnectionMethod,
  SoftwareMigrationRequest,
} from '../../types/clinic';
import {
  PATIENT_IMPORT_FIELDS,
  suggestColumnMappings,
} from '../../services/migration/columnMapper';
import {
  COMMON_CLINIC_SOFTWARE_SUGGESTIONS,
  SOFTWARE_CONNECTION_METHODS,
} from '../../services/migration/connectors';
import {
  DOCUMENT_CANONICAL_HEADERS,
  DocumentExtractionBatchResult,
  processUploadedDocumentsBatch,
} from '../../services/migration/documentOcrService';
import { CommitPatientImportOutcome } from '../../services/migration/importExecutor';
import {
  buildMappingRecord,
  buildMigrationIdempotencyKey,
  buildMigrationPreviewSummary,
  revalidateEditedMigrationRow,
  validateAndAnalyzeMigrationRows,
} from '../../services/migration/patientValidator';
import {
  computeContentSignature,
  ParsedSpreadsheetResult,
  parseSpreadsheetBuffer,
  parseSpreadsheetFile,
} from '../../services/migration/spreadsheetParser';
import {
  ManualPatientBatchEntry,
  ManualPatientQueueEntry,
} from './ManualPatientBatchEntry';

export interface BranchOption {
  id: string;
  name: string;
  locality?: string;
}

export interface StagedSoftwareMigrationRequest {
  branchTempId: string;
  softwareName: string;
  preferredMethod: SoftwareConnectionMethod;
  estimatedPatientCount?: number;
  contactEmail: string;
  contactPhone: string;
  notes: string;
  requestedBy: string;
}

interface PatientMigrationWorkflowProps {
  mode: 'standalone' | 'onboarding';
  clinicIdForPreview: string;
  clinicName: string;
  branches: BranchOption[];
  defaultBranchId: string;
  defaultAdministratorName: string;
  defaultContactEmail?: string;
  defaultContactPhone?: string;
  existingPatients: Patient[];
  stagedOnboardingMigration?: PendingMigrationCommit | null;
  stagedSoftwareRequest?: StagedSoftwareMigrationRequest | null;
  onStageOnboardingMigration?: (pending: PendingMigrationCommit | null) => void;
  onStageSoftwareRequest?: (req: StagedSoftwareMigrationRequest | null) => void;
  onSkipOnboardingImport?: () => void;
  onStandaloneCommitted?: (outcome: CommitPatientImportOutcome) => void;
  onViewPatients?: () => void;
}

type WorkflowSubStep =
  | 'choose_method'
  | 'mapping'
  | 'software_connect'
  | 'manual_entry'
  | 'preview';

type RowFilter = 'all' | MigrationRowStatus;

const PAGE_SIZE = 50;

interface ImportChannelMeta {
  importMethod: ImportMethod;
  sourceReference: string;
  fileName: string;
  fileFormat: PatientImportBatch['fileFormat'];
  sourceType: MigrationSourceType;
  fileSignature: string;
  isSpreadsheetBacked: boolean;
}

const METHOD_BADGE_LABELS: Record<ImportMethod, string> = {
  spreadsheet_xlsx: 'Spreadsheet (.xlsx)',
  spreadsheet_csv: 'Spreadsheet (.csv)',
  document_ocr: 'Scans & Document OCR',
  software_connector: 'Clinic Software Export',
  manual_batch: 'Manual Reception Batch',
};

export function PatientMigrationWorkflow({
  mode,
  clinicIdForPreview,
  clinicName,
  branches,
  defaultBranchId,
  defaultAdministratorName,
  defaultContactEmail = '',
  defaultContactPhone = '',
  existingPatients,
  stagedOnboardingMigration,
  stagedSoftwareRequest,
  onStageOnboardingMigration,
  onStageSoftwareRequest,
  onSkipOnboardingImport,
  onStandaloneCommitted,
  onViewPatients,
}: PatientMigrationWorkflowProps) {
  const { commitPatientImportBatch, submitSoftwareMigrationRequest } =
    useClinic();

  const spreadsheetInputRef = useRef<HTMLInputElement | null>(null);
  const documentBatchInputRef = useRef<HTMLInputElement | null>(null);

  const [subStep, setSubStep] = useState<WorkflowSubStep>(
    stagedOnboardingMigration ? 'preview' : 'choose_method'
  );
  const [targetBranchId, setTargetBranchId] = useState<string>(
    stagedOnboardingMigration?.branchTempId ||
      defaultBranchId ||
      branches[0]?.id ||
      ''
  );
  const [administratorName, setAdministratorName] = useState<string>(
    stagedOnboardingMigration?.administratorName ||
      defaultAdministratorName ||
      'Clinic Administrator'
  );

  // Channel state
  const [channelMeta, setChannelMeta] = useState<ImportChannelMeta | null>(() =>
    stagedOnboardingMigration
      ? {
          importMethod: stagedOnboardingMigration.importMethod,
          sourceReference: stagedOnboardingMigration.sourceReference,
          fileName: stagedOnboardingMigration.fileName,
          fileFormat: stagedOnboardingMigration.fileFormat,
          sourceType: stagedOnboardingMigration.sourceType,
          fileSignature: stagedOnboardingMigration.idempotencyKey,
          isSpreadsheetBacked:
            stagedOnboardingMigration.importMethod === 'spreadsheet_xlsx' ||
            stagedOnboardingMigration.importMethod === 'spreadsheet_csv' ||
            stagedOnboardingMigration.importMethod === 'software_connector',
        }
      : null
  );

  // Option A / C Spreadsheet state
  const [rawBuffer, setRawBuffer] = useState<ArrayBuffer | null>(null);
  const [parsedFile, setParsedFile] = useState<ParsedSpreadsheetResult | null>(
    null
  );
  const [suggestions, setSuggestions] = useState<ColumnMappingSuggestion[]>([]);

  // Option B Document OCR state
  const [docWarnings, setDocWarnings] = useState<string[]>([]);
  const [docProgressLabel, setDocProgressLabel] = useState<string | null>(null);

  // Option C Clinic Software state
  const [softwareName, setSoftwareName] = useState<string>(
    stagedSoftwareRequest?.softwareName || 'Practo Ray'
  );
  const [customSoftwareName, setCustomSoftwareName] = useState<string>('');
  const [assistanceEmail, setAssistanceEmail] = useState<string>(
    stagedSoftwareRequest?.contactEmail || defaultContactEmail
  );
  const [assistancePhone, setAssistancePhone] = useState<string>(
    stagedSoftwareRequest?.contactPhone || defaultContactPhone
  );
  const [estimatedPatients, setEstimatedPatients] = useState<string>(
    stagedSoftwareRequest?.estimatedPatientCount
      ? String(stagedSoftwareRequest.estimatedPatientCount)
      : ''
  );
  const [assistanceNotes, setAssistanceNotes] = useState<string>(
    stagedSoftwareRequest?.notes || ''
  );
  const [submittedRequest, setSubmittedRequest] =
    useState<SoftwareMigrationRequest | null>(null);
  const [pendingSoftwareUpload, setPendingSoftwareUpload] = useState(false);

  // Option D Manual Entry state
  const [manualQueue, setManualQueue] = useState<ManualPatientQueueEntry[]>([]);

  // Processing & Common Review state
  const [isParsing, setIsParsing] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [progressInfo, setProgressInfo] = useState<{
    processed: number;
    total: number;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [evaluatedRows, setEvaluatedRows] = useState<ParsedMigrationRow[]>(
    stagedOnboardingMigration?.evaluatedRows ?? []
  );
  const [resolutions, setResolutions] = useState<
    Record<number, DuplicateResolutionAction>
  >(stagedOnboardingMigration?.resolutions ?? {});
  const [idempotencyKey, setIdempotencyKey] = useState<string>(
    stagedOnboardingMigration?.idempotencyKey ?? ''
  );
  const [approvedByAdmin, setApprovedByAdmin] = useState<boolean>(
    Boolean(stagedOnboardingMigration)
  );

  const [rowFilter, setRowFilter] = useState<RowFilter>('all');
  const [rowSearch, setRowSearch] = useState('');
  const [page, setPage] = useState(1);

  // Row Inspection & Correction Modal state
  const [inspectingRow, setInspectingRow] = useState<ParsedMigrationRow | null>(
    null
  );
  const [inspectDraft, setInspectDraft] = useState({
    externalMrn: '',
    fullName: '',
    phone: '',
    dateOfBirth: '',
    age: '',
    gender: '',
    address: '',
    existingDiagnoses: '',
    currentMedications: '',
    allergies: '',
    medicalHistory: '',
    previousAppointmentsSummary: '',
    notes: '',
    registeredAt: '',
  });

  const [commitOutcome, setCommitOutcome] =
    useState<CommitPatientImportOutcome | null>(null);

  useEffect(() => {
    if (!targetBranchId && branches.length > 0) {
      setTargetBranchId(defaultBranchId || branches[0].id);
    }
  }, [branches, defaultBranchId, targetBranchId]);

  const effectiveSoftwareName =
    softwareName === 'Other Clinic Management Software'
      ? customSoftwareName.trim() || 'Other Clinic Management Software'
      : softwareName.trim() || 'Existing Clinic Software';

  const mappingRecord = useMemo(
    () => buildMappingRecord(suggestions),
    [suggestions]
  );

  const mappedFieldsList = useMemo(() => {
    if (mappedFieldsFromSuggestions(suggestions).length > 0) {
      return mappedFieldsFromSuggestions(suggestions);
    }
    return stagedOnboardingMigration?.mappedFields ?? [];
  }, [suggestions, stagedOnboardingMigration]);

  const hasMandatoryMappings =
    Boolean(mappingRecord.fullName) && Boolean(mappingRecord.phone);

  const summary = useMemo(
    () => buildMigrationPreviewSummary(evaluatedRows, resolutions),
    [evaluatedRows, resolutions]
  );

  const filteredRows = useMemo(() => {
    const q = rowSearch.trim().toLowerCase();
    return evaluatedRows.filter((row) => {
      if (rowFilter !== 'all' && row.status !== rowFilter) return false;
      if (!q) return true;
      return (
        row.normalized.fullName.toLowerCase().includes(q) ||
        row.normalized.phone.toLowerCase().includes(q) ||
        (row.normalized.externalMrn ?? '').toLowerCase().includes(q) ||
        (row.normalized.existingDiagnoses ?? '').toLowerCase().includes(q) ||
        (row.ocrMeta?.sourceFileName ?? '').toLowerCase().includes(q)
      );
    });
  }, [evaluatedRows, rowFilter, rowSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const paginatedRows = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [filteredRows, page]);

  useEffect(() => {
    setPage(1);
  }, [rowFilter, rowSearch]);

  const syncOnboardingStaging = (params: {
    rows: ParsedMigrationRow[];
    resMap: Record<number, DuplicateResolutionAction>;
    meta: ImportChannelMeta | null;
    key: string;
    adminApproved: boolean;
    mappedFields: PatientImportField[];
  }) => {
    if (mode !== 'onboarding' || !onStageOnboardingMigration) return;
    if (!params.adminApproved || !params.meta || params.rows.length === 0) {
      onStageOnboardingMigration(null);
      return;
    }
    const checkSummary = buildMigrationPreviewSummary(
      params.rows,
      params.resMap
    );
    if (checkSummary.readyForImportCount === 0) {
      onStageOnboardingMigration(null);
      return;
    }

    onStageOnboardingMigration({
      branchTempId: targetBranchId || defaultBranchId,
      importMethod: params.meta.importMethod,
      sourceReference: params.meta.sourceReference,
      fileName: params.meta.fileName,
      fileFormat: params.meta.fileFormat,
      idempotencyKey: params.key,
      sourceType: params.meta.sourceType,
      administratorName: administratorName.trim() || 'Clinic Administrator',
      evaluatedRows: params.rows,
      resolutions: params.resMap,
      mappedFields: params.mappedFields,
    });
  };

  // --- Option A & Option C Structured Export File Picker ---
  const triggerSpreadsheetPicker = (
    formatHint: 'xlsx' | 'csv',
    fromSoftwareConnector = false
  ) => {
    setPendingSoftwareUpload(fromSoftwareConnector);
    if (spreadsheetInputRef.current) {
      spreadsheetInputRef.current.accept =
        formatHint === 'csv' ? '.csv,text/csv' : '.xlsx,.xls,.csv';
      spreadsheetInputRef.current.value = '';
      spreadsheetInputRef.current.click();
    }
  };

  const handleSpreadsheetSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setErrorMessage(null);
    setCommitOutcome(null);
    setDocWarnings([]);
    setIsParsing(true);
    setProgressInfo(null);

    try {
      const buffer = await file.arrayBuffer();
      const result = await parseSpreadsheetFile(file, {
        onProgress: (processed, total) => setProgressInfo({ processed, total }),
      });
      const initialSuggestions = suggestColumnMappings(
        result.headers,
        result.rows
      );

      const isSoftwareExport = pendingSoftwareUpload;
      const meta: ImportChannelMeta = {
        importMethod: isSoftwareExport
          ? 'software_connector'
          : result.fileFormat === 'csv'
            ? 'spreadsheet_csv'
            : 'spreadsheet_xlsx',
        sourceReference: isSoftwareExport
          ? `${effectiveSoftwareName} Export (${result.fileName})`
          : result.fileName,
        fileName: result.fileName,
        fileFormat: isSoftwareExport ? 'software_export' : result.fileFormat,
        sourceType: isSoftwareExport
          ? 'clinic_software_export'
          : result.fileFormat === 'csv'
            ? 'spreadsheet_csv'
            : 'spreadsheet_xlsx',
        fileSignature: result.fileSignature,
        isSpreadsheetBacked: true,
      };

      setRawBuffer(buffer);
      setParsedFile(result);
      setChannelMeta(meta);
      setSuggestions(initialSuggestions);
      setEvaluatedRows([]);
      setResolutions({});
      setApprovedByAdmin(false);
      setSubStep('mapping');
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Unable to parse the selected spreadsheet file.'
      );
    } finally {
      setIsParsing(false);
      setProgressInfo(null);
      setPendingSoftwareUpload(false);
    }
  };

  // --- Option B Scans & Documents Batch Picker ---
  const triggerDocumentBatchPicker = () => {
    if (documentBatchInputRef.current) {
      documentBatchInputRef.current.value = '';
      documentBatchInputRef.current.click();
    }
  };

  const handleDocumentsSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const files = Array.from(fileList);
    setErrorMessage(null);
    setCommitOutcome(null);
    setDocWarnings([]);
    setIsParsing(true);
    setDocProgressLabel(`Scanning document 1 of ${files.length}...`);

    try {
      const docResult: DocumentExtractionBatchResult =
        await processUploadedDocumentsBatch(
          files,
          (processed, total, name) => {
            setDocProgressLabel(
              `Processing ${Math.min(processed + 1, total)} of ${total}: ${name}`
            );
            setProgressInfo({ processed, total });
          }
        );

      const autoSuggestions = suggestColumnMappings(
        docResult.headers,
        docResult.rows
      );
      const autoMapping = buildMappingRecord(autoSuggestions);
      const fieldsList = Object.keys(autoMapping) as PatientImportField[];

      setIsParsing(false);
      setIsValidating(true);
      setDocProgressLabel(null);

      const evaluated = await validateAndAnalyzeMigrationRows({
        clinicId: clinicIdForPreview,
        rows: docResult.rows,
        mapping: autoMapping,
        existingPatients,
        ocrMetaByRowNumber: docResult.ocrMetaByRowNumber,
        onProgress: (processed, total) => setProgressInfo({ processed, total }),
      });

      const defaultResolutions: Record<number, DuplicateResolutionAction> = {};
      evaluated.forEach((r) => {
        if (r.status === 'duplicate') {
          defaultResolutions[r.rowNumber] = 'skip';
        }
      });

      const key = buildMigrationIdempotencyKey({
        clinicId: clinicIdForPreview,
        branchId: targetBranchId || defaultBranchId,
        fileSignature: docResult.batchSignature,
        mapping: autoMapping,
      });

      const meta: ImportChannelMeta = {
        importMethod: 'document_ocr',
        sourceReference: docResult.sourceReference,
        fileName: docResult.fileNames.join(', '),
        fileFormat: docResult.fileFormat,
        sourceType: 'document_ocr',
        fileSignature: docResult.batchSignature,
        isSpreadsheetBacked: false,
      };

      setRawBuffer(null);
      setParsedFile(null);
      setChannelMeta(meta);
      setSuggestions(autoSuggestions);
      setDocWarnings(docResult.warnings);
      setEvaluatedRows(evaluated);
      setResolutions(defaultResolutions);
      setIdempotencyKey(key);
      setApprovedByAdmin(false);
      setRowFilter(
        evaluated.some((r) => r.status === 'needs_review')
          ? 'needs_review'
          : 'all'
      );
      setSubStep('preview');
      syncOnboardingStaging({
        rows: evaluated,
        resMap: defaultResolutions,
        meta,
        key,
        adminApproved: false,
        mappedFields: fieldsList,
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Unable to extract records from the selected documents.'
      );
    } finally {
      setIsParsing(false);
      setIsValidating(false);
      setDocProgressLabel(null);
      setProgressInfo(null);
    }
  };

  // --- Option C Assisted Migration Request ---
  const handleSubmitAssistedMigration = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!effectiveSoftwareName) {
      setErrorMessage('Enter the name of your current clinic software.');
      return;
    }

    const parsedCount = Number(estimatedPatients);
    const estCount =
      estimatedPatients.trim() && Number.isFinite(parsedCount) && parsedCount > 0
        ? parsedCount
        : undefined;

    if (mode === 'onboarding') {
      const staged: StagedSoftwareMigrationRequest = {
        branchTempId: targetBranchId || defaultBranchId,
        softwareName: effectiveSoftwareName,
        preferredMethod: 'assisted_provider_migration',
        ...(estCount !== undefined ? { estimatedPatientCount: estCount } : {}),
        contactEmail: assistanceEmail.trim(),
        contactPhone: assistancePhone.trim(),
        notes: assistanceNotes.trim(),
        requestedBy: administratorName.trim() || 'Clinic Administrator',
      };
      onStageSoftwareRequest?.(staged);
      return;
    }

    const req = submitSoftwareMigrationRequest({
      branchId: targetBranchId || defaultBranchId,
      softwareName: effectiveSoftwareName,
      preferredMethod: 'assisted_provider_migration',
      ...(estCount !== undefined ? { estimatedPatientCount: estCount } : {}),
      contactEmail: assistanceEmail.trim(),
      contactPhone: assistancePhone.trim(),
      notes: assistanceNotes.trim(),
      requestedBy: administratorName.trim() || 'Clinic Administrator',
    });
    setSubmittedRequest(req);
  };

  // --- Option D Manual Patient Batch Submission ---
  const handleManualBatchSubmit = async (
    canonicalRows: Record<string, string>[],
    entries: ManualPatientQueueEntry[]
  ) => {
    setErrorMessage(null);
    setCommitOutcome(null);
    setManualQueue(entries);
    setIsValidating(true);

    try {
      const headers = DOCUMENT_CANONICAL_HEADERS;
      const autoSuggestions = suggestColumnMappings(headers, canonicalRows);
      const autoMapping = buildMappingRecord(autoSuggestions);
      const fieldsList = Object.keys(autoMapping) as PatientImportField[];

      const evaluated = await validateAndAnalyzeMigrationRows({
        clinicId: clinicIdForPreview,
        rows: canonicalRows,
        mapping: autoMapping,
        existingPatients,
        onProgress: (processed, total) => setProgressInfo({ processed, total }),
      });

      const defaultResolutions: Record<number, DuplicateResolutionAction> = {};
      evaluated.forEach((r) => {
        if (r.status === 'duplicate') {
          defaultResolutions[r.rowNumber] = 'skip';
        }
      });

      const sig = computeContentSignature(JSON.stringify(canonicalRows));
      const key = buildMigrationIdempotencyKey({
        clinicId: clinicIdForPreview,
        branchId: targetBranchId || defaultBranchId,
        fileSignature: sig,
        mapping: autoMapping,
      });

      const meta: ImportChannelMeta = {
        importMethod: 'manual_batch',
        sourceReference: `Reception Manual Batch (${entries.length} ${entries.length === 1 ? 'patient' : 'patients'})`,
        fileName: `manual-batch-${entries.length}.json`,
        fileFormat: 'manual',
        sourceType: 'manual_batch',
        fileSignature: sig,
        isSpreadsheetBacked: false,
      };

      setRawBuffer(null);
      setParsedFile(null);
      setChannelMeta(meta);
      setSuggestions(autoSuggestions);
      setDocWarnings([]);
      setEvaluatedRows(evaluated);
      setResolutions(defaultResolutions);
      setIdempotencyKey(key);
      setApprovedByAdmin(false);
      setRowFilter('all');
      setSubStep('preview');
      syncOnboardingStaging({
        rows: evaluated,
        resMap: defaultResolutions,
        meta,
        key,
        adminApproved: false,
        mappedFields: fieldsList,
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Unable to validate manual patient batch.'
      );
    } finally {
      setIsValidating(false);
      setProgressInfo(null);
    }
  };

  const handleSheetChange = async (sheetName: string) => {
    if (!rawBuffer || !parsedFile) return;
    setErrorMessage(null);
    setIsParsing(true);
    try {
      const result = await parseSpreadsheetBuffer(
        rawBuffer,
        parsedFile.fileName,
        {
          preferredSheetName: sheetName,
          onProgress: (processed, total) =>
            setProgressInfo({ processed, total }),
        }
      );
      const initialSuggestions = suggestColumnMappings(
        result.headers,
        result.rows
      );
      setParsedFile(result);
      setSuggestions(initialSuggestions);
      setEvaluatedRows([]);
      setResolutions({});
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to switch worksheet.'
      );
    } finally {
      setIsParsing(false);
      setProgressInfo(null);
    }
  };

  const updateColumnMapping = (
    sourceColumn: string,
    targetField: PatientImportField | ''
  ) => {
    setSuggestions((prev) =>
      prev.map((item) => {
        if (item.sourceColumn === sourceColumn) {
          return {
            ...item,
            targetField,
            confidence: targetField ? 'high' : 'unmapped',
            reason: targetField
              ? 'Manually assigned by administrator'
              : 'Excluded from import',
          };
        }
        if (targetField && item.targetField === targetField) {
          return {
            ...item,
            targetField: '',
            confidence: 'unmapped',
            reason: `Reassigned to "${sourceColumn}"`,
          };
        }
        return item;
      })
    );
  };

  const handleResetSuggestions = () => {
    if (!parsedFile) return;
    setSuggestions(suggestColumnMappings(parsedFile.headers, parsedFile.rows));
  };

  const handleRunValidationPreview = async () => {
    if (!parsedFile || !channelMeta) return;
    if (!hasMandatoryMappings) {
      setErrorMessage(
        'Please map both mandatory fields (Full Name and Phone Number) before previewing records.'
      );
      return;
    }

    setErrorMessage(null);
    setIsValidating(true);
    setProgressInfo(null);

    try {
      const rows = await validateAndAnalyzeMigrationRows({
        clinicId: clinicIdForPreview,
        rows: parsedFile.rows,
        mapping: mappingRecord,
        existingPatients,
        onProgress: (processed, total) => setProgressInfo({ processed, total }),
      });

      const defaultResolutions: Record<number, DuplicateResolutionAction> = {};
      rows.forEach((r) => {
        if (r.status === 'duplicate') {
          defaultResolutions[r.rowNumber] = 'skip';
        }
      });

      const computedIdempotencyKey = buildMigrationIdempotencyKey({
        clinicId: clinicIdForPreview,
        branchId: targetBranchId || defaultBranchId,
        fileSignature: parsedFile.fileSignature,
        mapping: mappingRecord,
      });

      setEvaluatedRows(rows);
      setResolutions(defaultResolutions);
      setIdempotencyKey(computedIdempotencyKey);
      setApprovedByAdmin(false);
      setRowFilter('all');
      setSubStep('preview');
      syncOnboardingStaging({
        rows,
        resMap: defaultResolutions,
        meta: channelMeta,
        key: computedIdempotencyKey,
        adminApproved: false,
        mappedFields: mappedFieldsList,
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Validation failed unexpectedly.'
      );
    } finally {
      setIsValidating(false);
      setProgressInfo(null);
    }
  };

  const handleResolutionChange = (
    rowNumber: number,
    action: DuplicateResolutionAction
  ) => {
    const nextRes = { ...resolutions, [rowNumber]: action };
    setResolutions(nextRes);
    syncOnboardingStaging({
      rows: evaluatedRows,
      resMap: nextRes,
      meta: channelMeta,
      key: idempotencyKey,
      adminApproved: approvedByAdmin,
      mappedFields: mappedFieldsList,
    });
  };

  const handleBulkDuplicateResolution = (action: DuplicateResolutionAction) => {
    const nextRes = { ...resolutions };
    evaluatedRows.forEach((row) => {
      if (row.status !== 'duplicate') return;
      if (
        action === 'overwrite_existing' &&
        row.duplicateMatch?.matchedAgainst !== 'existing_clinic_patient'
      ) {
        return;
      }
      nextRes[row.rowNumber] = action;
    });
    setResolutions(nextRes);
    syncOnboardingStaging({
      rows: evaluatedRows,
      resMap: nextRes,
      meta: channelMeta,
      key: idempotencyKey,
      adminApproved: approvedByAdmin,
      mappedFields: mappedFieldsList,
    });
  };

  const openInspectModal = (row: ParsedMigrationRow) => {
    setInspectingRow(row);
    setInspectDraft({
      externalMrn: row.normalized.externalMrn ?? '',
      fullName: row.normalized.fullName ?? '',
      phone: row.normalized.phone ?? '',
      dateOfBirth: row.normalized.dateOfBirth ?? '',
      age:
        row.normalized.age !== undefined ? String(row.normalized.age) : '',
      gender: row.normalized.gender ?? '',
      address: row.normalized.address ?? '',
      existingDiagnoses: row.normalized.existingDiagnoses ?? '',
      currentMedications: row.normalized.currentMedications ?? '',
      allergies: row.normalized.allergies ?? '',
      medicalHistory: row.normalized.medicalHistory ?? '',
      previousAppointmentsSummary:
        row.normalized.previousAppointmentsSummary ?? '',
      notes: row.normalized.notes ?? '',
      registeredAt: row.normalized.registeredAt ?? '',
    });
  };

  const handleSaveInspectedRow = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectingRow) return;

    const updatedRow = revalidateEditedMigrationRow({
      clinicId: clinicIdForPreview,
      row: inspectingRow,
      editedValues: inspectDraft,
      markVerified: true,
      existingPatients,
      otherBatchRows: evaluatedRows.filter(
        (r) => r.rowNumber !== inspectingRow.rowNumber
      ),
    });

    const nextRows = evaluatedRows.map((r) =>
      r.rowNumber === inspectingRow.rowNumber ? updatedRow : r
    );
    const nextRes = { ...resolutions };
    if (updatedRow.status === 'duplicate' && !nextRes[updatedRow.rowNumber]) {
      nextRes[updatedRow.rowNumber] = 'skip';
    }

    setEvaluatedRows(nextRows);
    setResolutions(nextRes);
    setInspectingRow(null);
    syncOnboardingStaging({
      rows: nextRows,
      resMap: nextRes,
      meta: channelMeta,
      key: idempotencyKey,
      adminApproved: approvedByAdmin,
      mappedFields: mappedFieldsList,
    });
  };

  const handleToggleApproval = (checked: boolean) => {
    setApprovedByAdmin(checked);
    syncOnboardingStaging({
      rows: evaluatedRows,
      resMap: resolutions,
      meta: channelMeta,
      key: idempotencyKey,
      adminApproved: checked,
      mappedFields: mappedFieldsList,
    });
  };

  const handleCommitStandaloneImport = () => {
    if (!channelMeta || evaluatedRows.length === 0) return;
    if (!approvedByAdmin) {
      setErrorMessage(
        'Administrator confirmation is required before importing records.'
      );
      return;
    }

    setErrorMessage(null);
    try {
      const outcome = commitPatientImportBatch({
        branchId: targetBranchId || defaultBranchId,
        importMethod: channelMeta.importMethod,
        sourceReference: channelMeta.sourceReference,
        fileName: channelMeta.fileName,
        fileFormat: channelMeta.fileFormat,
        idempotencyKey,
        sourceType: channelMeta.sourceType,
        administratorName: administratorName.trim() || 'Clinic Administrator',
        approvedByAdmin: true,
        evaluatedRows,
        resolutions,
        mappedFields: mappedFieldsList,
      });
      setCommitOutcome(outcome);
      onStandaloneCommitted?.(outcome);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to commit patient import.'
      );
    }
  };

  const handleResetWorkflow = () => {
    setRawBuffer(null);
    setParsedFile(null);
    setChannelMeta(null);
    setSuggestions([]);
    setDocWarnings([]);
    setEvaluatedRows([]);
    setResolutions({});
    setIdempotencyKey('');
    setApprovedByAdmin(false);
    setCommitOutcome(null);
    setErrorMessage(null);
    setSubmittedRequest(null);
    setSubStep('choose_method');
    if (mode === 'onboarding' && onStageOnboardingMigration) {
      onStageOnboardingMigration(null);
    }
  };

  const selectedBranchName =
    branches.find((b) => b.id === targetBranchId)?.name ??
    branches[0]?.name ??
    'Primary Branch';

  return (
    <div className="space-y-5 text-xs">
      {/* Hidden Native File Inputs */}
      <input
        ref={spreadsheetInputRef}
        type="file"
        className="hidden"
        onChange={handleSpreadsheetSelected}
      />
      <input
        ref={documentBatchInputRef}
        type="file"
        multiple
        accept=".pdf,.png,.jpg,.jpeg,.webp,.bmp,application/pdf,image/*"
        className="hidden"
        onChange={handleDocumentsSelected}
      />

      {/* Top Context Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-semibold text-slate-900">
            {subStep === 'choose_method'
              ? 'Step 1: Choose Patient Migration Method'
              : subStep === 'mapping'
                ? 'Step 2: Map & Verify Columns'
                : subStep === 'software_connect'
                  ? 'Option C: Connect Existing Clinic Software'
                  : subStep === 'manual_entry'
                    ? 'Option D: Quick Reception Manual Entry'
                    : 'Common Review, Deduplication & Approval Dashboard'}
          </span>
          {channelMeta && (
            <span className="rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-slate-700">
              {METHOD_BADGE_LABELS[channelMeta.importMethod]} ·{' '}
              {channelMeta.sourceReference}
            </span>
          )}
        </div>

        {(subStep !== 'choose_method' || evaluatedRows.length > 0) && (
          <button
            type="button"
            onClick={handleResetWorkflow}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Change Method / Start Over</span>
          </button>
        )}
      </div>

      {/* Error & Progress Banners */}
      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-800"
        >
          <XCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <p>{errorMessage}</p>
        </div>
      )}

      {(isParsing || isValidating) && (
        <div className="rounded-lg border border-teal-200 bg-teal-50/70 px-4 py-3 text-teal-900">
          <p className="font-semibold">
            {docProgressLabel ||
              (isParsing
                ? 'Reading uploaded source locally inside your browser...'
                : 'Normalising fields, flagging uncertainties, and checking clinic duplicates...')}
          </p>
          {progressInfo && progressInfo.total > 0 && (
            <p className="mt-1 font-mono tabular-nums text-teal-800">
              Processed {progressInfo.processed} of {progressInfo.total}
            </p>
          )}
        </div>
      )}

      {/* Commit Confirmation Banner (Standalone Mode) */}
      {commitOutcome && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-5 space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-2.5">
              <CheckCircle2
                className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div>
                <h4 className="text-sm font-semibold text-emerald-950">
                  {commitOutcome.wasIdempotentReplay
                    ? 'Import Already Recorded (Idempotency Protected)'
                    : 'Approved Patient Migration Batch Completed'}
                </h4>
                <p className="mt-1 text-emerald-900 leading-relaxed">
                  {commitOutcome.wasIdempotentReplay
                    ? `Batch ${commitOutcome.batch.id} (${commitOutcome.batch.sourceReference}) was already committed for ${clinicName}. No duplicate records were created.`
                    : `Created ${commitOutcome.createdCount} new patient records and updated ${commitOutcome.updatedCount} existing records (${commitOutcome.batch.acceptedCount} accepted, ${commitOutcome.batch.rejectedCount} rejected/skipped) for ${clinicName} (${selectedBranchName}).`}
                </p>
                <p className="mt-1 font-mono tabular-nums text-emerald-800">
                  Batch ID: {commitOutcome.batch.id} · Method:{' '}
                  {METHOD_BADGE_LABELS[commitOutcome.batch.importMethod]} · Source:{' '}
                  {commitOutcome.batch.sourceReference}
                </p>
              </div>
            </div>
            {onViewPatients && (
              <button
                type="button"
                onClick={onViewPatients}
                className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800 whitespace-nowrap self-start"
              >
                Open Patient Directory
              </button>
            )}
          </div>
        </div>
      )}

      {/* STEP 1: CHOOSE FROM 4 EQUAL OPTIONS */}
      {subStep === 'choose_method' && (
        <div className="space-y-5">
          {/* Header & Scope Assignment */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-start gap-3">
              <ShieldCheck
                className="h-5 w-5 text-teal-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {mode === 'onboarding'
                    ? 'Bring Your Existing Patient Records'
                    : `Import & Migrate Patient Records — ${clinicName}`}
                </h3>
                <p className="mt-1 text-slate-600 leading-relaxed">
                  {mode === 'onboarding'
                    ? 'Already have patient records? Bring them into your new clinic workspace without entering everything again. All options feed the same duplicate-safe review engine and belong exclusively to your clinic.'
                    : `Choose any of the four supported migration workflows below for ${clinicName}. Every channel routes into the same validation, duplicate review, and explicit administrator approval dashboard before records enter your patient directory.`}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2">
              <div>
                <label className="block font-medium text-slate-700">
                  Destination Clinic Branch *
                </label>
                <select
                  value={targetBranchId}
                  onChange={(e) => setTargetBranchId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                      {b.locality ? ` (${b.locality})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Initiating Administrator Name
                </label>
                <input
                  type="text"
                  value={administratorName}
                  onChange={(e) => setAdministratorName(e.target.value)}
                  placeholder="Administrator name for audit log"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* 4 Equally Prominent Migration Option Cards */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Option A: Upload a Spreadsheet */}
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-700 text-white shrink-0">
                    <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-emerald-800">
                    Option A
                  </span>
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Upload a Spreadsheet
                  </h4>
                  <p className="mt-1 text-slate-600 leading-relaxed">
                    Upload Excel (<span className="font-mono">.xlsx</span>) or
                    CSV (<span className="font-mono">.csv</span>) patient lists.
                    Columns are automatically matched and you can manually adjust
                    any mapping before validation.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => triggerSpreadsheetPicker('xlsx', false)}
                  disabled={isParsing || isValidating}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Upload .xlsx</span>
                </button>
                <button
                  type="button"
                  onClick={() => triggerSpreadsheetPicker('csv', false)}
                  disabled={isParsing || isValidating}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Upload .csv</span>
                </button>
              </div>
            </div>

            {/* Option B: Upload Scans and Documents */}
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white shrink-0">
                    <ScanText className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-emerald-800">
                    Option B
                  </span>
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Upload Scans and Documents
                  </h4>
                  <p className="mt-1 text-slate-600 leading-relaxed">
                    Batch upload PDF documents, scanned registration forms, or
                    photographs of physical patient registers. Local OCR extracts
                    legible data and flags handwritten or uncertain entries for
                    manual verification without guessing missing fields.
                  </p>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={triggerDocumentBatchPicker}
                  disabled={isParsing || isValidating}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Select PDF / Scanned Images (Batch Upload)</span>
                </button>
              </div>
            </div>

            {/* Option C: Connect Existing Clinic Software */}
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 bg-slate-100 text-slate-800 shrink-0">
                    <Database className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-slate-700">
                    Option C
                  </span>
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Connect Existing Clinic Software
                  </h4>
                  <p className="mt-1 text-slate-600 leading-relaxed">
                    Tell us which clinic management software you use and pick an
                    authorised transition path: upload a structured software
                    export, inspect connector availability, or log an assisted
                    provider migration request.
                  </p>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage(null);
                    setSubStep('software_connect');
                  }}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-800 hover:bg-slate-50"
                >
                  <span>Choose Software & Connection Method</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Option D: Manual Patient Entry */}
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-teal-200 bg-teal-50 text-teal-800 shrink-0">
                    <UserPlus className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-emerald-800">
                    Option D
                  </span>
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Manual Patient Entry
                  </h4>
                  <p className="mt-1 text-slate-600 leading-relaxed">
                    Use a quick reception form to add one or multiple initial
                    patients cleanly, or proceed directly with zero historical
                    records if you are starting fresh.
                  </p>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage(null);
                    setSubStep('manual_entry');
                  }}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-teal-700 bg-teal-50/70 px-4 py-2 font-medium text-teal-900 hover:bg-teal-100/70"
                >
                  <span>Open Quick Reception Entry Form</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          {/* Clear Onboarding Skip Option */}
          {mode === 'onboarding' && (
            <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-slate-600">
                Prefer to onboard your clinic settings first? You can migrate
                spreadsheets, scans, or software exports anytime from{' '}
                <span className="font-medium text-slate-800">
                  Patients → Migrate Patient Data
                </span>{' '}
                or{' '}
                <span className="font-medium text-slate-800">
                  Clinic Settings
                </span>
                .
              </p>
              <button
                type="button"
                onClick={() => {
                  onStageOnboardingMigration?.(null);
                  onSkipOnboardingImport?.();
                }}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap self-start sm:self-auto"
              >
                Skip for now — I will import patient records later.
              </button>
            </div>
          )}
        </div>
      )}

      {/* OPTION C: CONNECT EXISTING CLINIC SOFTWARE */}
      {subStep === 'software_connect' && (
        <div className="space-y-5">
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-medium text-teal-700">
                Option C · Authorised Clinic Software Migration
              </p>
              <h3 className="mt-0.5 text-sm font-semibold text-slate-900">
                Connect or Export From Your Existing Clinic Management Software
              </h3>
              <p className="mt-1 text-slate-600 leading-relaxed">
                Identify your current system below. Only implemented browser
                connectors are shown as active—unimplemented API and SQL/backup
                bridges never claim a connection.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSubStep('choose_method')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-medium text-slate-700 hover:bg-slate-50 self-start sm:self-auto"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to Migration Options</span>
            </button>
          </div>

          {/* Current Software Name Input */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block font-medium text-slate-700">
                  Current Clinic Management Software *
                </label>
                <select
                  value={softwareName}
                  onChange={(e) => setSoftwareName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                >
                  {COMMON_CLINIC_SOFTWARE_SUGGESTIONS.map((sw) => (
                    <option key={sw} value={sw}>
                      {sw}
                    </option>
                  ))}
                </select>
              </div>

              {softwareName === 'Other Clinic Management Software' && (
                <div>
                  <label className="block font-medium text-slate-700">
                    Specify Software Name *
                  </label>
                  <input
                    type="text"
                    value={customSoftwareName}
                    onChange={(e) => setCustomSoftwareName(e.target.value)}
                    placeholder="Enter software or vendor name"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
              )}
            </div>
          </div>

          {/* 4 Authorised Connection Methods */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {SOFTWARE_CONNECTION_METHODS.map((method) => (
              <div
                key={method.id}
                className={`rounded-xl border p-5 space-y-3 ${
                  method.implementedInPrototype
                    ? 'border-slate-200 bg-white'
                    : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <h4 className="text-sm font-semibold text-slate-900">
                    {method.title}
                  </h4>
                  <span
                    className={`rounded px-2 py-0.5 font-mono whitespace-nowrap ${
                      method.implementedInPrototype
                        ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border border-slate-300 bg-white text-slate-600'
                    }`}
                  >
                    {method.availabilityLabel}
                  </span>
                </div>

                <p className="text-slate-600 leading-relaxed">
                  {method.description}
                </p>

                <p className="text-slate-500 border-t border-slate-100 pt-2">
                  {method.requirementNote}
                </p>

                {method.id === 'structured_data_export' && (
                  <div className="flex flex-wrap gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => triggerSpreadsheetPicker('xlsx', true)}
                      disabled={isParsing}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 font-medium text-white hover:bg-teal-800"
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        Upload {effectiveSoftwareName} Excel (.xlsx)
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerSpreadsheetPicker('csv', true)}
                      disabled={isParsing}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-medium text-slate-800 hover:bg-slate-50"
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Upload CSV (.csv)</span>
                    </button>
                  </div>
                )}

                {!method.implementedInPrototype && (
                  <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-500">
                    <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      Disabled in prototype — no backend connector provisioned for{' '}
                      {effectiveSoftwareName}.
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Assisted Migration Request Form */}
          <form
            onSubmit={handleSubmitAssistedMigration}
            className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
          >
            <div>
              <h4 className="text-sm font-semibold text-slate-900">
                Request Assisted Migration for {effectiveSoftwareName}
              </h4>
              <p className="mt-0.5 text-slate-600">
                If your existing software does not provide a self-service CSV/XLSX
                export, submit an authorised migration assistance request linked
                to {clinicName}.
              </p>
            </div>

            {(submittedRequest || (mode === 'onboarding' && stagedSoftwareRequest)) && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-900">
                <p className="font-semibold">
                  {mode === 'onboarding'
                    ? `Assisted migration request staged for "${stagedSoftwareRequest?.softwareName}"`
                    : `Assistance Request ${submittedRequest?.id} Recorded (${submittedRequest?.status})`}
                </p>
                <p className="mt-0.5">
                  {mode === 'onboarding'
                    ? 'This request will be saved in your clinic Migration Audit Trail as soon as workspace creation completes.'
                    : `Viewable anytime under Audit Trail & Requests for ${clinicName}.`}
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block font-medium text-slate-700">
                  Clinic Contact Email
                </label>
                <input
                  type="email"
                  value={assistanceEmail}
                  onChange={(e) => setAssistanceEmail(e.target.value)}
                  placeholder="desk@clinic.example"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700">
                  Clinic Contact Phone
                </label>
                <input
                  type="text"
                  value={assistancePhone}
                  onChange={(e) => setAssistancePhone(e.target.value)}
                  placeholder="+91 98000 00000"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700">
                  Approx. Patient Records
                </label>
                <input
                  type="number"
                  min={1}
                  value={estimatedPatients}
                  onChange={(e) => setEstimatedPatients(e.target.value)}
                  placeholder="e.g., 2500"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block font-medium text-slate-700">
                  Export Format / Coordinator Notes
                </label>
                <textarea
                  rows={2}
                  value={assistanceNotes}
                  onChange={(e) => setAssistanceNotes(e.target.value)}
                  placeholder="Describe available backups, modules (OPD, labs, prescriptions), or vendor contact constraints"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-800"
              >
                {mode === 'onboarding'
                  ? 'Stage Assisted Migration Request'
                  : 'Submit Assisted Migration Request'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* OPTION D: MANUAL PATIENT ENTRY */}
      {subStep === 'manual_entry' && (
        <ManualPatientBatchEntry
          mode={mode}
          clinicName={clinicName}
          branchName={selectedBranchName}
          initialEntries={manualQueue}
          onBack={() => setSubStep('choose_method')}
          onSubmitBatch={handleManualBatchSubmit}
          onContinueWithoutRecords={() => {
            onStageOnboardingMigration?.(null);
            onSkipOnboardingImport?.();
          }}
        />
      )}

      {/* STEP 2: COLUMN MAPPING (Spreadsheets & Software Exports) */}
      {subStep === 'mapping' && parsedFile && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Map Source Columns to Patient Fields
              </h3>
              <p className="mt-0.5 text-slate-500 font-mono tabular-nums">
                Source: {channelMeta?.sourceReference ?? parsedFile.fileName} ·{' '}
                {parsedFile.headers.length} columns · {parsedFile.totalRawRows}{' '}
                rows detected · Branch: {selectedBranchName}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {parsedFile.sheetNames.length > 1 && (
                <select
                  value={parsedFile.sheetName}
                  onChange={(e) => handleSheetChange(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-slate-800"
                >
                  {parsedFile.sheetNames.map((name) => (
                    <option key={name} value={name}>
                      Sheet: {name}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={handleResetSuggestions}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
              >
                Re-run Auto Suggestions
              </button>
            </div>
          </div>

          {/* Mandatory Mapping Indicator */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-2.5 ${
              hasMandatoryMappings
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                : 'border-amber-200 bg-amber-50/80 text-amber-900'
            }`}
          >
            <div className="flex flex-wrap items-center gap-4">
              <span className="font-semibold">
                Mandatory Fields:{' '}
                {mappingRecord.fullName ? 'Full Name ✓' : 'Full Name (unmapped)'}{' '}
                ·{' '}
                {mappingRecord.phone ? 'Phone Number ✓' : 'Phone Number (unmapped)'}
              </span>
              <span className="text-slate-600 tabular-nums">
                {mappedFieldsList.length} of {PATIENT_IMPORT_FIELDS.length}{' '}
                fields mapped
              </span>
            </div>
            <span className="text-slate-600">
              Suggested locally using column headers & cell patterns
            </span>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-5 py-3 font-medium">
                      Source Column Header
                    </th>
                    <th className="px-4 py-3 font-medium">
                      Sample Values from File
                    </th>
                    <th className="px-4 py-3 font-medium">
                      Suggestion Confidence
                    </th>
                    <th className="px-5 py-3 font-medium">
                      Mapped Internal Patient Field
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {suggestions.map((s) => (
                    <tr
                      key={s.sourceColumn}
                      className="hover:bg-slate-50/75 align-top"
                    >
                      <td className="px-5 py-3 font-mono font-medium text-slate-900 whitespace-nowrap">
                        {s.sourceColumn}
                      </td>
                      <td className="px-4 py-3 text-slate-600 max-w-xs">
                        {s.sampleValues.length > 0 ? (
                          <span className="line-clamp-2">
                            {s.sampleValues.join(' · ')}
                          </span>
                        ) : (
                          <span className="text-slate-400">
                            No sample values
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <p
                          className={`font-semibold ${
                            s.confidence === 'high'
                              ? 'text-emerald-700'
                              : s.confidence === 'medium'
                                ? 'text-teal-700'
                                : s.confidence === 'low'
                                  ? 'text-amber-700'
                                  : 'text-slate-400'
                          }`}
                        >
                          {s.confidence === 'high'
                            ? 'High match'
                            : s.confidence === 'medium'
                              ? 'Medium match'
                              : s.confidence === 'low'
                                ? 'Low match'
                                : 'Unmapped'}
                        </p>
                        <p className="mt-0.5 text-slate-500">{s.reason}</p>
                      </td>
                      <td className="px-5 py-3 min-w-[230px]">
                        <select
                          aria-label={`Map column ${s.sourceColumn}`}
                          value={s.targetField}
                          onChange={(e) =>
                            updateColumnMapping(
                              s.sourceColumn,
                              e.target.value as PatientImportField | ''
                            )
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-slate-900 focus:border-teal-700 focus:outline-none"
                        >
                          <option value="">Do not import (skip column)</option>
                          {PATIENT_IMPORT_FIELDS.map((field) => (
                            <option key={field.field} value={field.field}>
                              {field.label}
                              {field.required ? ' *' : ''}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() =>
                setSubStep(
                  channelMeta?.importMethod === 'software_connector'
                    ? 'software_connect'
                    : 'choose_method'
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Change Source</span>
            </button>

            <button
              type="button"
              disabled={!hasMandatoryMappings || isValidating}
              onClick={handleRunValidationPreview}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-5 py-2 font-medium text-white hover:bg-teal-800 disabled:opacity-40"
            >
              <span>Run Common Validation & Duplicate Review</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* COMMON REVIEW DASHBOARD (All 4 Methods) */}
      {subStep === 'preview' && (
        <div className="space-y-4">
          {docWarnings.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-amber-950 space-y-1">
              <p className="font-semibold">Document Batch Processing Notes</p>
              <ul className="list-disc pl-4 space-y-0.5 text-amber-900">
                {docWarnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* 6 Required Summary Counters */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              {
                label: 'Total Records Detected',
                value: summary.totalDetected,
                tone: 'text-slate-900',
              },
              {
                label: 'Valid Records',
                value: summary.validCount,
                tone: 'text-emerald-700',
              },
              {
                label: 'Possible Duplicates',
                value: summary.duplicateCount,
                tone: 'text-amber-800',
              },
              {
                label: 'Requiring Review',
                value: summary.needsReviewCount,
                tone: 'text-amber-700',
              },
              {
                label: 'Invalid or Incomplete',
                value: summary.invalidCount + summary.missingInfoCount,
                tone: 'text-red-700',
              },
              {
                label: 'Ready for Import',
                value: summary.readyForImportCount,
                tone: 'text-teal-700',
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-xl border border-slate-200 bg-white px-4 py-3"
              >
                <p className="text-slate-500">{stat.label}</p>
                <p
                  className={`mt-1 font-display text-xl font-semibold tabular-nums ${stat.tone}`}
                >
                  {stat.value}
                </p>
              </div>
            ))}
          </div>

          {/* Uncertain OCR / Review Flag Guidance */}
          {summary.needsReviewCount > 0 && (
            <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5 text-amber-950">
                <ScanText
                  className="h-4 w-4 shrink-0 mt-0.5 text-amber-700"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold">
                    {summary.needsReviewCount}{' '}
                    {summary.needsReviewCount === 1
                      ? 'record requires'
                      : 'records require'}{' '}
                    administrator inspection before import
                  </p>
                  <p className="mt-0.5 text-amber-900">
                    Handwriting, low OCR confidence, or field warnings cannot be
                    auto-imported. Click{' '}
                    <span className="font-semibold">Inspect / Correct</span> to
                    review source text, verify fields, and approve.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRowFilter('needs_review')}
                className="rounded-md border border-amber-300 bg-white px-3 py-1.5 font-medium text-amber-900 hover:bg-amber-100 whitespace-nowrap self-start sm:self-auto"
              >
                Filter Review Queue ({summary.needsReviewCount})
              </button>
            </div>
          )}

          {/* Duplicate Bulk Guidance */}
          {summary.duplicateCount > 0 && (
            <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5 text-amber-950">
                <AlertTriangle
                  className="h-4 w-4 shrink-0 mt-0.5 text-amber-700"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold">
                    {summary.duplicateCount} possible duplicate{' '}
                    {summary.duplicateCount === 1 ? 'record' : 'records'}{' '}
                    detected
                  </p>
                  <p className="mt-0.5 text-amber-900">
                    Uncertain matches default to{' '}
                    <span className="font-semibold">Skip</span> and are never
                    auto-merged or overwritten without explicit administrator
                    action.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleBulkDuplicateResolution('skip')}
                  className="rounded-md border border-amber-300 bg-white px-3 py-1.5 font-medium text-amber-900 hover:bg-amber-100"
                >
                  Skip All Duplicates
                </button>
                <button
                  type="button"
                  onClick={() => handleBulkDuplicateResolution('create_new')}
                  className="rounded-md border border-amber-300 bg-white px-3 py-1.5 font-medium text-amber-900 hover:bg-amber-100"
                >
                  Create All as Separate
                </button>
              </div>
            </div>
          )}

          {/* Filter & Search Toolbar */}
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-sm">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={rowSearch}
                onChange={(e) => setRowSearch(e.target.value)}
                placeholder="Search name, phone, MRN, diagnosis, or source file"
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-9 pr-3 text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'all', label: `All (${summary.totalDetected})` },
                  { id: 'valid', label: `Valid (${summary.validCount})` },
                  {
                    id: 'needs_review',
                    label: `Needs Review (${summary.needsReviewCount})`,
                  },
                  {
                    id: 'duplicate',
                    label: `Duplicates (${summary.duplicateCount})`,
                  },
                  {
                    id: 'missing_info',
                    label: `Missing (${summary.missingInfoCount})`,
                  },
                  { id: 'invalid', label: `Invalid (${summary.invalidCount})` },
                ] as Array<{ id: RowFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRowFilter(tab.id)}
                  className={`rounded-md px-2.5 py-1 font-medium tabular-nums ${
                    rowFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Row Preview Table */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-4 py-3 font-medium">Row</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Patient & MRN</th>
                    <th className="px-4 py-3 font-medium">
                      Phone & Demographics
                    </th>
                    <th className="px-4 py-3 font-medium">
                      Clinical / OCR Info
                    </th>
                    <th className="px-4 py-3 font-medium">
                      Validation & Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        No rows match the selected filter.
                      </td>
                    </tr>
                  ) : (
                    paginatedRows.map((row) => {
                      const resAction = resolutions[row.rowNumber] ?? 'skip';
                      const clinicalSnippets = [
                        row.normalized.existingDiagnoses
                          ? `Dx: ${row.normalized.existingDiagnoses}`
                          : null,
                        row.normalized.allergies
                          ? `Allergies: ${row.normalized.allergies}`
                          : null,
                        row.normalized.currentMedications
                          ? `Meds: ${row.normalized.currentMedications}`
                          : null,
                        row.normalized.medicalHistory
                          ? `History: ${row.normalized.medicalHistory}`
                          : null,
                      ].filter(Boolean);

                      return (
                        <tr
                          key={row.rowNumber}
                          className="hover:bg-slate-50/75 align-top"
                        >
                          <td className="px-4 py-3 font-mono tabular-nums text-slate-500">
                            #{row.rowNumber}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`font-semibold ${
                                row.status === 'valid'
                                  ? 'text-emerald-700'
                                  : row.status === 'needs_review'
                                    ? 'text-amber-700'
                                    : row.status === 'duplicate'
                                      ? 'text-amber-800'
                                      : row.status === 'missing_info'
                                        ? 'text-amber-900'
                                        : 'text-red-700'
                              }`}
                            >
                              {row.status === 'valid'
                                ? 'Valid'
                                : row.status === 'needs_review'
                                  ? 'Needs Review'
                                  : row.status === 'duplicate'
                                    ? 'Duplicate'
                                    : row.status === 'missing_info'
                                      ? 'Missing Info'
                                      : 'Invalid'}
                            </span>
                            {row.ocrMeta && (
                              <p className="mt-0.5 font-mono text-slate-500 tabular-nums">
                                OCR {row.ocrMeta.confidencePercent}% ·{' '}
                                {row.ocrMeta.verifiedByAdmin
                                  ? 'Verified'
                                  : 'Unverified'}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-900">
                              {row.normalized.fullName || (
                                <span className="text-red-600">
                                  Not identified
                                </span>
                              )}
                            </p>
                            {row.normalized.externalMrn && (
                              <p className="mt-0.5 font-mono text-slate-500">
                                MRN: {row.normalized.externalMrn}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-mono tabular-nums text-slate-800">
                              {row.normalized.phone || (
                                <span className="text-red-600 font-sans">
                                  Not identified
                                </span>
                              )}
                            </p>
                            <p className="mt-0.5 text-slate-500 tabular-nums">
                              {[
                                row.normalized.age !== undefined
                                  ? `${row.normalized.age} yrs`
                                  : null,
                                row.normalized.gender ?? null,
                                row.normalized.dateOfBirth
                                  ? `DOB ${row.normalized.dateOfBirth}`
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(' · ') || 'No age/DOB in source'}
                            </p>
                          </td>
                          <td className="px-4 py-3 max-w-xs text-slate-600">
                            {row.ocrMeta && (
                              <p className="mb-0.5 font-mono text-slate-500 truncate">
                                {row.ocrMeta.sourceFileName} (p.
                                {row.ocrMeta.pageOrImageIndex})
                              </p>
                            )}
                            {clinicalSnippets.length > 0 ? (
                              <div className="space-y-0.5">
                                {clinicalSnippets.map((snippet, idx) => (
                                  <p key={idx} className="truncate">
                                    {snippet}
                                  </p>
                                ))}
                              </div>
                            ) : (
                              <span className="text-slate-400">
                                Demographics only
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 min-w-[260px] space-y-2">
                            {row.issues.length > 0 && (
                              <ul className="space-y-0.5">
                                {row.issues.map((issue, idx) => (
                                  <li
                                    key={idx}
                                    className={
                                      issue.severity === 'error'
                                        ? 'text-red-700'
                                        : 'text-amber-700'
                                    }
                                  >
                                    • {issue.message}
                                  </li>
                                ))}
                              </ul>
                            )}

                            {row.status === 'duplicate' && row.duplicateMatch && (
                              <div className="space-y-1.5">
                                <p className="text-slate-700">
                                  Matches{' '}
                                  <span className="font-medium text-slate-900">
                                    {row.duplicateMatch.matchedAgainst ===
                                    'existing_clinic_patient'
                                      ? `${row.duplicateMatch.matchedPatientName} (${row.duplicateMatch.matchedPatientUhid})`
                                      : `Row #${row.duplicateMatch.matchedRowNumber} (${row.duplicateMatch.matchedPatientName})`}
                                  </span>{' '}
                                  by {row.duplicateMatch.matchedBy.join(' + ')}
                                </p>
                                {row.duplicateMatch.conflictingFields.length >
                                  0 && (
                                  <p className="text-red-700">
                                    Conflict:{' '}
                                    {row.duplicateMatch.conflictingFields.join(
                                      '; '
                                    )}
                                  </p>
                                )}
                                <select
                                  aria-label={`Duplicate resolution for row ${row.rowNumber}`}
                                  value={resAction}
                                  onChange={(e) =>
                                    handleResolutionChange(
                                      row.rowNumber,
                                      e.target
                                        .value as DuplicateResolutionAction
                                    )
                                  }
                                  className="w-full rounded-md border border-amber-300 bg-white px-2.5 py-1 text-slate-900 focus:border-teal-700 focus:outline-none"
                                >
                                  <option value="skip">
                                    Skip duplicate row
                                  </option>
                                  <option value="create_new">
                                    Create separate patient record
                                  </option>
                                  {row.duplicateMatch.matchedAgainst ===
                                    'existing_clinic_patient' && (
                                    <option value="overwrite_existing">
                                      Overwrite existing clinic record
                                    </option>
                                  )}
                                </select>
                              </div>
                            )}

                            {row.status === 'valid' &&
                              row.issues.length === 0 && (
                                <p className="text-emerald-700">
                                  Ready to import cleanly
                                </p>
                              )}

                            <div>
                              <button
                                type="button"
                                onClick={() => openInspectModal(row)}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-800 hover:bg-slate-50"
                              >
                                <Edit3
                                  className="h-3 w-3 text-teal-700"
                                  aria-hidden="true"
                                />
                                <span>
                                  {row.status === 'needs_review' ||
                                  row.status === 'missing_info' ||
                                  row.status === 'invalid'
                                    ? 'Inspect & Correct'
                                    : 'Inspect Row'}
                                </span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-slate-600">
                <span className="tabular-nums">
                  Page {page} of {totalPages} · Showing {paginatedRows.length}{' '}
                  of {filteredRows.length} rows
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded-md border border-slate-300 bg-white px-3 py-1 font-medium text-slate-700 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="rounded-md border border-slate-300 bg-white px-3 py-1 font-medium text-slate-700 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Explicit Administrator Review & Approval Box */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={approvedByAdmin}
                onChange={(e) => handleToggleApproval(e.target.checked)}
                disabled={Boolean(commitOutcome)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
              />
              <div>
                <p className="font-semibold text-slate-900">
                  Explicit Administrator Review & Approval ({administratorName})
                </p>
                <p className="mt-0.5 text-slate-600 leading-relaxed">
                  I confirm that I have reviewed the{' '}
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {summary.readyForImportCount}
                  </span>{' '}
                  records ready for import, inspected any duplicate matches or
                  uncertain OCR extractions, and authorise adding them strictly to{' '}
                  <span className="font-medium text-slate-900">
                    {clinicName} ({selectedBranchName})
                  </span>
                  . Unverified, missing-info, or invalid rows ({summary.needsReviewCount + summary.missingInfoCount + summary.invalidCount}) will not be imported.
                </p>
              </div>
            </label>
          </div>

          {/* Preview Footer Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {parsedFile ? (
              <button
                type="button"
                onClick={() => setSubStep('mapping')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Adjust Column Mapping</span>
              </button>
            ) : channelMeta?.importMethod === 'manual_batch' ? (
              <button
                type="button"
                onClick={() => setSubStep('manual_entry')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Edit Manual Queue</span>
              </button>
            ) : (
              <div />
            )}

            {mode === 'standalone' ? (
              <button
                type="button"
                disabled={
                  !approvedByAdmin ||
                  summary.readyForImportCount === 0 ||
                  Boolean(commitOutcome)
                }
                onClick={handleCommitStandaloneImport}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-5 py-2 font-medium text-white hover:bg-teal-800 disabled:opacity-40"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  Approve & Import {summary.readyForImportCount} Patient{' '}
                  {summary.readyForImportCount === 1 ? 'Record' : 'Records'}
                </span>
              </button>
            ) : (
              <div
                className={`rounded-lg border px-4 py-2 font-medium ${
                  approvedByAdmin && summary.readyForImportCount > 0
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                {approvedByAdmin && summary.readyForImportCount > 0
                  ? `Approved & staged: ${summary.readyForImportCount} patient records will be imported into ${clinicName || 'this clinic'} (${selectedBranchName}) on workspace creation.`
                  : summary.readyForImportCount === 0
                    ? 'No importable rows yet — inspect flagged rows or adjust duplicate resolutions.'
                    : 'Tick the Administrator Review & Approval box above to stage these records for workspace creation.'}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Row Inspection & Correction Modal */}
      <Modal
        isOpen={Boolean(inspectingRow)}
        onClose={() => setInspectingRow(null)}
        title={
          inspectingRow
            ? `Inspect & Correct Row #${inspectingRow.rowNumber}`
            : 'Inspect Record'
        }
        subtitle={
          inspectingRow?.ocrMeta
            ? `${inspectingRow.ocrMeta.sourceFileName} (Page/Image #${inspectingRow.ocrMeta.pageOrImageIndex}) · Local OCR Confidence ${inspectingRow.ocrMeta.confidencePercent}%`
            : 'Edit patient record fields and re-run validation & duplicate detection.'
        }
      >
        {inspectingRow && (
          <form onSubmit={handleSaveInspectedRow} className="space-y-4 text-xs">
            {inspectingRow.ocrMeta && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    Document Extraction Evidence
                  </span>
                  <span className="font-mono text-slate-600 tabular-nums">
                    OCR Confidence: {inspectingRow.ocrMeta.confidencePercent}%
                  </span>
                </div>

                {inspectingRow.ocrMeta.handwritingOrLowConfidenceWarning && (
                  <p className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                    {inspectingRow.ocrMeta.handwritingOrLowConfidenceWarning}
                  </p>
                )}

                {inspectingRow.ocrMeta.previewDataUrl && (
                  <div className="overflow-hidden rounded border border-slate-200 bg-white p-2">
                    <img
                      src={inspectingRow.ocrMeta.previewDataUrl}
                      alt={`Source preview for ${inspectingRow.ocrMeta.sourceFileName}`}
                      className="max-h-48 w-full object-contain"
                    />
                  </div>
                )}

                <div>
                  <p className="font-medium text-slate-700 mb-1">
                    Raw Extracted Text (Read-Only)
                  </p>
                  <pre className="max-h-28 overflow-auto whitespace-pre-wrap rounded border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-700">
                    {inspectingRow.ocrMeta.rawExtractedText ||
                      '(No legible machine text extracted — complete legible fields manually below)'}
                  </pre>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block font-medium text-slate-700">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={inspectDraft.fullName}
                  onChange={(e) =>
                    setInspectDraft({
                      ...inspectDraft,
                      fullName: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Phone Number *
                </label>
                <input
                  type="text"
                  required
                  value={inspectDraft.phone}
                  onChange={(e) =>
                    setInspectDraft({ ...inspectDraft, phone: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  External Patient ID / MRN
                </label>
                <input
                  type="text"
                  value={inspectDraft.externalMrn}
                  onChange={(e) =>
                    setInspectDraft({
                      ...inspectDraft,
                      externalMrn: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Date of Birth
                </label>
                <input
                  type="text"
                  value={inspectDraft.dateOfBirth}
                  onChange={(e) =>
                    setInspectDraft({
                      ...inspectDraft,
                      dateOfBirth: e.target.value,
                    })
                  }
                  placeholder="YYYY-MM-DD or DD/MM/YYYY"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">Age</label>
                <input
                  type="text"
                  value={inspectDraft.age}
                  onChange={(e) =>
                    setInspectDraft({ ...inspectDraft, age: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Gender
                </label>
                <select
                  value={inspectDraft.gender}
                  onChange={(e) =>
                    setInspectDraft({
                      ...inspectDraft,
                      gender: e.target.value as Gender | '',
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                >
                  <option value="">Unspecified</option>
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700">
                  Address / Locality
                </label>
                <input
                  type="text"
                  value={inspectDraft.address}
                  onChange={(e) =>
                    setInspectDraft({
                      ...inspectDraft,
                      address: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Existing Diagnoses
                </label>
                <input
                  type="text"
                  value={inspectDraft.existingDiagnoses}
                  onChange={(e) =>
                    setInspectDraft({
                      ...inspectDraft,
                      existingDiagnoses: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Allergies
                </label>
                <input
                  type="text"
                  value={inspectDraft.allergies}
                  onChange={(e) =>
                    setInspectDraft({
                      ...inspectDraft,
                      allergies: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Current Medications
                </label>
                <input
                  type="text"
                  value={inspectDraft.currentMedications}
                  onChange={(e) =>
                    setInspectDraft({
                      ...inspectDraft,
                      currentMedications: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Medical History
                </label>
                <input
                  type="text"
                  value={inspectDraft.medicalHistory}
                  onChange={(e) =>
                    setInspectDraft({
                      ...inspectDraft,
                      medicalHistory: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700">
                  Historical Notes
                </label>
                <textarea
                  rows={2}
                  value={inspectDraft.notes}
                  onChange={(e) =>
                    setInspectDraft({ ...inspectDraft, notes: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setInspectingRow(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800"
              >
                Save Corrections & Mark Verified
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

function mappedFieldsFromSuggestions(
  suggestions: ColumnMappingSuggestion[]
): PatientImportField[] {
  return suggestions
    .filter((s) => Boolean(s.targetField))
    .map((s) => s.targetField as PatientImportField);
}
