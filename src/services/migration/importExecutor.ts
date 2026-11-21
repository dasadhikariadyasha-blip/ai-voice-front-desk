import {
  DuplicateResolutionAction,
  ImportMethod,
  MigrationSourceType,
  OverwrittenPatientSnapshot,
  ParsedMigrationRow,
  Patient,
  PatientImportBatch,
  PatientImportField,
  PlatformState,
} from '../../types/clinic';

export interface CommitPatientImportInput {
  clinicId: string;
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
}

export interface CommitPatientImportOutcome {
  nextPlatform: PlatformState;
  batch: PatientImportBatch;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  wasIdempotentReplay: boolean;
}

export interface RollbackBatchOutcome {
  nextPlatform: PlatformState;
  batch: PatientImportBatch | null;
  removedPatientsCount: number;
  restoredPatientsCount: number;
}

function extractLocalityAndCity(
  address: string | undefined,
  fallbackLocality: string,
  fallbackCity: string
): { locality: string; city: string } {
  if (!address) {
    return { locality: fallbackLocality, city: fallbackCity };
  }
  const parts = address
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    return {
      locality: parts[parts.length - 2] || fallbackLocality,
      city: parts[parts.length - 1] || fallbackCity,
    };
  }
  return {
    locality: parts[0] || fallbackLocality,
    city: fallbackCity,
  };
}

/**
 * Pure, tenant-isolated, idempotent patient import executor.
 * Used identically by ClinicContext and automated verification tests.
 */
export function executePatientImportBatch(
  platform: PlatformState,
  input: CommitPatientImportInput
): CommitPatientImportOutcome {
  if (!input.approvedByAdmin) {
    throw new Error(
      'Explicit administrator review and approval is required before committing patient records.'
    );
  }

  const clinic = platform.clinics.find((c) => c.id === input.clinicId);
  if (!clinic) {
    throw new Error(`Target clinic "${input.clinicId}" was not found.`);
  }

  const branch =
    platform.branches.find(
      (b) => b.id === input.branchId && b.clinicId === input.clinicId
    ) ??
    platform.branches.find((b) => b.clinicId === input.clinicId && b.isPrimary) ??
    platform.branches.find((b) => b.clinicId === input.clinicId);

  const resolvedBranchId = branch?.id ?? input.branchId;
  const fallbackCity = branch?.city || clinic.city || '';
  const fallbackLocality = branch?.locality || fallbackCity || '';

  // Idempotency guard: if an active (non-rolled-back) batch with the same clinic, branch, and idempotencyKey exists, do not re-create patients.
  const existingCompletedBatch = (platform.importBatches ?? []).find(
    (b) =>
      b.clinicId === input.clinicId &&
      b.branchId === resolvedBranchId &&
      b.idempotencyKey === input.idempotencyKey &&
      b.status === 'Completed'
  );

  if (existingCompletedBatch) {
    return {
      nextPlatform: platform,
      batch: existingCompletedBatch,
      createdCount: 0,
      updatedCount: 0,
      skippedCount: existingCompletedBatch.totalDetected,
      wasIdempotentReplay: true,
    };
  }

  const nowTs = Date.now();
  const batchId = `imp-${nowTs}-${Math.random().toString(36).slice(2, 6)}`;
  const todayIso = new Date().toISOString().slice(0, 10);
  const clinicPrefix = (clinic.code || 'CL').slice(-2).toUpperCase();

  const existingClinicPatients = platform.patients.filter(
    (p) => p.clinicId === input.clinicId
  );
  const existingUhids = new Set(existingClinicPatients.map((p) => p.uhid));

  // Track active imported fingerprints from non-rolled-back batches to protect against accidental duplicate replays
  const activeImportedBatchIds = new Set(
    (platform.importBatches ?? [])
      .filter((b) => b.clinicId === input.clinicId && b.status === 'Completed')
      .map((b) => b.id)
  );
  const activeFingerprints = new Set(
    existingClinicPatients
      .filter(
        (p) =>
          p.importRecordFingerprint &&
          (!p.importBatchId || activeImportedBatchIds.has(p.importBatchId))
      )
      .map((p) => p.importRecordFingerprint as string)
  );

  let nextUhidNum = 401 + existingClinicPatients.length + 1;
  const allocateUhid = (): string => {
    let candidate = `${clinicPrefix}-2026-0${nextUhidNum}`;
    while (existingUhids.has(candidate)) {
      nextUhidNum++;
      candidate = `${clinicPrefix}-2026-0${nextUhidNum}`;
    }
    existingUhids.add(candidate);
    nextUhidNum++;
    return candidate;
  };

  const createdPatients: Patient[] = [];
  const createdPatientIds: string[] = [];
  const overwrittenSnapshots: OverwrittenPatientSnapshot[] = [];
  const updatedPatientMap = new Map<string, Patient>();

  let skippedCount = 0;
  let invalidOrMissingSkippedCount = 0;

  for (const row of input.evaluatedRows) {
    if (
      row.status === 'invalid' ||
      row.status === 'missing_info' ||
      row.status === 'needs_review'
    ) {
      invalidOrMissingSkippedCount++;
      skippedCount++;
      continue;
    }

    if (row.status === 'duplicate') {
      const action = input.resolutions[row.rowNumber] ?? 'skip';
      if (action === 'skip') {
        skippedCount++;
        continue;
      }

      if (
        action === 'overwrite_existing' &&
        row.duplicateMatch?.matchedAgainst === 'existing_clinic_patient' &&
        row.duplicateMatch.matchedPatientId
      ) {
        const targetId = row.duplicateMatch.matchedPatientId;
        const currentExisting =
          updatedPatientMap.get(targetId) ??
          existingClinicPatients.find(
            (p) => p.id === targetId && p.clinicId === input.clinicId
          );

        if (!currentExisting) {
          skippedCount++;
          continue;
        }

        if (!overwrittenSnapshots.some((s) => s.patientId === targetId)) {
          overwrittenSnapshots.push({
            patientId: targetId,
            previousPatient: { ...currentExisting },
          });
        }

        const { locality, city } = extractLocalityAndCity(
          row.normalized.address,
          currentExisting.locality || fallbackLocality,
          currentExisting.city || fallbackCity
        );

        const merged: Patient = {
          ...currentExisting,
          fullName: row.normalized.fullName || currentExisting.fullName,
          phone: row.normalized.phone || currentExisting.phone,
          externalMrn: row.normalized.externalMrn ?? currentExisting.externalMrn,
          dateOfBirth: row.normalized.dateOfBirth ?? currentExisting.dateOfBirth,
          age: row.normalized.age ?? currentExisting.age,
          gender: row.normalized.gender ?? currentExisting.gender,
          address: row.normalized.address ?? currentExisting.address,
          locality,
          city,
          medicalHistory:
            row.normalized.medicalHistory ?? currentExisting.medicalHistory,
          existingDiagnoses:
            row.normalized.existingDiagnoses ??
            currentExisting.existingDiagnoses,
          currentMedications:
            row.normalized.currentMedications ??
            currentExisting.currentMedications,
          allergies: row.normalized.allergies ?? currentExisting.allergies,
          previousAppointmentsSummary:
            row.normalized.previousAppointmentsSummary ??
            currentExisting.previousAppointmentsSummary,
          notes: row.normalized.notes ?? currentExisting.notes,
          registeredAt:
            row.normalized.registeredAt ?? currentExisting.registeredAt,
          importBatchId: batchId,
          importSourceMethod: input.importMethod,
          importSourceReference: input.sourceReference,
          ...(row.ocrMeta
            ? { ocrConfidencePercent: row.ocrMeta.confidencePercent }
            : {}),
          importRecordFingerprint: row.recordFingerprint,
        };

        updatedPatientMap.set(targetId, merged);
        continue;
      }
      // action === 'create_new' falls through to creation below
    } else if (activeFingerprints.has(row.recordFingerprint)) {
      // Idempotent duplicate protection for identical valid rows re-submitted
      skippedCount++;
      continue;
    }

    const { locality, city } = extractLocalityAndCity(
      row.normalized.address,
      fallbackLocality,
      fallbackCity
    );

    const newPatientId = `pat-${nowTs}-${createdPatients.length + 1}-${row.rowNumber}`;
    const created: Patient = {
      id: newPatientId,
      clinicId: input.clinicId,
      primaryBranchId: resolvedBranchId,
      uhid: allocateUhid(),
      ...(row.normalized.externalMrn
        ? { externalMrn: row.normalized.externalMrn }
        : {}),
      fullName: row.normalized.fullName,
      age: row.normalized.age ?? 0,
      ...(row.normalized.dateOfBirth
        ? { dateOfBirth: row.normalized.dateOfBirth }
        : {}),
      gender: row.normalized.gender ?? 'Other',
      phone: row.normalized.phone,
      ...(row.normalized.address ? { address: row.normalized.address } : {}),
      locality,
      city,
      // Strict fidelity: never fabricate missing blood group or emergency contacts
      bloodGroup: '',
      preferredLanguage: 'English',
      emergencyContactName: '',
      emergencyContactPhone: '',
      ...(row.normalized.medicalHistory
        ? { medicalHistory: row.normalized.medicalHistory }
        : {}),
      ...(row.normalized.existingDiagnoses
        ? { existingDiagnoses: row.normalized.existingDiagnoses }
        : {}),
      ...(row.normalized.currentMedications
        ? { currentMedications: row.normalized.currentMedications }
        : {}),
      ...(row.normalized.allergies
        ? { allergies: row.normalized.allergies }
        : {}),
      ...(row.normalized.previousAppointmentsSummary
        ? {
            previousAppointmentsSummary:
              row.normalized.previousAppointmentsSummary,
          }
        : {}),
      importBatchId: batchId,
      importSourceMethod: input.importMethod,
      importSourceReference: input.sourceReference,
      ...(row.ocrMeta
        ? { ocrConfidencePercent: row.ocrMeta.confidencePercent }
        : {}),
      importRecordFingerprint: row.recordFingerprint,
      registeredAt: row.normalized.registeredAt || todayIso,
      notes: row.normalized.notes ?? '',
    };

    activeFingerprints.add(row.recordFingerprint);
    createdPatients.push(created);
    createdPatientIds.push(newPatientId);
  }

  const acceptedCount = createdPatients.length + updatedPatientMap.size;
  const rejectedCount = skippedCount;

  const batch: PatientImportBatch = {
    id: batchId,
    clinicId: input.clinicId,
    branchId: resolvedBranchId,
    importMethod: input.importMethod,
    sourceReference: input.sourceReference || input.fileName,
    fileName: input.fileName,
    fileFormat: input.fileFormat,
    sourceType: input.sourceType,
    idempotencyKey: input.idempotencyKey,
    importedAt: new Date().toISOString(),
    importedBy: input.administratorName.trim() || 'Clinic Administrator',
    approvedByAdmin: input.approvedByAdmin,
    status: 'Completed',
    totalDetected: input.evaluatedRows.length,
    acceptedCount,
    rejectedCount,
    createdCount: createdPatients.length,
    updatedCount: updatedPatientMap.size,
    skippedCount,
    invalidOrMissingSkippedCount,
    mappedFields: input.mappedFields,
    createdPatientIds,
    overwrittenSnapshots,
  };

  const nextPatients = [
    ...createdPatients,
    ...platform.patients.map((p) =>
      p.clinicId === input.clinicId && updatedPatientMap.has(p.id)
        ? (updatedPatientMap.get(p.id) as Patient)
        : p
    ),
  ];

  return {
    nextPlatform: {
      ...platform,
      patients: nextPatients,
      importBatches: [batch, ...(platform.importBatches ?? [])],
    },
    batch,
    createdCount: createdPatients.length,
    updatedCount: updatedPatientMap.size,
    skippedCount,
    wasIdempotentReplay: false,
  };
}

/**
 * Safely rolls back an import batch strictly within clinicId boundaries.
 * Deletes ONLY patients created by that batch and restores any explicitly overwritten snapshots.
 * Never removes manually added patients or patients from any other import batch or clinic.
 */
export function executeBatchRollback(
  platform: PlatformState,
  clinicId: string,
  batchId: string,
  administratorName = 'Clinic Administrator'
): RollbackBatchOutcome {
  const targetBatch = (platform.importBatches ?? []).find(
    (b) => b.id === batchId && b.clinicId === clinicId
  );
  if (!targetBatch || targetBatch.status === 'Rolled Back') {
    return {
      nextPlatform: platform,
      batch: targetBatch ?? null,
      removedPatientsCount: 0,
      restoredPatientsCount: 0,
    };
  }

  const createdSet = new Set(targetBatch.createdPatientIds);
  const snapshotMap = new Map(
    targetBatch.overwrittenSnapshots.map((s) => [s.patientId, s.previousPatient])
  );

  let removedPatientsCount = 0;
  let restoredPatientsCount = 0;

  const nextPatients: Patient[] = [];
  for (const p of platform.patients) {
    if (p.clinicId === clinicId && createdSet.has(p.id)) {
      removedPatientsCount++;
      continue;
    }
    if (p.clinicId === clinicId && snapshotMap.has(p.id)) {
      restoredPatientsCount++;
      nextPatients.push(snapshotMap.get(p.id) as Patient);
      continue;
    }
    nextPatients.push(p);
  }

  const updatedBatch: PatientImportBatch = {
    ...targetBatch,
    status: 'Rolled Back',
    rolledBackAt: new Date().toISOString(),
    rolledBackBy: administratorName,
  };

  return {
    nextPlatform: {
      ...platform,
      patients: nextPatients,
      importBatches: (platform.importBatches ?? []).map((b) =>
        b.id === batchId && b.clinicId === clinicId ? updatedBatch : b
      ),
    },
    batch: updatedBatch,
    removedPatientsCount,
    restoredPatientsCount,
  };
}
