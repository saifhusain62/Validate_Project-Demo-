import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

function render(build: (doc: PDFKit.PDFDocument) => Promise<void> | void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // Fixed creation date keeps output deterministic for the same input
    const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: 'Validate', Producer: 'Validate', Creator: 'Validate' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    Promise.resolve(build(doc)).then(() => doc.end(), reject);
  });
}

const NAVY = '#10203f';
const MUTED = '#475569';

function header(doc: PDFKit.PDFDocument, title: string, subtitle: string) {
  doc.rect(0, 0, doc.page.width, 80).fill(NAVY);
  doc.fillColor('#ffffff').fontSize(22).font('Helvetica-Bold').text('Validate', 50, 24);
  doc.fontSize(10).font('Helvetica').text('Certificate Verification', 50, 50);
  doc.fontSize(12).font('Helvetica-Bold').text(title, 300, 26, { width: 245, align: 'right' });
  doc.fontSize(9).font('Helvetica').text(subtitle, 300, 46, { width: 245, align: 'right' });
  doc.fillColor('#000000').moveDown(4);
  doc.y = 110;
}

function section(doc: PDFKit.PDFDocument, title: string) {
  doc.moveDown(0.8).fontSize(12).font('Helvetica-Bold').fillColor(NAVY).text(title, 50, doc.y, { width: 495 }).moveDown(0.3);
  doc.moveTo(50, doc.y).lineTo(545, doc.y).strokeColor('#e2e8f0').stroke().moveDown(0.4);
  doc.fillColor('#000000').font('Helvetica').fontSize(10);
}

function row(doc: PDFKit.PDFDocument, label: string, value: string) {
  const y = doc.y;
  doc.font('Helvetica').fillColor(MUTED).text(label, 50, y, { width: 170 });
  doc.fillColor('#000000').text(value || '-', 220, y, { width: 325 });
  doc.moveDown(0.25);
}

export interface ReportData {
  reportId: string;
  version: number;
  organization: string;
  subject: { name: string; employeeRef: string; nidLast4: string; department?: string | null };
  certificate: { level: string; issuer: string; rollNo?: string | null; registrationNo?: string | null; passingYear: number; result?: string | null };
  checks: Array<{ type: string; status: string; provider: string; isMock: boolean; completedAt?: Date | null; summary?: string }>;
  issuerEvidence: string[];
  outcome: string;
  outcomeReason: string;
  outcomeLabel: string;
  analysts: { proposedBy: string; approvedBy: string };
  decidedAt: Date;
  generatedAt: Date;
  verifyUrl: string;
}

export function renderCaseReport(d: ReportData): Promise<Buffer> {
  return render(async (doc) => {
    header(doc, 'Verification Report', `Report ${d.reportId.slice(0, 8)} · version ${d.version}`);
    const color = d.outcome === 'verified' ? '#059669' : d.outcome === 'not_genuine' ? '#dc2626' : '#d97706';
    doc.roundedRect(50, doc.y, 495, 54, 8).fill(color);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(18).text(d.outcomeLabel.toUpperCase(), 66, doc.y + 10);
    doc.font('Helvetica').fontSize(10).text(`Reason: ${d.outcomeReason}`, 66);
    doc.fillColor('#000000');
    doc.y += 24;

    section(doc, 'Employee');
    row(doc, 'Name', d.subject.name);
    row(doc, 'Employee ID', d.subject.employeeRef);
    row(doc, 'NID', `**** ${d.subject.nidLast4}`);
    if (d.subject.department) row(doc, 'Department', d.subject.department);
    row(doc, 'Requested by', d.organization);

    section(doc, 'Certificate');
    row(doc, 'Level', d.certificate.level);
    row(doc, 'Issuer', d.certificate.issuer);
    row(doc, 'Roll / Registration', [d.certificate.rollNo, d.certificate.registrationNo].filter(Boolean).join(' / '));
    row(doc, 'Passing year', String(d.certificate.passingYear));
    if (d.certificate.result) row(doc, 'Result', d.certificate.result);

    section(doc, 'Checks performed');
    for (const c of d.checks) {
      row(doc, c.type.replace('_', ' '), `${c.status}${c.isMock ? ' (SIMULATED — not an official result)' : ''} · ${c.provider}${c.summary ? ` · ${c.summary}` : ''}`);
    }

    section(doc, 'Issuer evidence');
    if (!d.issuerEvidence.length) doc.text('No issuer evidence recorded.', 50, doc.y);
    for (const e of d.issuerEvidence) doc.text(`• ${e}`, 50, doc.y, { width: 495 }).moveDown(0.2);

    section(doc, 'Decision');
    row(doc, 'Proposed by (analyst)', d.analysts.proposedBy);
    row(doc, 'Approved by (second analyst)', d.analysts.approvedBy);
    row(doc, 'Decided at', d.decidedAt.toISOString().replace('T', ' ').slice(0, 16) + ' UTC');
    row(doc, 'Report generated', d.generatedAt.toISOString().replace('T', ' ').slice(0, 16) + ' UTC');

    const qr = await QRCode.toBuffer(d.verifyUrl, { margin: 1, width: 220 });
    const y = Math.min(doc.y + 16, doc.page.height - 190);
    doc.image(qr, 50, y, { width: 100 });
    doc.fontSize(9).fillColor(MUTED).text('Scan to confirm this report is genuine. The verification page shows the report ID, organisation, outcome and date only — never personal data.', 165, y + 10, { width: 380 });
    doc.text(d.verifyUrl, 165, y + 50, { width: 380, link: d.verifyUrl });
    doc.text('AI checks are risk indicators only. Outcomes are decided by two Relyn analysts using issuer evidence.', 165, y + 72, { width: 380 });
  });
}

export interface InvoiceData {
  invoiceNumber: string;
  organization: string;
  period: string;
  lines: Array<{ caseRef: string; date: Date; unitPriceBdt: number; passThroughBdt: number }>;
  subtotalBdt: number;
  passThroughBdt: number;
  vatPercent: number;
  vatBdt: number;
  totalBdt: number;
  issuedAt: Date;
}

const taka = (n: number) => `BDT ${n.toLocaleString('en-US')}`;

export function renderInvoice(d: InvoiceData): Promise<Buffer> {
  return render((doc) => {
    header(doc, `Invoice ${d.invoiceNumber}`, `Period ${d.period}`);
    row(doc, 'Billed to', d.organization);
    row(doc, 'Issued', d.issuedAt.toISOString().slice(0, 10));
    row(doc, 'Payment', 'Bank transfer — quote the invoice number as reference');
    section(doc, `Completed verifications (${d.lines.length})`);
    for (const l of d.lines.slice(0, 400)) {
      row(doc, `${l.date.toISOString().slice(0, 10)}  ${l.caseRef}`, `${taka(l.unitPriceBdt)}${l.passThroughBdt ? ` + issuer fee ${taka(l.passThroughBdt)}` : ''}`);
    }
    section(doc, 'Totals');
    row(doc, 'Service fees', taka(d.subtotalBdt));
    row(doc, `VAT ${d.vatPercent}% (on service fees)`, taka(d.vatBdt));
    row(doc, 'Issuer fees (pass-through)', taka(d.passThroughBdt));
    doc.font('Helvetica-Bold');
    row(doc, 'Total due', taka(d.totalBdt));
  });
}
