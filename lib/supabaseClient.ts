import { createClient, SupabaseClient } from '@supabase/supabase-js';

// Clean and normalize Supabase project URL (stripping any accidental /rest/v1/ suffix, query params, etc.)
export const cleanSupabaseUrl = (url: string): string => {
  if (!url) return '';
  const trimmed = url.trim();
  try {
    const parsed = new URL(trimmed);
    // Origin cleanly strips /rest/v1 or any sub-path, yielding e.g. "https://xyz.supabase.co"
    return parsed.origin;
  } catch {
    return trimmed
      .replace(/\/rest\/v1.*$/i, '')
      .replace(/\/auth\/v1.*$/i, '')
      .replace(/\/storage\/v1.*$/i, '')
      .replace(/\/+$/, '');
  }
};

// Returns production redirect URL so confirmation/reset links direct to phdy.vercel.app
export const getAuthRedirectUrl = (route: string = '#login'): string => {
  const cleanRoute = route.startsWith('/') ? route.slice(1) : route;
  
  if (typeof window === 'undefined') {
    return `https://phdy.vercel.app/${cleanRoute}`;
  }

  const hostname = window.location.hostname;
  // If already running on production domain or custom domain
  if (hostname.includes('phdy.vercel.app') || hostname.includes('phdy.org')) {
    return `${window.location.origin}/${cleanRoute}`;
  }

  // Always route auth verification links to production domain
  return `https://phdy.vercel.app/${cleanRoute}`;
};

// Retrieve environment variables with fallback to project config
const DEFAULT_SUPABASE_URL = 'https://icjbagncemlpibulbmkw.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImljamJhZ25jZW1scGlidWxibWt3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTExMDQ4NzgsImV4cCI6MjEwNjY4MDg3OH0.dPQAs46Myjl6V6r1CfabsgUXS4wTxMFYSdv6N-n_Kl4';

const getRawEnvConfig = () => {
  const metaEnv = (import.meta as any).env || {};
  const envUrl = cleanSupabaseUrl(metaEnv.VITE_SUPABASE_URL || metaEnv.SUPABASE_URL || DEFAULT_SUPABASE_URL);
  const envKey = (metaEnv.VITE_SUPABASE_ANON_KEY || metaEnv.SUPABASE_ANON_KEY || metaEnv.SUPABASE_KEY || DEFAULT_SUPABASE_ANON_KEY).trim();
  return { envUrl, envKey };
};

// Get active configuration (checking runtime localStorage overrides first, then Vite env)
export const getSupabaseConfig = () => {
  const { envUrl, envKey } = getRawEnvConfig();
  let url = envUrl;
  let anonKey = envKey;
  let source: 'env' | 'localStorage' | 'unconfigured' = 'unconfigured';

  if (typeof window !== 'undefined') {
    const localUrl = localStorage.getItem('phdy_supabase_url');
    const localKey = localStorage.getItem('phdy_supabase_anon_key');
    if (localUrl && localKey) {
      const cleaned = cleanSupabaseUrl(localUrl);
      // Auto-correct local storage if it had /rest/v1
      if (cleaned !== localUrl) {
        localStorage.setItem('phdy_supabase_url', cleaned);
      }
      url = cleaned;
      anonKey = localKey.trim();
      source = 'localStorage';
    } else if (envUrl && envKey) {
      source = 'env';
    }
  } else if (envUrl && envKey) {
    source = 'env';
  }

  const isValid = Boolean(
    url && 
    anonKey && 
    !url.includes('your-project-id') && 
    !anonKey.includes('your-anon-key') &&
    url.startsWith('https://')
  );

  return { url, anonKey, isValid, source: isValid ? source : 'unconfigured' };
};

// Auto-hydrate credentials from server-side environment if client cache is empty
if (typeof window !== 'undefined') {
  fetch('/api/supabase-config')
    .then(r => r.json())
    .then(data => {
      if (data?.configured && data.url && data.anonKey) {
        const cleaned = cleanSupabaseUrl(data.url);
        const current = getSupabaseConfig();
        if (!current.isValid) {
          localStorage.setItem('phdy_supabase_url', cleaned);
          localStorage.setItem('phdy_supabase_anon_key', data.anonKey);
          recreateSupabaseClient();
          window.dispatchEvent(new CustomEvent('supabase-config-loaded'));
        }
      }
    })
    .catch(() => {});
}

// Check if valid Supabase configuration is present
export const isSupabaseConfigured = (): boolean => {
  return getSupabaseConfig().isValid;
};

// Save credentials in browser storage for instant testing without server reload
export const setSupabaseRuntimeConfig = (url: string, anonKey: string) => {
  if (typeof window !== 'undefined') {
    localStorage.setItem('phdy_supabase_url', url.trim());
    localStorage.setItem('phdy_supabase_anon_key', anonKey.trim());
    recreateSupabaseClient();
  }
};

export const clearSupabaseRuntimeConfig = () => {
  if (typeof window !== 'undefined') {
    localStorage.removeItem('phdy_supabase_url');
    localStorage.removeItem('phdy_supabase_anon_key');
    recreateSupabaseClient();
  }
};

// Active client instance
let currentClient: SupabaseClient | null = null;

export const getSupabaseClient = (): SupabaseClient => {
  const config = getSupabaseConfig();
  if (!currentClient || !config.isValid) {
    currentClient = createClient(
      config.isValid ? config.url : 'https://placeholder.supabase.co',
      config.isValid ? config.anonKey : 'placeholder-anon-key'
    );
  }
  return currentClient;
};

export const recreateSupabaseClient = (): SupabaseClient => {
  const config = getSupabaseConfig();
  currentClient = createClient(
    config.isValid ? config.url : 'https://placeholder.supabase.co',
    config.isValid ? config.anonKey : 'placeholder-anon-key'
  );
  return currentClient;
};

// Export proxy client for backward compatibility
export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const client = getSupabaseClient();
    const val = (client as any)[prop];
    return typeof val === 'function' ? val.bind(client) : val;
  }
});

// ============================================================================
// COMPREHENSIVE CONNECTION TEST & DIAGNOSTICS SUITE
// ============================================================================

export interface SupabaseTableStatus {
  name: string;
  accessible: boolean;
  count: number | null;
  error?: string;
}

export interface SupabaseStorageStatus {
  name: string;
  accessible: boolean;
  error?: string;
}

export interface SupabaseTestResult {
  connected: boolean;
  configured: boolean;
  url: string;
  source: 'env' | 'localStorage' | 'unconfigured';
  latencyMs: number;
  timestamp: string;
  authWorking: boolean;
  authMessage?: string;
  tables: Record<string, SupabaseTableStatus>;
  storage: Record<string, SupabaseStorageStatus>;
  rpcWorking: boolean;
  summary: string;
  recommendations: string[];
}

/**
 * Test the Supabase connection thoroughly.
 * Can be called with custom credentials to test before saving, or empty to test active setup.
 */
export const testSupabaseConnection = async (customUrl?: string, customKey?: string): Promise<SupabaseTestResult> => {
  const startTime = performance.now();
  const config = getSupabaseConfig();

  const testUrl = cleanSupabaseUrl(customUrl || config.url || '');
  const testKey = (customKey || config.anonKey || '').trim();

  const isConfigured = Boolean(
    testUrl && 
    testKey && 
    !testUrl.includes('your-project-id') && 
    !testKey.includes('your-anon-key') &&
    testUrl.startsWith('https://')
  );

  const result: SupabaseTestResult = {
    connected: false,
    configured: isConfigured,
    url: testUrl || 'Not configured',
    source: customUrl ? 'localStorage' : config.source,
    latencyMs: 0,
    timestamp: new Date().toLocaleTimeString(),
    authWorking: false,
    tables: {},
    storage: {},
    rpcWorking: false,
    summary: '',
    recommendations: []
  };

  if (!isConfigured) {
    result.summary = 'Supabase credentials are not set. The app is running in offline fallback mode.';
    result.recommendations.push('Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file or enter them in the UI tester.');
    result.recommendations.push('Visit supabase.com to create a free project if you do not have one yet.');
    return result;
  }

  // Create temporary test client
  const testClient = createClient(testUrl, testKey, {
    auth: { persistSession: false }
  });

  // 1. Test Auth / Core API Connectivity
  try {
    const authStart = performance.now();
    const { error: authErr } = await testClient.auth.getSession();
    result.latencyMs = Math.round(performance.now() - authStart);
    
    if (authErr) {
      result.authWorking = false;
      result.authMessage = authErr.message;
      result.recommendations.push(`Auth check failed: ${authErr.message}`);
    } else {
      result.authWorking = true;
      result.connected = true;
    }
  } catch (err: any) {
    result.authWorking = false;
    result.authMessage = err?.message || 'Network request failed';
    result.recommendations.push(`Connection failed: Check if ${testUrl} is valid and reachable.`);
    result.latencyMs = Math.round(performance.now() - startTime);
    result.summary = `Failed to connect to Supabase: ${err?.message || 'Network error'}`;
    return result;
  }

  // 2. Test Tables Accessibility
  const tablesToTest = [
    'profiles',
    'members',
    'membership_requests',
    'phdy_fund_transactions',
    'phdy_resolutions',
    'landmarks',
    'village_gis_layers'
  ];

  for (const tableName of tablesToTest) {
    try {
      const { count, error } = await testClient
        .from(tableName)
        .select('*', { count: 'exact', head: true });

      if (error) {
        // PostgREST code 42P01 is table does not exist
        result.tables[tableName] = {
          name: tableName,
          accessible: false,
          count: null,
          error: error.message
        };
      } else {
        result.tables[tableName] = {
          name: tableName,
          accessible: true,
          count: count ?? 0
        };
      }
    } catch (tblErr: any) {
      result.tables[tableName] = {
        name: tableName,
        accessible: false,
        count: null,
        error: tblErr?.message || 'Query failed'
      };
    }
  }

  // 3. Test Storage Buckets
  const bucketsToTest = ['phdy-receipts', 'membership-photos'];
  for (const bucketName of bucketsToTest) {
    try {
      const { data: bucket, error } = await testClient.storage.getBucket(bucketName);
      if (error || !bucket) {
        // Try fallback list check
        const { error: listErr } = await testClient.storage.from(bucketName).list();
        if (listErr) {
          result.storage[bucketName] = {
            name: bucketName,
            accessible: false,
            error: error?.message || listErr.message
          };
        } else {
          result.storage[bucketName] = {
            name: bucketName,
            accessible: true
          };
        }
      } else {
        result.storage[bucketName] = {
          name: bucketName,
          accessible: true
        };
      }
    } catch (storageErr: any) {
      result.storage[bucketName] = {
        name: bucketName,
        accessible: false,
        error: storageErr?.message || 'Bucket query failed'
      };
    }
  }

  // 4. Test RPC functions
  try {
    const { error: rpcErr } = await testClient.rpc('get_landmarks_geojson');
    result.rpcWorking = !rpcErr;
  } catch {
    result.rpcWorking = false;
  }

  // Calculate final status and summary
  const tableSuccessCount = Object.values(result.tables).filter(t => t.accessible).length;
  const storageSuccessCount = Object.values(result.storage).filter(s => s.accessible).length;

  if (tableSuccessCount === tablesToTest.length && storageSuccessCount === bucketsToTest.length) {
    result.connected = true;
    result.summary = `Connected successfully to Supabase! All ${tablesToTest.length} tables and ${bucketsToTest.length} storage buckets are ready. (${result.latencyMs}ms)`;
  } else if (tableSuccessCount > 0 || result.authWorking) {
    result.connected = true;
    result.summary = `Connected to Supabase endpoint (${result.latencyMs}ms), but some tables or buckets need initialization.`;
    if (tableSuccessCount < tablesToTest.length) {
      result.recommendations.push(`Run the provided SQL schema in Supabase SQL Editor to create missing tables (${tablesToTest.length - tableSuccessCount} missing).`);
    }
    if (storageSuccessCount < bucketsToTest.length) {
      result.recommendations.push('Create storage buckets "phdy-receipts" and "member-photos" under Supabase Storage.');
    }
  } else {
    result.connected = false;
    result.summary = 'Could not authenticate or query Supabase tables. Check your anon public key and RLS policies.';
  }

  // Log friendly colorized report in browser console
  if (typeof console !== 'undefined') {
    const statusIcon = result.connected ? '✅' : '❌';
    console.group(`%c${statusIcon} Supabase Connection Diagnostic Report (${result.latencyMs}ms)`, 'font-weight: bold; font-size: 14px; color: #10b981;');
    console.log('Project URL:', result.url);
    console.log('Config Source:', result.source);
    console.log('Auth Working:', result.authWorking);
    console.log('Summary:', result.summary);
    console.table(
      Object.entries(result.tables).map(([table, stat]) => ({
        Table: table,
        Status: stat.accessible ? 'ONLINE' : 'MISSING / RESTRICTED',
        Rows: stat.count ?? 'N/A',
        Error: stat.error || '-'
      }))
    );
    console.table(
      Object.entries(result.storage).map(([bucket, stat]) => ({
        Bucket: bucket,
        Status: stat.accessible ? 'ONLINE' : 'MISSING / RESTRICTED',
        Error: stat.error || '-'
      }))
    );
    if (result.recommendations.length > 0) {
      console.warn('Action Items:', result.recommendations);
    }
    console.groupEnd();
  }

  return result;
};

// Expose diagnostic function on window for immediate F12 developer console access
if (typeof window !== 'undefined') {
  (window as any).testSupabaseConnection = testSupabaseConnection;
  (window as any).getSupabaseConfig = getSupabaseConfig;
  (window as any).setSupabaseRuntimeConfig = setSupabaseRuntimeConfig;
  (window as any).clearSupabaseRuntimeConfig = clearSupabaseRuntimeConfig;
}

// ============================================================================
// 1. PHDY INTERNAL REAL-TIME TREASURY, RESOLUTIONS & FUNDS SERVICE
// ============================================================================
export const phdyFundsService = {
  // Check whether accounting & resolution tables exist in Supabase
  async checkSchemaReady(): Promise<{ fundsReady: boolean; resolutionsReady: boolean; error?: string }> {
    if (!isSupabaseConfigured()) return { fundsReady: false, resolutionsReady: false, error: 'Supabase not configured' };
    try {
      const [fundsRes, resRes] = await Promise.all([
        supabase.from('phdy_fund_transactions').select('id', { count: 'exact', head: true }),
        supabase.from('phdy_resolutions').select('id', { count: 'exact', head: true }),
      ]);
      return {
        fundsReady: !fundsRes.error,
        resolutionsReady: !resRes.error,
        error: fundsRes.error?.message || resRes.error?.message,
      };
    } catch (err: any) {
      return { fundsReady: false, resolutionsReady: false, error: err?.message };
    }
  },

  // Fetch all transactions ordered by created_at / transaction_date descending
  async getTransactions(): Promise<{ rows: any[] | null; tableExists: boolean; error?: string }> {
    if (!isSupabaseConfigured()) return { rows: null, tableExists: false };
    try {
      const { data, error } = await supabase
        .from('phdy_fund_transactions')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        const missing = error.message?.toLowerCase().includes('schema cache') || error.code === '42P01';
        console.warn('[Supabase] Error fetching transactions:', error.message);
        return { rows: null, tableExists: !missing, error: error.message };
      }
      return { rows: data || [], tableExists: true };
    } catch (err: any) {
      console.warn('[Supabase] Exception in getTransactions:', err.message);
      return { rows: null, tableExists: false, error: err.message };
    }
  },

  // Add a new fund transaction
  async addTransaction(tx: {
    id: string;
    transaction_date: string;
    contributor_or_payee: string;
    type: 'Credit' | 'Debit';
    amount: number;
    purpose: string;
    category?: string;
    payment_mode?: string;
    receipt_voucher_url?: string;
    voucher_no?: string;
    resolution_id?: string;
    resolution_title?: string;
    financial_year?: string;
    balance_after?: number;
    notes?: string;
    created_by?: string;
  }) {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase is not configured yet.');
    }
    const { data, error } = await supabase
      .from('phdy_fund_transactions')
      .upsert([tx], { onConflict: 'id' })
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  // Update an existing fund transaction
  async updateTransaction(id: string, patch: Record<string, any>) {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { data, error } = await supabase
      .from('phdy_fund_transactions')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  // Bulk seed baseline transactions into Supabase
  async seedTransactions(records: Array<{
    id: string;
    transaction_date: string;
    contributor_or_payee: string;
    type: 'Credit' | 'Debit';
    amount: number;
    purpose: string;
    category?: string;
    payment_mode?: string;
    receipt_voucher_url?: string;
    voucher_no?: string;
    resolution_id?: string;
    resolution_title?: string;
    financial_year?: string;
    notes?: string;
  }>) {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const chunkSize = 200;
    for (let i = 0; i < records.length; i += chunkSize) {
      const chunk = records.slice(i, i + chunkSize);
      const { error } = await supabase
        .from('phdy_fund_transactions')
        .upsert(chunk, { onConflict: 'id' });
      if (error) throw error;
    }
    return true;
  },

  // Delete a fund transaction
  async deleteTransaction(id: string) {
    if (!isSupabaseConfigured()) return false;
    const { error } = await supabase
      .from('phdy_fund_transactions')
      .delete()
      .eq('id', id);
    if (error) throw error;
    return true;
  },

  // Fetch Resolutions from Supabase
  async getResolutions(): Promise<{ rows: any[] | null; tableExists: boolean }> {
    if (!isSupabaseConfigured()) return { rows: null, tableExists: false };
    try {
      const { data, error } = await supabase
        .from('phdy_resolutions')
        .select('*')
        .order('resolution_date', { ascending: false });
      if (error) {
        const missing = error.message?.toLowerCase().includes('schema cache') || error.code === '42P01';
        return { rows: null, tableExists: !missing };
      }
      return { rows: data || [], tableExists: true };
    } catch {
      return { rows: null, tableExists: false };
    }
  },

  // Add or update a Resolution
  async upsertResolution(res: {
    id: string;
    title: string;
    resolution_date: string;
    summary: string;
    passed_by?: string;
    status?: string;
    approved_budget?: number;
  }) {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const { data, error } = await supabase
      .from('phdy_resolutions')
      .upsert([res], { onConflict: 'id' })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async deleteResolution(id: string) {
    if (!isSupabaseConfigured()) return false;
    const { error } = await supabase
      .from('phdy_resolutions')
      .delete()
      .eq('id', id);
    if (error) throw error;
    return true;
  },

  // Subscribe to real-time changes on phdy_fund_transactions, phdy_resolutions & members
  subscribeToRealtime(onChange: (table: string) => void) {
    if (!isSupabaseConfigured()) return () => {};
    const channel = supabase
      .channel(`phdy-accounting-live-${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'phdy_fund_transactions' }, () => onChange('phdy_fund_transactions'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'phdy_resolutions' }, () => onChange('phdy_resolutions'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'members' }, () => onChange('members'))
      .subscribe();

    return () => {
      try {
        supabase.removeChannel(channel);
      } catch {}
    };
  },

  // Upload bill / receipt to Supabase Storage bucket 'phdy-receipts'
  async uploadReceipt(file: File) {
    if (!isSupabaseConfigured()) return null;
    try {
      const fileExt = file.name.split('.').pop() || 'jpg';
      const fileName = `receipt_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${fileExt}`;
      const filePath = `vouchers/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('phdy-receipts')
        .upload(filePath, file, {
          cacheControl: '3600',
          upsert: false
        });

      if (uploadError) {
        console.warn('[Supabase Storage] Error uploading receipt:', uploadError.message);
        return null;
      }

      const { data } = supabase.storage.from('phdy-receipts').getPublicUrl(filePath);
      return data?.publicUrl || null;
    } catch (err: any) {
      console.warn('[Supabase Storage] Upload exception:', err.message);
      return null;
    }
  }
};

// ============================================================================
// 1B. ADMIN USER MANAGEMENT & COMPLETE DB DELETION SERVICE
// ============================================================================
export const adminUsersService = {
  async getAllUsers() {
    if (!isSupabaseConfigured()) return [];
    const [profilesRes, membersRes, requestsRes, finRolesRes] = await Promise.all([
      supabase.from('profiles').select('*').order('created_at', { ascending: false }),
      supabase.from('members').select('id, user_id, full_name, status, membership_number, joined_at'),
      supabase.from('membership_requests').select('id, user_id, email, status, submitted_at'),
      supabase.from('finance_user_roles').select('user_id, role, is_active').then((r) => r, () => ({ data: [] as any[] })),
    ]);

    const profiles = profilesRes.data || [];
    const members = membersRes.data || [];
    const requests = requestsRes.data || [];
    const finRoles = (finRolesRes as any)?.data || [];

    const finRoleMap = new Map<string, 'finance_admin' | 'financial_officer' | 'member_viewer'>();
    finRoles.forEach((fr: any) => {
      if (fr.user_id && fr.is_active !== false && fr.role) {
        finRoleMap.set(fr.user_id, fr.role);
      }
    });

    // Strict filter matching fetchCanonicalActiveMembers: only approved registration-form members
    const activeMemberByUserId = new Map<string, any>();
    members.forEach((m: any) => {
      if (!m.user_id || m.user_id === '00000000-0000-0000-0000-000000000001') return;
      if (String(m.status || '').toLowerCase() !== 'active') return;
      const memNo = String(m.membership_number || '').trim().toUpperCase();
      if (!memNo || memNo === 'FOUNDING' || memNo === 'USER' || memNo === 'MEM') return;
      if (!memNo.startsWith('PHDY-')) return;
      activeMemberByUserId.set(m.user_id, m);
    });

    const approvedReqByUserId = new Map<string, any>();
    requests.forEach((r: any) => {
      if (!r.user_id || r.user_id === '00000000-0000-0000-0000-000000000001') return;
      const st = String(r.status || '').trim().toLowerCase();
      if (st === 'approved' || st === 'active' || st === 'accepted') {
        approvedReqByUserId.set(r.user_id, r);
      }
    });

    const byEmail = new Map<string, any>();

    profiles.forEach((p: any) => {
      const email = String(p.email || '').toLowerCase().trim();
      if (!email) return;
      if (String(p.status || '').toLowerCase() === 'blocked') return;

      const isDesignatedAdmin = email === 'vyomanautjagadeesh@gmail.com' || email === 'admin@phdy.org';
      const isPortalAdmin = Boolean(p.is_admin || isDesignatedAdmin);
      const memberRec = activeMemberByUserId.get(p.id);
      const approvedReq = approvedReqByUserId.get(p.id);
      const isApprovedMember = Boolean(memberRec || approvedReq);

      // Show ONLY approved members (plus active portal admins)
      if (!isApprovedMember && !isPortalAdmin) return;

      const explicitFinRole = finRoleMap.get(p.id);
      const financeRole: 'finance_admin' | 'financial_officer' | 'member_viewer' = isPortalAdmin
        ? 'finance_admin'
        : explicitFinRole || 'member_viewer';

      const role = isPortalAdmin
        ? 'admin'
        : explicitFinRole === 'financial_officer'
        ? 'treasurer'
        : 'phdy_member';

      byEmail.set(email, {
        id: p.id,
        name: p.full_name || memberRec?.full_name || email.split('@')[0],
        email,
        role,
        financeRole,
        membershipNumber: memberRec?.membership_number || '',
        isApprovedMember,
        joinedDate: (memberRec?.joined_at || approvedReq?.submitted_at || p.created_at || '').split('T')[0] || '',
        status: p.status === 'blocked' ? 'Blocked' : 'Active',
        source: 'supabase',
      });
    });

    return Array.from(byEmail.values());
  },

  async deleteUserCompletely(params: { userId?: string; email: string }): Promise<{
    deletedFromDb: boolean;
    authDeleted: boolean;
    message: string;
    needsSqlSetup?: boolean;
  }> {
    const cleanEmail = String(params.email || '').toLowerCase().trim();
    const targetUserId = params.userId?.trim() || undefined;

    if (!isSupabaseConfigured()) {
      return {
        deletedFromDb: false,
        authDeleted: false,
        message: 'Supabase is not configured; removed from local list only.',
      };
    }

    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData?.session?.access_token || '';

    // 1. Try server-side admin delete route (deletes auth.users + public tables if SUPABASE_SERVICE_ROLE_KEY is configured)
    if (accessToken) {
      try {
        const resp = await fetch('/api/admin/delete-user', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ userId: targetUserId, email: cleanEmail }),
        });
        if (resp.ok) {
          const json = await resp.json();
          if (json?.deleted) {
            return {
              deletedFromDb: true,
              authDeleted: Boolean(json.authDeleted),
              message: json.authDeleted
                ? 'User permanently deleted from Authentication and Database.'
                : 'User records deleted from Database.',
            };
          }
        }
      } catch (e) {
        console.warn('[adminUsersService] /api/admin/delete-user notice:', e);
      }
    }

    // 2. Try SQL SECURITY DEFINER RPC `admin_delete_user`
    let rpcSucceeded = false;
    try {
      const { error: rpcErr } = await supabase.rpc('admin_delete_user', {
        target_user_id: targetUserId || null,
        target_email: cleanEmail || null,
      });
      if (!rpcErr) {
        rpcSucceeded = true;
      }
    } catch {}

    // 3. Direct RLS-guarded cleanup across members, membership_requests, and profiles
    if (targetUserId) {
      await supabase.from('members').delete().eq('user_id', targetUserId);
      await supabase.from('membership_requests').delete().eq('user_id', targetUserId);
      await supabase.from('profiles').delete().eq('id', targetUserId);
    }
    if (cleanEmail) {
      await supabase.from('membership_requests').delete().ilike('email', cleanEmail);
      await supabase.from('profiles').delete().ilike('email', cleanEmail);
    }

    // 4. Verify whether profile row is actually gone in Supabase
    let stillExists = false;
    try {
      if (targetUserId) {
        const { data: checkById } = await supabase.from('profiles').select('id').eq('id', targetUserId).maybeSingle();
        if (checkById) stillExists = true;
      }
      if (!stillExists && cleanEmail) {
        const { data: checkByEmail } = await supabase.from('profiles').select('id').ilike('email', cleanEmail).maybeSingle();
        if (checkByEmail) stillExists = true;
      }
    } catch {}

    if (stillExists) {
      // Fallback: attempt to mark status blocked so user cannot log in if DELETE RLS wasn't applied yet
      if (targetUserId) {
        await supabase.from('profiles').update({ status: 'blocked' }).eq('id', targetUserId);
      } else if (cleanEmail) {
        await supabase.from('profiles').update({ status: 'blocked' }).ilike('email', cleanEmail);
      }
      return {
        deletedFromDb: false,
        authDeleted: false,
        needsSqlSetup: true,
        message: 'Supabase DELETE permission/RPC is not installed yet. Run the updated SQL script in Supabase Diagnostics -> SQL Schema Helper to enable full database & auth deletion.',
      };
    }

    invalidateActiveMembersCache();
    return {
      deletedFromDb: true,
      authDeleted: rpcSucceeded,
      message: rpcSucceeded
        ? 'User permanently deleted from Authentication and Supabase Database.'
        : 'User deleted from Supabase Database.',
    };
  },
};

// ============================================================================
// 1C. SHARED ACTIVE MEMBERS CACHE & FAST PARALLEL LOADER
// ============================================================================
const ACTIVE_MEMBERS_TTL_MS = 30_000;
let activeMembersCache: { data: any[]; ts: number } | null = null;
let activeMembersInFlight: Promise<any[]> | null = null;

export const invalidateActiveMembersCache = () => {
  activeMembersCache = null;
};

const isPlaceholderMemberName = (val?: string | null): boolean => {
  const s = String(val || '').trim().toLowerCase();
  return !s || s === 'phdy member' || s === 'member' || s === 'applicant' || s === 'registered user';
};

export const fetchCanonicalActiveMembers = async (forceRefresh = false): Promise<any[]> => {
  if (!isSupabaseConfigured()) return [];

  if (!forceRefresh && activeMembersCache && Date.now() - activeMembersCache.ts < ACTIVE_MEMBERS_TTL_MS) {
    return activeMembersCache.data;
  }

  if (!forceRefresh && activeMembersInFlight) {
    return activeMembersInFlight;
  }

  const run = async (): Promise<any[]> => {
    try {
      // Execute members join, lightweight membership_requests metadata, and session check in ONE parallel batch
      const [joinedRes, reqRes, sessionRes] = await Promise.all([
        supabase
          .from('members')
          .select(
            'id, user_id, membership_number, full_name, photo_url, date_of_birth, phone, qualification, reason_to_join, joined_at, approved_at, status, created_at, profiles:user_id(id, full_name, email, status, is_admin)'
          )
          .eq('status', 'active')
          .order('membership_number', { ascending: true }),
        supabase
          .from('membership_requests')
          .select('user_id, date_of_birth, phone, qualification, reason_to_join, submitted_at, reviewed_at'),
        supabase.auth.getSession(),
      ]);

      let rows: any[] = [];
      if (!joinedRes.error && Array.isArray(joinedRes.data)) {
        rows = joinedRes.data;
      } else {
        const plainRes = await supabase
          .from('members')
          .select(
            'id, user_id, membership_number, full_name, photo_url, date_of_birth, phone, qualification, reason_to_join, joined_at, approved_at, status, created_at'
          )
          .eq('status', 'active')
          .order('membership_number', { ascending: true });
        if (plainRes.error || !plainRes.data) return [];
        rows = plainRes.data;
      }

      // Only query profiles separately for rows where the PostgREST FK join didn't hydrate `profiles`
      const missingProfileIds = Array.from(
        new Set(rows.filter((m) => m.user_id && !m.profiles).map((m) => m.user_id))
      );
      const profilesMap = new Map<string, any>();
      if (missingProfileIds.length > 0) {
        try {
          const { data: profs } = await supabase
            .from('profiles')
            .select('id, full_name, email, status, is_admin')
            .in('id', missingProfileIds);
          if (Array.isArray(profs)) {
            profs.forEach((p: any) => profilesMap.set(p.id, p));
          }
        } catch {}
      }

      const requestsMap = new Map<string, any>();
      let allRequestsReadable = false;
      if (!reqRes.error && Array.isArray(reqRes.data)) {
        reqRes.data.forEach((r: any) => {
          if (r.user_id) requestsMap.set(r.user_id, r);
        });
        const uid = sessionRes?.data?.session?.user?.id;
        if (reqRes.data.some((r: any) => r.user_id && r.user_id !== uid)) {
          allRequestsReadable = true;
        }
      }

      // Strict filter: ONLY applicants who registered through the registration form
      const filtered = rows.filter((m) => {
        if (!m.user_id || m.user_id === '00000000-0000-0000-0000-000000000001') return false;
        const memNo = String(m.membership_number || '').trim().toUpperCase();
        if (!memNo || memNo === 'FOUNDING' || memNo === 'USER' || memNo === 'MEM') return false;
        if (!memNo.startsWith('PHDY-')) return false;
        if (allRequestsReadable && !requestsMap.has(m.user_id)) return false;
        return true;
      });

      // Only fetch request photos for members that actually lack a photo_url on `members`
      const missingPhotoIds = filtered.filter((m) => !m.photo_url).map((m) => m.user_id);
      const reqPhotosMap = new Map<string, string>();
      if (missingPhotoIds.length > 0) {
        try {
          const { data: photoRows } = await supabase
            .from('membership_requests')
            .select('user_id, photo_url')
            .in('user_id', missingPhotoIds);
          if (Array.isArray(photoRows)) {
            photoRows.forEach((pr: any) => {
              if (pr.user_id && pr.photo_url) reqPhotosMap.set(pr.user_id, pr.photo_url);
            });
          }
        } catch {}
      }

      const result = filtered.map((m) => {
        const prof = m.profiles || profilesMap.get(m.user_id) || null;
        const req = requestsMap.get(m.user_id) || null;
        const email = prof?.email || m.email || null;
        const resolvedName = !isPlaceholderMemberName(prof?.full_name)
          ? String(prof.full_name).trim()
          : !isPlaceholderMemberName(m.full_name)
          ? String(m.full_name).trim()
          : email
          ? String(email).split('@')[0]
          : 'PHDY Member';

        const photoUrl = m.photo_url || reqPhotosMap.get(m.user_id) || null;
        const phoneVal = m.phone || req?.phone || null;

        return {
          ...m,
          name: resolvedName,
          full_name: resolvedName,
          email,
          role: prof?.is_admin ? 'Administrator' : (m.role || 'PHDY Member'),
          photo_url: photoUrl,
          date_of_birth: m.date_of_birth || req?.date_of_birth || null,
          phone: phoneVal,
          mobile: phoneVal || '',
          qualification: m.qualification || req?.qualification || null,
          reason_to_join: m.reason_to_join || req?.reason_to_join || null,
          joined_at: m.joined_at || req?.submitted_at || m.approved_at || m.created_at || '',
          approved_at: m.approved_at || req?.reviewed_at || m.joined_at || m.created_at || '',
          profiles: prof || undefined,
          is_active: true,
        };
      });

      activeMembersCache = { data: result, ts: Date.now() };
      return result;
    } catch {
      return activeMembersCache?.data || [];
    } finally {
      activeMembersInFlight = null;
    }
  };

  activeMembersInFlight = run();
  return activeMembersInFlight;
};

// ============================================================================
// 2. MEMBERSHIP & USER REGISTRATION SERVICE
// ============================================================================
export const membershipService = {
  // Submit a new join request from Contact / Join Us page
  async submitJoinRequest(formData: {
    fullName: string;
    phone: string;
    email?: string;
    dob?: string;
    age?: number;
    gender?: string;
    education?: string;
    address?: string;
    motivation?: string;
    photoFile?: File | null;
  }) {
    let uploadedPhotoUrl = '';

    // If photo file provided and Supabase is configured, upload to 'member-photos' bucket
    if (formData.photoFile && isSupabaseConfigured()) {
      try {
        const fileExt = formData.photoFile.name.split('.').pop() || 'jpg';
        const fileName = `member_${Date.now()}_${formData.phone}.${fileExt}`;
        const filePath = `applicants/${fileName}`;

        const { error: uploadError } = await supabase.storage
          .from('member-photos')
          .upload(filePath, formData.photoFile, { upsert: true });

        if (!uploadError) {
          const { data } = supabase.storage.from('member-photos').getPublicUrl(filePath);
          uploadedPhotoUrl = data?.publicUrl || '';
        }
      } catch (err) {
        console.warn('[Supabase Storage] Member photo upload skipped:', err);
      }
    }

    if (isSupabaseConfigured()) {
      const { data, error } = await supabase
        .from('membership_requests')
        .insert([{
          full_name: formData.fullName,
          phone: formData.phone,
          email: formData.email || null,
          education: formData.education || null,
          address: formData.address || null,
          motivation: formData.motivation || null,
          photo_url: uploadedPhotoUrl || null,
          status: 'Pending'
        }])
        .select()
        .single();

      if (error) throw error;
      return { success: true, data };
    }

    return { success: false, reason: 'unconfigured' };
  },

  // Get active approved members who registered through the registration form (cached + deduplicated)
  async getActiveMembers(forceRefresh = false) {
    return fetchCanonicalActiveMembers(forceRefresh);
  },

  // Get all membership applications / join requests with applicant profile details
  async getMembershipRequests() {
    if (!isSupabaseConfigured()) return null;
    const hydrateProfiles = async (rows: any[]) => {
      const missingIds = Array.from(
        new Set(rows.filter((r) => !r.profiles && r.user_id).map((r) => r.user_id))
      );
      if (missingIds.length === 0) return rows;
      try {
        const { data: profs } = await supabase
          .from('profiles')
          .select('id, full_name, email, status, is_admin')
          .in('id', missingIds);
        if (Array.isArray(profs)) {
          const map = new Map(profs.map((p: any) => [p.id, p]));
          return rows.map((r) => ({ ...r, profiles: r.profiles || map.get(r.user_id) || null }));
        }
      } catch {}
      return rows;
    };

    try {
      const { data, error } = await supabase
        .from('membership_requests')
        .select('*, profiles:user_id(id, full_name, email, status, is_admin)')
        .order('submitted_at', { ascending: false });

      if (!error && data) {
        return await hydrateProfiles(data);
      }

      const res2 = await supabase
        .from('membership_requests')
        .select('*')
        .order('submitted_at', { ascending: false });
      if (!res2.error && res2.data) {
        return await hydrateProfiles(res2.data);
      }

      const res3 = await supabase.from('membership_requests').select('*');
      if (!res3.error && res3.data) {
        return await hydrateProfiles(res3.data);
      }
      return null;
    } catch {
      try {
        const { data } = await supabase.from('membership_requests').select('*');
        return data ? await hydrateProfiles(data) : null;
      } catch {
        return null;
      }
    }
  },

  // Update a join request status ('Pending', 'Approved', 'Rejected')
  async updateRequestStatus(id: string, status: 'Pending' | 'Approved' | 'Rejected') {
    if (!isSupabaseConfigured()) return false;
    try {
      const { error } = await supabase
        .from('membership_requests')
        .update({ status })
        .eq('id', id);
      return !error;
    } catch {
      return false;
    }
  },

  // Approve a join request and promote to official members table
  async approveAndCreateMember(req: {
    requestId?: string;
    email?: string;
    phone?: string;
    name: string;
    role?: string;
    qualification?: string;
    mobile?: string;
    photo_url?: string;
  }) {
    if (!isSupabaseConfigured()) return false;
    try {
      if (req.requestId) {
        await supabase
          .from('membership_requests')
          .update({ status: 'approved' })
          .eq('id', req.requestId);
        await supabase
          .from('membership_requests')
          .update({ status: 'Approved' })
          .eq('id', req.requestId);
      }
      if (req.email) {
        await supabase
          .from('membership_requests')
          .update({ status: 'approved' })
          .eq('email', req.email);
        await supabase
          .from('membership_requests')
          .update({ status: 'Approved' })
          .eq('email', req.email);
      }
      if (req.phone) {
        await supabase
          .from('membership_requests')
          .update({ status: 'approved' })
          .eq('phone', req.phone);
        await supabase
          .from('membership_requests')
          .update({ status: 'Approved' })
          .eq('phone', req.phone);
      }

      await supabase
        .from('members')
        .insert([{
          full_name: req.name,
          qualification: req.qualification || null,
          phone: req.mobile || null,
          photo_url: req.photo_url || null,
          status: 'active'
        }]);

      return true;
    } catch {
      return false;
    }
  },

  // Add a member directly into members table
  async addMember(member: {
    name: string;
    role?: string;
    qualification?: string;
    mobile?: string;
    photo_url?: string;
  }) {
    if (!isSupabaseConfigured()) return null;
    try {
      const { data, error } = await supabase
        .from('members')
        .insert([{
          full_name: member.name,
          qualification: member.qualification || null,
          phone: member.mobile || null,
          photo_url: member.photo_url || null,
          status: 'active'
        }])
        .select()
        .single();
      if (!error && data) return { id: data.id, name: data.full_name, role: 'Active Member', qualification: data.qualification, mobile: data.phone, photo_url: data.photo_url, is_active: true };
    } catch {}

    return null;
  },

  // Remove a member from members table
  async deleteMember(id: string) {
    if (!isSupabaseConfigured()) return false;
    try {
      const { error } = await supabase
        .from('members')
        .delete()
        .eq('id', id);
      if (!error) {
        invalidateActiveMembersCache();
        return true;
      }
    } catch {}

    return false;
  }
};

// ============================================================================
// 3. VILLAGE GRAM PANCHAYAT ACCOUNTING SERVICE
// ============================================================================
export const villageAccountingService = {
  // Fetch vouchers for a specific financial year
  async getVouchersByYear(financialYear: string) {
    if (!isSupabaseConfigured()) return null;
    try {
      const { data, error } = await supabase
        .from('village_panchayat_accounting')
        .select('*')
        .eq('financial_year', financialYear)
        .order('id', { ascending: true });

      if (error) {
        console.warn('[Supabase] Error fetching accounting records:', error.message);
        return null;
      }
      return data;
    } catch {
      return null;
    }
  },

  // Alias for getVouchersByYear
  async getAccountingVouchers(financialYear: string) {
    return this.getVouchersByYear(financialYear);
  },

  // Add a new accounting voucher
  async addVoucher(voucher: {
    financial_year: string;
    month: string;
    type: 'Income' | 'Expenditure';
    description: string;
    voucher_id?: string;
    pdf_url?: string;
    amount?: number;
  }) {
    if (!isSupabaseConfigured()) return null;
    try {
      const { data, error } = await supabase
        .from('village_panchayat_accounting')
        .insert([voucher])
        .select()
        .single();
      if (error) throw error;
      return data;
    } catch (e) {
      console.warn('[Supabase] addVoucher error:', e);
      return null;
    }
  },

  // Delete an accounting voucher
  async deleteVoucher(id: number | string) {
    if (!isSupabaseConfigured()) return false;
    try {
      const { error } = await supabase
        .from('village_panchayat_accounting')
        .delete()
        .eq('id', id);
      return !error;
    } catch {
      return false;
    }
  },

  // Bulk seed/insert vouchers from Account_config.json into Supabase
  async seedVouchers(vouchers: Array<{
    financial_year: string;
    month: string;
    type: 'Income' | 'Expenditure';
    description: string;
    voucher_id?: string;
    pdf_url?: string;
    amount?: number;
  }>) {
    if (!isSupabaseConfigured()) return null;
    const { data, error } = await supabase
      .from('village_panchayat_accounting')
      .insert(vouchers);

    if (error) throw error;
    return data;
  }
};

// ============================================================================
// 4. VILLAGE GIS LANDMARKS SERVICE
// ============================================================================
export const landmarksService = {
  // Fetch GeoJSON FeatureCollection directly from Supabase
  async getLandmarksFeatureCollection() {
    if (!isSupabaseConfigured()) return null;
    try {
      // 1. Try stored procedure if created
      const { data: rpcData, error: rpcError } = await supabase.rpc('get_landmarks_geojson');
      if (!rpcError && rpcData) {
        return rpcData;
      }

      // 2. Direct table select fallback
      const { data: rows, error: selectError } = await supabase
        .from('landmarks')
        .select('id, name, type, category, latitude, longitude, properties');

      if (selectError || !rows) return null;

      return {
        type: 'FeatureCollection',
        name: 'Pedda_harivanam_point',
        crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' } },
        features: rows.map((r: any) => ({
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: [r.longitude, r.latitude]
          },
          properties: {
            id: r.id,
            Name: r.name,
            type: r.type,
            category: r.category,
            ...(r.properties || {})
          }
        }))
      };
    } catch {
      return null;
    }
  }
};

export const gisLayersService = {
  async saveLayer(layerType: 'points' | 'polygons' | 'lines', geoJsonString: string) {
    localStorage.setItem(`phdy_gis_${layerType}`, geoJsonString);
    if (!isSupabaseConfigured()) return { success: true };
    try {
      await supabase.from('village_gis_layers').upsert({
        layer_type: layerType,
        geojson_data: JSON.parse(geoJsonString),
        updated_at: new Date().toISOString()
      }, { onConflict: 'layer_type' });
    } catch (e) {}
    return { success: true };
  },

  async loadLayer(layerType: 'points' | 'polygons' | 'lines') {
    const cached = localStorage.getItem(`phdy_gis_${layerType}`);
    if (cached) {
      try { return JSON.parse(cached); } catch {}
    }
    if (!isSupabaseConfigured()) return null;
    try {
      const { data } = await supabase.from('village_gis_layers').select('geojson_data').eq('layer_type', layerType).maybeSingle();
      if (data?.geojson_data) {
        localStorage.setItem(`phdy_gis_${layerType}`, JSON.stringify(data.geojson_data));
        return data.geojson_data;
      }
    } catch {}
    return null;
  }
};
