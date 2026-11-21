import * as pdfjsLib from 'pdfjs-dist';
import { createWorker } from 'tesseract.js';
import { OcrExtractionMeta } from '../../types/clinic';
import { computeContentSignature } from './spreadsheetParser';

if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).toString();
  } catch {
    // Fallback if worker URL resolution is unavailable
  }
}

export interface DocumentExtractionEntry {
  fields: {
    externalMrn?: string;
    fullName?: string;
    phone?: string;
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
  ocrMeta: OcrExtractionMeta;
}

export interface DocumentExtractionBatchResult {
  fileNames: string[];
  fileFormat: 'pdf_ocr' | 'image_ocr';
  sourceReference: string;
  batchSignature: string;
  headers: string[];
  rows: Record<string, string>[];
  ocrMetaByRowNumber: Record<number, OcrExtractionMeta>;
  warnings: string[];
}

export const DOCUMENT_CANONICAL_HEADERS = [
  'Patient ID / MRN',
  'Full Name',
  'Phone Number',
  'Date of Birth',
  'Age',
  'Gender',
  'Address',
  'Medical History',
  'Existing Diagnoses',
  'Current Medications',
  'Allergies',
  'Previous Appointments',
  'Historical Notes',
  'Registration Date',
];

const SUPPORTED_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.bmp'];

export function isSupportedDocumentFile(fileName: string): boolean {
  const lower = fileName.trim().toLowerCase();
  return (
    lower.endsWith('.pdf') ||
    SUPPORTED_IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext))
  );
}

/**
 * Splits multi-patient register text or single registration form text into structured records.
 * Strictly avoids inventing missing or illegible data.
 */
export function parseExtractedTextToPatientDrafts(params: {
  rawText: string;
  sourceFileName: string;
  sourceMimeType: string;
  pageOrImageIndex: number;
  confidencePercent: number;
  uncertainWords?: string[];
  previewDataUrl?: string;
  engineWarning?: string;
}): DocumentExtractionEntry[] {
  const cleanedText = params.rawText
    .replace(/\r\n/g, '\n')
    .replace(/\t/g, ' ')
    .trim();

  if (!cleanedText) {
    return [
      {
        fields: {},
        ocrMeta: {
          sourceFileName: params.sourceFileName,
          sourceMimeType: params.sourceMimeType,
          pageOrImageIndex: params.pageOrImageIndex,
          confidencePercent: params.confidencePercent,
          rawExtractedText: '',
          uncertainFields: ['All fields unreadable'],
          requiresManualVerification: true,
          handwritingOrLowConfidenceWarning:
            params.engineWarning ||
            'No legible text could be extracted automatically (handwritten, blurred, or blank scan). Inspect the source and enter legible details manually.',
          previewDataUrl: params.previewDataUrl,
        },
      },
    ];
  }

  // Detect multiple patient blocks separated by --- / === / blank double-lines / repeated Patient/Name headers or numbered register lines
  const blockSplit = splitIntoPatientBlocks(cleanedText);
  const blocks = blockSplit.length > 0 ? blockSplit : [cleanedText];

  return blocks.map((block) =>
    parseSinglePatientBlock({
      blockText: block,
      sourceFileName: params.sourceFileName,
      sourceMimeType: params.sourceMimeType,
      pageOrImageIndex: params.pageOrImageIndex,
      confidencePercent: params.confidencePercent,
      uncertainWords: params.uncertainWords ?? [],
      previewDataUrl: params.previewDataUrl,
      engineWarning: params.engineWarning,
    })
  );
}

function splitIntoPatientBlocks(text: string): string[] {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  // Case 1: Explicit separator lines (---, ===)
  if (lines.some((l) => /^[-=_]{3,}$/.test(l))) {
    const groups: string[] = [];
    let current: string[] = [];
    for (const line of lines) {
      if (/^[-=_]{3,}$/.test(line)) {
        if (current.length > 0) groups.push(current.join('\n'));
        current = [];
      } else {
        current.push(line);
      }
    }
    if (current.length > 0) groups.push(current.join('\n'));
    return groups;
  }

  // Case 2: Multiple repeated form blocks starting with Name: / Patient Name:
  const nameStartIndices: number[] = [];
  lines.forEach((line, idx) => {
    if (/^(patient\s*name|full\s*name|name)\s*[:\-]/i.test(line)) {
      nameStartIndices.push(idx);
    }
  });
  if (nameStartIndices.length > 1) {
    const groups: string[] = [];
    for (let i = 0; i < nameStartIndices.length; i++) {
      const start = nameStartIndices[i];
      const end =
        i + 1 < nameStartIndices.length ? nameStartIndices[i + 1] : lines.length;
      groups.push(lines.slice(start, end).join('\n'));
    }
    return groups;
  }

  // Case 3: Numbered or pipe/semicolon-separated physical register lines
  const registerLines = lines.filter(
    (l) =>
      /^\d{1,3}[.)]\s+/.test(l) ||
      ((l.includes('|') || l.split(',').length >= 3) &&
        /\d{10}/.test(l.replace(/\s+/g, '')))
  );
  if (
    registerLines.length >= 2 &&
    registerLines.length >= Math.floor(lines.length * 0.5)
  ) {
    return registerLines;
  }

  // Case 4: Double blank line paragraphs in original text if each looks like an entry
  const paragraphs = text
    .split(/\n\s*\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (
    paragraphs.length > 1 &&
    paragraphs.every((p) => /\d{10}|name|patient|mrn/i.test(p.replace(/\s+/g, '')))
  ) {
    return paragraphs;
  }

  return [text];
}

function parseSinglePatientBlock(params: {
  blockText: string;
  sourceFileName: string;
  sourceMimeType: string;
  pageOrImageIndex: number;
  confidencePercent: number;
  uncertainWords: string[];
  previewDataUrl?: string;
  engineWarning?: string;
}): DocumentExtractionEntry {
  const fields: DocumentExtractionEntry['fields'] = {};
  const uncertainFields: string[] = [];
  const lines = params.blockText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  // Check if this is a single-line delimited register row (e.g. "1. Asha Patil | 9845011223 | 38 F | Hypertension")
  if (
    lines.length === 1 &&
    (lines[0].includes('|') || lines[0].includes(';') || lines[0].split(',').length >= 3)
  ) {
    const cleanRow = lines[0].replace(/^\d{1,3}[.)]\s+/, '');
    const delimiter = cleanRow.includes('|')
      ? '|'
      : cleanRow.includes(';')
        ? ';'
        : ',';
    const tokens = cleanRow
      .split(delimiter)
      .map((t) => t.trim())
      .filter(Boolean);

    for (const token of tokens) {
      if (!fields.phone && /(\+?\d[\d\s-]{8,14}\d)/.test(token) && token.replace(/\D/g, '').length >= 10) {
        fields.phone = token;
      } else if (
        !fields.externalMrn &&
        /^(mrn|uhid|pat|pt|op|reg)[-/#\s]*[a-z0-9-]+$/i.test(token)
      ) {
        fields.externalMrn = token;
      } else if (!fields.age && /^(\d{1,3})\s*(y|yr|yrs|years?)?(\s*[\/,]\s*(m|f|male|female|other))?$/i.test(token)) {
        const m = token.match(/^(\d{1,3}).*?(m|f|male|female|other)?$/i);
        if (m) {
          fields.age = m[1];
          if (m[2]) fields.gender = m[2];
        }
      } else if (!fields.gender && /^(m|f|male|female|other)$/i.test(token)) {
        fields.gender = token;
      } else if (!fields.dateOfBirth && /^(\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{4}[-/]\d{1,2}[-/]\d{1,2})$/.test(token)) {
        fields.dateOfBirth = token;
      } else if (!fields.fullName && /^[a-z.\s']{2,50}$/i.test(token)) {
        fields.fullName = token;
      } else if (!fields.existingDiagnoses) {
        fields.existingDiagnoses = token;
      } else {
        fields.notes = fields.notes ? `${fields.notes}; ${token}` : token;
      }
    }
  } else {
    // Key-value extraction for form or multi-line card
    for (const rawLine of lines) {
      const line = rawLine.replace(/^\d{1,3}[.)]\s+/, '');
      const kv = line.match(/^([a-zA-Z\s./()_-]{2,32})\s*[:\-]\s*(.+)$/);
      if (kv) {
        const key = kv[1].toLowerCase().trim();
        const val = kv[2].trim();
        if (!val || /^[-_?.]+$/.test(val)) continue;

        if (/^(patient\s*id|mrn|uhid|reg\s*no|chart\s*no|id)/.test(key)) {
          fields.externalMrn = val;
        } else if (/^(patient\s*name|full\s*name|name)/.test(key)) {
          fields.fullName = val;
        } else if (/^(phone|mobile|contact|tel|whatsapp)/.test(key)) {
          fields.phone = val;
        } else if (/^(dob|date\s*of\s*birth|birth\s*date)/.test(key)) {
          fields.dateOfBirth = val;
        } else if (/^age\s*(\/|and)?\s*(sex|gender)/.test(key)) {
          const ageM = val.match(/(\d{1,3})/);
          const genM = val.match(/(female|male|other|\bf\b|\bm\b)/i);
          if (ageM) fields.age = ageM[1];
          if (genM) fields.gender = genM[1];
        } else if (/^age$/.test(key)) {
          const ageM = val.match(/(\d{1,3})/);
          if (ageM) fields.age = ageM[1];
        } else if (/^(gender|sex)/.test(key)) {
          fields.gender = val;
        } else if (/^(address|residence|locality|location)/.test(key)) {
          fields.address = val;
        } else if (/^(medical\s*history|past\s*history|pmh|history)/.test(key)) {
          fields.medicalHistory = val;
        } else if (/^(diagnosis|diagnoses|dx|condition|complaint)/.test(key)) {
          fields.existingDiagnoses = val;
        } else if (/^(medication|medications|rx|drugs|medicines)/.test(key)) {
          fields.currentMedications = val;
        } else if (/^(allergies|allergy)/.test(key)) {
          fields.allergies = val;
        } else if (/^(previous\s*appointments|last\s*visit|visits)/.test(key)) {
          fields.previousAppointmentsSummary = val;
        } else if (/^(reg\s*date|registration\s*date|enrolled|date)/.test(key)) {
          fields.registeredAt = val;
        } else if (/^(notes|remarks|comments)/.test(key)) {
          fields.notes = val;
        }
        continue;
      }

      // Unlabelled line fallback: extract phone if present without guessing clinical fields
      if (!fields.phone) {
        const phoneMatch = line.match(/(\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}|\b\d{10}\b/);
        if (phoneMatch) {
          fields.phone = phoneMatch[0].trim();
        }
      }
    }
  }

  // Flag uncertain fields based on OCR confidence, question marks, or low-confidence tokens
  const checkUncertain = (label: string, val?: string) => {
    if (!val) return;
    const hasQuestionOrMask = /[?*_]{2,}|\[unclear\]/i.test(val);
    const hasLowConfToken = params.uncertainWords.some(
      (w) => w.length >= 3 && val.toLowerCase().includes(w.toLowerCase())
    );
    if (hasQuestionOrMask || hasLowConfToken) {
      uncertainFields.push(label);
    }
  };

  checkUncertain('Full Name', fields.fullName);
  checkUncertain('Phone Number', fields.phone);
  checkUncertain('Patient ID / MRN', fields.externalMrn);
  checkUncertain('Date of Birth', fields.dateOfBirth);
  checkUncertain('Address', fields.address);
  checkUncertain('Existing Diagnoses', fields.existingDiagnoses);
  checkUncertain('Medications', fields.currentMedications);
  checkUncertain('Allergies', fields.allergies);

  if (!fields.fullName) uncertainFields.push('Full Name not confidently identified');
  if (!fields.phone) uncertainFields.push('Phone Number not confidently identified');

  const isLowConfidence = params.confidencePercent < 78;
  const requiresManualVerification =
    Boolean(params.engineWarning) ||
    isLowConfidence ||
    uncertainFields.length > 0;

  let warning = params.engineWarning;
  if (!warning && isLowConfidence) {
    warning = `Low OCR confidence (${params.confidencePercent}%). Possible handwriting, skew, or faded ink — verify all fields manually before import.`;
  } else if (!warning && uncertainFields.length > 0) {
    warning = `Uncertain or missing extraction on: ${uncertainFields.join(', ')}.`;
  }

  return {
    fields,
    ocrMeta: {
      sourceFileName: params.sourceFileName,
      sourceMimeType: params.sourceMimeType,
      pageOrImageIndex: params.pageOrImageIndex,
      confidencePercent: params.confidencePercent,
      rawExtractedText: params.blockText,
      uncertainFields,
      requiresManualVerification,
      handwritingOrLowConfidenceWarning: warning,
      previewDataUrl: params.previewDataUrl,
    },
  };
}

async function extractPdfPages(
  buffer: ArrayBuffer,
  fileName: string
): Promise<DocumentExtractionEntry[]> {
  const uint8 = new Uint8Array(buffer);
  const loadingTask = pdfjsLib.getDocument({
    data: uint8,
    verbosity: 0,
    useWorkerFetch: false,
  });

  const pdfDoc = await loadingTask.promise;
  const entries: DocumentExtractionEntry[] = [];

  for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const textContent = await page.getTextContent();
    const lines: string[] = [];
    let currentLine = '';
    let lastY: number | null = null;

    for (const item of textContent.items) {
      if (!('str' in item)) continue;
      const str = item.str;
      const y = Array.isArray(item.transform) ? item.transform[5] : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = str;
      } else {
        currentLine = currentLine ? `${currentLine} ${str}` : str;
      }
      lastY = y;
    }
    if (currentLine.trim()) lines.push(currentLine.trim());

    const pageText = lines.join('\n').trim();

    if (pageText.replace(/\s+/g, '').length >= 15) {
      // Digital / text-embedded PDF page
      const parsed = parseExtractedTextToPatientDrafts({
        rawText: pageText,
        sourceFileName: fileName,
        sourceMimeType: 'application/pdf',
        pageOrImageIndex: pageNum,
        confidencePercent: 94,
      });
      entries.push(...parsed);
    } else if (typeof document !== 'undefined') {
      // Scanned image-only PDF page: render to canvas and run local Tesseract OCR
      const viewport = page.getViewport({ scale: 1.8 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        const previewDataUrl = canvas.toDataURL('image/png');
        const ocrEntries = await runBrowserOcrOnImageSource({
          imageSource: previewDataUrl,
          fileName,
          mimeType: 'application/pdf',
          pageOrImageIndex: pageNum,
          previewDataUrl,
        });
        entries.push(...ocrEntries);
      }
    } else {
      entries.push(
        ...parseExtractedTextToPatientDrafts({
          rawText: '',
          sourceFileName: fileName,
          sourceMimeType: 'application/pdf',
          pageOrImageIndex: pageNum,
          confidencePercent: 0,
          engineWarning:
            'PDF page contains scanned image content with no embedded text layer. Manual verification required.',
        })
      );
    }
  }

  return entries;
}

async function runBrowserOcrOnImageSource(params: {
  imageSource: string | Blob;
  fileName: string;
  mimeType: string;
  pageOrImageIndex: number;
  previewDataUrl?: string;
}): Promise<DocumentExtractionEntry[]> {
  try {
    const workerPromise = (async () => {
      const worker = await createWorker('eng');
      try {
        const result = await worker.recognize(params.imageSource);
        return result;
      } finally {
        await worker.terminate();
      }
    })();

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(
        () =>
          reject(
            new Error(
              'OCR processing timed out. You can still inspect the image and enter legible fields manually.'
            )
          ),
        22000
      )
    );

    const ocrResult = await Promise.race([workerPromise, timeoutPromise]);
    const text = (ocrResult.data?.text ?? '').trim();
    const confidence = Math.max(
      0,
      Math.min(100, Math.round(ocrResult.data?.confidence ?? 0))
    );

    const uncertainWords: string[] = [];
    const rawWords = (ocrResult.data as { words?: Array<{ text?: string; confidence?: number }> })?.words;
    if (Array.isArray(rawWords)) {
      for (const w of rawWords) {
        if (w.text && typeof w.confidence === 'number' && w.confidence < 65) {
          uncertainWords.push(w.text.trim());
        }
      }
    }

    return parseExtractedTextToPatientDrafts({
      rawText: text,
      sourceFileName: params.fileName,
      sourceMimeType: params.mimeType,
      pageOrImageIndex: params.pageOrImageIndex,
      confidencePercent: confidence,
      uncertainWords,
      previewDataUrl: params.previewDataUrl,
    });
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'Automated OCR could not decode this document locally.';
    return parseExtractedTextToPatientDrafts({
      rawText: '',
      sourceFileName: params.fileName,
      sourceMimeType: params.mimeType,
      pageOrImageIndex: params.pageOrImageIndex,
      confidencePercent: 0,
      previewDataUrl: params.previewDataUrl,
      engineWarning: `${msg} Inspect the uploaded document and complete legible fields manually.`,
    });
  }
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read image preview.'));
    reader.readAsDataURL(blob);
  });
}

export function entriesToSpreadsheetRows(
  entries: DocumentExtractionEntry[]
): {
  headers: string[];
  rows: Record<string, string>[];
  ocrMetaByRowNumber: Record<number, OcrExtractionMeta>;
} {
  const rows: Record<string, string>[] = [];
  const ocrMetaByRowNumber: Record<number, OcrExtractionMeta> = {};

  entries.forEach((entry, index) => {
    const rowNumber = index + 1;
    rows.push({
      'Patient ID / MRN': entry.fields.externalMrn ?? '',
      'Full Name': entry.fields.fullName ?? '',
      'Phone Number': entry.fields.phone ?? '',
      'Date of Birth': entry.fields.dateOfBirth ?? '',
      Age: entry.fields.age ?? '',
      Gender: entry.fields.gender ?? '',
      Address: entry.fields.address ?? '',
      'Medical History': entry.fields.medicalHistory ?? '',
      'Existing Diagnoses': entry.fields.existingDiagnoses ?? '',
      'Current Medications': entry.fields.currentMedications ?? '',
      Allergies: entry.fields.allergies ?? '',
      'Previous Appointments': entry.fields.previousAppointmentsSummary ?? '',
      'Historical Notes': entry.fields.notes ?? '',
      'Registration Date': entry.fields.registeredAt ?? '',
    });
    ocrMetaByRowNumber[rowNumber] = entry.ocrMeta;
  });

  return {
    headers: DOCUMENT_CANONICAL_HEADERS,
    rows,
    ocrMetaByRowNumber,
  };
}

export async function processDocumentBufferForTests(
  buffer: ArrayBuffer,
  fileName: string
): Promise<DocumentExtractionEntry[]> {
  if (fileName.toLowerCase().endsWith('.pdf')) {
    return extractPdfPages(buffer, fileName);
  }
  return runBrowserOcrOnImageSource({
    imageSource: new Blob([buffer]),
    fileName,
    mimeType: 'image/png',
    pageOrImageIndex: 1,
  });
}

export async function processUploadedDocumentsBatch(
  files: File[],
  onProgress?: (processedFiles: number, totalFiles: number, currentName: string) => void
): Promise<DocumentExtractionBatchResult> {
  if (files.length === 0) {
    throw new Error('Select at least one PDF or image file to scan.');
  }

  const allEntries: DocumentExtractionEntry[] = [];
  const warnings: string[] = [];
  let hasPdf = false;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress?.(i, files.length, file.name);
    const lower = file.name.toLowerCase();

    if (!isSupportedDocumentFile(file.name)) {
      warnings.push(
        `Skipped unsupported file "${file.name}". Only PDF, PNG, JPG, JPEG, WEBP, and BMP files are supported.`
      );
      continue;
    }

    if (lower.endsWith('.pdf')) {
      hasPdf = true;
      try {
        const buf = await file.arrayBuffer();
        const pdfEntries = await extractPdfPages(buf, file.name);
        allEntries.push(...pdfEntries);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to read PDF document.';
        warnings.push(`${file.name}: ${message}`);
        allEntries.push(
          ...parseExtractedTextToPatientDrafts({
            rawText: '',
            sourceFileName: file.name,
            sourceMimeType: 'application/pdf',
            pageOrImageIndex: 1,
            confidencePercent: 0,
            engineWarning: `${message} Enter legible patient details manually.`,
          })
        );
      }
    } else {
      const previewDataUrl = await readBlobAsDataUrl(file).catch(() => undefined);
      const ocrEntries = await runBrowserOcrOnImageSource({
        imageSource: file,
        fileName: file.name,
        mimeType: file.type || 'image/jpeg',
        pageOrImageIndex: 1,
        previewDataUrl,
      });
      allEntries.push(...ocrEntries);
    }

    onProgress?.(i + 1, files.length, file.name);
  }

  if (allEntries.length === 0) {
    throw new Error(
      'No supported PDF or image files were found in the selected batch.'
    );
  }

  const { headers, rows, ocrMetaByRowNumber } =
    entriesToSpreadsheetRows(allEntries);
  const fileNames = files.map((f) => f.name);
  const batchSeed = allEntries
    .map(
      (e) =>
        `${e.ocrMeta.sourceFileName}:${e.ocrMeta.pageOrImageIndex}:${e.ocrMeta.rawExtractedText}`
    )
    .join('|');

  return {
    fileNames,
    fileFormat: hasPdf ? 'pdf_ocr' : 'image_ocr',
    sourceReference:
      fileNames.length === 1
        ? fileNames[0]
        : `${fileNames.length} scanned documents (${fileNames.slice(0, 2).join(', ')}${fileNames.length > 2 ? ', …' : ''})`,
    batchSignature: computeContentSignature(batchSeed),
    headers,
    rows,
    ocrMetaByRowNumber,
    warnings,
  };
}
