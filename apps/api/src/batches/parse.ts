import { parse as parseCsv } from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import { employeeRowSchema, matchIssuer, type EmployeeRow, type IssuerLike } from '@validate/shared';

/** Template columns (build plan M2). */
export const TEMPLATE_COLUMNS = [
  'employee_id', 'name_en', 'name_bn', 'date_of_birth', 'nid', 'mobile', 'email', 'department',
  'certificate_level', 'issuer', 'roll_no', 'registration_no', 'passing_year', 'result',
] as const;

const FIELD: Record<(typeof TEMPLATE_COLUMNS)[number], keyof EmployeeRow | 'email'> = {
  employee_id: 'employeeRef', name_en: 'fullName', name_bn: 'nameBn', date_of_birth: 'dateOfBirth', nid: 'nid',
  mobile: 'mobile', email: 'email', department: 'department', certificate_level: 'certificateLevel', issuer: 'issuer',
  roll_no: 'rollNo', registration_no: 'registrationNo', passing_year: 'passingYear', result: 'result',
};

export const MAX_ROWS = 10_000;

export interface RowIssue { row: number; field: string; code: string; message: string }
export interface ParsedRow { row: number; data: EmployeeRow & { email?: string }; issuerId: string | null }
export interface ValidationResult {
  totalRows: number; validRows: number; errorRows: number; warningRows: number;
  errors: RowIssue[]; warnings: RowIssue[]; rows: ParsedRow[];
}

const headerKey = (h: string) => h.trim().toLowerCase().replace(/[\s-]+/g, '_').replace(/[^a-z_]/g, '');

export async function readTable(buffer: Buffer, filename: string): Promise<Record<string, string>[]> {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.csv')) {
    const recs = parseCsv(buffer.toString('utf8').replace(/^﻿/, ''), { columns: (h: string[]) => h.map(headerKey), skip_empty_lines: true, trim: true, relax_column_count: true, to: MAX_ROWS + 1 }) as Record<string, string>[];
    return recs;
  }
  if (lower.endsWith('.xlsx')) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    if (!ws) return [];
    const headers: string[] = [];
    ws.getRow(1).eachCell({ includeEmpty: true }, (c, i) => { headers[i] = headerKey(String(c.text ?? '')); });
    const out: Record<string, string>[] = [];
    ws.eachRow((r, n) => {
      if (n === 1 || out.length > MAX_ROWS) return;
      const rec: Record<string, string> = {};
      r.eachCell({ includeEmpty: true }, (c, i) => {
        const h = headers[i]; if (!h) return;
        const v = c.value;
        rec[h] = v instanceof Date ? v.toISOString().slice(0, 10) : String(c.text ?? '').trim();
      });
      if (Object.values(rec).some(Boolean)) out.push(rec);
    });
    return out;
  }
  throw new Error('Upload a .csv or .xlsx file');
}

/**
 * Validates every row. Error report holds row numbers, field names and codes —
 * never the submitted values, so it can be downloaded and shared safely.
 */
export function validateRows(
  records: Record<string, string>[],
  issuers: IssuerLike[],
  existingNidHashes: Set<string>,
  nidHash: (nid: string) => string,
): ValidationResult {
  const errors: RowIssue[] = [], warnings: RowIssue[] = [], rows: ParsedRow[] = [];
  if (records.length > MAX_ROWS) errors.push({ row: 0, field: '*', code: 'TOO_MANY_ROWS', message: `Maximum ${MAX_ROWS} rows per batch` });
  const missing = TEMPLATE_COLUMNS.filter((c) => !['name_bn', 'email', 'department', 'roll_no', 'registration_no', 'result'].includes(c) && records[0] && !(c in records[0]));
  if (records.length && missing.length) {
    errors.push({ row: 1, field: missing.join(','), code: 'MISSING_COLUMNS', message: 'Required columns missing — use the template' });
    return { totalRows: records.length, validRows: 0, errorRows: records.length, warningRows: 0, errors, warnings, rows };
  }

  const seenRef = new Map<string, number>(), seenNid = new Map<string, number>();
  const bad = new Set<number>(), warned = new Set<number>();
  const issuerCache = new Map<string, ReturnType<typeof matchIssuer>>();

  records.slice(0, MAX_ROWS).forEach((rec, i) => {
    const rowNo = i + 2; // header is row 1
    const input: Record<string, unknown> = {};
    for (const col of TEMPLATE_COLUMNS) {
      const v = rec[col];
      if (v !== undefined && v !== '') input[FIELD[col]] = v;
    }
    if (typeof input.mobile === 'string') input.mobile = input.mobile.replace(/[\s-]/g, '');
    if (typeof input.nid === 'string') input.nid = input.nid.replace(/\s/g, '');
    if (typeof input.dateOfBirth === 'string' && /^\d{2}[/.-]\d{2}[/.-]\d{4}$/.test(input.dateOfBirth)) {
      const [d, m, y] = input.dateOfBirth.split(/[/.-]/); input.dateOfBirth = `${y}-${m}-${d}`; // DD/MM/YYYY → ISO
    }
    const p = employeeRowSchema.safeParse(input);
    if (!p.success) {
      for (const iss of p.error.issues) errors.push({ row: rowNo, field: String(iss.path[0] ?? '*'), code: 'INVALID', message: iss.message });
      bad.add(rowNo);
      return;
    }
    const email = typeof input.email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email) ? input.email.toLowerCase() : undefined;
    if (input.email && !email) { warnings.push({ row: rowNo, field: 'email', code: 'INVALID_EMAIL', message: 'Email ignored (invalid format); SMS will still be sent' }); warned.add(rowNo); }

    const dob = new Date(p.data.dateOfBirth);
    if (Number.isNaN(+dob) || dob > new Date() || dob.getUTCFullYear() < 1940) { errors.push({ row: rowNo, field: 'dateOfBirth', code: 'INVALID_DATE', message: 'Date of birth is not a real past date' }); bad.add(rowNo); return; }
    if (p.data.passingYear > new Date().getUTCFullYear()) { errors.push({ row: rowNo, field: 'passingYear', code: 'FUTURE_YEAR', message: 'Passing year is in the future' }); bad.add(rowNo); return; }

    // Duplicates within the batch: flag BOTH rows
    for (const [map, key, field, code] of [[seenRef, p.data.employeeRef.toLowerCase(), 'employeeRef', 'DUPLICATE_EMPLOYEE_ID'], [seenNid, p.data.nid, 'nid', 'DUPLICATE_NID']] as const) {
      const first = map.get(key);
      if (first !== undefined) {
        errors.push({ row: rowNo, field, code, message: `Same value as row ${first}` });
        if (!bad.has(first)) { errors.push({ row: first, field, code, message: `Same value as row ${rowNo}` }); bad.add(first); }
        bad.add(rowNo);
      } else map.set(key, rowNo);
    }
    if (bad.has(rowNo)) return;
    if (existingNidHashes.has(nidHash(p.data.nid))) { warnings.push({ row: rowNo, field: 'nid', code: 'NID_IN_OTHER_BATCH', message: 'This NID was already submitted in another batch' }); warned.add(rowNo); }

    const key = p.data.issuer.toLowerCase();
    const m = issuerCache.get(key) ?? matchIssuer(p.data.issuer, issuers);
    issuerCache.set(key, m);
    let issuerId: string | null = null;
    if (m.kind === 'matched') issuerId = m.issuerId;
    else if (m.kind === 'suggestion') { warnings.push({ row: rowNo, field: 'issuer', code: 'ISSUER_SUGGESTION', message: `Not in directory — did you mean "${m.name}"?` }); warned.add(rowNo); }
    else { warnings.push({ row: rowNo, field: 'issuer', code: 'ISSUER_UNMATCHED', message: 'Issuer not in directory; an analyst will match it' }); warned.add(rowNo); }

    rows.push({ row: rowNo, data: { ...p.data, email }, issuerId });
  });

  // a row flagged as duplicate after it was accepted is removed
  const finalRows = rows.filter((r) => !bad.has(r.row));
  return {
    totalRows: Math.min(records.length, MAX_ROWS), validRows: finalRows.length, errorRows: bad.size,
    warningRows: [...warned].filter((r) => !bad.has(r)).length,
    errors: errors.sort((a, b) => a.row - b.row), warnings: warnings.sort((a, b) => a.row - b.row), rows: finalRows,
  };
}

export function templateCsv(): string {
  return `${TEMPLATE_COLUMNS.join(',')}\nE-1001,Md. Rahim Uddin,মোঃ রহিম উদ্দিন,1992-04-15,1992123456789,01711000000,rahim@example.com,Retail Banking,bachelor,University of Dhaka,123456,2010-11-12345,2014,3.52\n`;
}
