import * as XLSX from 'xlsx';

export interface ParsedSpreadsheetResult {
  fileName: string;
  fileFormat: 'xlsx' | 'csv';
  sheetName: string;
  sheetNames: string[];
  headers: string[];
  rows: Record<string, string>[];
  fileSignature: string;
  totalRawRows: number;
}

const CHUNK_SIZE = 250;

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function formatDateLocalYmd(date: Date): string {
  if (Number.isNaN(date.getTime())) return '';
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function normalizeCellValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    return formatDateLocalYmd(val);
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '';
    return String(val);
  }
  if (typeof val === 'boolean') {
    return val ? 'Yes' : 'No';
  }
  return String(val).replace(/\s+/g, ' ').trim();
}

/**
 * Deterministic 64-bit-like dual FNV-1a signature for file & content idempotency.
 */
export function computeContentSignature(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0)
    .toString(16)
    .padStart(8, '0')}`;
}

export function detectFileFormat(fileName: string): 'xlsx' | 'csv' {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith('.csv')) return 'csv';
  return 'xlsx';
}

export async function parseSpreadsheetBuffer(
  buffer: ArrayBuffer | Uint8Array,
  fileName: string,
  options?: {
    preferredSheetName?: string;
    onProgress?: (processed: number, total: number) => void;
  }
): Promise<ParsedSpreadsheetResult> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const fileFormat = detectFileFormat(fileName);

  const workbook = XLSX.read(bytes, {
    type: 'array',
    cellDates: true,
    raw: false,
  });

  const sheetNames = workbook.SheetNames ?? [];
  if (sheetNames.length === 0) {
    throw new Error('The uploaded file contains no readable worksheets.');
  }

  const sheetName =
    options?.preferredSheetName && sheetNames.includes(options.preferredSheetName)
      ? options.preferredSheetName
      : sheetNames[0];

  const worksheet = workbook.Sheets[sheetName];
  if (!worksheet) {
    throw new Error(`Worksheet "${sheetName}" could not be read.`);
  }

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  if (matrix.length === 0) {
    throw new Error('The selected sheet is empty.');
  }

  // Locate first non-empty header row
  let headerRowIndex = 0;
  while (
    headerRowIndex < matrix.length &&
    matrix[headerRowIndex].every((cell) => normalizeCellValue(cell) === '')
  ) {
    headerRowIndex++;
  }

  if (headerRowIndex >= matrix.length) {
    throw new Error('No column headers were found in the uploaded file.');
  }

  const rawHeaderRow = matrix[headerRowIndex];
  const seenHeaders = new Map<string, number>();
  const headers: string[] = rawHeaderRow.map((cell, idx) => {
    const base = normalizeCellValue(cell) || `Column ${idx + 1}`;
    const count = seenHeaders.get(base) ?? 0;
    seenHeaders.set(base, count + 1);
    return count === 0 ? base : `${base} (${count + 1})`;
  });

  const dataSlice = matrix.slice(headerRowIndex + 1);
  const rows: Record<string, string>[] = [];
  const total = dataSlice.length;

  for (let start = 0; start < total; start += CHUNK_SIZE) {
    const end = Math.min(start + CHUNK_SIZE, total);
    for (let i = start; i < end; i++) {
      const rowArr = dataSlice[i];
      if (!Array.isArray(rowArr)) continue;
      const record: Record<string, string> = {};
      let hasAnyValue = false;
      for (let colIdx = 0; colIdx < headers.length; colIdx++) {
        const val = normalizeCellValue(rowArr[colIdx]);
        if (val !== '') hasAnyValue = true;
        record[headers[colIdx]] = val;
      }
      if (hasAnyValue) {
        rows.push(record);
      }
    }
    options?.onProgress?.(end, total);
    if (end < total) {
      await yieldToMainThread();
    }
  }

  if (rows.length === 0) {
    throw new Error(
      'Headers were detected, but no non-empty patient rows were found in the sheet.'
    );
  }

  const signatureSource = `${fileName.toLowerCase()}|${sheetName}|${headers.join(
    '\t'
  )}|${rows.map((r) => headers.map((h) => r[h] ?? '').join('\t')).join('\n')}`;

  return {
    fileName,
    fileFormat,
    sheetName,
    sheetNames,
    headers,
    rows,
    fileSignature: computeContentSignature(signatureSource),
    totalRawRows: rows.length,
  };
}

export async function parseSpreadsheetFile(
  file: File,
  options?: {
    preferredSheetName?: string;
    onProgress?: (processed: number, total: number) => void;
  }
): Promise<ParsedSpreadsheetResult> {
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.xlsx') && !lower.endsWith('.csv') && !lower.endsWith('.xls')) {
    throw new Error(
      'Unsupported file format. Please upload an Excel (.xlsx) or CSV (.csv) file.'
    );
  }
  const buffer = await file.arrayBuffer();
  return parseSpreadsheetBuffer(buffer, file.name, options);
}
