import { validateRows, readTable, templateCsv } from './parse';

const issuers = [{ id: 'i1', nameEn: 'Board of Intermediate and Secondary Education, Dhaka', aliases: ['Dhaka Board'] }];
const row = (o: Record<string, string> = {}) => ({
  employee_id: 'E1', name_en: 'Rahim Uddin', date_of_birth: '1990-01-01', nid: '1990123456789', mobile: '01711000000',
  certificate_level: 'SSC', issuer: 'Dhaka Board', passing_year: '2006', ...o,
});
const h = (s: string) => `h:${s}`;

describe('batch validation (M2)', () => {
  it('accepts a good row and matches the issuer', () => {
    const r = validateRows([row()], issuers, new Set(), h);
    expect(r.validRows).toBe(1);
    expect(r.rows[0]!.issuerId).toBe('i1');
  });
  it('flags duplicate employee IDs and NIDs on both rows', () => {
    const r = validateRows([row(), row({ nid: '1990123456780' }), row({ employee_id: 'E3' })], issuers, new Set(), h);
    expect(r.errorRows).toBe(3);
    expect(r.errors.map((e) => e.code)).toEqual(expect.arrayContaining(['DUPLICATE_EMPLOYEE_ID', 'DUPLICATE_NID']));
  });
  it('keeps unmatched issuers as warnings, not dropped rows', () => {
    const r = validateRows([row({ issuer: 'Some Unknown Institute' })], issuers, new Set(), h);
    expect(r.validRows).toBe(1);
    expect(r.warnings[0]!.code).toMatch(/ISSUER_/);
  });
  it('error report never contains submitted values', () => {
    const r = validateRows([row({ nid: '12345' })], issuers, new Set(), h);
    expect(JSON.stringify(r.errors)).not.toContain('12345');
  });
  it('validates 5,000 rows in well under 60 seconds', async () => {
    const recs = Array.from({ length: 5000 }, (_, i) => row({ employee_id: `E${i}`, nid: String(1990000000000 + i) }));
    const t = Date.now();
    const r = validateRows(recs, issuers, new Set(), h);
    expect(r.validRows).toBe(5000);
    expect(Date.now() - t).toBeLessThan(10_000);
  });
  it('reads the CSV template', async () => {
    const recs = await readTable(Buffer.from(templateCsv()), 'x.csv');
    expect(recs[0]!.employee_id).toBe('E-1001');
  });
});
