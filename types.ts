
export type UserRole = 'admin' | 'treasurer' | 'phdy_member' | 'user';

export interface Member {
  id: string;
  name: string;
  role: string;
  education: string;
  image: string;
  contribution: string;
}

export interface Document {
  name: string;
  url: string;
}

export interface Work {
  id: number;
  title: string;
  description: string;
  date: string;
  photos: string[];
  videos: string[];
  documents: Document[];
}

export interface ContactFormData {
  fullName: string;
  age: string;
  gender: string;
  education: string;
  address: string;
  phone: string;
}

export interface SocialMedia {
  platform: string;
  url: string;
  icon: string;
}

export function getLocalDateISO(d: Date = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getFinancialYearForDate(dateStr?: string | null, startMonth: number = 4): string {
  const normalizedStart = Math.min(12, Math.max(1, Number(startMonth) || 4));
  if (dateStr && /^\d{4}-\d{2}-\d{2}/.test(dateStr.trim())) {
    const [yStr, mStr] = dateStr.trim().slice(0, 10).split('-');
    const y = parseInt(yStr, 10);
    const m = parseInt(mStr, 10); // 1-12
    if (!Number.isNaN(y) && !Number.isNaN(m) && m >= 1 && m <= 12) {
      if (normalizedStart === 1) {
        return `${y}`;
      }
      if (m >= normalizedStart) {
        return `${y}-${String(y + 1).slice(-2)}`;
      }
      return `${y - 1}-${String(y).slice(-2)}`;
    }
  }
  return getCurrentFinancialYear(normalizedStart);
}

export function getCurrentFinancialYear(startMonth: number = 4): string {
  const normalizedStart = Math.min(12, Math.max(1, Number(startMonth) || 4));
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1; // 1-12
  if (normalizedStart === 1) {
    return `${year}`;
  }
  if (month >= normalizedStart) {
    return `${year}-${(year + 1).toString().slice(-2)}`;
  }
  return `${year - 1}-${year.toString().slice(-2)}`;
}

export function getMonthSequenceForFY(startMonth: number = 4): string[] {
  const ALL_MONTHS = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  const idx = Math.min(12, Math.max(1, Number(startMonth) || 4)) - 1;
  return [...ALL_MONTHS.slice(idx), ...ALL_MONTHS.slice(0, idx)];
}

export function getFinancialYearRangeLabel(fy: string, startMonth: number = 4): string {
  const normalizedStart = Math.min(12, Math.max(1, Number(startMonth) || 4));
  const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const startYear = parseInt(String(fy || '').split('-')[0], 10);
  if (Number.isNaN(startYear)) return '';
  if (normalizedStart === 1) {
    return `Jan ${startYear} – Dec ${startYear}`;
  }
  const endMonthIdx = (normalizedStart - 2 + 12) % 12;
  const endYear = normalizedStart === 1 ? startYear : startYear + 1;
  return `${SHORT_MONTHS[normalizedStart - 1]} ${startYear} – ${SHORT_MONTHS[endMonthIdx]} ${endYear}`;
}

export function getFinancialYearsList(startYear: number = 2024, startMonth: number = 4): string[] {
  const currentFY = getCurrentFinancialYear(startMonth);
  const [currentStartYearStr] = currentFY.split('-');
  const currentStartYear = parseInt(currentStartYearStr, 10);
  const normalizedStart = Math.min(12, Math.max(1, Number(startMonth) || 4));

  const years: string[] = [];
  for (let y = startYear; y <= currentStartYear; y++) {
    if (normalizedStart === 1) {
      years.push(`${y}`);
    } else {
      years.push(`${y}-${(y + 1).toString().slice(-2)}`);
    }
  }
  return years;
}

export interface PHDYResolution {
  id: string;
  title: string;
  resolution_date: string;
  summary: string;
  passed_by: string;
  status: 'Approved' | 'Executed' | 'Pending' | string;
  approved_budget?: number;
  created_at?: string;
}

export interface PHDYFundTransaction {
  id: string;
  date: string;
  name: string; // Contributor or Payee name
  type: 'Credit' | 'Debit' | string; // Credit = Inflow, Debit = Outflow
  amount: number;
  purpose: string;
  category?: string;
  mode?: string; // UPI, Cash, Bank Transfer, PhonePe, GPay
  receiptUrl?: string; // Bill / Voucher / Screenshot link
  voucherNo?: string; // Official Voucher / Bill No.
  resolutionId?: string; // Linked Resolution ID (e.g. RES-2025-01)
  resolutionTitle?: string; // Linked Resolution Title / Summary
  financialYear?: string; // e.g. 2025-26
  notes?: string;
  createdBy?: string;
  createdAt?: string;
  balanceAfter?: number;
  raw?: any;
}


