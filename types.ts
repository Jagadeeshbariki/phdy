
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

export function getCurrentFinancialYear(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth(); // 0-indexed, April is 3
  if (month >= 3) {
    return `${year}-${(year + 1).toString().slice(-2)}`;
  } else {
    return `${year - 1}-${year.toString().slice(-2)}`;
  }
}

export function getFinancialYearsList(startYear: number = 2024): string[] {
  const currentFY = getCurrentFinancialYear();
  const [currentStartYearStr] = currentFY.split('-');
  const currentStartYear = parseInt(currentStartYearStr, 10);
  
  const years: string[] = [];
  // Only include years up to the current financial year
  for (let y = startYear; y <= currentStartYear; y++) {
    years.push(`${y}-${(y + 1).toString().slice(-2)}`);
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


