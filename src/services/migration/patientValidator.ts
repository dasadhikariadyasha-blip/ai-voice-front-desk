import {
  ColumnMappingSuggestion,
  DuplicateMatch,
  DuplicateResolutionAction,
  Gender,
  MigrationPreviewSummary,
  NormalizedPatientDraft,
  OcrExtractionMeta,
  ParsedMigrationRow,
  Patient,
  PatientImportField,
  ValidationIssue,
} from '../../types/clinic';
import { computeContentSignature } from './spreadsheetParser';

const CHUNK_SIZE = 200;

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function normalizeName(val: string): string {
  return val
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeMrn(val?: string): string {
  if (!val) return '';
  return val.trim().toUpperCase().replace(/\s+/g, '');
}

export function extractPhoneComparisonKey(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return digits;
}

export function normalizeAndValidatePhone(rawPhone: string): {
  valid: boolean;
  formatted: string;
  comparisonKey: string;
  error?: string;
} {
  const trimmed = rawPhone.trim();
  if (!trimmed) {
    return {
      valid: false,
      formatted: '',
      comparisonKey: '',
      error: 'Phone number is missing.',
    };
  }

  // Reject values containing letters (other than optional ext/ph markers? No, phone numbers shouldn't have words)
  if (/[a-z]{2,}/i.test(trimmed)) {
    return {
      valid: false,
      formatted: trimmed,
      comparisonKey: '',
      error: `Invalid phone number "${trimmed}" (contains unexpected text).`,
    };
  }

  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 13) {
    return {
      valid: false,
      formatted: trimmed,
      comparisonKey: '',
      error: `Phone number "${trimmed}" must have 10–13 digits.`,
    };
  }

  // Standard 10-digit Indian mobile
  if (digits.length === 10) {
    if (/^[6-9]\d{9}$/.test(digits)) {
      return {
        valid: true,
        formatted: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`,
        comparisonKey: digits,
      };
    }
    // 10-digit STD/landline
    return {
      valid: true,
      formatted: digits,
      comparisonKey: digits,
    };
  }

  // 0 + 10-digit Indian mobile/landline
  if (digits.length === 11 && digits.startsWith('0')) {
    const local10 = digits.slice(1);
    if (/^[6-9]\d{9}$/.test(local10)) {
      return {
        valid: true,
        formatted: `+91 ${local10.slice(0, 5)} ${local10.slice(5)}`,
        comparisonKey: local10,
      };
    }
    return {
      valid: true,
      formatted: digits,
      comparisonKey: local10,
    };
  }

  // 91 + 10-digit Indian mobile
  if (digits.length === 12 && digits.startsWith('91')) {
    const local10 = digits.slice(2);
    return {
      valid: true,
      formatted: `+91 ${local10.slice(0, 5)} ${local10.slice(5)}`,
      comparisonKey: local10,
    };
  }

  const last10 = digits.slice(-10);
  return {
    valid: true,
    formatted: `+${digits}`,
    comparisonKey: last10,
  };
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

export function parseAndValidateDate(
  rawDate: string,
  options?: { allowFuture?: boolean; minYear?: number; label?: string }
): { valid: boolean; isoDate?: string; error?: string } {
  const trimmed = rawDate.trim();
  if (!trimmed) return { valid: true };

  let year: number | null = null;
  let month: number | null = null;
  let day: number | null = null;

  // 1. YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY (Indian convention first)
  if (year === null) {
    const dmyMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (dmyMatch) {
      const first = Number(dmyMatch[1]);
      const second = Number(dmyMatch[2]);
      const y = Number(dmyMatch[3]);
      if (second > 12 && first <= 12) {
        // Unambiguous MM/DD/YYYY
        month = first;
        day = second;
      } else {
        day = first;
        month = second;
      }
      year = y;
    }
  }

  // 3. DD MMM YYYY (e.g. 14 Mar 1986)
  if (year === null) {
    const textMatch = trimmed.match(/^(\d{1,2})[\s-]+([a-zA-Z]{3,9})[\s,-]+(\d{4})$/);
    if (textMatch) {
      day = Number(textMatch[1]);
      month = MONTH_MAP[textMatch[2].toLowerCase()] ?? null;
      year = Number(textMatch[3]);
    }
  }

  if (
    year === null ||
    month === null ||
    day === null ||
    !isValidCalendarDate(year, month, day)
  ) {
    return {
      valid: false,
      error: `${options?.label ?? 'Date'} "${trimmed}" is not a valid calendar date.`,
    };
  }

  const minYear = options?.minYear ?? 1900;
  if (year < minYear) {
    return {
      valid: false,
      error: `${options?.label ?? 'Date'} "${trimmed}" has an unrealistic year.`,
    };
  }

  const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(
    day
  ).padStart(2, '0')}`;

  if (!options?.allowFuture) {
    const todayIso = new Date().toISOString().slice(0, 10);
    if (isoDate > todayIso) {
      return {
        valid: false,
        error: `${options?.label ?? 'Date'} "${isoDate}" cannot be in the future.`,
      };
    }
  }

  return { valid: true, isoDate };
}

export function computeAgeFromDob(dobIso: string): number {
  const [y, m, d] = dobIso.split('-').map(Number);
  const today = new Date();
  let age = today.getFullYear() - y;
  const monthDiff = today.getMonth() + 1 - m;
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < d)) {
    age--;
  }
  return Math.max(0, age);
}

export function normalizeGender(rawGender: string): {
  gender?: Gender;
  warning?: string;
} {
  const clean = rawGender.trim().toLowerCase();
  if (!clean) return {};
  if (['f', 'female', 'woman', 'girl', 'fem'].includes(clean)) {
    return { gender: 'Female' };
  }
  if (['m', 'male', 'man', 'boy'].includes(clean)) {
    return { gender: 'Male' };
  }
  if (['o', 'other', 'transgender', 'non-binary', 'nb'].includes(clean)) {
    return { gender: 'Other' };
  }
  return {
    gender: 'Other',
    warning: `Unrecognised gender "${rawGender.trim()}" mapped to Other.`,
  };
}

export function buildMappingRecord(
  suggestions: ColumnMappingSuggestion[]
): Partial<Record<PatientImportField, string>> {
  const record: Partial<Record<PatientImportField, string>> = {};
  for (const s of suggestions) {
    if (s.targetField && !record[s.targetField]) {
      record[s.targetField] = s.sourceColumn;
    }
  }
  return record;
}

export function buildMigrationIdempotencyKey(params: {
  clinicId: string;
  branchId: string;
  fileSignature: string;
  mapping: Partial<Record<PatientImportField, string>>;
}): string {
  const mappingPart = Object.entries(params.mapping)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([field, col]) => `${field}=${col}`)
    .join('|');
  const seed = `${params.clinicId}::${params.branchId}::${params.fileSignature}::${mappingPart}`;
  return `mig_${computeContentSignature(seed)}`;
}

export async function validateAndAnalyzeMigrationRows(params: {
  clinicId: string;
  rows: Record<string, string>[];
  mapping: Partial<Record<PatientImportField, string>>;
  existingPatients: Patient[];
  ocrMetaByRowNumber?: Record<number, OcrExtractionMeta>;
  onProgress?: (processed: number, total: number) => void;
}): Promise<ParsedMigrationRow[]> {
  // Defense-in-depth tenant isolation: duplicate detection only inspects active clinic records
  const clinicPatients = params.existingPatients.filter(
    (p) => p.clinicId === params.clinicId
  );

  // Build fast lookup indexes for existing clinic patients
  const existingByMrn = new Map<string, Patient>();
  const existingByPhone = new Map<string, Patient[]>();
  const existingByName = new Map<string, Patient[]>();

  for (const p of clinicPatients) {
    const mrnKey = normalizeMrn(p.externalMrn);
    if (mrnKey && !existingByMrn.has(mrnKey)) existingByMrn.set(mrnKey, p);
    const uhidKey = normalizeMrn(p.uhid);
    if (uhidKey && !existingByMrn.has(uhidKey)) existingByMrn.set(uhidKey, p);

    const phoneKey = extractPhoneComparisonKey(p.phone);
    if (phoneKey) {
      const list = existingByPhone.get(phoneKey) ?? [];
      list.push(p);
      existingByPhone.set(phoneKey, list);
    }

    const nameKey = normalizeName(p.fullName);
    if (nameKey) {
      const list = existingByName.get(nameKey) ?? [];
      list.push(p);
      existingByName.set(nameKey, list);
    }
  }

  // Track in-file records to detect duplicates within the same batch
  const seenFileByMrn = new Map<string, ParsedMigrationRow>();
  const seenFileByPhone = new Map<string, ParsedMigrationRow>();
  const seenFileByNameDob = new Map<string, ParsedMigrationRow>();

  const evaluated: ParsedMigrationRow[] = [];
  const total = params.rows.length;

  const getCell = (row: Record<string, string>, field: PatientImportField): string => {
    const col = params.mapping[field];
    if (!col) return '';
    return (row[col] ?? '').trim();
  };

  for (let start = 0; start < total; start += CHUNK_SIZE) {
    const end = Math.min(start + CHUNK_SIZE, total);

    for (let i = start; i < end; i++) {
      const rawRow = params.rows[i];
      const rowNumber = i + 1;
      const ocrMeta = params.ocrMetaByRowNumber?.[rowNumber];

      const parsedRow = evaluateSingleRow({
        rowNumber,
        rawRow,
        values: {
          externalMrn: getCell(rawRow, 'externalMrn'),
          fullName: getCell(rawRow, 'fullName'),
          phone: getCell(rawRow, 'phone'),
          dateOfBirth: getCell(rawRow, 'dateOfBirth'),
          age: getCell(rawRow, 'age'),
          gender: getCell(rawRow, 'gender'),
          address: getCell(rawRow, 'address'),
          medicalHistory: getCell(rawRow, 'medicalHistory'),
          existingDiagnoses: getCell(rawRow, 'existingDiagnoses'),
          currentMedications: getCell(rawRow, 'currentMedications'),
          allergies: getCell(rawRow, 'allergies'),
          previousAppointmentsSummary: getCell(
            rawRow,
            'previousAppointmentsSummary'
          ),
          notes: getCell(rawRow, 'notes'),
          registeredAt: getCell(rawRow, 'registeredAt'),
        },
        ocrMeta,
        existingByMrn,
        existingByPhone,
        existingByName,
        seenFileByMrn,
        seenFileByPhone,
        seenFileByNameDob,
      });

      const mrnKey = normalizeMrn(parsedRow.normalized.externalMrn);
      const phoneKey = extractPhoneComparisonKey(parsedRow.normalized.phone);
      const nameKey = normalizeName(parsedRow.normalized.fullName);

      if (mrnKey && !seenFileByMrn.has(mrnKey)) {
        seenFileByMrn.set(mrnKey, parsedRow);
      }
      if (phoneKey && !seenFileByPhone.has(phoneKey)) {
        seenFileByPhone.set(phoneKey, parsedRow);
      }
      if (
        nameKey &&
        parsedRow.normalized.dateOfBirth &&
        !seenFileByNameDob.has(`${nameKey}|${parsedRow.normalized.dateOfBirth}`)
      ) {
        seenFileByNameDob.set(
          `${nameKey}|${parsedRow.normalized.dateOfBirth}`,
          parsedRow
        );
      }

      evaluated.push(parsedRow);
    }

    optionsOnProgress(params.onProgress, end, total);
    if (end < total) {
      await yieldToMainThread();
    }
  }

  return evaluated;
}

interface RawStringValues {
  externalMrn: string;
  fullName: string;
  phone: string;
  dateOfBirth: string;
  age: string;
  gender: string;
  address: string;
  medicalHistory: string;
  existingDiagnoses: string;
  currentMedications: string;
  allergies: string;
  previousAppointmentsSummary: string;
  notes: string;
  registeredAt: string;
}

function evaluateSingleRow(params: {
  rowNumber: number;
  rawRow: Record<string, string>;
  values: RawStringValues;
  ocrMeta?: OcrExtractionMeta;
  existingByMrn: Map<string, Patient>;
  existingByPhone: Map<string, Patient[]>;
  existingByName: Map<string, Patient[]>;
  seenFileByMrn: Map<string, ParsedMigrationRow>;
  seenFileByPhone: Map<string, ParsedMigrationRow>;
  seenFileByNameDob: Map<string, ParsedMigrationRow>;
}): ParsedMigrationRow {
  const { rowNumber, rawRow, values, ocrMeta } = params;
  const issues: ValidationIssue[] = [];

  const rawMrn = values.externalMrn.trim();
  const rawName = values.fullName.trim();
  const rawPhone = values.phone.trim();
  const rawDob = values.dateOfBirth.trim();
  const rawAge = values.age.trim();
  const rawGender = values.gender.trim();
  const rawAddress = values.address.trim();
  const rawHistory = values.medicalHistory.trim();
  const rawDiagnoses = values.existingDiagnoses.trim();
  const rawMedications = values.currentMedications.trim();
  const rawAllergies = values.allergies.trim();
  const rawPrevAppts = values.previousAppointmentsSummary.trim();
  const rawNotes = values.notes.trim();
  const rawRegDate = values.registeredAt.trim();

  let hasMissingMandatory = false;
  let hasInvalidField = false;

  if (!rawName) {
    hasMissingMandatory = true;
    issues.push({
      field: 'fullName',
      message: 'Missing mandatory Full Name.',
      severity: 'error',
    });
  }

  let formattedPhone = '';
  let phoneComparisonKey = '';
  if (!rawPhone) {
    hasMissingMandatory = true;
    issues.push({
      field: 'phone',
      message: 'Missing mandatory Phone Number.',
      severity: 'error',
    });
  } else {
    const phoneCheck = normalizeAndValidatePhone(rawPhone);
    if (!phoneCheck.valid) {
      hasInvalidField = true;
      formattedPhone = rawPhone;
      issues.push({
        field: 'phone',
        message: phoneCheck.error ?? 'Invalid phone number.',
        severity: 'error',
      });
    } else {
      formattedPhone = phoneCheck.formatted;
      phoneComparisonKey = phoneCheck.comparisonKey;
    }
  }

  let isoDob: string | undefined;
  if (rawDob) {
    const dobCheck = parseAndValidateDate(rawDob, {
      allowFuture: false,
      minYear: 1900,
      label: 'Date of Birth',
    });
    if (!dobCheck.valid) {
      hasInvalidField = true;
      issues.push({
        field: 'dateOfBirth',
        message: dobCheck.error ?? 'Invalid Date of Birth.',
        severity: 'error',
      });
    } else {
      isoDob = dobCheck.isoDate;
    }
  }

  let parsedAge: number | undefined;
  if (rawAge) {
    const ageMatch = rawAge.match(/^(\d{1,3})(\s*(y|yr|yrs|years?))?$/i);
    if (!ageMatch) {
      hasInvalidField = true;
      issues.push({
        field: 'age',
        message: `Invalid age value "${rawAge}".`,
        severity: 'error',
      });
    } else {
      const n = Number(ageMatch[1]);
      if (n < 0 || n > 120) {
        hasInvalidField = true;
        issues.push({
          field: 'age',
          message: `Age "${n}" is outside valid range (0–120).`,
          severity: 'error',
        });
      } else {
        parsedAge = n;
      }
    }
  } else if (isoDob) {
    parsedAge = computeAgeFromDob(isoDob);
  }

  if (isoDob && parsedAge !== undefined && rawAge) {
    const computed = computeAgeFromDob(isoDob);
    if (Math.abs(computed - parsedAge) > 2) {
      issues.push({
        field: 'age',
        message: `Provided age (${parsedAge}) differs from Date of Birth (${isoDob}, ~${computed} yrs).`,
        severity: 'warning',
      });
    }
  }

  const genderRes = normalizeGender(rawGender);
  if (genderRes.warning) {
    issues.push({
      field: 'gender',
      message: genderRes.warning,
      severity: 'warning',
    });
  }

  let isoRegDate: string | undefined;
  if (rawRegDate) {
    const regCheck = parseAndValidateDate(rawRegDate, {
      allowFuture: false,
      minYear: 1980,
      label: 'Registration Date',
    });
    if (!regCheck.valid) {
      hasInvalidField = true;
      issues.push({
        field: 'registeredAt',
        message: regCheck.error ?? 'Invalid Registration Date.',
        severity: 'error',
      });
    } else {
      isoRegDate = regCheck.isoDate;
      if (isoDob && isoRegDate && isoRegDate < isoDob) {
        hasInvalidField = true;
        issues.push({
          field: 'registeredAt',
          message: `Registration Date (${isoRegDate}) precedes Date of Birth (${isoDob}).`,
          severity: 'error',
        });
      }
    }
  }

  if (ocrMeta && ocrMeta.requiresManualVerification && !ocrMeta.verifiedByAdmin) {
    issues.push({
      field: 'ocr',
      message:
        ocrMeta.handwritingOrLowConfidenceWarning ||
        `OCR confidence ${ocrMeta.confidencePercent}% — manual verification required.`,
      severity: 'warning',
    });
  }

  const normalized: NormalizedPatientDraft = {
    fullName: rawName,
    phone: formattedPhone,
    ...(rawMrn ? { externalMrn: rawMrn } : {}),
    ...(isoDob ? { dateOfBirth: isoDob } : {}),
    ...(parsedAge !== undefined ? { age: parsedAge } : {}),
    ...(genderRes.gender ? { gender: genderRes.gender } : {}),
    ...(rawAddress ? { address: rawAddress } : {}),
    ...(rawHistory ? { medicalHistory: rawHistory } : {}),
    ...(rawDiagnoses ? { existingDiagnoses: rawDiagnoses } : {}),
    ...(rawMedications ? { currentMedications: rawMedications } : {}),
    ...(rawAllergies ? { allergies: rawAllergies } : {}),
    ...(rawPrevAppts ? { previousAppointmentsSummary: rawPrevAppts } : {}),
    ...(rawNotes ? { notes: rawNotes } : {}),
    ...(isoRegDate ? { registeredAt: isoRegDate } : {}),
  };

  const mrnKey = normalizeMrn(rawMrn);
  const nameKey = normalizeName(rawName);
  const fingerprintSeed = `${mrnKey}|${nameKey}|${phoneComparisonKey}|${isoDob ?? ''}`;
  const recordFingerprint = computeContentSignature(fingerprintSeed);

  let duplicateMatch: DuplicateMatch | undefined;

  const mrnPatient = mrnKey ? params.existingByMrn.get(mrnKey) : undefined;
  const phoneMatches = phoneComparisonKey
    ? params.existingByPhone.get(phoneComparisonKey) ?? []
    : [];
  const exactPhoneNameMatch = phoneMatches.find(
    (p) => nameKey && normalizeName(p.fullName) === nameKey
  );
  const matchedExisting =
    mrnPatient ?? exactPhoneNameMatch ?? phoneMatches[0];

  if (matchedExisting) {
    const matchedBy: DuplicateMatch['matchedBy'] = [];
    const conflictingFields: string[] = [];

    if (
      mrnKey &&
      (normalizeMrn(matchedExisting.externalMrn) === mrnKey ||
        normalizeMrn(matchedExisting.uhid) === mrnKey)
    ) {
      matchedBy.push('mrn');
    }
    if (
      phoneComparisonKey &&
      extractPhoneComparisonKey(matchedExisting.phone) === phoneComparisonKey
    ) {
      matchedBy.push('phone');
    }
    if (nameKey && normalizeName(matchedExisting.fullName) === nameKey) {
      matchedBy.push('name');
    }

    if (nameKey && normalizeName(matchedExisting.fullName) !== nameKey) {
      conflictingFields.push(
        `Name differs ("${rawName}" vs existing "${matchedExisting.fullName}")`
      );
    }
    if (
      phoneComparisonKey &&
      extractPhoneComparisonKey(matchedExisting.phone) !== phoneComparisonKey
    ) {
      conflictingFields.push(
        `Phone differs ("${formattedPhone}" vs existing "${matchedExisting.phone}")`
      );
    }
    if (
      isoDob &&
      matchedExisting.dateOfBirth &&
      isoDob !== matchedExisting.dateOfBirth
    ) {
      conflictingFields.push(
        `DOB differs (${isoDob} vs existing ${matchedExisting.dateOfBirth})`
      );
    }

    duplicateMatch = {
      matchedAgainst: 'existing_clinic_patient',
      matchedPatientId: matchedExisting.id,
      matchedPatientUhid: matchedExisting.uhid,
      matchedPatientName: matchedExisting.fullName,
      matchedPatientPhone: matchedExisting.phone,
      matchedBy,
      conflictingFields,
      confidence:
        conflictingFields.length === 0 &&
        (matchedBy.includes('mrn') ||
          (matchedBy.includes('phone') && matchedBy.includes('name')))
          ? 'exact'
          : 'probable',
    };
  } else if (nameKey && isoDob) {
    const sameNamePatients = params.existingByName.get(nameKey) ?? [];
    const dobMatch = sameNamePatients.find((p) => p.dateOfBirth === isoDob);
    if (dobMatch) {
      const conflictingFields: string[] = [];
      if (
        phoneComparisonKey &&
        extractPhoneComparisonKey(dobMatch.phone) !== phoneComparisonKey
      ) {
        conflictingFields.push(
          `Phone differs ("${formattedPhone}" vs existing "${dobMatch.phone}")`
        );
      }
      duplicateMatch = {
        matchedAgainst: 'existing_clinic_patient',
        matchedPatientId: dobMatch.id,
        matchedPatientUhid: dobMatch.uhid,
        matchedPatientName: dobMatch.fullName,
        matchedPatientPhone: dobMatch.phone,
        matchedBy: ['name'],
        conflictingFields,
        confidence: 'probable',
      };
    }
  }

  if (!duplicateMatch) {
    const inFileMatch =
      (mrnKey ? params.seenFileByMrn.get(mrnKey) : undefined) ??
      (phoneComparisonKey
        ? params.seenFileByPhone.get(phoneComparisonKey)
        : undefined) ??
      (nameKey && isoDob
        ? params.seenFileByNameDob.get(`${nameKey}|${isoDob}`)
        : undefined);

    if (inFileMatch && inFileMatch.rowNumber !== rowNumber) {
      const matchedBy: DuplicateMatch['matchedBy'] = [];
      const conflictingFields: string[] = [];

      if (
        mrnKey &&
        normalizeMrn(inFileMatch.normalized.externalMrn) === mrnKey
      ) {
        matchedBy.push('mrn');
      }
      if (
        phoneComparisonKey &&
        extractPhoneComparisonKey(inFileMatch.normalized.phone) ===
          phoneComparisonKey
      ) {
        matchedBy.push('phone');
      }
      if (
        nameKey &&
        normalizeName(inFileMatch.normalized.fullName) === nameKey
      ) {
        matchedBy.push('name');
      }

      if (
        nameKey &&
        normalizeName(inFileMatch.normalized.fullName) !== nameKey
      ) {
        conflictingFields.push(
          `Name differs ("${rawName}" vs Row #${inFileMatch.rowNumber} "${inFileMatch.normalized.fullName}")`
        );
      }

      duplicateMatch = {
        matchedAgainst: 'in_file_row',
        matchedRowNumber: inFileMatch.rowNumber,
        matchedPatientName: inFileMatch.normalized.fullName,
        matchedPatientPhone: inFileMatch.normalized.phone,
        matchedBy,
        conflictingFields,
        confidence: conflictingFields.length === 0 ? 'exact' : 'probable',
      };
    }
  }

  const needsOcrReview = Boolean(
    ocrMeta && ocrMeta.requiresManualVerification && !ocrMeta.verifiedByAdmin
  );
  const hasAnyWarning = issues.some((iss) => iss.severity === 'warning');

  let status: ParsedMigrationRow['status'] = 'valid';
  if (hasInvalidField) {
    status = 'invalid';
  } else if (hasMissingMandatory) {
    status = 'missing_info';
  } else if (duplicateMatch) {
    status = 'duplicate';
  } else if (needsOcrReview || (hasAnyWarning && !ocrMeta?.verifiedByAdmin)) {
    status = 'needs_review';
  }

  return {
    rowNumber,
    raw: rawRow,
    normalized,
    status,
    issues,
    duplicateMatch,
    ocrMeta,
    recordFingerprint,
  };
}

/**
 * Re-evaluates a single row after administrator inspection & correction in the Common Review Dashboard.
 */
export function revalidateEditedMigrationRow(params: {
  clinicId: string;
  row: ParsedMigrationRow;
  editedValues: {
    externalMrn?: string;
    fullName: string;
    phone: string;
    dateOfBirth?: string;
    age?: string;
    gender?: string;
    address?: string;
    medicalHistory?: string;
    existingDiagnoses?: string;
    currentMedications?: string;
    allergies?: string;
    previousAppointmentsSummary?: string;
    notes?: string;
    registeredAt?: string;
  };
  markVerified: boolean;
  existingPatients: Patient[];
  otherBatchRows: ParsedMigrationRow[];
}): ParsedMigrationRow {
  const clinicPatients = params.existingPatients.filter(
    (p) => p.clinicId === params.clinicId
  );

  const existingByMrn = new Map<string, Patient>();
  const existingByPhone = new Map<string, Patient[]>();
  const existingByName = new Map<string, Patient[]>();

  for (const p of clinicPatients) {
    const mrnKey = normalizeMrn(p.externalMrn);
    if (mrnKey && !existingByMrn.has(mrnKey)) existingByMrn.set(mrnKey, p);
    const uhidKey = normalizeMrn(p.uhid);
    if (uhidKey && !existingByMrn.has(uhidKey)) existingByMrn.set(uhidKey, p);

    const phoneKey = extractPhoneComparisonKey(p.phone);
    if (phoneKey) {
      const list = existingByPhone.get(phoneKey) ?? [];
      list.push(p);
      existingByPhone.set(phoneKey, list);
    }

    const nameKey = normalizeName(p.fullName);
    if (nameKey) {
      const list = existingByName.get(nameKey) ?? [];
      list.push(p);
      existingByName.set(nameKey, list);
    }
  }

  const seenFileByMrn = new Map<string, ParsedMigrationRow>();
  const seenFileByPhone = new Map<string, ParsedMigrationRow>();
  const seenFileByNameDob = new Map<string, ParsedMigrationRow>();

  for (const other of params.otherBatchRows) {
    if (other.rowNumber >= params.row.rowNumber) continue;
    const mrnKey = normalizeMrn(other.normalized.externalMrn);
    const phoneKey = extractPhoneComparisonKey(other.normalized.phone);
    const nameKey = normalizeName(other.normalized.fullName);
    if (mrnKey && !seenFileByMrn.has(mrnKey)) seenFileByMrn.set(mrnKey, other);
    if (phoneKey && !seenFileByPhone.has(phoneKey)) {
      seenFileByPhone.set(phoneKey, other);
    }
    if (
      nameKey &&
      other.normalized.dateOfBirth &&
      !seenFileByNameDob.has(`${nameKey}|${other.normalized.dateOfBirth}`)
    ) {
      seenFileByNameDob.set(`${nameKey}|${other.normalized.dateOfBirth}`, other);
    }
  }

  const nextOcrMeta: OcrExtractionMeta | undefined = params.row.ocrMeta
    ? {
        ...params.row.ocrMeta,
        verifiedByAdmin: params.markVerified,
        requiresManualVerification: params.markVerified
          ? false
          : params.row.ocrMeta.requiresManualVerification,
      }
    : undefined;

  return evaluateSingleRow({
    rowNumber: params.row.rowNumber,
    rawRow: params.row.raw,
    values: {
      externalMrn: params.editedValues.externalMrn ?? '',
      fullName: params.editedValues.fullName ?? '',
      phone: params.editedValues.phone ?? '',
      dateOfBirth: params.editedValues.dateOfBirth ?? '',
      age: params.editedValues.age ?? '',
      gender: params.editedValues.gender ?? '',
      address: params.editedValues.address ?? '',
      medicalHistory: params.editedValues.medicalHistory ?? '',
      existingDiagnoses: params.editedValues.existingDiagnoses ?? '',
      currentMedications: params.editedValues.currentMedications ?? '',
      allergies: params.editedValues.allergies ?? '',
      previousAppointmentsSummary:
        params.editedValues.previousAppointmentsSummary ?? '',
      notes: params.editedValues.notes ?? '',
      registeredAt: params.editedValues.registeredAt ?? '',
    },
    ocrMeta: nextOcrMeta,
    existingByMrn,
    existingByPhone,
    existingByName,
    seenFileByMrn,
    seenFileByPhone,
    seenFileByNameDob,
  });
}

function optionsOnProgress(
  cb: ((processed: number, total: number) => void) | undefined,
  processed: number,
  total: number
) {
  cb?.(processed, total);
}

export function buildMigrationPreviewSummary(
  rows: ParsedMigrationRow[],
  resolutions: Record<number, DuplicateResolutionAction>
): MigrationPreviewSummary {
  let validCount = 0;
  let needsReviewCount = 0;
  let missingInfoCount = 0;
  let duplicateCount = 0;
  let invalidCount = 0;
  let readyForImportCount = 0;

  for (const row of rows) {
    if (row.status === 'valid') {
      validCount++;
      readyForImportCount++;
    } else if (row.status === 'needs_review') {
      needsReviewCount++;
    } else if (row.status === 'missing_info') {
      missingInfoCount++;
    } else if (row.status === 'invalid') {
      invalidCount++;
    } else if (row.status === 'duplicate') {
      duplicateCount++;
      const resolution = resolutions[row.rowNumber] ?? 'skip';
      if (
        resolution === 'create_new' ||
        (resolution === 'overwrite_existing' &&
          row.duplicateMatch?.matchedAgainst === 'existing_clinic_patient')
      ) {
        readyForImportCount++;
      }
    }
  }

  return {
    totalDetected: rows.length,
    validCount,
    needsReviewCount,
    missingInfoCount,
    duplicateCount,
    invalidCount,
    readyForImportCount,
  };
}
