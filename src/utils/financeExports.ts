import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { IncomeTransaction } from '../types/finance';

export const formatINR = (value: number | string | null | undefined): string => {
  const num = Number(value) || 0;
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
};

export const formatINRPlain = (value: number | string | null | undefined): string => {
  const num = Number(value) || 0;
  return `Rs. ${num.toLocaleString('en-IN', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
};

export const formatDateIN = (dateStr?: string | null): string => {
  if (!dateStr) return '—';
  const trimmed = String(dateStr).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    const [y, m, d] = trimmed.slice(0, 10).split('-');
    return `${d}/${m}/${y}`;
  }
  return trimmed;
};

/**
 * Download official PHDY Income / Membership Contribution Receipt as a clean PDF
 */
export const downloadIncomeReceiptPDF = (
  tx: IncomeTransaction,
  orgName = 'Pedda Harivanam Development Youth (PHDY)'
) => {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a5' });

  // Header band
  doc.setFillColor(234, 88, 12); // #ea580c
  doc.rect(0, 0, 148, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(orgName, 10, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('Pedda Harivanam Village, Kurnool District, Andhra Pradesh', 10, 17);
  doc.text('OFFICIAL INCOME & CONTRIBUTION RECEIPT', 10, 22);

  // Receipt meta box
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(`Receipt No: ${tx.receipt_number}`, 10, 36);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Date: ${formatDateIN(tx.transaction_date)}`, 102, 36);
  doc.text(`Financial Year: ${tx.financial_year}`, 10, 42);
  doc.text(`Status: ${tx.approval_status.toUpperCase()}`, 102, 42);

  doc.setDrawColor(226, 232, 240);
  doc.line(10, 46, 138, 46);

  // Receipt Details Table
  autoTable(doc, {
    startY: 51,
    margin: { left: 10, right: 10 },
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 3, textColor: [30, 41, 59] },
    headStyles: { fillColor: [248, 250, 252], textColor: [71, 85, 105], fontStyle: 'bold' },
    body: [
      ['Received From', tx.payer_display_name],
      ['Fund Category', tx.fund_name || 'Member Contributions'],
      ['Income Category', tx.income_category_name || (tx.is_member_contribution ? 'Member Contribution' : 'Donation')],
      ['Contribution Month', tx.contribution_month || 'N/A'],
      ['Purpose', tx.purpose],
      ['Payment Mode', tx.payment_mode],
      ['UTR / Reference', tx.payment_reference || '—'],
      ['Amount Received', formatINRPlain(tx.amount)],
    ],
    columnStyles: {
      0: { cellWidth: 42, fontStyle: 'bold', fillColor: [248, 250, 252] },
      1: { cellWidth: 86 },
    },
  });

  const finalY = (doc as any).lastAutoTable?.finalY || 130;

  // Amount highlight box
  doc.setFillColor(240, 253, 244);
  doc.setDrawColor(187, 247, 208);
  doc.roundedRect(10, finalY + 6, 128, 16, 2, 2, 'FD');
  doc.setTextColor(22, 101, 52);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Total Verified Receipt: ${formatINRPlain(tx.amount)}`, 14, finalY + 16);

  // Footer Verification
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(
    `Issued electronically via PHDY Accounts & Transparency Portal on ${new Date().toLocaleDateString('en-IN')}.`,
    10,
    194
  );
  doc.text('Authorized Digital Verification — No physical signature required.', 10, 199);

  const safeFile = tx.receipt_number.replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`${safeFile}.pdf`);
};

/**
 * Download any tabular PHDY Financial Report as a formatted PDF
 */
export const downloadFinancialReportPDF = (params: {
  title: string;
  subtitle: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  summaryLine?: string;
  filename: string;
  orientation?: 'portrait' | 'landscape';
}) => {
  const doc = new jsPDF({
    orientation: params.orientation || 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 24, 'F');
  doc.setFillColor(234, 88, 12);
  doc.rect(0, 24, pageWidth, 1.5, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('Pedda Harivanam Development Youth (PHDY)', 12, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(params.title, 12, 17);
  doc.setFontSize(8);
  doc.text(`Generated: ${new Date().toLocaleString('en-IN')}`, pageWidth - 65, 17);

  doc.setTextColor(71, 85, 105);
  doc.setFontSize(9);
  doc.text(params.subtitle, 12, 32);
  if (params.summaryLine) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(params.summaryLine, 12, 38);
  }

  autoTable(doc, {
    startY: params.summaryLine ? 43 : 37,
    head: [params.columns],
    body: params.rows.map((r) => r.map((c) => String(c ?? ''))),
    theme: 'striped',
    styles: { fontSize: 8, cellPadding: 2.5, textColor: [30, 41, 59] },
    headStyles: { fillColor: [234, 88, 12], textColor: [255, 255, 255], fontStyle: 'bold' },
    margin: { left: 12, right: 12 },
  });

  doc.save(params.filename.endsWith('.pdf') ? params.filename : `${params.filename}.pdf`);
};

/**
 * Download any tabular PHDY Financial Report as a real Excel (.xlsx) workbook
 */
export const downloadFinancialReportExcel = (params: {
  sheetName: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  filename: string;
  summaryRows?: Array<Array<string | number>>;
}) => {
  const worksheetData: Array<Array<string | number>> = [
    ['Pedda Harivanam Development Youth (PHDY) — Financial Statement'],
    [`Generated on: ${new Date().toLocaleString('en-IN')}`],
    [],
    params.columns,
    ...params.rows,
  ];

  if (params.summaryRows && params.summaryRows.length > 0) {
    worksheetData.push([], ...params.summaryRows);
  }

  const ws = XLSX.utils.aoa_to_sheet(worksheetData);
  const wb = XLSX.utils.book_new();
  const safeSheet = params.sheetName.slice(0, 31).replace(/[\\/?*[\]]/g, '_');
  XLSX.utils.book_append_sheet(wb, ws, safeSheet || 'PHDY Report');
  const outName = params.filename.endsWith('.xlsx') ? params.filename : `${params.filename}.xlsx`;
  XLSX.writeFile(wb, outName);
};

/**
 * Parse uploaded Bank Statement CSV text for Bank Reconciliation
 * Expected flexible headers: Date, Reference/UTR, Description/Narration, Credit/Debit/Amount/Type
 */
export const parseBankStatementCSV = (
  csvText: string
): Array<{
  statement_date: string;
  bank_reference: string;
  narration: string;
  statement_type: 'credit' | 'debit';
  amount: number;
}> => {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const splitCsvLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const dateIdx = headers.findIndex((h) => h.includes('date'));
  const refIdx = headers.findIndex((h) => h.includes('ref') || h.includes('utr') || h.includes('chq'));
  const narrIdx = headers.findIndex((h) => h.includes('narr') || h.includes('desc') || h.includes('partic') || h.includes('remark'));
  const creditIdx = headers.findIndex((h) => h.includes('credit') || h.includes('deposit') || h === 'cr');
  const debitIdx = headers.findIndex((h) => h.includes('debit') || h.includes('withdraw') || h === 'dr');
  const amtIdx = headers.findIndex((h) => h.includes('amount'));
  const typeIdx = headers.findIndex((h) => h.includes('type'));

  const results: Array<{
    statement_date: string;
    bank_reference: string;
    narration: string;
    statement_type: 'credit' | 'debit';
    amount: number;
  }> = [];

  const normalizeDate = (raw: string): string => {
    const clean = raw.replace(/['"]/g, '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
    const dmy = clean.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dmy) {
      return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    }
    const parsed = new Date(clean);
    if (!isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
    return new Date().toISOString().slice(0, 10);
  };

  const parseAmount = (raw?: string): number => {
    if (!raw) return 0;
    const num = Number(raw.replace(/[^0-9.-]/g, ''));
    return isNaN(num) ? 0 : Math.abs(num);
  };

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const cr = creditIdx >= 0 ? parseAmount(cols[creditIdx]) : 0;
    const dr = debitIdx >= 0 ? parseAmount(cols[debitIdx]) : 0;
    let amount = cr > 0 ? cr : dr;
    let statement_type: 'credit' | 'debit' = cr > 0 ? 'credit' : 'debit';

    if (amount === 0 && amtIdx >= 0) {
      amount = parseAmount(cols[amtIdx]);
      const rawType = typeIdx >= 0 ? (cols[typeIdx] || '').toLowerCase() : '';
      statement_type = rawType.includes('dr') || rawType.includes('deb') ? 'debit' : 'credit';
    }
    if (amount <= 0) continue;

    results.push({
      statement_date: normalizeDate(dateIdx >= 0 ? cols[dateIdx] : ''),
      bank_reference: (refIdx >= 0 ? cols[refIdx] : '') || '',
      narration: (narrIdx >= 0 ? cols[narrIdx] : '') || 'Bank Statement Entry',
      statement_type,
      amount,
    });
  }

  return results;
};
