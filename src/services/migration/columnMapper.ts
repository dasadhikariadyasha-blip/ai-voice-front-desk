import {
  ColumnMappingSuggestion,
  PatientImportField,
} from '../../types/clinic';

export interface PatientImportFieldDescriptor {
  field: PatientImportField;
  label: string;
  required: boolean;
  category: 'Identity & Contact' | 'Demographics & Address' | 'Clinical & History';
  description: string;
  headerSynonyms: string[];
}

export const PATIENT_IMPORT_FIELDS: PatientImportFieldDescriptor[] = [
  {
    field: 'externalMrn',
    label: 'Patient ID / MRN',
    required: false,
    category: 'Identity & Contact',
    description: 'Existing clinic MRN, chart ID, or legacy UHID preserved for reference',
    headerSynonyms: [
      'patient id',
      'patient_id',
      'mrn',
      'uhid',
      'chart no',
      'chart number',
      'op number',
      'op_no',
      'reg no',
      'registration no',
      'registration number',
      'card no',
      'file no',
      'pat id',
      'patient code',
    ],
  },
  {
    field: 'fullName',
    label: 'Full Name',
    required: true,
    category: 'Identity & Contact',
    description: 'Patient full name (mandatory)',
    headerSynonyms: [
      'full name',
      'fullname',
      'patient name',
      'patient_name',
      'name',
      'pt name',
      'client name',
      'beneficiary name',
    ],
  },
  {
    field: 'phone',
    label: 'Phone Number',
    required: true,
    category: 'Identity & Contact',
    description: 'Primary mobile or landline number (mandatory)',
    headerSynonyms: [
      'phone',
      'phone number',
      'phone_no',
      'mobile',
      'mobile no',
      'mobile number',
      'contact',
      'contact no',
      'contact number',
      'cell',
      'telephone',
      'whatsapp',
      'ph no',
    ],
  },
  {
    field: 'dateOfBirth',
    label: 'Date of Birth',
    required: false,
    category: 'Demographics & Address',
    description: 'Date of birth (DD/MM/YYYY or YYYY-MM-DD)',
    headerSynonyms: [
      'date of birth',
      'dob',
      'd.o.b',
      'birth date',
      'birthdate',
      'date_of_birth',
      'birthday',
    ],
  },
  {
    field: 'age',
    label: 'Age',
    required: false,
    category: 'Demographics & Address',
    description: 'Patient age in years',
    headerSynonyms: ['age', 'patient age', 'age yrs', 'age_years', 'years'],
  },
  {
    field: 'gender',
    label: 'Gender',
    required: false,
    category: 'Demographics & Address',
    description: 'Female, Male, or Other',
    headerSynonyms: ['gender', 'sex', 'm/f', 'patient gender'],
  },
  {
    field: 'address',
    label: 'Address',
    required: false,
    category: 'Demographics & Address',
    description: 'Residential street address, locality, or city',
    headerSynonyms: [
      'address',
      'residential address',
      'home address',
      'street address',
      'location',
      'locality',
      'area',
      'residence',
      'addr',
    ],
  },
  {
    field: 'medicalHistory',
    label: 'Medical History',
    required: false,
    category: 'Clinical & History',
    description: 'Past medical/surgical history recorded by the clinic',
    headerSynonyms: [
      'medical history',
      'past history',
      'pmh',
      'clinical history',
      'history',
      'past medical history',
      'comorbidities',
      'chronic conditions',
    ],
  },
  {
    field: 'existingDiagnoses',
    label: 'Existing Diagnoses',
    required: false,
    category: 'Clinical & History',
    description: 'Existing diagnoses or conditions recorded by the clinic',
    headerSynonyms: [
      'existing diagnoses',
      'diagnoses',
      'diagnosis',
      'condition',
      'conditions',
      'primary diagnosis',
      'icd',
      'problem list',
      'clinical diagnosis',
    ],
  },
  {
    field: 'currentMedications',
    label: 'Current Medications',
    required: false,
    category: 'Clinical & History',
    description: 'Ongoing prescriptions or regular medications',
    headerSynonyms: [
      'current medications',
      'medications',
      'medication',
      'current meds',
      'medicines',
      'drugs',
      'rx',
      'ongoing treatment',
      'prescription',
    ],
  },
  {
    field: 'allergies',
    label: 'Allergies',
    required: false,
    category: 'Clinical & History',
    description: 'Recorded drug, food, or environmental allergies',
    headerSynonyms: [
      'allergies',
      'allergy',
      'drug allergies',
      'known allergies',
      'adr',
    ],
  },
  {
    field: 'previousAppointmentsSummary',
    label: 'Previous Appointments',
    required: false,
    category: 'Clinical & History',
    description: 'Prior consultation dates or visit summary from legacy system',
    headerSynonyms: [
      'previous appointments',
      'past appointments',
      'last visit',
      'visit history',
      'previous visits',
      'appointment history',
      'last consultation',
      'prior visits',
    ],
  },
  {
    field: 'notes',
    label: 'Historical Notes',
    required: false,
    category: 'Clinical & History',
    description: 'Administrative remarks or historical reception notes',
    headerSynonyms: [
      'historical notes',
      'notes',
      'remarks',
      'comments',
      'reception notes',
      'patient notes',
      'memo',
      'observations',
    ],
  },
  {
    field: 'registeredAt',
    label: 'Registration Date',
    required: false,
    category: 'Identity & Contact',
    description: 'Original registration date in the clinic',
    headerSynonyms: [
      'registration date',
      'reg date',
      'reg dt',
      'registered on',
      'registered_at',
      'date of registration',
      'created at',
      'created date',
      'date joined',
      'joined on',
      'enrolled on',
      'enrolled date',
      'enrolment date',
      'enrollment date',
      'first visit date',
    ],
  },
];

function normalizeHeaderToken(header: string): string {
  return header
    .toLowerCase()
    .replace(/[_\-./()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isPhoneLike(val: string): boolean {
  const digits = val.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 13 && !/[a-z]{3,}/i.test(val);
}

function isDateLike(val: string): boolean {
  const s = val.trim();
  if (!s) return false;
  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(s)) return true;
  if (/^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/.test(s)) return true;
  if (/^\d{1,2}\s+[a-z]{3,9}\s+\d{2,4}$/i.test(s)) return true;
  return false;
}

function extractYearFromDateString(val: string): number | null {
  const iso = val.match(/^(\d{4})[-/]\d{1,2}[-/]\d{1,2}$/);
  if (iso) return Number(iso[1]);
  const dmy = val.match(/^\d{1,2}[-/]\d{1,2}[-/](\d{4})$/);
  if (dmy) return Number(dmy[1]);
  return null;
}

function isAgeLike(val: string): boolean {
  const m = val.trim().match(/^(\d{1,3})(\s*(y|yr|yrs|years?))?$/i);
  if (!m) return false;
  const n = Number(m[1]);
  return n >= 0 && n <= 120;
}

function isGenderLike(val: string): boolean {
  const clean = val.trim().toLowerCase();
  return [
    'm',
    'f',
    'o',
    'male',
    'female',
    'other',
    'transgender',
    'woman',
    'man',
  ].includes(clean);
}

function isMrnLike(val: string): boolean {
  const clean = val.trim();
  if (clean.length < 3 || clean.length > 24) return false;
  if (isPhoneLike(clean) || isDateLike(clean)) return false;
  return /^(mrn|uhid|pat|pt|op|reg|cln|[a-z]{1,4}[-/]\d|\d{3,8}$)/i.test(
    clean
  );
}

function isPersonNameLike(val: string): boolean {
  const clean = val.trim();
  if (clean.length < 2 || clean.length > 60) return false;
  if (/\d{4,}/.test(clean)) return false;
  if (isGenderLike(clean) || isDateLike(clean)) return false;
  return /^[a-z.\s']+$/i.test(clean) && clean.split(/\s+/).length <= 5;
}

function scoreHeaderAgainstSynonyms(
  normalizedHeader: string,
  synonyms: string[]
): { score: number; matchedSynonym?: string } {
  if (!normalizedHeader) return { score: 0 };
  let best = 0;
  let matchedSynonym: string | undefined;

  for (const syn of synonyms) {
    const cleanSyn = normalizeHeaderToken(syn);
    if (normalizedHeader === cleanSyn) {
      return { score: 85, matchedSynonym: syn };
    }
    if (
      normalizedHeader.includes(cleanSyn) ||
      (normalizedHeader.length >= 4 && cleanSyn.includes(normalizedHeader))
    ) {
      const candidateScore = cleanSyn.length >= 5 ? 65 : 52;
      if (candidateScore > best) {
        best = candidateScore;
        matchedSynonym = syn;
      }
    } else {
      const hTokens = new Set(normalizedHeader.split(' '));
      const sTokens = cleanSyn.split(' ');
      const overlap = sTokens.filter((t) => t.length >= 3 && hTokens.has(t));
      if (overlap.length > 0) {
        const ratioScore = Math.round((overlap.length / sTokens.length) * 48);
        if (ratioScore > best) {
          best = ratioScore;
          matchedSynonym = syn;
        }
      }
    }
  }

  return { score: best, matchedSynonym };
}

function scoreSamplesForField(
  field: PatientImportField,
  samples: string[]
): { bonus: number; sampleHint?: string } {
  if (samples.length === 0) return { bonus: 0 };
  const total = samples.length;

  switch (field) {
    case 'phone': {
      const ratio = samples.filter(isPhoneLike).length / total;
      return ratio >= 0.5
        ? { bonus: Math.round(ratio * 40), sampleHint: 'phone number pattern' }
        : { bonus: ratio === 0 ? -20 : 0 };
    }
    case 'age': {
      const ratio = samples.filter(isAgeLike).length / total;
      return ratio >= 0.6
        ? { bonus: Math.round(ratio * 35), sampleHint: 'age values (0–120)' }
        : { bonus: ratio === 0 ? -18 : 0 };
    }
    case 'gender': {
      const ratio = samples.filter(isGenderLike).length / total;
      return ratio >= 0.6
        ? { bonus: Math.round(ratio * 42), sampleHint: 'gender tokens' }
        : { bonus: ratio === 0 ? -25 : 0 };
    }
    case 'dateOfBirth': {
      const dateSamples = samples.filter(isDateLike);
      const ratio = dateSamples.length / total;
      if (ratio < 0.4) return { bonus: ratio === 0 ? -15 : 0 };
      const years = dateSamples
        .map(extractYearFromDateString)
        .filter((y): y is number => y !== null);
      const hasOlderBirthYears = years.some((y) => y <= new Date().getFullYear() - 5);
      return {
        bonus: hasOlderBirthYears ? 30 : 18,
        sampleHint: 'calendar date values',
      };
    }
    case 'registeredAt': {
      const dateSamples = samples.filter(isDateLike);
      const ratio = dateSamples.length / total;
      if (ratio < 0.4) return { bonus: ratio === 0 ? -15 : 0 };
      const years = dateSamples
        .map(extractYearFromDateString)
        .filter((y): y is number => y !== null);
      const currentYear = new Date().getFullYear();
      const mostlyRecent =
        years.length > 0 &&
        years.filter((y) => y >= currentYear - 5 && y <= currentYear).length /
          years.length >=
          0.6;
      return {
        bonus: mostlyRecent ? 28 : 14,
        sampleHint: 'recent date values',
      };
    }
    case 'externalMrn': {
      const ratio = samples.filter(isMrnLike).length / total;
      return ratio >= 0.5
        ? { bonus: Math.round(ratio * 32), sampleHint: 'ID / MRN codes' }
        : { bonus: 0 };
    }
    case 'fullName': {
      const ratio = samples.filter(isPersonNameLike).length / total;
      return ratio >= 0.6
        ? { bonus: Math.round(ratio * 25), sampleHint: 'person name format' }
        : { bonus: 0 };
    }
    case 'address': {
      const avgLen =
        samples.reduce((sum, s) => sum + s.length, 0) / samples.length;
      const hasAddressCue = samples.some((s) =>
        /(road|rd|street|st|cross|main|nagar|colony|sector|flat|block|floor|pin|\d{6})/i.test(
          s
        )
      );
      return hasAddressCue || avgLen >= 16
        ? { bonus: 18, sampleHint: 'address / locality text' }
        : { bonus: 0 };
    }
    case 'allergies': {
      const hasCue = samples.some((s) =>
        /(penicillin|sulfa|dust|pollen|nkda|no known|latex|aspirin|peanut)/i.test(s)
      );
      return hasCue ? { bonus: 22, sampleHint: 'allergy terms' } : { bonus: 0 };
    }
    case 'currentMedications': {
      const hasCue = samples.some((s) =>
        /(mg|mcg|tab|cap|od|bd|tds|metformin|atorvastatin|amlodipine|thyroxine)/i.test(
          s
        )
      );
      return hasCue ? { bonus: 22, sampleHint: 'medication / dosage terms' } : { bonus: 0 };
    }
    case 'existingDiagnoses': {
      const hasCue = samples.some((s) =>
        /(diabetes|hypertension|asthma|hypothyroid|pcod|migraine|htn|dm|ckd|arthritis)/i.test(
          s
        )
      );
      return hasCue ? { bonus: 20, sampleHint: 'clinical condition terms' } : { bonus: 0 };
    }
    default:
      return { bonus: 0 };
  }
}

/**
 * 100% local heuristic column-to-field mapper.
 * Never transmits any spreadsheet headers or sample data to external AI APIs.
 */
export function suggestColumnMappings(
  headers: string[],
  rows: Record<string, string>[]
): ColumnMappingSuggestion[] {
  const sampleSlice = rows.slice(0, 25);

  interface CandidateEdge {
    headerIndex: number;
    header: string;
    field: PatientImportField;
    score: number;
    reason: string;
  }

  const samplesByHeader = new Map<string, string[]>();
  headers.forEach((header) => {
    const vals = sampleSlice
      .map((r) => (r[header] ?? '').trim())
      .filter((v) => v !== '')
      .slice(0, 15);
    samplesByHeader.set(header, vals);
  });

  const edges: CandidateEdge[] = [];

  headers.forEach((header, headerIndex) => {
    const normHeader = normalizeHeaderToken(header);
    const samples = samplesByHeader.get(header) ?? [];

    PATIENT_IMPORT_FIELDS.forEach((descriptor) => {
      const { score: headerScore, matchedSynonym } = scoreHeaderAgainstSynonyms(
        normHeader,
        descriptor.headerSynonyms
      );
      const { bonus: sampleBonus, sampleHint } = scoreSamplesForField(
        descriptor.field,
        samples
      );

      // Require at least minimal header OR strong sample match
      const combined = headerScore + sampleBonus;
      if (combined >= 32 && (headerScore > 0 || sampleBonus >= 28)) {
        const reasons: string[] = [];
        if (matchedSynonym) reasons.push(`header matches "${matchedSynonym}"`);
        if (sampleHint) reasons.push(`sample values match ${sampleHint}`);
        edges.push({
          headerIndex,
          header,
          field: descriptor.field,
          score: combined,
          reason: reasons.join(' + ') || 'Pattern match',
        });
      }
    });
  });

  // Sort descending so strongest global matches claim each header & internal field cleanly
  edges.sort((a, b) => b.score - a.score);

  const assignedHeaders = new Set<string>();
  const assignedFields = new Set<PatientImportField>();
  const mappingByHeader = new Map<string, CandidateEdge>();

  for (const edge of edges) {
    if (assignedHeaders.has(edge.header) || assignedFields.has(edge.field)) {
      continue;
    }
    assignedHeaders.add(edge.header);
    assignedFields.add(edge.field);
    mappingByHeader.set(edge.header, edge);
  }

  return headers.map((header) => {
    const match = mappingByHeader.get(header);
    const samples = (samplesByHeader.get(header) ?? []).slice(0, 3);
    if (!match) {
      return {
        sourceColumn: header,
        targetField: '',
        confidence: 'unmapped',
        score: 0,
        reason: 'No automatic field match — map manually or leave unmapped.',
        sampleValues: samples,
      };
    }

    const confidence: ColumnMappingSuggestion['confidence'] =
      match.score >= 85 ? 'high' : match.score >= 55 ? 'medium' : 'low';

    return {
      sourceColumn: header,
      targetField: match.field,
      confidence,
      score: match.score,
      reason: match.reason,
      sampleValues: samples,
    };
  });
}
