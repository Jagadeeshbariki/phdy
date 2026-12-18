import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { LoggedInUser, Page } from '../App';
import {
  PHDYFundTransaction,
  PHDYResolution,
  getCurrentFinancialYear,
  getFinancialYearForDate,
  getLocalDateISO,
} from '../types';
import { INITIAL_PHDY_FUNDS, PHDY_INTERNAL_RESOLUTIONS, PHDY_INTERNAL_ASSETS } from '../PHDYFundsData';
import {
  Wallet,
  ArrowUpRight,
  ArrowDownRight,
  Search,
  RefreshCw,
  Download,
  Plus,
  FileText,
  Layers,
  BookOpen,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  X,
  Building2,
  User,
  Lock,
  ShieldCheck,
  KeyRound,
  LogOut,
  Trash2,
  Camera,
  Receipt,
  Edit3,
  Database,
  Eye,
  Upload,
  Users,
  FileCheck2
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area
} from 'recharts';
import CameraModal from '../components/CameraModal';
import { isSupabaseConfigured, phdyFundsService, supabase, membershipService, invalidateActiveMembersCache } from '../lib/supabaseClient';
import { useAuth } from '../src/auth/AuthProvider';

const CLOUDINARY_CLOUD_NAME = 'dbohmpxko';
const CLOUDINARY_UPLOAD_PRESET = 'phdy_website';
const CACHE_KEY = 'phdy_internal_funds_cache_v3';
const RESOLUTIONS_CACHE_KEY = 'phdy_internal_resolutions_cache_v1';

interface PHDYInternalPageProps {
  onNavigate: (page: Page) => void;
  loggedInUser: LoggedInUser | null;
  onLoginSuccess?: (user: LoggedInUser) => void;
  onLogout?: () => void;
}

type InternalSubsection = 'funds' | 'resolutions' | 'assets' | 'guidelines';
type FundsTab = 'transactions' | 'withdrawals' | 'member_summary' | 'analytics';

const isSafeHttpUrl = (url?: string): boolean => {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

const csvSafeCell = (val: string | number | undefined | null): string => {
  const s = String(val ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${neutralized.replace(/"/g, '""')}"`;
};

const formatINR = (amount: number): string => {
  return `₹${(Number(amount) || 0).toLocaleString('en-IN')}`;
};

const PHDYInternalPage: React.FC<PHDYInternalPageProps> = ({
  onNavigate,
  loggedInUser,
  onLoginSuccess,
  onLogout
}) => {
  const { isAdmin: authIsAdmin, user: authUser, profile: authProfile, membership: authMembership } = useAuth();

  const roleLower = String(loggedInUser?.role || '').toLowerCase();
  const isAdmin = Boolean(
    authIsAdmin ||
    (loggedInUser && (roleLower === 'admin' || roleLower === 'super_admin'))
  );
  const isAuthorized = Boolean(
    isAdmin ||
    (loggedInUser &&
      (roleLower === 'phdy_member' ||
        roleLower === 'member' ||
        roleLower === 'treasurer' ||
        roleLower === 'tressurer'))
  );
  const canAccessFunds = isAdmin;
  const canManageFunds = isAdmin;

  const [activeSubsection, setActiveSubsection] = useState<InternalSubsection>(() =>
    isAdmin ? 'funds' : 'resolutions'
  );

  // Enforce non-admin restriction: PHDY Funds is strictly hidden/blocked for all non-admins
  useEffect(() => {
    if (!canAccessFunds && activeSubsection === 'funds') {
      setActiveSubsection('resolutions');
    }
  }, [canAccessFunds, activeSubsection]);

  const [funds, setFunds] = useState<PHDYFundTransaction[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem(CACHE_KEY);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch {}
    }
    return INITIAL_PHDY_FUNDS;
  });

  const [resolutions, setResolutions] = useState<PHDYResolution[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem(RESOLUTIONS_CACHE_KEY);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch {}
    }
    return PHDY_INTERNAL_RESOLUTIONS.map((r) => ({
      id: r.id,
      title: r.title,
      resolution_date: r.date,
      summary: r.summary,
      passed_by: r.passedBy,
      status: r.status
    }));
  });

  const [activeMembers, setActiveMembers] = useState<any[]>([]);
  const [schemaReady, setSchemaReady] = useState<{ fundsReady: boolean; resolutionsReady: boolean }>({
    fundsReady: true,
    resolutionsReady: true
  });
  const [realtimeConnected, setRealtimeConnected] = useState<boolean>(false);
  const [dataSourceLabel, setDataSourceLabel] = useState<'supabase' | 'baseline'>('baseline');
  const [isSeedingDb, setIsSeedingDb] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'All' | 'Credit' | 'Debit'>('All');
  const [filterMonth, setFilterMonth] = useState<string>('All');
  const [filterAmountStatus, setFilterAmountStatus] = useState<'paid_only' | 'all' | 'zero_only'>('paid_only');
  const [fundViewTab, setFundViewTab] = useState<FundsTab>('transactions');
  const [lastSyncTime, setLastSyncTime] = useState<string>('Just now');

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingTxnId, setEditingTxnId] = useState<string | null>(null);
  const [isCameraModalOpen, setIsCameraModalOpen] = useState(false);
  const [userProfile, setUserProfile] = useState<any>(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);

  // Proof / Bill & Resolution Inspection Modals
  const [previewBillTxn, setPreviewBillTxn] = useState<PHDYFundTransaction | null>(null);
  const [previewResolution, setPreviewResolution] = useState<PHDYResolution | null>(null);

  // Add Resolution Modal
  const [isAddResolutionOpen, setIsAddResolutionOpen] = useState(false);
  const [resolutionForm, setResolutionForm] = useState({
    id: '',
    title: '',
    resolution_date: getLocalDateISO(),
    summary: '',
    passed_by: 'General Body & Executive Committee',
    status: 'Approved',
    approved_budget: ''
  });
  const [resolutionSubmitting, setResolutionSubmitting] = useState(false);
  const [resolutionError, setResolutionError] = useState('');

  // Add/Edit Transaction Form State
  const [formState, setFormState] = useState(() => {
    const today = getLocalDateISO();
    return {
      date: today,
      name: '',
      type: 'Credit',
      amount: '',
      purpose: '',
      category: 'Monthly Dues',
      mode: 'UPI',
      voucherNo: '',
      resolutionId: '',
      resolutionTitle: '',
      financialYear: getFinancialYearForDate(today),
      notes: '',
      billLink: ''
    };
  });
  const [formFile, setFormFile] = useState<File | null>(null);
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formSuccess, setFormSuccess] = useState('');
  const [formError, setFormError] = useState('');

  // Member Login Gate States
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const handleMemberLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setIsLoggingIn(true);
    try {
      const emailLower = loginEmail.trim().toLowerCase();
      const pass = loginPassword;

      if (isSupabaseConfigured()) {
        try {
          const { data, error } = await supabase.auth.signInWithPassword({
            email: emailLower,
            password: pass
          });
          if (!error && data?.user) {
            const { data: prof } = await supabase
              .from('profiles')
              .select('is_admin, status')
              .eq('id', data.user.id)
              .maybeSingle();

            if (prof?.status === 'blocked') {
              await supabase.auth.signOut();
              throw new Error('Your account access has been revoked by an administrator.');
            }

            const isDesignated =
              emailLower === 'vyomanautjagadeesh@gmail.com' || emailLower === 'admin@phdy.org';
            const role =
              prof?.is_admin || isDesignated
                ? 'admin'
                : data.user.user_metadata?.role || 'phdy_member';
            const rLower = String(role).toLowerCase();
            if (rLower === 'admin' || rLower === 'phdy_member' || rLower === 'treasurer' || rLower === 'tressurer') {
              if (onLoginSuccess) {
                onLoginSuccess({ email: data.user.email || emailLower, role });
              }
              setIsLoggingIn(false);
              return;
            } else {
              setLoginError(
                'Access denied. Your account is registered, but pending Administrator approval as a verified PHDY Member.'
              );
              setIsLoggingIn(false);
              return;
            }
          }
        } catch (authErr: any) {
          if (authErr?.message?.includes('revoked')) throw authErr;
          console.warn('[Supabase Auth] Login notice:', authErr);
        }
      }

      const savedUsers: any[] = JSON.parse(localStorage.getItem('phdy_registered_users_list') || '[]');
      const found = savedUsers.find((u) => String(u.email || '').toLowerCase().trim() === emailLower);

      if (found) {
        if (found.status === 'Pending Approval') {
          throw new Error('Your account is currently pending Administrator approval. Please contact the Admin.');
        }
        if (found.password && found.password !== pass) {
          throw new Error('Incorrect password. Please verify your password.');
        }
        const role = String(found.role || 'user').toLowerCase();
        if (role === 'admin' || role === 'phdy_member' || role === 'treasurer' || role === 'tressurer') {
          if (onLoginSuccess) {
            onLoginSuccess({ email: emailLower, role: found.role });
          }
          setIsLoggingIn(false);
          return;
        } else {
          throw new Error('Access restricted. Your account is not approved for PHDY Internal access.');
        }
      }

      throw new Error('Invalid credentials or account not approved for PHDY Internal access.');
    } catch (err: any) {
      setLoginError(err.message || 'Authentication failed.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const fetchAllAccountingData = useCallback(async (showSyncIndicator = false) => {
    if (showSyncIndicator) setIsSyncing(true);
    else setIsLoading(true);

    try {
      if (isSupabaseConfigured()) {
        const [txRes, resRes, membersRes] = await Promise.all([
          canAccessFunds ? phdyFundsService.getTransactions() : Promise.resolve({ rows: null, tableExists: false }),
          phdyFundsService.getResolutions(),
          membershipService.getActiveMembers()
        ]);

        if (Array.isArray(membersRes)) {
          setActiveMembers(membersRes);
        }

        if (resRes.tableExists) {
          setSchemaReady((prev) => ({ ...prev, resolutionsReady: true }));
          if (resRes.rows && resRes.rows.length > 0) {
            const mappedRes: PHDYResolution[] = resRes.rows.map((r: any) => ({
              id: r.id,
              title: r.title,
              resolution_date: r.resolution_date,
              summary: r.summary,
              passed_by: r.passed_by || 'Executive Committee',
              status: r.status || 'Approved',
              approved_budget: r.approved_budget ? Number(r.approved_budget) : undefined,
              created_at: r.created_at
            }));
            setResolutions(mappedRes);
            try {
              localStorage.setItem(RESOLUTIONS_CACHE_KEY, JSON.stringify(mappedRes));
            } catch {}
          }
        } else {
          setSchemaReady((prev) => ({ ...prev, resolutionsReady: false }));
        }

        if (canAccessFunds) {
          if (txRes.tableExists) {
            setSchemaReady((prev) => ({ ...prev, fundsReady: true }));
            if (txRes.rows && txRes.rows.length > 0) {
              const mappedFunds: PHDYFundTransaction[] = txRes.rows.map((row: any) => ({
                id: row.id,
                date: row.transaction_date,
                name: row.contributor_or_payee,
                type: row.type,
                amount: Number(row.amount) || 0,
                purpose: row.purpose || '',
                category: row.category || 'General',
                mode: row.payment_mode || 'UPI',
                receiptUrl: row.receipt_voucher_url || '',
                voucherNo: row.voucher_no || '',
                resolutionId: row.resolution_id || '',
                resolutionTitle: row.resolution_title || '',
                financialYear:
                  row.transaction_date && /^\d{4}-\d{2}-\d{2}/.test(String(row.transaction_date))
                    ? getFinancialYearForDate(row.transaction_date)
                    : row.financial_year || getCurrentFinancialYear(),
                notes: row.notes || '',
                createdBy: row.created_by || '',
                createdAt: row.created_at || '',
                balanceAfter: row.balance_after ? Number(row.balance_after) : undefined
              }));
              setFunds(mappedFunds);
              setDataSourceLabel('supabase');
              setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
              try {
                localStorage.setItem(CACHE_KEY, JSON.stringify(mappedFunds));
              } catch {}
              return;
            } else {
              // Table exists in Supabase but has 0 rows yet
              setDataSourceLabel('baseline');
            }
          } else {
            setSchemaReady((prev) => ({ ...prev, fundsReady: false }));
            setDataSourceLabel('baseline');
          }
        }
      }

      // Local cache / initial baseline fallback
      if (canAccessFunds) {
        try {
          const cached = localStorage.getItem(CACHE_KEY);
          if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed) && parsed.length > 0) {
              setFunds(parsed);
            } else {
              setFunds(INITIAL_PHDY_FUNDS);
            }
          } else {
            setFunds(INITIAL_PHDY_FUNDS);
          }
        } catch {
          setFunds(INITIAL_PHDY_FUNDS);
        }
      }
      setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    } finally {
      setIsLoading(false);
      setIsSyncing(false);
    }
  }, [canAccessFunds]);

  const fetchUserProfile = useCallback(async () => {
    const emailLower = (loggedInUser?.email || authUser?.email || '').toLowerCase();
    const currentUserId = authUser?.id || '';
    try {
      if (isSupabaseConfigured()) {
        const members = await membershipService.getActiveMembers();
        if (members && Array.isArray(members)) {
          const current = members.find(
            (m: any) =>
              (currentUserId && m.user_id === currentUserId) ||
              (emailLower && String(m.email || m.Email || '').toLowerCase() === emailLower)
          );
          if (current) {
            setUserProfile(current);
            return;
          }
        }
      }
      if (authMembership || authProfile) {
        setUserProfile({
          name: authMembership?.full_name || authProfile?.full_name || '',
          email: authProfile?.email || emailLower,
          photo_url: authMembership?.photo_url || '',
          membership_number: authMembership?.membership_number || '',
          role: authMembership?.role || (authIsAdmin ? 'Administrator' : 'PHDY Member')
        });
      }
    } catch {}
  }, [loggedInUser?.email, authUser?.id, authUser?.email, authMembership, authProfile, authIsAdmin]);

  useEffect(() => {
    if (!isAuthorized) return;
    fetchAllAccountingData();
    fetchUserProfile();

    if (isSupabaseConfigured()) {
      setRealtimeConnected(true);
      const unsubscribe = phdyFundsService.subscribeToRealtime((table) => {
        if (table === 'members') {
          invalidateActiveMembersCache();
          fetchUserProfile();
        }
        fetchAllAccountingData(true);
      });
      return () => {
        setRealtimeConnected(false);
        unsubscribe();
      };
    }
  }, [isAuthorized, fetchAllAccountingData, fetchUserProfile]);

  // Seed baseline contributions & resolutions into Supabase once tables exist
  const handleSeedBaselineToSupabase = async () => {
    if (!canManageFunds) return;
    setIsSeedingDb(true);
    try {
      const status = await phdyFundsService.checkSchemaReady();
      if (!status.fundsReady || !status.resolutionsReady) {
        alert(
          'Please create the Supabase tables first by clicking "Open Database Setup" -> SQL Schema Helper and running the script in Supabase SQL Editor.'
        );
        return;
      }

      for (const res of resolutions) {
        await phdyFundsService.upsertResolution({
          id: res.id,
          title: res.title,
          resolution_date: res.resolution_date,
          summary: res.summary,
          passed_by: res.passed_by,
          status: res.status,
          approved_budget: res.approved_budget
        });
      }

      const payload = funds.map((f) => ({
        id: f.id,
        transaction_date: f.date || getLocalDateISO(),
        contributor_or_payee: f.name,
        type: (String(f.type || '').toLowerCase() === 'debit' ? 'Debit' : 'Credit') as 'Credit' | 'Debit',
        amount: Number(f.amount) || 0,
        purpose: f.purpose || 'PHDY Contribution',
        category: f.category || 'General',
        payment_mode: f.mode || 'UPI',
        receipt_voucher_url: f.receiptUrl || '',
        voucher_no: f.voucherNo || f.id,
        resolution_id: f.resolutionId || '',
        resolution_title: f.resolutionTitle || '',
        financial_year:
          f.date && /^\d{4}-\d{2}-\d{2}/.test(String(f.date))
            ? getFinancialYearForDate(f.date)
            : f.financialYear || getCurrentFinancialYear(),
        notes: f.notes || ''
      }));

      await phdyFundsService.seedTransactions(payload);
      await fetchAllAccountingData(true);
    } catch (err: any) {
      alert(`Failed to migrate records to Supabase: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsSeedingDb(false);
    }
  };

  // Unique months / dates for filtering
  const availableMonths = useMemo(() => {
    const months = new Set<string>();
    funds.forEach((f) => {
      if (f.date && f.date.trim()) {
        months.add(f.date.trim());
      }
    });
    const standardMonthOrder = [
      'October',
      'November',
      'December',
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September'
    ];
    return Array.from(months).sort((a, b) => {
      const idxA = standardMonthOrder.indexOf(a);
      const idxB = standardMonthOrder.indexOf(b);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return b.localeCompare(a);
    });
  }, [funds]);

  const filteredFunds = useMemo(() => {
    const q = String(searchQuery || '').trim().toLowerCase();
    const typeFilter = String(filterType || 'All').toLowerCase();
    const monthFilter = String(filterMonth || 'All').toLowerCase();

    return funds.filter((f) => {
      if (!f) return false;
      const name = String(f.name || '').toLowerCase();
      const purpose = String(f.purpose || '').toLowerCase();
      const category = String(f.category || '').toLowerCase();
      const mode = String(f.mode || '').toLowerCase();
      const date = String(f.date || '').toLowerCase();
      const id = String(f.id || '').toLowerCase();
      const voucher = String(f.voucherNo || '').toLowerCase();
      const resId = String(f.resolutionId || '').toLowerCase();
      const resTitle = String(f.resolutionTitle || '').toLowerCase();
      const fType = String(f.type || '').toLowerCase();

      const matchesSearch =
        !q ||
        name.includes(q) ||
        purpose.includes(q) ||
        category.includes(q) ||
        mode.includes(q) ||
        date.includes(q) ||
        id.includes(q) ||
        voucher.includes(q) ||
        resId.includes(q) ||
        resTitle.includes(q);

      const matchesType = typeFilter === 'all' || fType === typeFilter;
      const matchesMonth = monthFilter === 'all' || date === monthFilter;
      const matchesAmountStatus =
        filterAmountStatus === 'all' ||
        (filterAmountStatus === 'paid_only' && f.amount > 0) ||
        (filterAmountStatus === 'zero_only' && f.amount === 0);

      return matchesSearch && matchesType && matchesMonth && matchesAmountStatus;
    });
  }, [funds, searchQuery, filterType, filterMonth, filterAmountStatus]);

  // Dedicated Withdrawal / Expense Audit List (for "how much withdrawn, for what, bill & resolution")
  const withdrawalsList = useMemo(() => {
    const q = String(searchQuery || '').trim().toLowerCase();
    return funds
      .filter((f) => String(f?.type || '').toLowerCase() === 'debit')
      .filter((f) => {
        if (!q) return true;
        return (
          String(f.name || '').toLowerCase().includes(q) ||
          String(f.purpose || '').toLowerCase().includes(q) ||
          String(f.category || '').toLowerCase().includes(q) ||
          String(f.voucherNo || f.id || '').toLowerCase().includes(q) ||
          String(f.resolutionId || '').toLowerCase().includes(q) ||
          String(f.resolutionTitle || '').toLowerCase().includes(q)
        );
      });
  }, [funds, searchQuery]);

  // Group Members Contribution Details: merges Supabase active members + all Credit transactions
  const memberLedger = useMemo(() => {
    const memberMap = new Map<
      string,
      {
        key: string;
        name: string;
        membershipNumber: string;
        phone: string;
        role: string;
        totalContributed: number;
        paidRecords: { id: string; month: string; amount: number; mode: string; receiptUrl?: string }[];
        zeroMonthsCount: number;
        totalEntries: number;
        lastMode: string;
      }
    >();

    // Seed approved Supabase members first so new members appear even before first contribution
    activeMembers.forEach((m) => {
      const mName = String(m.name || m.full_name || '').trim();
      if (!mName) return;
      const key = mName.toLowerCase();
      memberMap.set(key, {
        key,
        name: mName,
        membershipNumber: m.membership_number || '',
        phone: m.mobile || m.phone || '',
        role: m.role || 'PHDY Member',
        totalContributed: 0,
        paidRecords: [],
        zeroMonthsCount: 0,
        totalEntries: 0,
        lastMode: '—'
      });
    });

    funds.forEach((f) => {
      if (!f) return;
      const t = String(f.type || '').toLowerCase();
      if (t !== 'credit' && t !== 'income') return;

      const memberName = String(f.name || 'General Youth Fund').trim();
      const key = memberName.toLowerCase();
      if (!memberMap.has(key)) {
        memberMap.set(key, {
          key,
          name: memberName,
          membershipNumber: '',
          phone: '',
          role: 'Contributor',
          totalContributed: 0,
          paidRecords: [],
          zeroMonthsCount: 0,
          totalEntries: 0,
          lastMode: f.mode || 'UPI'
        });
      }
      const rec = memberMap.get(key)!;
      rec.totalEntries += 1;
      if (f.amount > 0) {
        rec.totalContributed += f.amount;
        rec.lastMode = f.mode || rec.lastMode || 'UPI';
        rec.paidRecords.push({
          id: f.id,
          month: String(f.date || ''),
          amount: f.amount,
          mode: f.mode || 'UPI',
          receiptUrl: f.receiptUrl
        });
      } else {
        rec.zeroMonthsCount += 1;
      }
    });

    const list = Array.from(memberMap.values());
    const q = String(searchQuery || '').trim().toLowerCase();
    const filtered = q
      ? list.filter(
          (m) =>
            m.name.toLowerCase().includes(q) ||
            m.membershipNumber.toLowerCase().includes(q) ||
            m.phone.toLowerCase().includes(q)
        )
      : list;
    return filtered.sort((a, b) => b.totalContributed - a.totalContributed);
  }, [funds, activeMembers, searchQuery]);

  // Financial Metrics
  const {
    totalInflow,
    totalOutflow,
    netBalance,
    paidRecordsCount,
    totalRecordsCount,
    membersCount,
    withdrawalsCount,
    withdrawalsWithBillCount,
    withdrawalsWithResCount
  } = useMemo(() => {
    let inflow = 0;
    let outflow = 0;
    let paidCount = 0;
    let wCount = 0;
    let wBills = 0;
    let wRes = 0;
    const uniqueContributors = new Set<string>();

    funds.forEach((f) => {
      if (!f) return;
      const t = String(f.type || '').toLowerCase();
      if (f.amount > 0) paidCount++;

      if (t === 'credit' || t === 'income') {
        if (f.name && String(f.name).trim()) uniqueContributors.add(String(f.name).trim().toLowerCase());
        inflow += Number(f.amount) || 0;
      } else {
        outflow += Number(f.amount) || 0;
        wCount++;
        if (f.receiptUrl && isSafeHttpUrl(f.receiptUrl)) wBills++;
        if (f.resolutionId && f.resolutionId.trim()) wRes++;
      }
    });

    activeMembers.forEach((m) => {
      if (m.name) uniqueContributors.add(String(m.name).trim().toLowerCase());
    });

    return {
      totalInflow: inflow,
      totalOutflow: outflow,
      netBalance: inflow - outflow,
      paidRecordsCount: paidCount,
      totalRecordsCount: funds.length,
      membersCount: uniqueContributors.size,
      withdrawalsCount: wCount,
      withdrawalsWithBillCount: wBills,
      withdrawalsWithResCount: wRes
    };
  }, [funds, activeMembers]);

  // Chart Data
  const chartData = useMemo(() => {
    const months = [
      'October',
      'November',
      'December',
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September'
    ];
    const dataMap = new Map<string, { month: string; inflow: number; outflow: number; activities: number }>();
    months.forEach((m) => dataMap.set(m, { month: m, inflow: 0, outflow: 0, activities: 0 }));

    funds.forEach((f) => {
      if (!f || !f.date) return;
      let monthKey = f.date.trim();
      if (!dataMap.has(monthKey) && monthKey.includes('-')) {
        try {
          const dateObj = new Date(monthKey);
          if (!isNaN(dateObj.getTime())) {
            monthKey = dateObj.toLocaleString('en-US', { month: 'long' });
          }
        } catch {}
      }
      const d = dataMap.get(monthKey);
      if (!d) return;
      const type = String(f.type || '').toLowerCase();
      if (type === 'credit' || type === 'income') {
        d.inflow += Number(f.amount) || 0;
      } else {
        d.outflow += Number(f.amount) || 0;
        d.activities += 1;
      }
    });

    return Array.from(dataMap.values());
  }, [funds]);

  const categoryChartData = useMemo(() => {
    const catMap = new Map<string, { category: string; credit: number; debit: number }>();
    funds.forEach((f) => {
      if (!f || !f.amount) return;
      const cat = (f.category || 'General').trim();
      if (!catMap.has(cat)) catMap.set(cat, { category: cat, credit: 0, debit: 0 });
      const entry = catMap.get(cat)!;
      if (String(f.type).toLowerCase() === 'debit') entry.debit += f.amount;
      else entry.credit += f.amount;
    });
    return Array.from(catMap.values()).slice(0, 8);
  }, [funds]);

  // Upload file to Cloudinary fallback
  const uploadReceiptToCloudinary = async (file: File): Promise<string> => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
    const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/auto/upload`, {
      method: 'POST',
      body: formData
    });
    if (!res.ok) throw new Error('Receipt upload failed');
    const json = await res.json();
    return json.secure_url;
  };

  const openAddTransactionModal = (prefill?: Partial<typeof formState>, editTxn?: PHDYFundTransaction) => {
    setFormError('');
    setFormSuccess('');
    setFormFile(null);
    if (editTxn) {
      const editDate = editTxn.date || getLocalDateISO();
      const derivedEditFY = /^\d{4}-\d{2}-\d{2}/.test(String(editDate))
        ? getFinancialYearForDate(editDate)
        : editTxn.financialYear || getCurrentFinancialYear();
      setEditingTxnId(editTxn.id);
      setFormState({
        date: editDate,
        name: editTxn.name || '',
        type: editTxn.type === 'Debit' ? 'Debit' : 'Credit',
        amount: String(editTxn.amount ?? ''),
        purpose: editTxn.purpose || '',
        category: editTxn.category || (editTxn.type === 'Debit' ? 'Village Welfare' : 'Monthly Dues'),
        mode: editTxn.mode || 'UPI',
        voucherNo: editTxn.voucherNo || editTxn.id,
        resolutionId: editTxn.resolutionId || '',
        resolutionTitle: editTxn.resolutionTitle || '',
        financialYear: derivedEditFY,
        notes: editTxn.notes || '',
        billLink: editTxn.receiptUrl || ''
      });
    } else {
      const today = prefill?.date || getLocalDateISO();
      setEditingTxnId(null);
      setFormState({
        date: today,
        name: '',
        type: 'Credit',
        amount: '',
        purpose: '',
        category: prefill?.type === 'Debit' ? 'Village Welfare' : 'Monthly Dues',
        mode: 'UPI',
        voucherNo: `VCH-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
        resolutionId: '',
        resolutionTitle: '',
        financialYear: getFinancialYearForDate(today),
        notes: '',
        billLink: '',
        ...prefill
      });
    }
    setIsAddModalOpen(true);
  };

  const handleAddTransactionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageFunds) {
      return setFormError('Unauthorized: Only Administrators can manage PHDY Funds.');
    }
    if (!formState.name.trim()) return setFormError('Contributor / Payee name is required.');
    if (!formState.amount || isNaN(Number(formState.amount)) || Number(formState.amount) <= 0) {
      return setFormError('Please enter a valid positive amount.');
    }
    if (!formState.purpose.trim()) return setFormError('Purpose or description is required.');

    if (formState.billLink.trim() && !isSafeHttpUrl(formState.billLink)) {
      return setFormError('Bill / Receipt URL must start with https:// or http://');
    }

    setFormSubmitting(true);
    setFormError('');
    setFormSuccess('');

    try {
      let receiptUrl = formState.billLink.trim();

      if (formFile) {
        if (isSupabaseConfigured()) {
          const supabaseReceipt = await phdyFundsService.uploadReceipt(formFile);
          if (supabaseReceipt) receiptUrl = supabaseReceipt;
        }
        if (!receiptUrl) {
          receiptUrl = await uploadReceiptToCloudinary(formFile);
        }
      }

      const matchedRes = resolutions.find((r) => r.id === formState.resolutionId);
      const resolvedTitle = formState.resolutionTitle.trim() || matchedRes?.title || '';
      const txnId = editingTxnId || `FND-${Date.now().toString().slice(-6)}`;

      const derivedFY = /^\d{4}-\d{2}-\d{2}/.test(String(formState.date))
        ? getFinancialYearForDate(formState.date)
        : formState.financialYear || getCurrentFinancialYear();

      const newTxn: PHDYFundTransaction = {
        id: txnId,
        date: formState.date,
        name: formState.name.trim(),
        type: formState.type === 'Debit' ? 'Debit' : 'Credit',
        amount: Number(formState.amount),
        purpose: formState.purpose.trim(),
        category: formState.category,
        mode: formState.mode,
        receiptUrl,
        voucherNo: formState.voucherNo.trim() || txnId,
        resolutionId: formState.resolutionId.trim(),
        resolutionTitle: resolvedTitle,
        financialYear: derivedFY,
        notes: formState.notes.trim(),
        createdBy: authUser?.email || loggedInUser?.email || 'admin'
      };

      let savedToSupabase = false;
      if (isSupabaseConfigured()) {
        try {
          await phdyFundsService.addTransaction({
            id: newTxn.id,
            transaction_date: newTxn.date,
            contributor_or_payee: newTxn.name,
            type: newTxn.type === 'Debit' ? 'Debit' : 'Credit',
            amount: newTxn.amount,
            purpose: newTxn.purpose,
            category: newTxn.category || 'General',
            payment_mode: newTxn.mode || 'UPI',
            receipt_voucher_url: newTxn.receiptUrl || '',
            voucher_no: newTxn.voucherNo || newTxn.id,
            resolution_id: newTxn.resolutionId || '',
            resolution_title: newTxn.resolutionTitle || '',
            financial_year: newTxn.financialYear || getCurrentFinancialYear(),
            notes: newTxn.notes || '',
            created_by: newTxn.createdBy || 'admin'
          });
          savedToSupabase = true;
          setDataSourceLabel('supabase');
        } catch (err: any) {
          console.warn('[Supabase] Transaction save warning:', err?.message);
          setFormError(`Database warning: ${err?.message || 'Check Supabase schema setup.'}`);
        }
      }

      const updated = editingTxnId
        ? funds.map((f) => (f.id === editingTxnId ? newTxn : f))
        : [newTxn, ...funds];
      setFunds(updated);
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(updated));
      } catch {}

      setFormSuccess(
        savedToSupabase
          ? editingTxnId
            ? 'Transaction updated in Supabase!'
            : 'Transaction recorded in Supabase!'
          : 'Transaction saved locally (run Supabase SQL setup to persist to DB).'
      );

      setTimeout(() => {
        setIsAddModalOpen(false);
        setFormSuccess('');
        setEditingTxnId(null);
      }, 900);
    } catch (err: any) {
      setFormError(err.message || 'Failed to record transaction.');
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleDeleteFund = async (txn: PHDYFundTransaction) => {
    if (!canManageFunds) return;
    if (!window.confirm(`Delete "${txn.name}" (${formatINR(txn.amount)}) from the ledger?`)) return;

    if (isSupabaseConfigured() && txn.id) {
      try {
        await phdyFundsService.deleteTransaction(txn.id);
      } catch (err: any) {
        console.warn('[Supabase] Delete transaction notice:', err?.message);
      }
    }

    const updated = funds.filter((f) => f.id !== txn.id);
    setFunds(updated);
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(updated));
    } catch {}
  };

  const handleAddResolutionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    if (!resolutionForm.title.trim() || !resolutionForm.summary.trim()) {
      return setResolutionError('Title and resolution summary are required.');
    }
    setResolutionSubmitting(true);
    setResolutionError('');

    const newRes: PHDYResolution = {
      id:
        resolutionForm.id.trim() ||
        `RES-${new Date().getFullYear()}-${String(resolutions.length + 1).padStart(2, '0')}`,
      title: resolutionForm.title.trim(),
      resolution_date: resolutionForm.resolution_date,
      summary: resolutionForm.summary.trim(),
      passed_by: resolutionForm.passed_by.trim() || 'Executive Committee',
      status: resolutionForm.status || 'Approved',
      approved_budget: resolutionForm.approved_budget ? Number(resolutionForm.approved_budget) : undefined
    };

    try {
      if (isSupabaseConfigured()) {
        try {
          await phdyFundsService.upsertResolution({
            id: newRes.id,
            title: newRes.title,
            resolution_date: newRes.resolution_date,
            summary: newRes.summary,
            passed_by: newRes.passed_by,
            status: newRes.status,
            approved_budget: newRes.approved_budget
          });
        } catch (err: any) {
          console.warn('[Supabase] Resolution save notice:', err?.message);
        }
      }

      const updated = [newRes, ...resolutions.filter((r) => r.id !== newRes.id)];
      setResolutions(updated);
      try {
        localStorage.setItem(RESOLUTIONS_CACHE_KEY, JSON.stringify(updated));
      } catch {}

      setIsAddResolutionOpen(false);
      setResolutionForm({
        id: '',
        title: '',
        resolution_date: new Date().toISOString().split('T')[0],
        summary: '',
        passed_by: 'General Body & Executive Committee',
        status: 'Approved',
        approved_budget: ''
      });
    } catch (err: any) {
      setResolutionError(err?.message || 'Could not save resolution.');
    } finally {
      setResolutionSubmitting(false);
    }
  };

  const handleExportCSV = () => {
    const targetRows = fundViewTab === 'withdrawals' ? withdrawalsList : filteredFunds;
    const headers = [
      'ID',
      'Voucher No',
      'Date',
      'Name / Payee',
      'Type',
      'Amount (INR)',
      'Purpose',
      'Category',
      'Payment Mode',
      'Resolution ID',
      'Resolution Title',
      'Bill / Receipt URL'
    ];
    const rows = targetRows.map((f) => [
      csvSafeCell(f.id),
      csvSafeCell(f.voucherNo || f.id),
      csvSafeCell(f.date),
      csvSafeCell(f.name),
      csvSafeCell(f.type),
      f.amount,
      csvSafeCell(f.purpose),
      csvSafeCell(f.category || ''),
      csvSafeCell(f.mode || ''),
      csvSafeCell(f.resolutionId || ''),
      csvSafeCell(f.resolutionTitle || ''),
      csvSafeCell(f.receiptUrl || '')
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute(
      'download',
      `PHDY_${fundViewTab === 'withdrawals' ? 'Withdrawals_Audit' : 'Funds_Ledger'}_${
        new Date().toISOString().split('T')[0]
      }.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleCameraCapture = async (blob: Blob) => {
    try {
      setIsUploadingPhoto(true);
      const file = new File([blob], `profile_${Date.now()}.jpg`, { type: 'image/jpeg' });
      const photoUrl = await uploadReceiptToCloudinary(file);
      setUserProfile((prev: any) => ({ ...prev, ImageURL: photoUrl }));
    } catch {
      alert('Failed to update profile photo');
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  // Resolution statistics for linking
  const resolutionSpendMap = useMemo(() => {
    const map = new Map<string, { count: number; totalAmount: number }>();
    funds.forEach((f) => {
      if (f.resolutionId && String(f.type).toLowerCase() === 'debit') {
        const prev = map.get(f.resolutionId) || { count: 0, totalAmount: 0 };
        prev.count += 1;
        prev.totalAmount += Number(f.amount) || 0;
        map.set(f.resolutionId, prev);
      }
    });
    return map;
  }, [funds]);

  // ACCESS GATE FOR UNAUTHORIZED USERS
  if (!isAuthorized) {
    return (
      <div className="animate-fadeIn min-h-screen bg-slate-50 pb-20">
        <div className="bg-gradient-to-r from-orange-700 via-orange-600 to-amber-600 text-white pt-10 pb-24 px-4 border-b border-orange-500/30">
          <div className="max-w-7xl mx-auto text-center md:text-left">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-white/15 rounded-md text-white text-xs font-bold uppercase tracking-wider mb-3 border border-white/20">
              <Lock className="w-3.5 h-3.5 text-amber-200" />
              <span>PHDY Internal Portal · Restricted Section</span>
            </div>
            <h1 className="text-3xl md:text-5xl font-black tracking-tight text-white">
              Pedda Harivanam Youth Internal
            </h1>
            <p className="mt-2 text-orange-100 text-sm md:text-base max-w-2xl leading-relaxed">
              Verified member access to executive resolutions, community asset registers, and internal governance guidelines.
            </p>
          </div>
        </div>

        <div className="max-w-md mx-auto px-4 -mt-12">
          <div className="bg-white rounded-3xl p-8 md:p-10 shadow-xl border border-slate-200 relative overflow-hidden">
            <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 mb-5 mx-auto">
              <Lock className="w-7 h-7" />
            </div>

            <div className="text-center mb-7">
              <p className="text-[11px] font-bold uppercase tracking-widest text-amber-700">
                Members Only Access
              </p>
              <h2 className="text-2xl font-black text-slate-900 tracking-tight mt-1">
                PHDY Member Login
              </h2>
              <p className="text-xs text-slate-500 mt-2 leading-relaxed">
                Sign in with your approved <strong className="text-slate-700">PHDY</strong> account to view internal documents and resolutions.
              </p>
            </div>

            {loginError && (
              <div className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-red-500" />
                <div>
                  <p className="font-bold">Authentication Failed</p>
                  <p className="mt-0.5 text-[11px] text-red-600">{loginError}</p>
                </div>
              </div>
            )}

            <form onSubmit={handleMemberLogin} className="space-y-4">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Member Email Address
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    type="email"
                    placeholder="member@phdy.org"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    className="w-full pl-10 pr-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-medium outline-none focus:ring-2 focus:ring-orange-500 focus:bg-white transition-all"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    type="password"
                    placeholder="••••••••"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    className="w-full pl-10 pr-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-medium outline-none focus:ring-2 focus:ring-orange-500 focus:bg-white transition-all"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoggingIn}
                className="w-full py-3.5 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white rounded-xl font-bold uppercase tracking-wider text-xs transition-all flex items-center justify-center gap-2 mt-2"
              >
                {isLoggingIn ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Verifying Credentials...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    <span>Sign In to Internal Portal</span>
                  </>
                )}
              </button>
            </form>

            <div className="mt-6 pt-5 border-t border-slate-100 flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => onNavigate('login')}
                className="text-orange-600 hover:underline font-bold text-[11px]"
              >
                Account Sign In &rarr;
              </button>
              <button
                type="button"
                onClick={() => onNavigate('contact')}
                className="text-slate-500 hover:text-orange-600 font-bold text-[11px]"
              >
                Apply for Membership &rarr;
              </button>
            </div>

            <div className="mt-6 p-4 bg-slate-50 rounded-xl border border-slate-200">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-2 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-amber-600" />
                Included in Member Portal
              </h4>
              <ul className="text-[11px] text-slate-600 space-y-1.5 font-medium">
                <li>· <strong>Resolutions:</strong> General body meeting minutes</li>
                <li>· <strong>Asset Inventory:</strong> Sound systems, lighting &amp; sports kits</li>
                <li>· <strong>Rules &amp; Roles:</strong> Operating constitution &amp; governance</li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-fadeIn min-h-screen bg-slate-50 pb-24 lg:pb-20">
      <CameraModal
        isOpen={isCameraModalOpen}
        onClose={() => setIsCameraModalOpen(false)}
        onCapture={handleCameraCapture}
      />

      {/* Top Banner Header */}
      <div className="bg-gradient-to-r from-orange-700 via-orange-600 to-amber-600 text-white pt-6 pb-12 sm:pt-10 sm:pb-16 px-3 sm:px-4 border-b border-orange-500/30">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 sm:gap-6">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 bg-white/15 rounded-md text-white text-[11px] sm:text-xs font-bold uppercase tracking-wider mb-2.5 sm:mb-3 border border-white/20">
                <Building2 className="w-3.5 h-3.5 text-amber-200" />
                <span>PHDY Internal Portal</span>
              </div>
              <h1 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight text-white">
                Pedda Harivanam Youth Internal
              </h1>
              <p className="mt-1.5 text-orange-100 text-xs sm:text-sm max-w-2xl leading-relaxed">
                {canAccessFunds
                  ? 'Real-time Supabase accounting ledger, member contributions, withdrawal bills, resolutions, and village asset registers.'
                  : 'Verified member portal for executive resolutions, community assets, and governance rules.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Profile Chip */}
              <div className="flex items-center gap-2.5 bg-white/15 rounded-xl p-1.5 pr-3 border border-white/20">
                <div
                  onClick={() => setIsCameraModalOpen(true)}
                  className="relative group cursor-pointer"
                  title="Update photo"
                >
                  <div className="w-9 h-9 rounded-lg overflow-hidden bg-slate-800 border border-white/30 flex items-center justify-center">
                    {userProfile?.ImageURL || userProfile?.photo_url ? (
                      <img
                        src={userProfile.ImageURL || userProfile.photo_url}
                        alt="Profile"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <User className="w-5 h-5 text-white/60" />
                    )}
                  </div>
                  <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-lg">
                    <Camera className="w-3.5 h-3.5 text-white" />
                  </div>
                  {isUploadingPhoto && (
                    <div className="absolute inset-0 bg-black/60 flex items-center justify-center rounded-lg">
                      <RefreshCw className="w-3.5 h-3.5 text-white animate-spin" />
                    </div>
                  )}
                </div>

                <div>
                  <div className="flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-200" />
                    <span className="text-[10px] font-bold text-white/90 uppercase tracking-wider">
                      {isAdmin ? 'Administrator' : (userProfile?.role || 'Verified Member')}
                    </span>
                  </div>
                  <span className="text-xs font-semibold text-white truncate max-w-[150px] sm:max-w-[160px] block" title={loggedInUser?.email || authUser?.email || ''}>
                    {userProfile?.name || authMembership?.full_name || authProfile?.full_name || loggedInUser?.email || authUser?.email}
                  </span>
                </div>
              </div>

              {canAccessFunds && (
                <button
                  onClick={() => fetchAllAccountingData(true)}
                  disabled={isSyncing}
                  className="px-3.5 py-2 min-h-[40px] bg-white/15 hover:bg-white/25 text-white text-xs font-bold rounded-xl border border-white/20 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span>{isSyncing ? 'Syncing...' : 'Sync DB'}</span>
                </button>
              )}

              {canManageFunds && (
                <button
                  onClick={() => openAddTransactionModal()}
                  className="px-4 py-2 min-h-[40px] bg-white text-orange-700 hover:bg-orange-50 text-xs font-bold rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-sm"
                >
                  <Plus className="w-4 h-4" />
                  <span>Record Entry</span>
                </button>
              )}

              {onLogout && (
                <button
                  onClick={onLogout}
                  className="px-3 py-2 min-h-[40px] bg-white/10 hover:bg-red-600/80 text-white text-xs font-bold rounded-xl border border-white/20 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Main Container */}
      <div className="max-w-7xl mx-auto px-3 sm:px-4 -mt-6 sm:-mt-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
          {/* Sidebar */}
          <aside className="lg:col-span-3 bg-white rounded-2xl p-3 sm:p-4 border border-slate-200 shadow-sm lg:sticky lg:top-24 z-10">
            <div className="hidden lg:block pb-3 mb-3 border-b border-slate-100">
              <h2 className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
                Internal Sections
              </h2>
            </div>

            <nav className="flex lg:flex-col gap-1.5 overflow-x-auto no-scrollbar pb-0.5 lg:pb-0">
              {/* PHDY Funds — Strictly visible to Admin ONLY */}
              {canAccessFunds && (
                <button
                  onClick={() => setActiveSubsection('funds')}
                  className={`lg:w-full flex items-center justify-between gap-2 px-3 py-2.5 min-h-[42px] rounded-xl font-bold text-xs sm:text-sm transition-colors whitespace-nowrap shrink-0 ${
                    activeSubsection === 'funds'
                      ? 'bg-orange-600 text-white'
                      : 'text-slate-700 bg-slate-50 lg:bg-transparent hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Wallet className="w-4 h-4 shrink-0" />
                    <span>PHDY Funds</span>
                  </div>
                  <span
                    className={`hidden lg:inline text-[10px] font-bold uppercase tracking-wider ${
                      activeSubsection === 'funds' ? 'text-orange-100' : 'text-emerald-700'
                    }`}
                  >
                    Admin
                  </span>
                </button>
              )}

              <button
                onClick={() => onNavigate('finance')}
                className="lg:w-full flex items-center justify-between gap-2 px-3 py-2.5 min-h-[42px] rounded-xl font-bold text-xs sm:text-sm text-orange-700 bg-orange-50 hover:bg-orange-100 transition-colors whitespace-nowrap shrink-0"
              >
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>PHDY Finance</span>
                </div>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </button>

              <button
                onClick={() => setActiveSubsection('resolutions')}
                className={`lg:w-full flex items-center justify-between gap-2 px-3 py-2.5 min-h-[42px] rounded-xl font-bold text-xs sm:text-sm transition-colors whitespace-nowrap shrink-0 ${
                  activeSubsection === 'resolutions'
                    ? 'bg-orange-600 text-white'
                    : 'text-slate-700 bg-slate-50 lg:bg-transparent hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 shrink-0" />
                  <span>Resolutions</span>
                </div>
                <span
                  className={`text-xs font-mono ${
                    activeSubsection === 'resolutions' ? 'text-orange-100' : 'text-slate-400'
                  }`}
                >
                  {resolutions.length}
                </span>
              </button>

              <button
                onClick={() => setActiveSubsection('assets')}
                className={`lg:w-full flex items-center justify-between gap-2 px-3 py-2.5 min-h-[42px] rounded-xl font-bold text-xs sm:text-sm transition-colors whitespace-nowrap shrink-0 ${
                  activeSubsection === 'assets'
                    ? 'bg-orange-600 text-white'
                    : 'text-slate-700 bg-slate-50 lg:bg-transparent hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 shrink-0" />
                  <span>Assets &amp; Kits</span>
                </div>
                <span
                  className={`text-xs font-mono ${
                    activeSubsection === 'assets' ? 'text-orange-100' : 'text-slate-400'
                  }`}
                >
                  {PHDY_INTERNAL_ASSETS.length}
                </span>
              </button>

              <button
                onClick={() => setActiveSubsection('guidelines')}
                className={`lg:w-full flex items-center justify-between gap-2 px-3 py-2.5 min-h-[42px] rounded-xl font-bold text-xs sm:text-sm transition-colors whitespace-nowrap shrink-0 ${
                  activeSubsection === 'guidelines'
                    ? 'bg-orange-600 text-white'
                    : 'text-slate-700 bg-slate-50 lg:bg-transparent hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 shrink-0" />
                  <span>Rules &amp; Roles</span>
                </div>
              </button>
            </nav>

            {/* Quick Treasury Summary — Admin ONLY */}
            {canAccessFunds && (
              <div className="hidden lg:block mt-5 pt-4 border-t border-slate-100">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                  <span>Net Cash Balance</span>
                  <span className="text-emerald-700 font-semibold">
                    {dataSourceLabel === 'supabase' ? 'Supabase' : 'Baseline'}
                  </span>
                </div>
                <div className="text-2xl font-black text-slate-900 font-mono tabular-nums tracking-tight">
                  {formatINR(netBalance)}
                </div>
                <div className="mt-2.5 space-y-1 text-xs text-slate-600">
                  <div className="flex justify-between">
                    <span>Contributions</span>
                    <span className="font-mono tabular-nums font-bold text-emerald-700">
                      {formatINR(totalInflow)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Withdrawn</span>
                    <span className="font-mono tabular-nums font-bold text-rose-700">
                      {formatINR(totalOutflow)}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {isAdmin && (
              <div className="hidden lg:block mt-4 pt-3 border-t border-slate-100 text-center">
                <button
                  onClick={() => onNavigate('admin')}
                  className="text-xs text-orange-600 font-bold hover:underline"
                >
                  Open Admin Panel &rarr;
                </button>
              </div>
            )}
          </aside>

          {/* Main Content Area */}
          <main className="lg:col-span-9 space-y-6">
            {/* SUBSECTION 1: PHDY FUNDS (STRICTLY ADMIN ONLY) */}
            {activeSubsection === 'funds' && canAccessFunds && (
              <div className="space-y-6">
                {/* Schema Setup / Seed Notice if Supabase accounting tables do not exist yet */}
                {(!schemaReady.fundsReady || dataSourceLabel !== 'supabase') && (
                  <div className="bg-white rounded-2xl p-4 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <Database className="w-5 h-5 text-amber-600 mt-0.5 flex-shrink-0" />
                      <div>
                        <p className="text-xs font-bold text-slate-900">
                          {!schemaReady.fundsReady
                            ? 'Supabase Accounting Tables Not Initialized Yet'
                            : 'Supabase Tables Ready — Migrate Initial Records'}
                        </p>
                        <p className="text-xs text-slate-600 mt-0.5">
                          {!schemaReady.fundsReady
                            ? 'Showing local baseline records. Open Supabase Diagnostics -> SQL Schema Helper and run the script once in Supabase SQL Editor to enable real-time database storage.'
                            : 'Tables exist in Supabase with 0 rows. Sync the baseline member contributions & resolutions into Supabase now.'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {!schemaReady.fundsReady ? (
                        <button
                          onClick={() => window.dispatchEvent(new CustomEvent('open-supabase-tester'))}
                          className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-lg whitespace-nowrap"
                        >
                          Open SQL Setup
                        </button>
                      ) : (
                        <button
                          onClick={handleSeedBaselineToSupabase}
                          disabled={isSeedingDb}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg whitespace-nowrap"
                        >
                          {isSeedingDb ? 'Migrating...' : 'Sync Baseline to Supabase'}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* 4 KPI Summary Strip */}
                <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
                  <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-slate-200">
                    <div className="flex items-center justify-between mb-1.5 sm:mb-2">
                      <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Total Contributed
                      </span>
                      <ArrowDownRight className="w-4 h-4 text-emerald-600 shrink-0" />
                    </div>
                    <div className="text-lg sm:text-2xl font-black text-emerald-700 font-mono tabular-nums tracking-tight break-all">
                      {formatINR(totalInflow)}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {paidRecordsCount} paid entries · {membersCount} members
                    </p>
                  </div>

                  <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-slate-200">
                    <div className="flex items-center justify-between mb-1.5 sm:mb-2">
                      <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Total Withdrawn
                      </span>
                      <ArrowUpRight className="w-4 h-4 text-rose-600 shrink-0" />
                    </div>
                    <div className="text-lg sm:text-2xl font-black text-rose-700 font-mono tabular-nums tracking-tight break-all">
                      {formatINR(totalOutflow)}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {withdrawalsCount} withdrawal voucher{withdrawalsCount === 1 ? '' : 's'}
                    </p>
                  </div>

                  <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-slate-200">
                    <div className="flex items-center justify-between mb-1.5 sm:mb-2">
                      <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Net Cash Reserve
                      </span>
                      <Wallet className="w-4 h-4 text-orange-600 shrink-0" />
                    </div>
                    <div className="text-lg sm:text-2xl font-black text-slate-900 font-mono tabular-nums tracking-tight break-all">
                      {formatINR(netBalance)}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {realtimeConnected ? 'Supabase Realtime active' : 'Local sync'}
                    </p>
                  </div>

                  <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-slate-200">
                    <div className="flex items-center justify-between mb-1.5 sm:mb-2">
                      <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Audit Coverage
                      </span>
                      <FileCheck2 className="w-4 h-4 text-slate-600 shrink-0" />
                    </div>
                    <div className="text-lg sm:text-2xl font-black text-slate-900 font-mono tabular-nums tracking-tight">
                      {withdrawalsWithBillCount}/{withdrawalsCount}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Bills attached · {withdrawalsWithResCount} with resolution
                    </p>
                  </div>
                </div>

                {/* Accounting Ledger Container */}
                <div className="bg-white rounded-2xl p-4 sm:p-5 md:p-6 border border-slate-200">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 sm:pb-5 border-b border-slate-100">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                          PHDY Accounting &amp; Contributions
                        </h2>
                        <span className="text-xs text-slate-500 font-medium">
                          · {dataSourceLabel === 'supabase' ? 'Supabase Live' : 'Baseline'} · Synced {lastSyncTime}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        Track real-time cashbook inflows, withdrawals with purpose/bills/resolutions, and member contributions.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 w-full md:w-auto shrink-0">
                      <button
                        onClick={handleExportCSV}
                        className="px-3.5 py-2 min-h-[40px] bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs transition-colors flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Export CSV</span>
                      </button>

                      <button
                        onClick={() => openAddTransactionModal({ type: 'Debit' })}
                        className="px-3.5 py-2 min-h-[40px] bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-xs transition-colors flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        <span>Record Withdrawal</span>
                      </button>

                      <button
                        onClick={() => openAddTransactionModal({ type: 'Credit' })}
                        className="px-3.5 py-2 min-h-[40px] bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold text-xs transition-colors flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Entry</span>
                      </button>
                    </div>
                  </div>

                  {/* Sub-Navigation Tabs */}
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-4 pb-4 sm:pb-5 border-b border-slate-100">
                    {[
                      { id: 'transactions', label: `Account Cashbook (${filteredFunds.length})` },
                      { id: 'withdrawals', label: `Withdrawals, Bills & Resolutions (${withdrawalsList.length})` },
                      { id: 'member_summary', label: `Group Members Contributions (${memberLedger.length})` },
                      { id: 'analytics', label: 'Charts & Analytics' }
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        onClick={() => setFundViewTab(tab.id as FundsTab)}
                        className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                          fundViewTab === tab.id
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {/* TAB 1: ACCOUNT CASHBOOK */}
                  {fundViewTab === 'transactions' && (
                    <div className="space-y-4 pt-5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">
                          Status:
                        </span>
                        <button
                          onClick={() => setFilterAmountStatus('paid_only')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                            filterAmountStatus === 'paid_only'
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          Active Amounts ({paidRecordsCount})
                        </button>
                        <button
                          onClick={() => setFilterAmountStatus('all')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                            filterAmountStatus === 'all'
                              ? 'bg-orange-600 text-white'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          All Entries ({totalRecordsCount})
                        </button>
                        <button
                          onClick={() => setFilterAmountStatus('zero_only')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                            filterAmountStatus === 'zero_only'
                              ? 'bg-slate-800 text-white'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          Pending ₹0 ({totalRecordsCount - paidRecordsCount})
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                        <div className="sm:col-span-6 relative">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            placeholder="Search member, payee, voucher, resolution, or purpose..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-orange-500 focus:bg-white"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <select
                            value={filterMonth}
                            onChange={(e) => setFilterMonth(e.target.value)}
                            className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-orange-500"
                          >
                            <option value="All">All Months / Dates</option>
                            {availableMonths.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-3">
                          <select
                            value={filterType}
                            onChange={(e) => setFilterType(e.target.value as any)}
                            className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-orange-500"
                          >
                            <option value="All">All Types (Credit &amp; Debit)</option>
                            <option value="Credit">Credits / Contributions</option>
                            <option value="Debit">Debits / Withdrawals</option>
                          </select>
                        </div>
                      </div>

                      {isLoading ? (
                        <div className="py-12 text-center text-xs text-slate-500">
                          Loading live accounting records...
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead>
                              <tr className="border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                <th className="py-3 px-2">Date / Voucher</th>
                                <th className="py-3 px-2">Member / Payee</th>
                                <th className="py-3 px-2">Purpose &amp; Category</th>
                                <th className="py-3 px-2">Resolution</th>
                                <th className="py-3 px-2">Mode</th>
                                <th className="py-3 px-2 text-right">Amount</th>
                                <th className="py-3 px-2 text-center">Bill</th>
                                <th className="py-3 px-2 text-right">Actions</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {filteredFunds.map((txn, idx) => {
                                const t = String(txn?.type || '').toLowerCase();
                                const isCredit = t === 'credit' || t === 'income';
                                const isZero = txn.amount === 0;
                                const linkedRes = resolutions.find((r) => r.id === txn.resolutionId);

                                return (
                                  <tr
                                    key={txn.id || idx}
                                    className={`hover:bg-slate-50 transition-colors ${isZero ? 'opacity-65' : ''}`}
                                  >
                                    <td className="py-3 px-2 whitespace-nowrap">
                                      <div className="font-mono font-bold text-slate-800">{txn.date}</div>
                                      <div className="font-mono text-[10px] text-slate-400">
                                        {txn.voucherNo || txn.id}
                                      </div>
                                    </td>
                                    <td className="py-3 px-2 font-bold text-slate-900">
                                      <div className="truncate max-w-[180px]">{txn.name}</div>
                                    </td>
                                    <td className="py-3 px-2">
                                      <div className="font-semibold text-slate-800 line-clamp-2 max-w-xs">
                                        {txn.purpose}
                                      </div>
                                      <div className="text-[10px] text-slate-500 mt-0.5">
                                        {txn.category || 'General'}
                                      </div>
                                    </td>
                                    <td className="py-3 px-2 whitespace-nowrap">
                                      {txn.resolutionId ? (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setPreviewResolution(
                                              linkedRes || {
                                                id: txn.resolutionId!,
                                                title: txn.resolutionTitle || txn.resolutionId!,
                                                resolution_date: txn.date,
                                                summary: txn.purpose,
                                                passed_by: 'PHDY Executive Committee',
                                                status: 'Approved'
                                              }
                                            )
                                          }
                                          className="text-left text-orange-700 hover:underline font-mono font-bold text-[11px]"
                                        >
                                          {txn.resolutionId}
                                        </button>
                                      ) : (
                                        <span className="text-slate-300 font-mono">—</span>
                                      )}
                                    </td>
                                    <td className="py-3 px-2 whitespace-nowrap text-slate-600 font-medium">
                                      {txn.mode || 'UPI'}
                                    </td>
                                    <td className="py-3 px-2 text-right whitespace-nowrap font-mono tabular-nums font-bold text-sm">
                                      {isZero ? (
                                        <span className="text-slate-400 text-xs">₹0</span>
                                      ) : (
                                        <span className={isCredit ? 'text-emerald-700' : 'text-rose-700'}>
                                          {isCredit ? '+' : '-'}
                                          {formatINR(txn.amount)}
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-3 px-2 text-center whitespace-nowrap">
                                      {txn.receiptUrl && isSafeHttpUrl(txn.receiptUrl) ? (
                                        <button
                                          type="button"
                                          onClick={() => setPreviewBillTxn(txn)}
                                          className="inline-flex items-center gap-1 px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-md text-[11px]"
                                        >
                                          <Eye className="w-3 h-3" />
                                          <span>Bill</span>
                                        </button>
                                      ) : (
                                        <span className="text-slate-300 font-mono">—</span>
                                      )}
                                    </td>
                                    <td className="py-3 px-2 text-right whitespace-nowrap">
                                      <div className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => openAddTransactionModal(undefined, txn)}
                                          className="p-1.5 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-lg"
                                          title="Edit transaction"
                                        >
                                          <Edit3 className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleDeleteFund(txn)}
                                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                                          title="Delete transaction"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}

                              {filteredFunds.length === 0 && (
                                <tr>
                                  <td colSpan={8} className="py-12 text-center text-slate-400">
                                    No transactions match your current filter.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 2: WITHDRAWALS, BILLS & RESOLUTIONS REGISTER */}
                  {fundViewTab === 'withdrawals' && (
                    <div className="space-y-5 pt-5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="relative flex-1 max-w-md">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            placeholder="Search withdrawals by payee, purpose, bill, or resolution..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-orange-500 focus:bg-white"
                          />
                        </div>

                        <div className="flex items-center gap-3 text-xs text-slate-600">
                          <span>
                            Total Withdrawn:{' '}
                            <strong className="font-mono tabular-nums text-rose-700">
                              {formatINR(totalOutflow)}
                            </strong>
                          </span>
                          <span>·</span>
                          <span>
                            Bills Attached:{' '}
                            <strong className="font-mono tabular-nums text-slate-900">
                              {withdrawalsWithBillCount}/{withdrawalsCount}
                            </strong>
                          </span>
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              <th className="py-3 px-2">Date &amp; Voucher</th>
                              <th className="py-3 px-2">Withdrawn Amount</th>
                              <th className="py-3 px-2">Withdrawn For (Purpose &amp; Payee)</th>
                              <th className="py-3 px-2">Linked Resolution</th>
                              <th className="py-3 px-2">Bill / Voucher</th>
                              <th className="py-3 px-2 text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {withdrawalsList.map((w) => {
                              const linkedRes = resolutions.find((r) => r.id === w.resolutionId);
                              return (
                                <tr key={w.id} className="hover:bg-slate-50 transition-colors">
                                  <td className="py-3.5 px-2 whitespace-nowrap">
                                    <div className="font-mono font-bold text-slate-800">{w.date}</div>
                                    <div className="font-mono text-[10px] text-slate-400">
                                      {w.voucherNo || w.id}
                                    </div>
                                  </td>
                                  <td className="py-3.5 px-2 whitespace-nowrap font-mono tabular-nums font-black text-sm text-rose-700">
                                    {formatINR(w.amount)}
                                    <div className="text-[10px] font-sans font-medium text-slate-400">
                                      {w.mode || 'Cash / UPI'}
                                    </div>
                                  </td>
                                  <td className="py-3.5 px-2">
                                    <div className="font-bold text-slate-900">{w.purpose}</div>
                                    <div className="text-[11px] text-slate-500 mt-0.5">
                                      Paid to: <span className="font-semibold text-slate-700">{w.name}</span> ·{' '}
                                      {w.category || 'Expenditure'}
                                    </div>
                                  </td>
                                  <td className="py-3.5 px-2">
                                    {w.resolutionId ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setPreviewResolution(
                                            linkedRes || {
                                              id: w.resolutionId!,
                                              title: w.resolutionTitle || w.resolutionId!,
                                              resolution_date: w.date,
                                              summary: w.purpose,
                                              passed_by: 'PHDY Executive Committee',
                                              status: 'Approved'
                                            }
                                          )
                                        }
                                        className="text-left group"
                                      >
                                        <span className="font-mono font-bold text-orange-700 group-hover:underline">
                                          {w.resolutionId}
                                        </span>
                                        {(w.resolutionTitle || linkedRes?.title) && (
                                          <div className="text-[11px] text-slate-600 line-clamp-1 max-w-[200px]">
                                            {w.resolutionTitle || linkedRes?.title}
                                          </div>
                                        )}
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => openAddTransactionModal(undefined, w)}
                                        className="text-[11px] font-semibold text-amber-700 hover:underline"
                                      >
                                        + Link Resolution
                                      </button>
                                    )}
                                  </td>
                                  <td className="py-3.5 px-2 whitespace-nowrap">
                                    {w.receiptUrl && isSafeHttpUrl(w.receiptUrl) ? (
                                      <button
                                        type="button"
                                        onClick={() => setPreviewBillTxn(w)}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-[11px] font-bold"
                                      >
                                        <Receipt className="w-3.5 h-3.5" />
                                        <span>View Bill</span>
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => openAddTransactionModal(undefined, w)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-[11px] font-bold"
                                      >
                                        <Upload className="w-3 h-3" />
                                        <span>Upload Bill</span>
                                      </button>
                                    )}
                                  </td>
                                  <td className="py-3.5 px-2 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => openAddTransactionModal(undefined, w)}
                                        className="p-1.5 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-lg"
                                        title="Edit withdrawal"
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteFund(w)}
                                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                                        title="Delete withdrawal"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}

                            {withdrawalsList.length === 0 && (
                              <tr>
                                <td colSpan={6} className="py-12 text-center text-slate-400">
                                  No withdrawals recorded yet. Click &ldquo;Record Withdrawal&rdquo; to log an expense with bill and resolution.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* TAB 3: GROUP MEMBERS CONTRIBUTION DETAILS */}
                  {fundViewTab === 'member_summary' && (
                    <div className="space-y-5 pt-5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="relative flex-1 max-w-md">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            placeholder="Search group member by name, ID, or phone..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-orange-500 focus:bg-white"
                          />
                        </div>

                        <div className="text-xs text-slate-600 font-medium">
                          Showing <strong>{memberLedger.length}</strong> group members · Total Collected:{' '}
                          <strong className="font-mono tabular-nums text-emerald-700">
                            {formatINR(totalInflow)}
                          </strong>
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              <th className="py-3 px-2">#</th>
                              <th className="py-3 px-2">Group Member</th>
                              <th className="py-3 px-2 text-right">Total Contributed</th>
                              <th className="py-3 px-2">Contribution History</th>
                              <th className="py-3 px-2">Status</th>
                              <th className="py-3 px-2 text-right">Quick Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {memberLedger.map((m, idx) => {
                              const hasPaid = m.totalContributed > 0;
                              return (
                                <tr key={m.key} className="hover:bg-slate-50 transition-colors">
                                  <td className="py-3 px-2 font-mono text-slate-400">{idx + 1}</td>
                                  <td className="py-3 px-2">
                                    <div className="font-bold text-slate-900">{m.name}</div>
                                    <div className="text-[11px] text-slate-400">
                                      {[m.membershipNumber, m.phone, m.role].filter(Boolean).join(' · ') || 'PHDY Contributor'}
                                    </div>
                                  </td>
                                  <td className="py-3 px-2 text-right font-mono tabular-nums font-black text-sm whitespace-nowrap">
                                    <span className={hasPaid ? 'text-emerald-700' : 'text-slate-400'}>
                                      {formatINR(m.totalContributed)}
                                    </span>
                                  </td>
                                  <td className="py-3 px-2">
                                    {m.paidRecords.length > 0 ? (
                                      <div className="flex flex-wrap gap-1.5 max-w-md">
                                        {m.paidRecords.map((r, rIdx) => (
                                          <span
                                            key={r.id || rIdx}
                                            className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded text-[11px] font-mono tabular-nums"
                                            title={`${r.month}: ${formatINR(r.amount)} (${r.mode})`}
                                          >
                                            {r.month}: {formatINR(r.amount)}
                                          </span>
                                        ))}
                                      </div>
                                    ) : (
                                      <span className="text-slate-400 italic text-[11px]">
                                        No contributions recorded yet
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-3 px-2 whitespace-nowrap">
                                    <span
                                      className={`text-[11px] font-bold ${
                                        hasPaid ? 'text-emerald-700' : 'text-slate-400'
                                      }`}
                                    >
                                      {hasPaid ? `${m.paidRecords.length} payment${m.paidRecords.length === 1 ? '' : 's'}` : 'Pending'}
                                    </span>
                                  </td>
                                  <td className="py-3 px-2 text-right whitespace-nowrap">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openAddTransactionModal({
                                          type: 'Credit',
                                          name: m.name,
                                          category: 'Monthly Dues',
                                          purpose: 'PHDY Member Contribution'
                                        })
                                      }
                                      className="px-2.5 py-1 bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 rounded-lg text-[11px] font-bold"
                                    >
                                      + Log Contribution
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* TAB 4: CHARTS & ANALYTICS */}
                  {fundViewTab === 'analytics' && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-6">
                      <div className="p-5 rounded-xl border border-slate-200 bg-slate-50/40">
                        <h3 className="text-sm font-bold text-slate-900 mb-1">
                          Monthly Inflow vs Withdrawal Trends
                        </h3>
                        <p className="text-[11px] text-slate-500 mb-4">Credits compared against debits</p>
                        <div className="h-[260px] w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                              <XAxis
                                dataKey="month"
                                axisLine={false}
                                tickLine={false}
                                tick={{ fontSize: 10, fontWeight: 600, fill: '#64748b' }}
                                tickFormatter={(val) => val.substring(0, 3)}
                              />
                              <YAxis
                                axisLine={false}
                                tickLine={false}
                                tick={{ fontSize: 10, fontWeight: 600, fill: '#64748b' }}
                                tickFormatter={(val) => `₹${val}`}
                              />
                              <Tooltip />
                              <Area
                                type="monotone"
                                dataKey="inflow"
                                stroke="#059669"
                                strokeWidth={2}
                                fill="#10b981"
                                fillOpacity={0.12}
                                name="Contributions"
                              />
                              <Area
                                type="monotone"
                                dataKey="outflow"
                                stroke="#e11d48"
                                strokeWidth={2}
                                fill="#f43f5e"
                                fillOpacity={0.12}
                                name="Withdrawals"
                              />
                            </AreaChart>
                          </ResponsiveContainer>
                        </div>
                      </div>

                      <div className="p-5 rounded-xl border border-slate-200 bg-slate-50/40">
                        <h3 className="text-sm font-bold text-slate-900 mb-1">Category Breakdown</h3>
                        <p className="text-[11px] text-slate-500 mb-4">Top categories by rupee volume</p>
                        <div className="h-[260px] w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={categoryChartData} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                              <XAxis
                                dataKey="category"
                                axisLine={false}
                                tickLine={false}
                                tick={{ fontSize: 10, fontWeight: 600, fill: '#64748b' }}
                                tickFormatter={(v) => (v.length > 10 ? `${v.slice(0, 10)}…` : v)}
                              />
                              <YAxis
                                axisLine={false}
                                tickLine={false}
                                tick={{ fontSize: 10, fontWeight: 600, fill: '#64748b' }}
                              />
                              <Tooltip />
                              <Bar dataKey="credit" fill="#059669" radius={[4, 4, 0, 0]} name="Credits" />
                              <Bar dataKey="debit" fill="#e11d48" radius={[4, 4, 0, 0]} name="Withdrawals" />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* SUBSECTION 2: RESOLUTIONS & MINUTES */}
            {activeSubsection === 'resolutions' && (
              <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                  <div>
                    <h2 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                      PHDY Executive Resolutions &amp; Minutes
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Formal committee resolutions authorizing village initiatives and fund disbursements.
                    </p>
                  </div>
                  {isAdmin && (
                    <button
                      onClick={() => setIsAddResolutionOpen(true)}
                      className="w-full sm:w-auto px-3.5 py-2 min-h-[40px] bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Resolution</span>
                    </button>
                  )}
                </div>

                <div className="space-y-3">
                  {resolutions.map((res) => {
                    const spend = resolutionSpendMap.get(res.id);
                    return (
                      <div
                        key={res.id}
                        className="p-4 bg-slate-50 rounded-xl border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono font-bold text-orange-700">{res.id}</span>
                            <span className="text-slate-400">·</span>
                            <span className="font-mono text-slate-600">{res.resolution_date}</span>
                            <span className="text-slate-400">·</span>
                            <span className="font-bold text-emerald-700">{res.status}</span>
                            {res.approved_budget ? (
                              <>
                                <span className="text-slate-400">·</span>
                                <span className="font-mono font-bold text-slate-800">
                                  Budget: {formatINR(res.approved_budget)}
                                </span>
                              </>
                            ) : null}
                          </div>
                          <h3 className="text-sm font-bold text-slate-900">{res.title}</h3>
                          <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">{res.summary}</p>
                          <p className="text-[11px] font-semibold text-slate-500">
                            Authority: {res.passed_by}
                            {canAccessFunds && spend
                              ? ` · Linked withdrawals: ${spend.count} (${formatINR(spend.totalAmount)})`
                              : ''}
                          </p>
                        </div>

                        {canAccessFunds && (
                          <button
                            type="button"
                            onClick={() =>
                              openAddTransactionModal({
                                type: 'Debit',
                                resolutionId: res.id,
                                resolutionTitle: res.title,
                                purpose: res.title
                              })
                            }
                            className="w-full md:w-auto px-3 py-2 min-h-[40px] bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 text-center"
                          >
                            Log Withdrawal for Resolution
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* SUBSECTION 3: ASSETS & EQUIPMENT INVENTORY */}
            {activeSubsection === 'assets' && (
              <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 space-y-5">
                <div className="pb-4 border-b border-slate-100">
                  <h2 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                    Youth Asset &amp; Equipment Inventory
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Physical equipment, sports materials, and community hardware owned by PHDY.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                  {PHDY_INTERNAL_ASSETS.map((asset) => (
                    <div
                      key={asset.id}
                      className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <span className="font-mono text-[11px] font-bold text-orange-700">{asset.id}</span>
                          <span className="font-mono font-bold text-xs text-slate-800">{asset.cost}</span>
                        </div>
                        <h3 className="font-bold text-sm text-slate-900 mb-1.5">{asset.name}</h3>
                        <p className="text-xs text-slate-500">
                          Condition: <span className="font-semibold text-slate-700">{asset.condition}</span>
                        </p>
                      </div>
                      <div className="mt-4 pt-3 border-t border-slate-200 text-[11px] text-slate-500">
                        Custodian: <span className="font-bold text-slate-800">{asset.custodian}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* SUBSECTION 4: RULES & ROLES */}
            {activeSubsection === 'guidelines' && (
              <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 space-y-5">
                <div className="pb-4 border-b border-slate-100">
                  <h2 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                    PHDY Internal Constitution &amp; Roles
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Core operational standards and duties for Pedda Harivanam Development Youth members.
                  </p>
                </div>

                <div className="text-xs text-slate-700 space-y-3">
                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
                    <h4 className="font-bold text-slate-900 mb-1">1. Fund &amp; Voucher Accountability</h4>
                    <p>
                      All member contributions and village disbursements are recorded directly in the central Supabase ledger with supporting bills and executive resolution references.
                    </p>
                  </div>
                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
                    <h4 className="font-bold text-slate-900 mb-1">2. Non-Partisan Village Development</h4>
                    <p>
                      PHDY operates strictly as a non-partisan youth welfare coalition dedicated to education, infrastructure accountability, healthcare access, and youth empowerment in Pedda Harivanam.
                    </p>
                  </div>
                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
                    <h4 className="font-bold text-slate-900 mb-1">3. RTI &amp; Grama Sabha Transparency</h4>
                    <p>
                      Youth representatives attend village Grama Sabhas, review panchayat expenditure vouchers, and assist villagers with public interest grievances.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </main>
        </div>
      </div>

      {/* MODAL: ADD / EDIT TRANSACTION */}
      {isAddModalOpen && canManageFunds && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-xl w-full p-4 sm:p-6 shadow-2xl border border-slate-200 relative max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setIsAddModalOpen(false)}
              className="absolute top-4 right-4 sm:top-5 sm:right-5 p-1.5 text-slate-400 hover:text-slate-700"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-lg font-black text-slate-900 mb-1">
              {editingTxnId ? 'Edit PHDY Accounting Entry' : 'Record PHDY Accounting Entry'}
            </h3>
            <p className="text-xs text-slate-500 mb-5">
              Saves directly to Supabase and syncs live balances across the dashboard.
            </p>

            {formError && (
              <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            {formSuccess && (
              <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-700 text-xs font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                <span>{formSuccess}</span>
              </div>
            )}

            <form onSubmit={handleAddTransactionSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                      Date
                    </label>
                    <span className="text-[10px] font-bold text-orange-700">
                      FY {getFinancialYearForDate(formState.date)}
                    </span>
                  </div>
                  <input
                    type="date"
                    required
                    value={formState.date}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        date: e.target.value,
                        financialYear: getFinancialYearForDate(e.target.value),
                      })
                    }
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Type
                  </label>
                  <select
                    value={formState.type}
                    onChange={(e) => setFormState({ ...formState, type: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-orange-500"
                  >
                    <option value="Credit">Credit (Member Contribution)</option>
                    <option value="Debit">Debit (Withdrawal / Expense)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Voucher / Ref No
                  </label>
                  <input
                    type="text"
                    placeholder="VCH-2025-001"
                    value={formState.voucherNo}
                    onChange={(e) => setFormState({ ...formState, voucherNo: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                    {formState.type === 'Credit'
                      ? 'Member / Contributor Name'
                      : 'Vendor / Payee / Withdrawn By'}
                  </label>
                  {activeMembers.length > 0 && formState.type === 'Credit' && (
                    <select
                      value=""
                      onChange={(e) => {
                        if (e.target.value) setFormState({ ...formState, name: e.target.value });
                      }}
                      className="text-[11px] text-orange-700 font-bold bg-transparent outline-none cursor-pointer"
                    >
                      <option value="">Pick member...</option>
                      {activeMembers.map((m) => (
                        <option key={m.id || m.name} value={m.name}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <input
                  type="text"
                  required
                  placeholder={
                    formState.type === 'Credit'
                      ? 'e.g., Bariki Jagadeesh'
                      : 'e.g., Sri Sai Electricals / Youth Committee'
                  }
                  value={formState.name}
                  onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Amount (₹)
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    placeholder="e.g., 2500"
                    value={formState.amount}
                    onChange={(e) => setFormState({ ...formState, amount: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Payment Mode
                  </label>
                  <select
                    value={formState.mode}
                    onChange={(e) => setFormState({ ...formState, mode: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-orange-500"
                  >
                    <option value="UPI">UPI / PhonePe / GPay</option>
                    <option value="Cash">Cash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Category
                  </label>
                  <select
                    value={formState.category}
                    onChange={(e) => setFormState({ ...formState, category: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-orange-500"
                  >
                    <option value="Monthly Dues">Monthly Dues</option>
                    <option value="Village Welfare">Village Welfare</option>
                    <option value="Streetlights & Power">Streetlights &amp; Power</option>
                    <option value="Youth Sports">Youth Sports</option>
                    <option value="Festival & Celebrations">Festival &amp; Celebrations</option>
                    <option value="Education & Library">Education &amp; Library</option>
                    <option value="Sanitation">Sanitation</option>
                    <option value="Emergency Medical">Emergency Medical</option>
                    <option value="General Contribution">General Contribution</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  {formState.type === 'Debit' ? 'Withdrawn For (Purpose / Work Details)' : 'Purpose / Remarks'}
                </label>
                <textarea
                  required
                  rows={2}
                  placeholder={
                    formState.type === 'Debit'
                      ? 'Specify exactly what the withdrawn money is used for...'
                      : 'Monthly contribution or special donation note...'
                  }
                  value={formState.purpose}
                  onChange={(e) => setFormState({ ...formState, purpose: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>

              {/* Linked Resolution Section */}
              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5">
                <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  Linked Meeting Resolution {formState.type === 'Debit' ? '(Recommended for Withdrawals)' : '(Optional)'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <select
                    value={formState.resolutionId}
                    onChange={(e) => {
                      const val = e.target.value;
                      const match = resolutions.find((r) => r.id === val);
                      setFormState({
                        ...formState,
                        resolutionId: val,
                        resolutionTitle: match ? match.title : formState.resolutionTitle
                      });
                    }}
                    className="w-full p-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 outline-none"
                  >
                    <option value="">Select existing resolution...</option>
                    {resolutions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.id} — {r.title}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder="Or enter Resolution Ref (e.g. RES-2025-04)"
                    value={formState.resolutionId}
                    onChange={(e) => setFormState({ ...formState, resolutionId: e.target.value })}
                    className="w-full p-2 bg-white border border-slate-200 rounded-lg text-xs font-mono outline-none"
                  />
                </div>
                <input
                  type="text"
                  placeholder="Resolution title / authorization summary"
                  value={formState.resolutionTitle}
                  onChange={(e) => setFormState({ ...formState, resolutionTitle: e.target.value })}
                  className="w-full p-2 bg-white border border-slate-200 rounded-lg text-xs outline-none"
                />
              </div>

              {/* Bill / Receipt Upload */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Bill / Voucher / Receipt Proof (Image or PDF)
                </label>
                <input
                  type="file"
                  accept="image/*,.pdf"
                  onChange={(e) => setFormFile(e.target.files ? e.target.files[0] : null)}
                  className="w-full text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-orange-100 file:text-orange-700 hover:file:bg-orange-200 cursor-pointer"
                />
                <input
                  type="url"
                  placeholder="Or paste https:// bill link"
                  value={formState.billLink}
                  onChange={(e) => setFormState({ ...formState, billLink: e.target.value })}
                  className="w-full mt-2 p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono outline-none"
                />
              </div>

              <div className="pt-3 flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2.5 min-h-[42px] bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="px-5 py-2.5 min-h-[42px] bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5"
                >
                  {formSubmitting ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>{editingTxnId ? 'Update Entry' : 'Save to Supabase'}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD RESOLUTION */}
      {isAddResolutionOpen && isAdmin && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-lg w-full p-4 sm:p-6 shadow-2xl border border-slate-200 relative max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setIsAddResolutionOpen(false)}
              className="absolute top-4 right-4 sm:top-5 sm:right-5 p-1.5 text-slate-400 hover:text-slate-700"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-lg font-black text-slate-900 mb-1 pr-8">Add PHDY Resolution</h3>
            <p className="text-xs text-slate-500 mb-4">
              Resolutions saved here can be linked directly to fund withdrawals.
            </p>

            {resolutionError && (
              <div className="mb-3 p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs font-bold">
                {resolutionError}
              </div>
            )}

            <form onSubmit={handleAddResolutionSubmit} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Resolution ID
                  </label>
                  <input
                    type="text"
                    placeholder={`RES-${new Date().getFullYear()}-0${resolutions.length + 1}`}
                    value={resolutionForm.id}
                    onChange={(e) => setResolutionForm({ ...resolutionForm, id: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Date
                  </label>
                  <input
                    type="date"
                    required
                    value={resolutionForm.resolution_date}
                    onChange={(e) =>
                      setResolutionForm({ ...resolutionForm, resolution_date: e.target.value })
                    }
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Resolution Title
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Streetlight Repair & Solar Installation Fund"
                  value={resolutionForm.title}
                  onChange={(e) => setResolutionForm({ ...resolutionForm, title: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Approved Budget (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="Optional"
                    value={resolutionForm.approved_budget}
                    onChange={(e) =>
                      setResolutionForm({ ...resolutionForm, approved_budget: e.target.value })
                    }
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Status
                  </label>
                  <select
                    value={resolutionForm.status}
                    onChange={(e) => setResolutionForm({ ...resolutionForm, status: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none"
                  >
                    <option value="Approved">Approved</option>
                    <option value="Executed">Executed</option>
                    <option value="Pending">Pending</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Minutes / Resolution Summary
                </label>
                <textarea
                  required
                  rows={3}
                  placeholder="Describe the approved decision and spending limit..."
                  value={resolutionForm.summary}
                  onChange={(e) => setResolutionForm({ ...resolutionForm, summary: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none"
                />
              </div>

              <div className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddResolutionOpen(false)}
                  className="px-4 py-2.5 min-h-[42px] bg-slate-100 text-slate-700 font-bold rounded-xl text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resolutionSubmitting}
                  className="px-5 py-2.5 min-h-[42px] bg-orange-600 hover:bg-orange-700 text-white font-bold rounded-xl text-xs"
                >
                  {resolutionSubmitting ? 'Saving...' : 'Save Resolution'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: BILL / VOUCHER PREVIEW */}
      {previewBillTxn && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-4 sm:p-6 shadow-2xl border border-slate-200 relative max-h-[90vh] flex flex-col">
            <button
              onClick={() => setPreviewBillTxn(null)}
              className="absolute top-4 right-4 sm:top-5 sm:right-5 p-1.5 text-slate-400 hover:text-slate-700"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="mb-3 sm:mb-4 pr-8">
              <div className="font-mono text-xs font-bold text-orange-700">
                {previewBillTxn.voucherNo || previewBillTxn.id} · {previewBillTxn.date}
              </div>
              <h3 className="text-base font-black text-slate-900 mt-0.5">{previewBillTxn.purpose}</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {previewBillTxn.name} ·{' '}
                <strong className="font-mono text-slate-900">{formatINR(previewBillTxn.amount)}</strong>
                {previewBillTxn.resolutionId ? ` · Resolution: ${previewBillTxn.resolutionId}` : ''}
              </p>
            </div>

            <div className="flex-1 overflow-auto bg-slate-100 rounded-xl border border-slate-200 p-2.5 sm:p-3 flex items-center justify-center min-h-[220px]">
              {previewBillTxn.receiptUrl && isSafeHttpUrl(previewBillTxn.receiptUrl) ? (
                previewBillTxn.receiptUrl.toLowerCase().endsWith('.pdf') ? (
                  <iframe
                    src={previewBillTxn.receiptUrl}
                    title="Bill PDF"
                    className="w-full h-[50vh] min-h-[240px] sm:h-[420px] rounded-lg bg-white"
                  />
                ) : (
                  <img
                    src={previewBillTxn.receiptUrl}
                    alt="Bill receipt"
                    className="max-h-[55vh] sm:max-h-[420px] object-contain rounded-lg"
                  />
                )
              ) : (
                <p className="text-xs text-slate-500">Invalid or unavailable bill URL.</p>
              )}
            </div>

            <div className="mt-4 flex flex-wrap justify-between items-center gap-2">
              {previewBillTxn.receiptUrl && isSafeHttpUrl(previewBillTxn.receiptUrl) ? (
                <a
                  href={previewBillTxn.receiptUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-700 hover:underline min-h-[38px]"
                >
                  <span>Open Original File</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ) : (
                <span />
              )}
              <button
                onClick={() => setPreviewBillTxn(null)}
                className="px-4 py-2 min-h-[40px] bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-xl text-xs font-bold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: RESOLUTION DETAIL */}
      {previewResolution && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 relative">
            <button
              onClick={() => setPreviewResolution(null)}
              className="absolute top-5 right-5 text-slate-400 hover:text-slate-700"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="font-mono text-xs font-bold text-orange-700 mb-1">
              {previewResolution.id} · {previewResolution.resolution_date}
            </div>
            <h3 className="text-lg font-black text-slate-900 mb-2">{previewResolution.title}</h3>
            <p className="text-xs text-slate-600 leading-relaxed mb-4">{previewResolution.summary}</p>
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-700 space-y-1">
              <div>
                <strong>Passed By:</strong> {previewResolution.passed_by}
              </div>
              <div>
                <strong>Status:</strong> {previewResolution.status}
              </div>
              {previewResolution.approved_budget ? (
                <div>
                  <strong>Approved Budget:</strong>{' '}
                  <span className="font-mono font-bold">{formatINR(previewResolution.approved_budget)}</span>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PHDYInternalPage;
