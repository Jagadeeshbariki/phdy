import React, { useState, useRef, useEffect } from 'react';
import { 
  RefreshCw, 
  ShieldCheck, 
  Coins, 
  Users, 
  UserCheck, 
  Search, 
  Filter, 
  CheckCircle2, 
  AlertCircle,
  Clock,
  XCircle,
  UserPlus,
  Trash2,
  X,
  Plus,
  Lock,
  Mail,
  Calendar,
  ShieldAlert,
  Camera,
  KeyRound,
  Copy,
  Award,
  Download
} from 'lucide-react';
import { LoggedInUser } from '../App';
import { WORKS_DATA } from '../constants';
import CameraModal from '../components/CameraModal';
import { MemberIdCard } from '../components/MemberIdCard';
import {
  MemberIdCardData,
  downloadMemberIdCardPng,
  formatMemberRole,
} from '../utils/memberIdCardGenerator';
import { getCurrentFinancialYear, getFinancialYearsList } from '../types';
import { 
  addRecordToLocalCache, 
  removeRecordFromLocalCache 
} from '../utils/accountingHelper';
import { 
  isSupabaseConfigured, 
  supabase, 
  membershipService, 
  villageAccountingService,
  getAuthRedirectUrl,
  gisLayersService,
  adminUsersService,
  invalidateActiveMembersCache
} from '../lib/supabaseClient';

const CLOUDINARY_CLOUD_NAME = 'dbohmpxko';
const CLOUDINARY_UPLOAD_PRESET = 'phdy_preset'; 

const formatDisplayDate = (dateStr: string | undefined): string => {
  if (!dateStr) return '';
  const trimmed = String(dateStr).trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) return trimmed;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parts = trimmed.split('-');
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  const d = new Date(trimmed);
  if (isNaN(d.getTime())) return trimmed;
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}; 

type AdminTab = 'members' | 'accounting' | 'works' | 'joinRequests' | 'users' | 'gis';

export interface SystemUserRecord {
  id?: string;
  name: string;
  email: string;
  role: 'admin' | 'treasurer' | 'Phdy_member' | 'user' | string;
  joinedDate?: string;
  status?: string;
  password?: string;
  phone?: string;
  source?: string;
}

export const loadInitialUsers = (currentLoggedInUser?: LoggedInUser | null): SystemUserRecord[] => {
  const userMap = new Map<string, SystemUserRecord>();

  // Only include the current logged-in user as a safety base to ensure the UI remains accessible
  if (currentLoggedInUser && currentLoggedInUser.email) {
    const key = String(currentLoggedInUser.email || '').toLowerCase().trim();
    userMap.set(key, {
      name: key.split('@')[0],
      email: key,
      role: currentLoggedInUser.role || 'admin',
      joinedDate: new Date().toISOString().split('T')[0],
      status: 'Active'
    });
  }

  return Array.from(userMap.values());
};

interface AdminPageProps {
  loggedInUser: LoggedInUser | null;
  onLoginSuccess: (user: LoggedInUser) => void;
  onLogout: () => void;
  onNavigate?: (page: any) => void;
}

const AdminPage: React.FC<AdminPageProps> = ({ loggedInUser, onLoginSuccess, onLogout, onNavigate }) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('members');
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'forgot' | 'reset'>('login');
  const [loginData, setLoginData] = useState({ name: '', email: '', password: '', otp: '', newPassword: '' });
  const [authError, setAuthError] = useState('');
  const [authSuccess, setAuthSuccess] = useState('');
  const [isAuthenticating, setIsAuthenticating] = useState(false);

  // Form states
  const [accountingFormData, setAccountingFormData] = useState({ FinancialYear: getCurrentFinancialYear(), Month: 'January', Type: 'Expenditure', Description: '', BillLink: '' });
  const [worksFormData, setWorksFormData] = useState({ title: '', date: '', description: '', youtubeLink: '' });
  
  // Multiple files for works
  const [workPhotos, setWorkPhotos] = useState<File[]>([]);
  const [workDocs, setWorkDocs] = useState<File[]>([]);
  
  const [status, setStatus] = useState<'idle' | 'uploading' | 'submitting' | 'success' | 'error'>('idle');
  const [spreadsheetMembers, setSpreadsheetMembers] = useState<any[]>([]);
  const [spreadsheetWorks, setSpreadsheetWorks] = useState<any[]>([]);
  const [spreadsheetAccounting, setSpreadsheetAccounting] = useState<any[]>([]);
  const [spreadsheetJoinRequests, setSpreadsheetJoinRequests] = useState<any[]>([]);
  const [spreadsheetUsers, setSpreadsheetUsers] = useState<any[]>(() => loadInitialUsers(loggedInUser));
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deletingAccountingDesc, setDeletingAccountingDesc] = useState<string | null>(null);
  const [processingRequest, setProcessingRequest] = useState<string | null>(null);
  const [showResetPopup, setShowResetPopup] = useState(false);
  const [resetPopupState, setResetPopupState] = useState<'idle' | 'sending_otp' | 'awaiting_otp' | 'resetting' | 'success'>('idle');
  const [resetData, setResetData] = useState({ otp: '', newPassword: '' });
  const [resetError, setResetError] = useState('');
  const [joinRequestFilter, setJoinRequestFilter] = useState<'in_progress' | 'approved' | 'rejected' | 'all'>('in_progress');
  const [updatingUserEmail, setUpdatingUserEmail] = useState<string | null>(null);
  const [userRoleSuccess, setUserRoleSuccess] = useState<string>('');
  const [userSearchTerm, setUserSearchTerm] = useState<string>('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | 'admin' | 'treasurer' | 'phdy_member' | 'user'>('all');
  const [isCameraModalOpen, setIsCameraModalOpen] = useState(false);
  const [updatingMemberTarget, setUpdatingMemberTarget] = useState<{ id?: string; userId?: string; email?: string; name?: string } | null>(null);
  const [failedMemberImages, setFailedMemberImages] = useState<Record<string, boolean>>({});
  const [adminResetModalUser, setAdminResetModalUser] = useState<SystemUserRecord | null>(null);
  const [adminNewPassword, setAdminNewPassword] = useState<string>('');
  const [adminResetSuccess, setAdminResetSuccess] = useState<string>('');
  const [gisStatus, setGisStatus] = useState<string>('');

  const handleGeoJsonUpload = async (layerType: 'points' | 'polygons' | 'lines', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      if (!json.type || !Array.isArray(json.features)) {
        throw new Error('Invalid GeoJSON FeatureCollection structure.');
      }
      await gisLayersService.saveLayer(layerType, text);
      setGisStatus(`Successfully uploaded & saved ${layerType.toUpperCase()} GeoJSON layer! (${json.features.length} features)`);
      setTimeout(() => setGisStatus(''), 6000);
    } catch (err: any) {
      setGisStatus(`Error uploading ${layerType}: ${err.message}`);
    }
  };
  const [selectedMemberForCard, setSelectedMemberForCard] = useState<any | null>(null);
  const [isDownloadingAdminCard, setIsDownloadingAdminCard] = useState(false);
  const [adminCardDownloadError, setAdminCardDownloadError] = useState<string | null>(null);

  const getAdminCardData = (member: any): MemberIdCardData => {
    const memberUserId = String(member.userId || member.user_id || '').trim();
    const memberEmail = String(member.Email || member.email || '').trim().toLowerCase();
    const memberName = String(member.Name || member.name || '').trim().toLowerCase();

    const matchedUser = spreadsheetUsers.find((u: any) => {
      const uId = String(u.id || '').trim();
      const uEmail = String(u.email || '').trim().toLowerCase();
      const uName = String(u.name || '').trim().toLowerCase();
      return (
        (memberUserId && uId === memberUserId) ||
        (memberEmail && uEmail === memberEmail) ||
        (memberName && uName === memberName)
      );
    });

    const matchedReq = spreadsheetJoinRequests.find((r: any) => {
      const rUserId = String(r.user_id || '').trim();
      const rEmail = String(r.email || r.Email || '').trim().toLowerCase();
      const rName = String(r.fullName || r.FullName || r.name || r.Name || '').trim().toLowerCase();
      return (
        (memberUserId && rUserId === memberUserId) ||
        (memberEmail && rEmail === memberEmail) ||
        (memberName && rName === memberName)
      );
    });

    const rawRole =
      member.Role ||
      member.role ||
      matchedUser?.role ||
      'PHDY Member';

    const joinedDate =
      member.JoinedDate ||
      member.joined_at ||
      matchedReq?.date ||
      matchedUser?.joinedDate ||
      null;

    const approvedDate =
      member.ApprovedDate ||
      member.approved_at ||
      matchedReq?.reviewed_at ||
      joinedDate ||
      null;

    const dateOfBirth =
      member.DOB ||
      member.date_of_birth ||
      matchedReq?.dob ||
      null;

    const qualificationValue = member.Qualification || matchedReq?.qualification || '';
    const cleanQualification =
      qualificationValue && qualificationValue !== 'Nill' ? qualificationValue : null;

    return {
      fullName: member.Name || member.name || 'PHDY Member',
      role: formatMemberRole(rawRole),
      membershipNumber: member["Id.No"] || member.membership_number || 'PHDY-MEMBER',
      status: member.Status === 'Approved' ? 'Active' : (member.Status || 'Active'),
      photoUrl: member.ImageURL || member.photo_url || matchedReq?.photoUrl || null,
      joinedDate,
      approvedDate,
      dateOfBirth,
      qualification: cleanQualification,
      phone: member.Phone || member.phone || matchedReq?.phone || null,
    };
  };

  const handleDownloadAdminCard = async () => {
    if (!selectedMemberForCard) return;
    setIsDownloadingAdminCard(true);
    setAdminCardDownloadError(null);
    try {
      await downloadMemberIdCardPng(getAdminCardData(selectedMemberForCard));
    } catch (e) {
      console.error('Admin download card error:', e);
      setAdminCardDownloadError('Could not generate the ID card image. Please try again.');
    } finally {
      setIsDownloadingAdminCard(false);
    }
  };
  
  // Add user modal states
  const [isAddUserModalOpen, setIsAddUserModalOpen] = useState(false);
  const [newUserData, setNewUserData] = useState<{ name: string; email: string; role: string }>({
    name: '',
    email: '',
    role: 'Phdy_member'
  });

  // Approved Member Credentials Delivery Modal
  const [approvedCredentials, setApprovedCredentials] = useState<{
    name: string;
    email: string;
    phone: string;
    role: string;
    password: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);
  
  const workPhotosRef = useRef<HTMLInputElement>(null);
  const workDocsRef = useRef<HTMLInputElement>(null);

  const normalizeStatus = (raw?: string): 'In Progress' | 'Approved' | 'Rejected' => {
    const s = String(raw || '').trim().toLowerCase();
    if (s === 'approved' || s === 'accept' || s === 'accepted') return 'Approved';
    if (s === 'rejected' || s === 'reject' || s === 'declined') return 'Rejected';
    return 'In Progress';
  };

  const fetchSpreadsheetMembers = async (forceRefresh = false) => {
    if (!loggedInUser) return;
    setIsRefreshing(true);
    try {
      // Strictly fetch approved members who registered through the registration form
      let membersFromSupabase: any[] = [];
      if (isSupabaseConfigured()) {
        try {
          const res = await membershipService.getActiveMembers(forceRefresh);
          if (res && Array.isArray(res)) {
            membersFromSupabase = res;
          }
        } catch (e) {
          console.warn("[Supabase] Member fetch notice:", e);
        }
      }

      const memberMap = new Map<string, any>();

      membersFromSupabase.forEach((sm: any) => {
        const key = String(sm.user_id || sm.membership_number || sm.email || sm.id || '').trim().toLowerCase();
        if (!key) return;
        const displayName = String(sm.full_name || sm.name || '').trim() || (sm.email ? sm.email.split('@')[0] : 'PHDY Member');
        memberMap.set(key, {
          supabaseId: sm.id,
          userId: sm.user_id,
          "Id.No": sm.membership_number || sm.id || 'MEMBER',
          Name: displayName,
          Role: sm.role || 'PHDY Member',
          DOB: sm.date_of_birth || '',
          JoinedDate: sm.joined_at || '',
          ApprovedDate: sm.approved_at || sm.joined_at || '',
          Qualification: sm.qualification || '',
          Motivation: sm.reason_to_join || '',
          ImageURL: sm.photo_url || '',
          Status: 'Approved',
          Source: 'Registration Form',
          Email: sm.email || '',
          Phone: sm.mobile || sm.phone || ''
        });
      });

      setSpreadsheetMembers(Array.from(memberMap.values()));
    } catch (e) {
      console.warn("Failed to fetch members:", e);
    } finally {
      setIsRefreshing(false);
    }
  };

  const fetchSpreadsheetAccounting = async () => {
    if (!loggedInUser) return;
    setIsRefreshing(true);
    try {
      if (isSupabaseConfigured()) {
        const rows = await villageAccountingService.getAccountingVouchers(accountingFormData.FinancialYear);
        if (rows && rows.length > 0) {
          const mapped = rows.map((r: any) => ({
            id: r.id,
            FinancialYear: r.financial_year,
            Month: r.month,
            Type: r.type,
            Description: r.description,
            BillLink: r.pdf_url || ''
          }));
          setSpreadsheetAccounting(mapped);
          setIsRefreshing(false);
          return;
        }
      }
      const cached = localStorage.getItem('phdy_accounting_local_records_v1');
      if (cached) {
        setSpreadsheetAccounting(JSON.parse(cached));
      }
    } catch (e) {
      console.warn("Failed to fetch accounting:", e);
    } finally {
      setIsRefreshing(false);
    }
  };

  const fetchSpreadsheetWorks = async () => {
    if (!loggedInUser) return;
    setIsRefreshing(true);
    try {
      const cached = sessionStorage.getItem('phdy_works_cache');
      if (cached) {
        setSpreadsheetWorks(JSON.parse(cached));
      } else {
        setSpreadsheetWorks(WORKS_DATA);
      }
    } catch (e) {
      console.warn("Failed to fetch works:", e);
    } finally {
      setIsRefreshing(false);
    }
  };

  const fetchSpreadsheetJoinRequests = async () => {
    if (!loggedInUser || loggedInUser.role !== 'admin') return;
    setIsRefreshing(true);

    try {
      let supaRequests: any[] = [];
      if (isSupabaseConfigured()) {
        try {
          const res = await membershipService.getMembershipRequests();
          if (res && Array.isArray(res)) {
            supaRequests = res;
          }
        } catch (e) {
          console.warn("[Supabase] Failed to fetch join requests:", e);
        }
      }

      // Map Supabase membership_requests directly with hydrated profile details
      const formattedList = supaRequests.map(r => {
        const email = r.profiles?.email || r.email || '';
        const rawFullName = String(r.profiles?.full_name || r.full_name || r.fullName || '').trim();
        const isGeneric = ['applicant', 'member', 'phdy member', 'registered user'].includes(rawFullName.toLowerCase());
        const fullName = (!rawFullName || isGeneric) ? (email ? email.split('@')[0] : 'Applicant') : rawFullName;
        const phone = r.phone || '';
        const qualification = r.qualification || '';
        const reason = r.reason_to_join || r.motivation || r.reason || '';
        const photoUrl = r.photo_url || r.photoUrl || '';
        const dob = r.date_of_birth || r.dob || '';
        const rawStatus = r.status || 'pending';
        let status = 'In Progress';
        if (rawStatus.toLowerCase() === 'approved' || rawStatus.toLowerCase() === 'active') {
          status = 'Approved';
        } else if (rawStatus.toLowerCase() === 'rejected') {
          status = 'Rejected';
        } else {
          status = 'In Progress';
        }
        const date = r.submitted_at || r.created_at || '';

        return {
          id: r.id,
          user_id: r.user_id || r.profiles?.id || null,
          fullName,
          email,
          phone,
          dob,
          qualification,
          reason,
          photoUrl,
          status,
          date,
          reviewed_at: r.reviewed_at || null
        };
      });

      setSpreadsheetJoinRequests(formattedList);
    } catch (e) {
      console.warn("Failed to fetch join requests:", e);
    } finally {
      setIsRefreshing(false);
    }
  };

  const fetchSpreadsheetUsers = async () => {
    if (!loggedInUser || loggedInUser.role !== 'admin') return;
    setIsRefreshing(true);

    try {
      const userMap = new Map<string, any>();
      
      // 1. Fetch authoritative live users directly from Supabase (profiles + members + requests)
      if (isSupabaseConfigured()) {
        try {
          const dbUsers = await adminUsersService.getAllUsers();
          dbUsers.forEach((u: any) => {
            if (u && u.email) {
              userMap.set(String(u.email).toLowerCase().trim(), u);
            }
          });
        } catch (err) {
          console.warn("[Supabase] Failed to fetch profiles:", err);
        }
      }

      // 2. Include current logged-in admin if not already returned
      const currentAdminKey = loggedInUser?.email?.toLowerCase().trim();
      if (currentAdminKey && !userMap.has(currentAdminKey)) {
        userMap.set(currentAdminKey, {
          name: loggedInUser?.name || currentAdminKey.split('@')[0],
          email: currentAdminKey,
          role: loggedInUser?.role || 'admin',
          joinedDate: new Date().toISOString().split('T')[0],
          status: 'Active'
        });
      }

      // 3. Merge non-deleted local entries only when Supabase is unconfigured or for roles like treasurer
      try {
        const saved: any[] = JSON.parse(localStorage.getItem('phdy_registered_users_list') || '[]');
        if (Array.isArray(saved)) {
          saved.forEach(u => {
            if (u && u.email) {
              const email = String(u.email).toLowerCase().trim();
              const existingDb = userMap.get(email);
              if (existingDb) {
                // Preserve local treasurer override if assigned locally
                const localRole = String(u.role || '').toLowerCase();
                if (localRole === 'treasurer' || localRole === 'tressurer') {
                  existingDb.role = 'treasurer';
                }
              } else if (!isSupabaseConfigured()) {
                userMap.set(email, {
                  name: u.name || email.split('@')[0],
                  email: email,
                  role: u.role || 'user',
                  joinedDate: u.joinedDate || '2026-01-01',
                  status: u.status || 'Active'
                });
              }
            }
          });
        }
      } catch (e) {}

      const resolvedUsers = Array.from(userMap.values());
      setSpreadsheetUsers(resolvedUsers);
      try {
        localStorage.setItem('phdy_registered_users_list', JSON.stringify(resolvedUsers));
      } catch {}
    } catch (e) {
      console.warn("Failed to fetch users:", e);
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loggedInUser || loggedInUser.role !== 'admin') {
      alert("Permission denied: Only an Administrator can add new users.");
      return;
    }
    if (!newUserData.name.trim()) return alert("User name is required.");
    if (!newUserData.email.trim() || !newUserData.email.includes('@')) return alert("Valid email address is required.");

    const emailLower = String(newUserData.email || '').trim().toLowerCase();
    const newUser = {
      name: newUserData.name.trim(),
      email: emailLower,
      role: newUserData.role,
      joinedDate: new Date().toISOString().split('T')[0],
      status: 'Active'
    };

    // 1. Update React state immediately
    setSpreadsheetUsers(prev => {
      const existingIndex = prev.findIndex(u => String(u.email).toLowerCase() === emailLower);
      if (existingIndex >= 0) {
        const updated = [...prev];
        updated[existingIndex] = { ...updated[existingIndex], ...newUser };
        return updated;
      }
      return [newUser, ...prev];
    });

    // 2. Persist in registered users cache
    try {
      const existingList: any[] = JSON.parse(localStorage.getItem('phdy_registered_users_list') || '[]');
      const filtered = existingList.filter(u => String(u.email).toLowerCase() !== emailLower);
      filtered.unshift(newUser);
      localStorage.setItem('phdy_registered_users_list', JSON.stringify(filtered));
    } catch (e) {}

    setIsAddUserModalOpen(false);
    setNewUserData({ name: '', email: '', role: 'phdy_member' });
    setUserRoleSuccess(`User ${newUser.name} (${newUser.email}) added successfully with role "${newUser.role}".`);
    setTimeout(() => setUserRoleSuccess(''), 5000);
  };

  const handleDeleteUser = async (userRecord: { id?: string; email: string } | string) => {
    if (!loggedInUser || loggedInUser.role !== 'admin') {
      alert("Permission denied: Only an Administrator can remove users.");
      return;
    }
    const email = typeof userRecord === 'string' ? userRecord : userRecord.email;
    const userId = typeof userRecord === 'string' ? undefined : userRecord.id;
    const userEmail = String(loggedInUser?.email || '').toLowerCase().trim();
    const targetEmail = String(email || '').toLowerCase().trim();
    if (targetEmail && userEmail && targetEmail === userEmail) {
      alert("You cannot delete your own logged-in administrator account.");
      return;
    }
    if (!window.confirm(`Are you sure you want to permanently delete user "${email}" from the database and directory?`)) return;

    setUpdatingUserEmail(email);
    try {
      // 1. Delete from Supabase Database (and Auth if configured)
      const result = await adminUsersService.deleteUserCompletely({
        userId,
        email: targetEmail,
      });

      if (result.needsSqlSetup) {
        alert(result.message);
        await fetchSpreadsheetUsers();
        return;
      }

      // 2. Update local state and caches only after DB deletion succeeds (or offline fallback)
      setSpreadsheetUsers(prev => prev.filter(u => String(u.email || '').toLowerCase().trim() !== targetEmail));

      try {
        const existingList: any[] = JSON.parse(localStorage.getItem('phdy_registered_users_list') || '[]');
        const filtered = existingList.filter(u => String(u.email || '').toLowerCase().trim() !== targetEmail);
        localStorage.setItem('phdy_registered_users_list', JSON.stringify(filtered));

        const cachedReqs: any[] = JSON.parse(localStorage.getItem('phdy_join_requests_cache') || '[]');
        const filteredReqs = cachedReqs.filter(r => String(r.email || '').toLowerCase().trim() !== targetEmail);
        localStorage.setItem('phdy_join_requests_cache', JSON.stringify(filteredReqs));
      } catch {}

      await Promise.all([fetchSpreadsheetUsers(), fetchSpreadsheetMembers()]);
      setUserRoleSuccess(result.message || `User ${email} was removed from the database.`);
      setTimeout(() => setUserRoleSuccess(''), 6000);
    } catch (err: any) {
      console.error("Could not delete user from DB:", err);
      alert(`Failed to delete user from database: ${err?.message || 'Unknown error'}`);
    } finally {
      setUpdatingUserEmail(null);
    }
  };

  const handleUpdateUserRole = async (email: string, targetRole: string) => {
    if (!loggedInUser || loggedInUser.role !== 'admin') {
      alert("Permission denied: Only an Administrator can promote or change user roles.");
      return;
    }

    const userEmail = String(loggedInUser?.email || '').toLowerCase().trim();
    const targetEmail = String(email || '').toLowerCase().trim();
    const targetUser = spreadsheetUsers.find(u => String(u.email || '').toLowerCase().trim() === targetEmail);
    const currentRole = targetUser?.role || 'user';
    if (currentRole === targetRole) return;

    const roleNameMap: Record<string, string> = {
      admin: 'Administrator (Full Access)',
      treasurer: 'Treasurer (Funds & Internal Access)',
      phdy_member: 'PHDY Member (Internal Portal)',
      user: 'Standard Registered User'
    };
    const targetRoleLabel = roleNameMap[targetRole] || targetRole;

    if (targetEmail && userEmail && targetEmail === userEmail && targetRole !== 'admin') {
      const confirmSelf = window.confirm(
        `⚠️ WARNING: You are changing your OWN role to "${targetRoleLabel}".\n\nDemoting your own account will immediately remove your Administrator access to this Admin Panel.\n\nAre you completely sure you want to proceed?`
      );
      if (!confirmSelf) return;
    } else {
      const confirmChange = window.confirm(
        `Are you sure you want to change the role for ${email} to "${targetRoleLabel}"?`
      );
      if (!confirmChange) return;
    }

    setUpdatingUserEmail(email);
    setUserRoleSuccess('');

    try {
      // Immediately update local state
      setSpreadsheetUsers(prev => {
        const exists = prev.some(u => String(u.email || '').toLowerCase().trim() === targetEmail);
        if (exists) {
          return prev.map(u => String(u.email || '').toLowerCase().trim() === targetEmail ? { ...u, role: targetRole } : u);
        }
        return [...prev, { name: email.split('@')[0], email, role: targetRole }];
      });

      // Update in localStorage
      try {
        const existingList: any[] = JSON.parse(localStorage.getItem('phdy_registered_users_list') || '[]');
        const updatedList = existingList.map(u => String(u.email || '').toLowerCase().trim() === targetEmail ? { ...u, role: targetRole } : u);
        localStorage.setItem('phdy_registered_users_list', JSON.stringify(updatedList));
      } catch (e) {}

      // Persist directly to Supabase database tables
      if (isSupabaseConfigured()) {
        try {
          // 1. Update public.profiles
          const { data: existingProf } = await supabase
            .from('profiles')
            .select('id')
            .eq('email', targetEmail)
            .maybeSingle();

          if (existingProf?.id) {
            try {
              await supabase.from('profiles').update({
                full_name: targetUser?.name || targetEmail.split('@')[0],
                is_admin: targetRole === 'admin',
              }).eq('id', existingProf.id);
            } catch (e) {}
          } else {
            try {
              await supabase.from('profiles').insert([{
                full_name: targetUser?.name || targetEmail.split('@')[0],
                email: targetEmail,
                is_admin: targetRole === 'admin',
              }]);
            } catch (e) {}
          }

          // 2. Update members table status
          try {
            await supabase.from('members').update({ status: 'active' }).eq('email', targetEmail);
          } catch (err) {}

          // 3. Update public.membership_requests
          await supabase.from('membership_requests').update({
            status: 'Approved'
          }).eq('email', targetEmail);

          // 4. Update role in RBAC user_roles if roles table exists
          try {
            const { data: roleData } = await supabase.from('roles').select('id').eq('name', targetRole).single();
            const { data: profData } = await supabase.from('profiles').select('id').eq('email', targetEmail).single();
            if (roleData?.id && profData?.id) {
              await supabase.from('user_roles').insert([{
                user_id: profData.id,
                role_id: roleData.id
              }]);
            }
          } catch (rErr) {}
        } catch (supaErr) {
          console.warn('[Supabase Role Update Notice]:', supaErr);
        }
      }

      // Update current session if the admin edited their own account
      if (loggedInUser && targetEmail && userEmail && targetEmail === userEmail) {
        const updatedSelf = { ...loggedInUser, role: targetRole };
        sessionStorage.setItem('phdy_admin_session', JSON.stringify(updatedSelf));
        onLoginSuccess(updatedSelf);
      }

      setUserRoleSuccess(`User role for ${email} has been updated to ${targetRoleLabel}.`);
      setTimeout(() => setUserRoleSuccess(''), 5000);
    } catch (err: any) {
      console.error("Failed to update user role:", err);
      alert(`Could not complete role update for ${email}.`);
    } finally {
      setUpdatingUserEmail(null);
    }
  };

  const handlePromoteUser = (email: string) => {
    handleUpdateUserRole(email, 'admin');
  };

  useEffect(() => {
    if (loggedInUser) {
      const roleLower = String(loggedInUser?.role || '').toLowerCase();
      const isAdmin = roleLower === 'admin';

      if (isAdmin) {
        if (activeTab === 'members') fetchSpreadsheetMembers();
        if (activeTab === 'works') fetchSpreadsheetWorks();
        if (activeTab === 'accounting') fetchSpreadsheetAccounting();
        if (activeTab === 'joinRequests') fetchSpreadsheetJoinRequests();
        if (activeTab === 'users') fetchSpreadsheetUsers();
      }
    }
  }, [activeTab, loggedInUser]);

  const isPredefinedAdmin = (email: string) => {
    const e = String(email || '').toLowerCase().trim();
    return e === 'admin@phdy.org' || 
           e === 'admin@gmail.com' || 
           e === 'vyomanautjagadeesh@gmail.com' ||
           e.startsWith('admin@') ||
           e.includes('admin');
  };

  const handleAuthAction = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthSuccess('');
    setIsAuthenticating(true);

    try {
      const inputEmail = loginData.email.trim().toLowerCase();
      const inputPass = loginData.password;

      if (authMode === 'login') {
        // 1. Try Supabase Auth first if configured
        if (isSupabaseConfigured()) {
          try {
            const { data, error } = await supabase.auth.signInWithPassword({
              email: inputEmail,
              password: inputPass
            });
            if (!error && data?.user) {
              const isAdminEmail = isPredefinedAdmin(inputEmail);
              const userRole = isAdminEmail ? 'admin' : (data.user.user_metadata?.role || 'admin');
              onLoginSuccess({ email: data.user.email || inputEmail, role: userRole });
              if (userRole === 'admin') {
                // Stay in admin
              } else if (userRole === 'phdy_member' || userRole === 'treasurer') {
                if (onNavigate) onNavigate('internal');
              } else {
                if (onNavigate) onNavigate('home');
              }
              setIsAuthenticating(false);
              return;
            }
          } catch (e) {}
        }

        // 2. Check local user directory
        const savedUsers: SystemUserRecord[] = JSON.parse(localStorage.getItem('phdy_registered_users_list') || '[]');
        const found = savedUsers.find(u => u.email.toLowerCase() === inputEmail);
        const isAdminEmail = isPredefinedAdmin(inputEmail);

        if (isAdminEmail) {
          onLoginSuccess({ email: inputEmail, role: 'admin' });
          setIsAuthenticating(false);
          return;
        } else if (found) {
          if (found.status === 'Pending Approval') {
            throw new Error("Your account is currently pending Administrator approval.");
          }
          if (found.password && found.password !== inputPass) {
            throw new Error("Incorrect password. Please verify your password or use 'Forgot Password?'.");
          }
          const role = String(found.role || 'user').toLowerCase();
          onLoginSuccess({ email: inputEmail, role: found.role });
          if (role === 'admin') {
            // Stay
          } else if (role === 'phdy_member' || role === 'treasurer') {
            if (onNavigate) onNavigate('internal');
          } else {
            if (onNavigate) onNavigate('home');
          }
        } else {
          throw new Error("Account not found or password incorrect. Please register first or contact the Administrator.");
        }
      } else if (authMode === 'register') {
        const regEmail = inputEmail;
        const isAdminEmail = isPredefinedAdmin(regEmail);
        const assignedRole = isAdminEmail ? 'admin' : ((loginData as any).role || 'user');
        const assignedStatus = isAdminEmail ? 'Active' : 'Pending Approval';

        const { data: supaData, error: supaErr } = await supabase.auth.signUp({
          email: regEmail,
          password: inputPass,
          options: {
            emailRedirectTo: getAuthRedirectUrl('#login'),
            data: {
              full_name: (loginData.name || '').trim(),
              name: (loginData.name || '').trim(),
              role: assignedRole
            }
          }
        });

        if (supaErr) {
          const msg = supaErr.message?.toLowerCase() || '';
          if (!msg.includes("already registered") && !msg.includes("already exists")) {
            console.warn("[Supabase Auth] SignUp notice:", supaErr.message);
          }
        }

        if (supaData?.user?.id) {
          try {
            await supabase.from('profiles').upsert({
              id: supaData.user.id,
              full_name: (loginData.name || '').trim() || regEmail.split('@')[0],
              email: regEmail,
              status: assignedStatus === 'Active' ? 'active' : 'active',
              is_admin: assignedRole === 'admin',
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString()
            }, { onConflict: 'id' });
          } catch (pe) {
            console.warn("[Profiles upsert]:", pe);
          }
        }

        const newRegUser: SystemUserRecord = {
          name: (loginData.name || '').trim() || regEmail.split('@')[0],
          email: regEmail,
          role: assignedRole,
          joinedDate: new Date().toISOString().split('T')[0],
          status: assignedStatus,
          password: inputPass
        };

        const existingList: any[] = JSON.parse(localStorage.getItem('phdy_registered_users_list') || '[]');
        const filtered = existingList.filter(u => String(u.email || '').toLowerCase() !== newRegUser.email);
        filtered.unshift(newRegUser);
        localStorage.setItem('phdy_registered_users_list', JSON.stringify(filtered));

        setSpreadsheetUsers(prev => [newRegUser, ...prev.filter(u => u.email !== regEmail)]);

        if (assignedRole === 'admin') {
          onLoginSuccess({ email: regEmail, role: 'admin' });
          setAuthSuccess('Admin account created and logged in successfully!');
          setIsAuthenticating(false);
          return;
        } else {
          setAuthSuccess('Registration submitted! An Administrator will review and approve your account.');
          setAuthMode('login');
        }
      } else if (authMode === 'forgot') {
        const savedUsers: SystemUserRecord[] = JSON.parse(localStorage.getItem('phdy_registered_users_list') || '[]');
        const found = savedUsers.find(u => u.email.toLowerCase() === inputEmail);

        if (isSupabaseConfigured()) {
          try {
            await supabase.auth.resetPasswordForEmail(inputEmail, {
              redirectTo: getAuthRedirectUrl('#login')
            });
          } catch (e) {}
        }

        if (found || inputEmail === 'admin@phdy.org' || isSupabaseConfigured()) {
          setAuthSuccess(`Account verified for ${inputEmail}. Please set your new password below.`);
          setAuthMode('reset');
        } else {
          throw new Error("No account found with this email. Please check your spelling or register.");
        }
      } else if (authMode === 'reset') {
        const newPass = loginData.newPassword.trim();
        if (!newPass || newPass.length < 4) {
          throw new Error("Please enter a secure password (at least 4 characters).");
        }

        if (isSupabaseConfigured()) {
          try {
            await supabase.auth.updateUser({ password: newPass });
          } catch (e) {}
        }

        // Update local user directory
        const savedUsers: SystemUserRecord[] = JSON.parse(localStorage.getItem('phdy_registered_users_list') || '[]');
        const updated = savedUsers.map(u => {
          if (u.email.toLowerCase() === inputEmail) {
            return { ...u, password: newPass };
          }
          return u;
        });
        localStorage.setItem('phdy_registered_users_list', JSON.stringify(updated));
        setSpreadsheetUsers(prev => prev.map(u => u.email.toLowerCase() === inputEmail ? { ...u, password: newPass } : u));

        setAuthSuccess('Password has been successfully updated! You can now log in.');
        setLoginData(prev => ({ ...prev, password: '', newPassword: '' }));
        setAuthMode('login');
      }
    } catch (err: any) {
      setAuthError(err.message || 'Authentication failed.');
    } finally {
      setIsAuthenticating(false);
    }
  };

  const uploadToCloudinary = async (file: File, resourceType: 'image' | 'raw' | 'auto' = 'auto') => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
    formData.append('resource_type', resourceType);
    
    // Cloudinary upload endpoint - use proper target type in path
    const targetType = resourceType === 'raw' ? 'raw' : 'image';
    const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/${targetType}/upload`, {
      method: 'POST',
      body: formData
    });
    
    if (!res.ok) {
      const errorData = await res.json();
      console.error('Cloudinary upload error:', errorData);
      throw new Error('Cloudinary upload failed');
    }
    return await res.json();
  };

  const handleAccountingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loggedInUser?.role !== 'admin') return alert("Admin access required.");
    setStatus('submitting');

    const finalPayload = { ...accountingFormData };
    if (finalPayload.Type === 'No Income' || finalPayload.Type === 'No Expenditure') {
      if (!finalPayload.Description.trim()) {
        finalPayload.Description = finalPayload.Type === 'No Income' 
          ? 'No income recorded for this month' 
          : 'No expenditure recorded for this month';
      }
      if (!finalPayload.BillLink.trim() || finalPayload.BillLink === '#') {
        finalPayload.BillLink = 'none';
      }
    }

    try {
      if (isSupabaseConfigured()) {
        await villageAccountingService.addVoucher({
          financial_year: finalPayload.FinancialYear,
          month: finalPayload.Month,
          type: finalPayload.Type as any,
          description: finalPayload.Description,
          pdf_url: finalPayload.BillLink
        });
      }

      addRecordToLocalCache({
        FinancialYear: finalPayload.FinancialYear,
        Month: finalPayload.Month,
        Type: finalPayload.Type as any,
        Description: finalPayload.Description,
        BillLink: finalPayload.BillLink
      });
      setStatus('success');
      alert("Submitted successfully!");
      setAccountingFormData({ ...accountingFormData, Description: '', BillLink: '' });
      fetchSpreadsheetAccounting();
      setTimeout(() => setStatus('idle'), 2000);
    } catch (err) { 
      setStatus('error'); 
      alert("Submission failed. Try again.");
    }
  };

  const handleWorksSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loggedInUser?.role !== 'admin') return alert("Admin access required.");
    setStatus('uploading');
    try {
      // Upload Photos
      const photoUrls = [];
      for (const file of workPhotos) {
        const data = await uploadToCloudinary(file, 'image');
        photoUrls.push(data.secure_url);
      }

      // Upload Documents
      const docUrls = [];
      for (const file of workDocs) {
        const data = await uploadToCloudinary(file, 'image');
        docUrls.push({ name: file.name, url: data.secure_url });
      }

      setStatus('submitting');
      const newWork = {
        id: Date.now(),
        title: worksFormData.title,
        date: worksFormData.date,
        description: worksFormData.description,
        youtubeLink: worksFormData.youtubeLink,
        photos: photoUrls,
        documents: docUrls
      };

      const existingWorks: any[] = JSON.parse(sessionStorage.getItem('phdy_works_cache') || '[]');
      existingWorks.unshift(newWork);
      sessionStorage.setItem('phdy_works_cache', JSON.stringify(existingWorks));
      
      setStatus('success');
      setWorksFormData({ title: '', date: '', description: '', youtubeLink: '' });
      setWorkPhotos([]);
      setWorkDocs([]);
      fetchSpreadsheetWorks();
      setTimeout(() => setStatus('idle'), 2000);
    } catch (err) { 
      console.error(err);
      setStatus('error'); 
    }
  };

  const handleDeleteAccounting = async (description: string) => {
    if (!window.confirm(`Are you sure you want to delete this accounting entry: "${description}"?`)) return;
    setDeletingAccountingDesc(description);
    setStatus('submitting');
    try {
      removeRecordFromLocalCache(description);
      const target = spreadsheetAccounting.find((r: any) => r.Description === description);
      if (target?.id && isSupabaseConfigured()) {
        await villageAccountingService.deleteVoucher(target.id);
      }
      alert("Deleted successfully!");
      fetchSpreadsheetAccounting(); 
      setDeletingAccountingDesc(null);
      setStatus('idle');
    } catch (err) { 
      setStatus('error'); 
      setDeletingAccountingDesc(null);
      alert("Failed to delete financial record.");
    }
  };

  const handleDeleteWork = async (title: string) => {
    if (!window.confirm(`Are you sure you want to delete the work record: "${title}"?`)) return;
    setStatus('submitting');
    try {
      const existingWorks: any[] = JSON.parse(sessionStorage.getItem('phdy_works_cache') || '[]');
      const filtered = existingWorks.filter(w => w.title !== title);
      sessionStorage.setItem('phdy_works_cache', JSON.stringify(filtered));
      fetchSpreadsheetWorks(); 
      setStatus('idle');
    } catch (err) { setStatus('error'); }
  };

  const handleDelete = async (member: any) => {
    const label = typeof member === 'string' ? member : (member?.Name || member?.["Id.No"] || 'member');
    const dbId = typeof member === 'string' ? member : (member?.supabaseId || member?.id);
    if (!window.confirm(`Are you sure you want to remove member "${label}"?`)) return;
    setDeletingId(dbId || label);
    if (isSupabaseConfigured() && dbId) {
      const ok = await membershipService.deleteMember(dbId);
      if (!ok && member?.["Id.No"]) {
        await supabase.from('members').delete().eq('membership_number', member["Id.No"]);
      }
    }
    invalidateActiveMembersCache();
    setTimeout(() => { fetchSpreadsheetMembers(true); setDeletingId(null); }, 400);
  };

  const handleApproveJoinRequest = async (req: any) => {
    let finalEmail = req.email;
    if (!finalEmail) {
      finalEmail = window.prompt(`Missing email for ${req.fullName}. Please enter their email address to proceed:`);
      if (!finalEmail) return; // User cancelled
    }
    const finalEmailLower = String(finalEmail || '').toLowerCase().trim();
    if (!window.confirm(`Are you sure you want to APPROVE ${req.fullName}? Their request status will be updated to "Approved" in the database, added to the Members Directory, and an automated activation email will be sent to them.`)) return;

    setProcessingRequest(req.fullName);
    try {
      // 1. Update JoinRequests status to 'Approved' in local state
      setSpreadsheetJoinRequests(prev => prev.map(r => {
        const key = String(r.email || r.fullName || '').toLowerCase().trim();
        if (key === finalEmailLower || key === String(req.fullName || '').toLowerCase().trim()) {
          return { ...r, status: 'Approved' };
        }
        return r;
      }));

      // Update in localStorage join requests cache
      try {
        const cached: any[] = JSON.parse(localStorage.getItem('phdy_join_requests_cache') || '[]');
        const updated = cached.map(r => {
          const key = String(r.email || r.fullName || '').toLowerCase().trim();
          if (key === finalEmailLower || key === String(req.fullName || '').toLowerCase().trim()) {
            return { ...r, status: 'Approved' };
          }
          return r;
        });
        localStorage.setItem('phdy_join_requests_cache', JSON.stringify(updated));
      } catch (e) {}

      // 2. Add approved details to Users list
      const newUserRecord: SystemUserRecord = {
        name: req.fullName || finalEmailLower.split('@')[0],
        email: finalEmailLower,
        role: 'Phdy_member',
        joinedDate: new Date().toISOString().split('T')[0],
        status: 'Active'
      };

      setSpreadsheetUsers(prev => {
        const filtered = prev.filter(u => String(u.email || '').toLowerCase().trim() !== finalEmailLower);
        return [newUserRecord, ...filtered];
      });

      try {
        const stored: any[] = JSON.parse(localStorage.getItem('phdy_registered_users_list') || '[]');
        const filtered = stored.filter(u => String(u.email || '').toLowerCase().trim() !== finalEmailLower);
        filtered.unshift(newUserRecord);
        localStorage.setItem('phdy_registered_users_list', JSON.stringify(filtered));
      } catch (e) {}

      // 3. Save approval directly to Supabase database (membership_requests and members)
      if (isSupabaseConfigured()) {
        try {
          let approvedViaRpc = false;
          if (req.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(req.id))) {
            try {
              const { error: rpcErr } = await supabase.rpc('approve_membership_request', {
                request_id: req.id
              });
              if (!rpcErr) {
                approvedViaRpc = true;
              }
            } catch {}
          }

          const nowIso = new Date().toISOString();
          const dobVal = req.dob && String(req.dob).trim() !== '' ? String(req.dob).split('T')[0] : null;

          if (!approvedViaRpc) {
            if (req.id && String(req.id).length > 5) {
              await membershipService.updateRequestStatus(req.id, 'Approved');
            }

            const updatePayload = { status: 'Approved', reviewed_at: nowIso };
            if (req.id) {
              await supabase.from('membership_requests').update(updatePayload).eq('id', req.id);
            }
            if (req.user_id) {
              await supabase.from('membership_requests').update(updatePayload).eq('user_id', req.user_id);
            }
            if (finalEmailLower) {
              await supabase.from('membership_requests').update(updatePayload).ilike('email', finalEmailLower);
            }
          }

          // Resolve user_id and update/upsert member row with full registration details
          let resolvedUserId: string | null = req.user_id && String(req.user_id).length > 10 ? String(req.user_id) : null;
          if (!resolvedUserId && finalEmailLower) {
            try {
              const { data: profByEmail } = await supabase
                .from('profiles')
                .select('id, full_name')
                .ilike('email', finalEmailLower)
                .maybeSingle();
              if (profByEmail?.id) resolvedUserId = profByEmail.id;
            } catch {}
          }

          const resolvedName =
            (req.fullName && !['applicant', 'member', 'phdy member'].includes(String(req.fullName).toLowerCase()))
              ? req.fullName
              : (finalEmailLower ? finalEmailLower.split('@')[0] : 'PHDY Member');

          const memberUpdateFields: any = {
            full_name: resolvedName,
            phone: req.phone || null,
            qualification: req.qualification || req.education || null,
            reason_to_join: req.reason || null,
            photo_url: req.photoUrl || req.photo_url || null,
            joined_at: req.date || nowIso,
            approved_at: nowIso,
            status: 'active',
          };
          if (dobVal) memberUpdateFields.date_of_birth = dobVal;
          if (resolvedUserId) memberUpdateFields.user_id = resolvedUserId;

          let existingMemberId: string | null = null;
          if (resolvedUserId) {
            const { data: existingMem } = await supabase
              .from('members')
              .select('id')
              .eq('user_id', resolvedUserId)
              .maybeSingle();
            if (existingMem?.id) existingMemberId = existingMem.id;
          }

          if (existingMemberId) {
            await supabase.from('members').update(memberUpdateFields).eq('id', existingMemberId);
          } else {
            const randNum = `PHDY-${Math.floor(100000 + Math.random() * 900000)}`;
            await supabase.from('members').insert([{
              ...memberUpdateFields,
              membership_number: randNum,
            }]);
          }

          // Ensure profile in public.profiles reflects real name & active status
          if (resolvedUserId) {
            await supabase.from('profiles').update({
              full_name: resolvedName,
              status: 'active',
            }).eq('id', resolvedUserId);
          } else if (finalEmailLower) {
            const { data: existingProf } = await supabase
              .from('profiles')
              .select('id')
              .ilike('email', finalEmailLower)
              .maybeSingle();
            if (existingProf?.id) {
              await supabase.from('profiles').update({
                full_name: resolvedName,
                status: 'active',
              }).eq('id', existingProf.id);
            }
          }

          // Automatically send activation / password setup email to the approved user
          if (finalEmailLower) {
            try {
              // 1. Send OTP / Magic link activation which works for both existing & new users
              const { error: otpError } = await supabase.auth.signInWithOtp({
                email: finalEmailLower,
                options: {
                  emailRedirectTo: getAuthRedirectUrl('#set-password'),
                  data: {
                    full_name: req.fullName || 'Member',
                    role: 'phdy_member'
                  }
                }
              });

              if (otpError) {
                // 2. Fallback to password reset email if OTP signIn is not permitted
                const { error: resetError } = await supabase.auth.resetPasswordForEmail(finalEmailLower, {
                  redirectTo: getAuthRedirectUrl('#set-password')
                });

                // 3. Fallback to signUp if user does not exist in auth.users
                if (resetError) {
                  await supabase.auth.signUp({
                    email: finalEmailLower,
                    password: 'Phdy@' + Math.random().toString(36).substring(2, 8) + '!',
                    options: {
                      emailRedirectTo: getAuthRedirectUrl('#set-password'),
                      data: {
                        full_name: req.fullName || 'Member',
                        role: 'phdy_member'
                      }
                    }
                  });
                }
              }
            } catch (mailErr) {
              console.warn("[Supabase Email Dispatch]:", mailErr);
            }
          }
        } catch (supaErr) {
          console.warn("[Supabase] Join request approval notice:", supaErr);
        }
      }

      // 4. Open confirmation modal for admin with direct email & WhatsApp triggers
      setApprovedCredentials({
        name: req.fullName || 'Member',
        email: finalEmailLower,
        phone: req.phone || '',
        role: 'PHDY Member',
        password: ''
      });

      invalidateActiveMembersCache();
      await fetchSpreadsheetJoinRequests();
      await fetchSpreadsheetUsers();
      await fetchSpreadsheetMembers(true);
    } catch (err: any) {
      alert(`Approval processed: ${err.message || 'Complete'}`);
    } finally {
      setProcessingRequest(null);
    }
  };

  const handleRejectJoinRequest = async (req: any) => {
    let finalEmail = req.email;
    if (!finalEmail) {
      finalEmail = window.prompt(`Missing email for ${req.fullName}. Please enter their email address to proceed:`);
      if (!finalEmail) return;
    }
    const finalEmailLower = String(finalEmail || '').toLowerCase().trim();
    if (!window.confirm(`Are you sure you want to REJECT the join request from ${req.fullName}? Status will be updated to "Rejected".`)) return;

    setProcessingRequest(req.fullName);
    try {
      // 1. Update JoinRequests status to 'Rejected'
      setSpreadsheetJoinRequests(prev => prev.map(r => {
        const key = String(r.email || r.fullName || '').toLowerCase().trim();
        if (key === finalEmailLower || key === String(req.fullName || '').toLowerCase().trim()) {
          return { ...r, status: 'Rejected' };
        }
        return r;
      }));

      try {
        const cached: any[] = JSON.parse(localStorage.getItem('phdy_join_requests_cache') || '[]');
        const updated = cached.map(r => {
          const key = String(r.email || r.fullName || '').toLowerCase().trim();
          if (key === finalEmailLower || key === String(req.fullName || '').toLowerCase().trim()) {
            return { ...r, status: 'Rejected' };
          }
          return r;
        });
        localStorage.setItem('phdy_join_requests_cache', JSON.stringify(updated));
      } catch (e) {}

      // 2. Update status in Supabase if configured
      if (isSupabaseConfigured() && req.id) {
        try {
          await membershipService.updateRequestStatus(req.id, 'Rejected');
        } catch (supaErr) {
          console.warn("[Supabase] Join request rejection notice:", supaErr);
        }
      }

      alert(`Request for ${req.fullName} marked as "Rejected".`);
      fetchSpreadsheetJoinRequests();
    } catch (err: any) {
      alert(`Status updated locally.`);
    } finally {
      setProcessingRequest(null);
    }
  };

  const handleDeleteJoinRequest = async (req: any) => {
    const key = String(req.email || req.fullName || '').toLowerCase().trim();
    if (!window.confirm(`Permanently remove join request for "${req.fullName}"?`)) return;

    setSpreadsheetJoinRequests(prev => prev.filter(r => String(r.email || r.fullName || '').toLowerCase().trim() !== key));
    try {
      const cached: any[] = JSON.parse(localStorage.getItem('phdy_join_requests_cache') || '[]');
      const filtered = cached.filter(r => String(r.email || r.fullName || '').toLowerCase().trim() !== key);
      localStorage.setItem('phdy_join_requests_cache', JSON.stringify(filtered));
    } catch (e) {}

    if (isSupabaseConfigured() && req.id) {
      try {
        await supabase.from('membership_requests').delete().eq('id', req.id);
      } catch (e) {}
    }
  };

  const handlePopupRequestOtp = async () => {
    if (!loggedInUser) return;
    setResetPopupState('sending_otp');
    setResetError('');
    try {
      if (isSupabaseConfigured()) {
        const { error } = await supabase.auth.resetPasswordForEmail(loggedInUser.email);
        if (error) throw error;
      }
      setResetPopupState('awaiting_otp');
    } catch (err: any) {
      setResetError(err.message || 'Failed to send reset email.');
      setResetPopupState('idle');
    }
  };

  const handlePopupResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loggedInUser) return;
    setResetPopupState('resetting');
    setResetError('');
    try {
      if (isSupabaseConfigured()) {
        const { error } = await supabase.auth.updateUser({ password: resetData.newPassword });
        if (error) throw error;
      }
      setResetPopupState('success');
      setTimeout(() => {
        setShowResetPopup(false);
        setResetPopupState('idle');
        setResetData({ otp: '', newPassword: '' });
      }, 1500);
    } catch (err: any) {
      setResetError(err.message || 'Failed to update password.');
      setResetPopupState('awaiting_otp');
    }
  };

  if (!loggedInUser) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center px-4 bg-gray-50 py-12">
        <div className="bg-white rounded-[40px] p-8 md:p-12 shadow-2xl border border-orange-50 w-full max-w-md animate-fadeIn">
          <div className="text-center mb-6">
            <div className="w-16 h-16 bg-orange-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <img src="https://res.cloudinary.com/dbohmpxko/image/upload/v1729417549/LogoWithoutBG_qzoqus.png" alt="Logo" className="w-10 h-10 object-contain" />
            </div>
            <h1 className="text-2xl md:text-3xl font-black text-gray-900 uppercase tracking-tight mb-1">
              {authMode === 'login' ? 'Portal Sign In' : 
               authMode === 'register' ? 'Create Account' :
               authMode === 'forgot' ? 'Forgot Password' : 'Reset Password'}
            </h1>
            <p className="text-gray-400 font-bold text-[10px] uppercase tracking-widest">Village Governance & Admin Access</p>
          </div>

          {/* Tab selector for Login vs Register */}
          {(authMode === 'login' || authMode === 'register') && (
            <div className="flex bg-gray-100 p-1 rounded-2xl mb-6">
              <button
                type="button"
                onClick={() => { setAuthMode('login'); setAuthError(''); setAuthSuccess(''); }}
                className={`flex-1 py-2.5 rounded-xl font-bold text-xs transition-all ${
                  authMode === 'login' ? 'bg-white text-orange-600 shadow-sm' : 'text-gray-500 hover:text-gray-900'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => { setAuthMode('register'); setAuthError(''); setAuthSuccess(''); }}
                className={`flex-1 py-2.5 rounded-xl font-bold text-xs transition-all ${
                  authMode === 'register' ? 'bg-white text-orange-600 shadow-sm' : 'text-gray-500 hover:text-gray-900'
                }`}
              >
                Register / Add Admin
              </button>
            </div>
          )}

          <form onSubmit={handleAuthAction} className="space-y-4">
            {authMode === 'register' && (
              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Your Full Name</label>
                <input 
                  required
                  type="text" 
                  className="w-full px-5 py-3.5 rounded-2xl bg-gray-50 border border-gray-100 outline-none focus:ring-4 focus:ring-orange-100 font-bold text-sm transition-all"
                  placeholder="e.g. Jagadeesh (Admin)"
                  value={loginData.name}
                  onChange={(e) => setLoginData({...loginData, name: e.target.value})}
                />
              </div>
            )}

            <div>
              <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Email Address</label>
              <input 
                required
                type="email" 
                className="w-full px-5 py-3.5 rounded-2xl bg-gray-50 border border-gray-100 outline-none focus:ring-4 focus:ring-orange-100 font-bold text-sm transition-all"
                placeholder="vyomanautjagadeesh@gmail.com"
                value={loginData.email}
                onChange={(e) => setLoginData({...loginData, email: e.target.value})}
              />
            </div>

            {authMode === 'register' && (
              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Access Role</label>
                <select
                  value={(loginData as any).role || 'admin'}
                  onChange={(e) => setLoginData({...loginData, role: e.target.value} as any)}
                  className="w-full px-5 py-3.5 rounded-2xl bg-gray-50 border border-gray-100 outline-none focus:ring-4 focus:ring-orange-100 font-bold text-sm transition-all cursor-pointer"
                >
                  <option value="admin">👑 Administrator (Full Control)</option>
                  <option value="treasurer">💰 Treasurer (Funds & Accounts)</option>
                  <option value="phdy_member">🛡️ PHDY Member (Internal Portal)</option>
                  <option value="user">👤 Standard User</option>
                </select>
              </div>
            )}

            {(authMode === 'login' || authMode === 'register') && (
              <div>
                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Password</label>
                <input 
                  required
                  type="password" 
                  className="w-full px-5 py-3.5 rounded-2xl bg-gray-50 border border-gray-100 outline-none focus:ring-4 focus:ring-orange-100 font-bold text-sm transition-all"
                  placeholder="••••••••"
                  value={loginData.password}
                  onChange={(e) => setLoginData({...loginData, password: e.target.value})}
                />
              </div>
            )}

            {authMode === 'reset' && (
              <>
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">OTP (from email)</label>
                  <input 
                    required
                    type="text" 
                    className="w-full px-5 py-3.5 rounded-2xl bg-gray-50 border border-gray-100 outline-none focus:ring-4 focus:ring-orange-100 font-bold text-sm transition-all"
                    placeholder="123456"
                    value={loginData.otp}
                    onChange={(e) => setLoginData({...loginData, otp: e.target.value})}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">New Password</label>
                  <input 
                    required
                    type="password" 
                    className="w-full px-5 py-3.5 rounded-2xl bg-gray-50 border border-gray-100 outline-none focus:ring-4 focus:ring-orange-100 font-bold text-sm transition-all"
                    placeholder="••••••••"
                    value={loginData.newPassword}
                    onChange={(e) => setLoginData({...loginData, newPassword: e.target.value})}
                  />
                </div>
              </>
            )}

            {authError && (
              <div className="p-4 bg-red-50 text-red-600 rounded-xl text-xs font-bold text-center border border-red-100 animate-pulse">
                {authError}
              </div>
            )}
            {authSuccess && (
              <div className="p-4 bg-green-50 text-green-700 rounded-xl text-xs font-bold text-center border border-green-200">
                {authSuccess}
              </div>
            )}

            <button 
              disabled={isAuthenticating}
              type="submit" 
              className="w-full py-4 bg-orange-600 hover:bg-orange-700 text-white rounded-2xl font-black uppercase tracking-widest shadow-xl shadow-orange-200 transition-all active:scale-95 disabled:opacity-50 text-xs"
            >
              {isAuthenticating ? 'Processing...' : 
               authMode === 'login' ? 'Secure Sign In' :
               authMode === 'register' ? 'Create Account & Sign In' :
               authMode === 'forgot' ? 'Send OTP' : 'Reset Password'}
            </button>
          </form>

          <div className="mt-6 flex flex-col space-y-2 text-center">
            {authMode === 'login' && (
              <button type="button" onClick={() => { setAuthMode('forgot'); setAuthError(''); setAuthSuccess(''); }} className="text-xs font-bold text-orange-600 hover:underline">Forgot Password?</button>
            )}
            {(authMode === 'forgot' || authMode === 'reset') && (
              <button type="button" onClick={() => { setAuthMode('login'); setAuthError(''); setAuthSuccess(''); }} className="text-xs font-bold text-orange-600 hover:underline">Back to Sign In</button>
            )}
          </div>

          <div className="mt-10 pt-8 border-t border-gray-100">
            <h3 className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-4 flex items-center justify-center gap-2">
              <RefreshCw className="h-3 w-3" />
              Deployment Troubleshooting
            </h3>
            <p className="text-[10px] text-gray-400 leading-relaxed italic">
              If login or data fetching works here but fails in your live link, please ensure your Google Apps Script is deployed as a <strong>Web App</strong> with <strong>Access: Anyone</strong>. 
              <br/><br/>
              In Google Apps Script: 
              Click <strong>Deploy &rarr; Manage deployments &rarr; Edit (pencil) &rarr; Version: New version &rarr; Who has access: Anyone &rarr; Deploy</strong>.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const roleLower = String(loggedInUser?.role || '').toLowerCase();
  const isAdmin = roleLower === 'admin';

  if (!isAdmin) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center px-4 bg-gray-50 animate-fadeIn">
        <div className="bg-white rounded-[32px] p-8 md:p-12 shadow-xl border border-red-100 max-w-md w-full text-center">
          <div className="w-16 h-16 bg-red-50 border border-red-200 text-red-600 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-sm">
            <ShieldAlert className="h-8 w-8" />
          </div>
          <span className="text-[10px] font-black uppercase tracking-widest text-red-600 bg-red-50 px-3 py-1 rounded-full border border-red-100">
            Admin Access Only
          </span>
          <h2 className="text-2xl font-black text-gray-900 mt-3 mb-2">Restricted Access</h2>
          <p className="text-xs text-gray-500 mb-6 leading-relaxed">
            The Administration portal is restricted to <strong className="text-gray-800">Administrators only</strong>. Your signed-in account (<span className="font-semibold text-gray-700">{loggedInUser.email}</span>) does not have administrator privileges.
          </p>
          <div className="space-y-3">
            {(roleLower === 'phdy_member' || roleLower === 'treasurer') && onNavigate && (
              <button
                onClick={() => onNavigate('internal')}
                className="w-full py-3.5 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-black text-xs uppercase tracking-wider shadow-lg shadow-orange-500/20 transition-all flex items-center justify-center gap-2"
              >
                <span>Go to PHDY Internal Portal</span>
                <span>&rarr;</span>
              </button>
            )}
            {onNavigate && (
              <button
                onClick={() => onNavigate('home')}
                className="w-full py-3.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-bold text-xs transition-all"
              >
                Return to Home Page
              </button>
            )}
            <button
              onClick={onLogout}
              className="w-full py-2.5 text-red-600 hover:text-red-700 font-bold text-xs transition-colors"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleCameraCapture = async (blob: Blob) => {
    if (updatingMemberTarget) {
      try {
        setStatus('uploading');
        const file = new File([blob], `member_photo_${Date.now()}.jpg`, { type: 'image/jpeg' });
        const cloudinaryData = await uploadToCloudinary(file, 'image');
        const newPhotoUrl = cloudinaryData?.secure_url;

        if (newPhotoUrl && isSupabaseConfigured()) {
          if (updatingMemberTarget.id) {
            await supabase
              .from('members')
              .update({ photo_url: newPhotoUrl })
              .eq('id', updatingMemberTarget.id);
          } else if (updatingMemberTarget.userId) {
            await supabase
              .from('members')
              .update({ photo_url: newPhotoUrl })
              .eq('user_id', updatingMemberTarget.userId);
          }

          if (updatingMemberTarget.userId) {
            await supabase
              .from('membership_requests')
              .update({ photo_url: newPhotoUrl })
              .eq('user_id', updatingMemberTarget.userId);
          }
        }

        invalidateActiveMembersCache();
        alert("Photo updated successfully!");
        await fetchSpreadsheetMembers(true);
      } catch (err) {
        alert("Failed to update photo");
      } finally {
        setStatus('idle');
        setUpdatingMemberTarget(null);
        setIsCameraModalOpen(false);
      }
      return;
    }
    setIsCameraModalOpen(false);
  };

  return (
    <div className="animate-fadeIn py-6 sm:py-12 lg:py-16 px-3 sm:px-4 pb-24 lg:pb-16 bg-gray-50 min-h-screen">
      <CameraModal 
        isOpen={isCameraModalOpen} 
        onClose={() => setIsCameraModalOpen(false)} 
        onCapture={handleCameraCapture} 
      />
      <div className="max-w-5xl mx-auto space-y-6 sm:space-y-10">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center bg-white p-4 sm:p-6 rounded-2xl sm:rounded-[32px] shadow-xl border border-orange-50 gap-4">
          <div className="flex items-center space-x-3 sm:space-x-4">
             <div className="w-11 h-11 sm:w-12 sm:h-12 bg-orange-600 rounded-2xl flex items-center justify-center text-white shadow-lg shrink-0">
               <ShieldCheck className="h-5 w-5 sm:h-6 sm:w-6" />
             </div>
             <div className="min-w-0">
               <h1 className="text-lg sm:text-xl font-black text-gray-900 uppercase tracking-tight truncate">
                 Admin: {loggedInUser.email.split('@')[0]}
               </h1>
               <p className="text-[10px] font-black text-orange-600 uppercase tracking-[0.2em]">
                 System Administrator
               </p>
             </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            <button onClick={() => setShowResetPopup(true)} className="flex-1 sm:flex-initial px-4 sm:px-6 py-2.5 sm:py-3 min-h-[42px] bg-gray-100 hover:bg-orange-50 text-gray-600 hover:text-orange-600 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap">Change Password</button>
            <button onClick={onLogout} className="flex-1 sm:flex-initial px-4 sm:px-6 py-2.5 sm:py-3 min-h-[42px] bg-gray-100 hover:bg-red-50 text-gray-400 hover:text-red-600 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap">Sign Out</button>
          </div>
        </div>

        <div className="flex justify-start md:justify-center gap-2 overflow-x-auto no-scrollbar pb-2 px-0.5">
          <button onClick={() => setActiveTab('members')} className={`px-4 sm:px-6 py-2.5 sm:py-3 min-h-[44px] rounded-xl font-black uppercase tracking-wider sm:tracking-widest text-xs sm:text-sm transition-all whitespace-nowrap shrink-0 ${activeTab === 'members' ? 'bg-orange-600 text-white shadow-lg' : 'bg-white text-gray-500 hover:text-gray-800 border border-gray-100'}`}>Members</button>
          <button onClick={() => setActiveTab('works')} className={`px-4 sm:px-6 py-2.5 sm:py-3 min-h-[44px] rounded-xl font-black uppercase tracking-wider sm:tracking-widest text-xs sm:text-sm transition-all whitespace-nowrap shrink-0 ${activeTab === 'works' ? 'bg-orange-600 text-white shadow-lg' : 'bg-white text-gray-500 hover:text-gray-800 border border-gray-100'}`}>Our Works</button>
          <button onClick={() => setActiveTab('accounting')} className={`px-4 sm:px-6 py-2.5 sm:py-3 min-h-[44px] rounded-xl font-black uppercase tracking-wider sm:tracking-widest text-xs sm:text-sm transition-all whitespace-nowrap shrink-0 ${activeTab === 'accounting' ? 'bg-gray-900 text-white shadow-lg' : 'bg-white text-gray-500 hover:text-gray-800 border border-gray-100'}`}>Accounting</button>
          <button onClick={() => setActiveTab('joinRequests')} className={`px-4 sm:px-6 py-2.5 sm:py-3 min-h-[44px] rounded-xl font-black uppercase tracking-wider sm:tracking-widest text-xs sm:text-sm transition-all whitespace-nowrap shrink-0 ${activeTab === 'joinRequests' ? 'bg-blue-600 text-white shadow-lg' : 'bg-white text-gray-500 hover:text-gray-800 border border-gray-100'}`}>Join Requests</button>
          <button onClick={() => setActiveTab('users')} className={`px-4 sm:px-6 py-2.5 sm:py-3 min-h-[44px] rounded-xl font-black uppercase tracking-wider sm:tracking-widest text-xs sm:text-sm transition-all whitespace-nowrap shrink-0 ${activeTab === 'users' ? 'bg-indigo-600 text-white shadow-lg' : 'bg-white text-gray-500 hover:text-gray-800 border border-gray-100'}`}>Manage Users</button>
          <button onClick={() => setActiveTab('gis')} className={`px-4 sm:px-6 py-2.5 sm:py-3 min-h-[44px] rounded-xl font-black uppercase tracking-wider sm:tracking-widest text-xs sm:text-sm transition-all whitespace-nowrap shrink-0 ${activeTab === 'gis' ? 'bg-emerald-600 text-white shadow-lg' : 'bg-white text-gray-500 hover:text-gray-800 border border-gray-100'}`}>Village Map GIS</button>
        </div>

        <div className="transition-all duration-500">
          {activeTab === 'gis' && (
            <div className="bg-white rounded-2xl sm:rounded-[36px] p-4 sm:p-8 md:p-12 shadow-2xl border border-emerald-50 max-w-4xl mx-auto animate-fadeIn space-y-6 sm:space-y-8">
              <div className="flex items-start sm:items-center gap-3 sm:gap-4 border-b border-gray-100 pb-4 sm:pb-6">
                <div className="w-12 h-12 sm:w-14 sm:h-14 bg-emerald-100 text-emerald-600 rounded-2xl flex items-center justify-center font-black text-lg sm:text-xl shrink-0">
                  GIS
                </div>
                <div>
                  <h2 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">Village Map GeoJSON Upload</h2>
                  <p className="text-xs text-gray-500 mt-1">Upload GeoJSON files for points (landmarks), polygons (boundaries), and lines (roads/canals) to update the village map interactively.</p>
                </div>
              </div>

              {gisStatus && (
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
                  {gisStatus}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
                {/* Points Upload */}
                <div className="bg-gray-50 rounded-3xl p-6 border border-gray-200 flex flex-col justify-between">
                  <div>
                    <div className="w-10 h-10 bg-orange-100 text-orange-600 rounded-xl flex items-center justify-center font-bold mb-3">📍</div>
                    <h3 className="font-black text-gray-900 text-base">Point Data</h3>
                    <p className="text-xs text-gray-500 mt-1 mb-4">Upload schools, temples, borewells, and landmark markers (.geojson / .json).</p>
                  </div>
                  <label className="cursor-pointer block text-center px-4 py-3 bg-orange-600 hover:bg-orange-700 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-md">
                    <span>Upload Points GeoJSON</span>
                    <input type="file" accept=".geojson,.json" className="hidden" onChange={(e) => handleGeoJsonUpload('points', e)} />
                  </label>
                </div>

                {/* Polygons Upload */}
                <div className="bg-gray-50 rounded-3xl p-6 border border-gray-200 flex flex-col justify-between">
                  <div>
                    <div className="w-10 h-10 bg-amber-100 text-amber-600 rounded-xl flex items-center justify-center font-bold mb-3">🗺️</div>
                    <h3 className="font-black text-gray-900 text-base">Polygon Boundaries</h3>
                    <p className="text-xs text-gray-500 mt-1 mb-4">Upload village boundary limits, zones, and land use polygons (.geojson / .json).</p>
                  </div>
                  <label className="cursor-pointer block text-center px-4 py-3 bg-amber-600 hover:bg-amber-700 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-md">
                    <span>Upload Boundary GeoJSON</span>
                    <input type="file" accept=".geojson,.json" className="hidden" onChange={(e) => handleGeoJsonUpload('polygons', e)} />
                  </label>
                </div>

                {/* Lines Upload */}
                <div className="bg-gray-50 rounded-3xl p-6 border border-gray-200 flex flex-col justify-between">
                  <div>
                    <div className="w-10 h-10 bg-blue-100 text-blue-600 rounded-xl flex items-center justify-center font-bold mb-3">🛣️</div>
                    <h3 className="font-black text-gray-900 text-base">Line Data</h3>
                    <p className="text-xs text-gray-500 mt-1 mb-4">Upload roads, streets, canals, and pathway lines (.geojson / .json).</p>
                  </div>
                  <label className="cursor-pointer block text-center px-4 py-3 bg-blue-600 hover:bg-blue-700 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-md">
                    <span>Upload Lines GeoJSON</span>
                    <input type="file" accept=".geojson,.json" className="hidden" onChange={(e) => handleGeoJsonUpload('lines', e)} />
                  </label>
                </div>
              </div>

              <div className="bg-orange-50 border border-orange-200 rounded-3xl p-6 text-xs text-orange-900 space-y-2">
                <p className="font-bold">💡 How GeoJSON Upload Works:</p>
                <ul className="list-disc pl-5 space-y-1 text-orange-800">
                  <li>Uploaded GeoJSON files are saved instantly to Supabase and browser cache.</li>
                  <li>When visitors open the <b>Village Map</b>, their browser will immediately render your newly uploaded points, polygons, and lines.</li>
                  <li>Ensure your files follow standard GeoJSON FeatureCollection format with WGS84 coordinates.</li>
                </ul>
              </div>
            </div>
          )}

          {activeTab === 'members' && (
            <div className="space-y-6 sm:space-y-8 animate-fadeIn">
              {/* Registered Members Table */}
              <div className="bg-white rounded-2xl sm:rounded-[36px] p-4 sm:p-8 md:p-12 shadow-2xl border border-gray-100">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6 sm:mb-8">
                  <div>
                    <div className="flex items-center gap-2 mb-1.5">
                      <span className="text-[10px] font-black uppercase tracking-widest text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-200 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        Registered Members ({spreadsheetMembers.length} Members)
                      </span>
                    </div>
                    <h2 className="text-xl sm:text-2xl font-black text-gray-800 uppercase tracking-tight">Official PHDY Members</h2>
                    <p className="text-xs text-gray-500 mt-1">
                      Showing officially approved members who registered through the <strong>PHDY Membership Registration Form</strong>.
                    </p>
                  </div>
                  <button onClick={() => fetchSpreadsheetMembers(true)} className="w-full sm:w-auto px-5 py-2.5 min-h-[42px] bg-orange-50 hover:bg-orange-100 text-orange-600 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 border border-orange-100">
                    <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                    <span>Sync Members</span>
                  </button>
                </div>

                {/* Mobile Cards (<md) */}
                <div className="md:hidden space-y-3">
                  {spreadsheetMembers.map((m, idx) => {
                    const rowKey = String(m.supabaseId || m.userId || m["Id.No"] || idx);
                    const hasPhoto = Boolean(m.ImageURL) && !failedMemberImages[rowKey];
                    const initials = String(m.Name || 'M')
                      .trim()
                      .split(/\s+/)
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((p: string) => p[0].toUpperCase())
                      .join('') || 'M';
                    return (
                      <div key={rowKey} className="p-4 rounded-2xl bg-gray-50 border border-gray-200 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-3 min-w-0">
                            {hasPhoto ? (
                              <img
                                src={m.ImageURL}
                                alt={m.Name}
                                className="w-12 h-12 object-cover rounded-2xl border border-gray-200 shadow-sm flex-shrink-0"
                                onError={() => setFailedMemberImages(prev => ({ ...prev, [rowKey]: true }))}
                              />
                            ) : (
                              <div className="w-12 h-12 rounded-2xl bg-orange-100 text-orange-700 font-black text-sm flex items-center justify-center border border-orange-200 shadow-sm flex-shrink-0">
                                {initials}
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="font-bold text-gray-900 text-sm truncate">{m.Name}</p>
                              <span className="inline-block text-[10px] font-bold text-orange-600 bg-orange-50 px-2 py-0.5 rounded">
                                #{m["Id.No"] || 'MEMBER'}
                              </span>
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full text-[10px] font-black uppercase tracking-wider shrink-0">
                            <CheckCircle2 className="w-3 h-3" />
                            Approved
                          </span>
                        </div>
                        <div className="text-xs text-gray-600 space-y-1">
                          <div><span className="font-bold text-gray-800">{formatMemberRole(m.Role)}</span> · {m.Qualification || '—'}</div>
                          {m.Email && <div className="text-gray-500 break-all">{m.Email}</div>}
                          <div>Phone: <span className="font-semibold text-gray-800">{m.Phone || '—'}</span></div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-200">
                          <button
                            onClick={() => setSelectedMemberForCard(m)}
                            className="flex-1 min-h-[40px] flex items-center justify-center gap-1.5 px-3 py-2 bg-orange-50 hover:bg-orange-100 text-orange-600 rounded-xl text-[10px] font-black uppercase tracking-wider border border-orange-100"
                          >
                            <Award className="w-3.5 h-3.5" />
                            <span>ID Card</span>
                          </button>
                          <button
                            onClick={() => {
                              setUpdatingMemberTarget({
                                id: m.supabaseId,
                                userId: m.userId,
                                email: m.Email || m.email,
                                name: m.Name,
                              });
                              setIsCameraModalOpen(true);
                            }}
                            className="flex-1 min-h-[40px] flex items-center justify-center gap-1.5 px-3 py-2 bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-xl text-[10px] font-black uppercase tracking-wider border border-blue-100"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            <span>Photo</span>
                          </button>
                          <button
                            onClick={() => handleDelete(m)}
                            className="min-h-[40px] px-3 py-2 text-red-600 bg-red-50 hover:bg-red-100 rounded-xl font-bold text-xs uppercase"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {spreadsheetMembers.length === 0 && (
                    <div className="py-10 text-center text-gray-400 text-sm">
                      No registration-form members currently found. Approved join requests will appear here automatically.
                    </div>
                  )}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left">
                    <thead className="border-b border-gray-100">
                      <tr className="text-[10px] font-black uppercase text-gray-400 tracking-widest">
                        <th className="pb-4">Member</th>
                        <th className="pb-4">Role & Qualification</th>
                        <th className="pb-4">Contact & Dates</th>
                        <th className="pb-4">Status</th>
                        <th className="pb-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {spreadsheetMembers.map((m, idx) => {
                        const rowKey = String(m.supabaseId || m.userId || m["Id.No"] || idx);
                        const hasPhoto = Boolean(m.ImageURL) && !failedMemberImages[rowKey];
                        const initials = String(m.Name || 'M')
                          .trim()
                          .split(/\s+/)
                          .filter(Boolean)
                          .slice(0, 2)
                          .map((p: string) => p[0].toUpperCase())
                          .join('') || 'M';
                        return (
                        <tr key={rowKey} className="hover:bg-gray-50/50 transition-colors">
                          <td className="py-4 pr-4">
                            <div className="flex items-center gap-3">
                              {hasPhoto ? (
                                <img 
                                  src={m.ImageURL} 
                                  alt={m.Name} 
                                  className="w-12 h-12 object-cover rounded-2xl border border-gray-200 shadow-sm flex-shrink-0"
                                  onError={() => setFailedMemberImages(prev => ({ ...prev, [rowKey]: true }))}
                                />
                              ) : (
                                <div className="w-12 h-12 rounded-2xl bg-orange-100 text-orange-700 font-black text-sm flex items-center justify-center border border-orange-200 shadow-sm flex-shrink-0">
                                  {initials}
                                </div>
                              )}
                              <div>
                                <p className="font-bold text-gray-900 text-sm">{m.Name}</p>
                                <span className="text-[10px] font-bold text-orange-600 bg-orange-50 px-2 py-0.5 rounded">
                                  #{m["Id.No"] || 'MEMBER'}
                                </span>
                                {m.Email && <p className="text-[11px] text-gray-400 mt-0.5">{m.Email}</p>}
                              </div>
                            </div>
                          </td>
                          <td className="py-4 pr-4">
                            <p className="text-xs font-bold text-gray-800">{formatMemberRole(m.Role)}</p>
                            <p className="text-[11px] text-gray-500 mt-0.5">{m.Qualification || '—'}</p>
                          </td>
                          <td className="py-4 pr-4">
                            <p className="text-xs font-semibold text-gray-700">{m.Phone || '—'}</p>
                            {m.DOB && <p className="text-[11px] text-gray-400 mt-0.5">DOB: {formatDisplayDate(m.DOB)}</p>}
                            {m.JoinedDate && <p className="text-[11px] text-gray-400 mt-0.5">Joined: {formatDisplayDate(m.JoinedDate)}</p>}
                          </td>
                          <td className="py-4 pr-4">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full text-[10px] font-black uppercase tracking-wider">
                              <CheckCircle2 className="w-3 h-3" />
                              Approved
                            </span>
                          </td>
                          <td className="py-4 text-right">
                            <div className="flex justify-end items-center gap-3">
                              <button 
                                onClick={() => setSelectedMemberForCard(m)}
                                className="flex items-center gap-1.5 px-3 py-1.5 bg-orange-50 hover:bg-orange-100 text-orange-600 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all border border-orange-100"
                                title="View / Download ID Card"
                              >
                                <Award className="w-3.5 h-3.5" />
                                <span>ID Card</span>
                              </button>
                              <button 
                                onClick={() => {
                                  setUpdatingMemberTarget({
                                    id: m.supabaseId,
                                    userId: m.userId,
                                    email: m.Email || m.email,
                                    name: m.Name,
                                  });
                                  setIsCameraModalOpen(true);
                                }}
                                className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all border border-blue-100"
                                title="Update Photo"
                              >
                                <Camera className="w-3.5 h-3.5" />
                                <span>Photo</span>
                              </button>
                              <button 
                                onClick={()=>handleDelete(m)} 
                                className="text-red-500 hover:text-red-700 font-bold text-xs uppercase hover:underline"
                              >
                                Remove
                              </button>
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                      {spreadsheetMembers.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-12 text-center text-gray-400">
                            No registration-form members currently found. Approved join requests will appear here automatically.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'works' && (
            <div className="space-y-8 sm:space-y-12 animate-fadeIn">
              <div className="max-w-3xl mx-auto bg-white rounded-2xl sm:rounded-[36px] p-4 sm:p-8 md:p-12 shadow-2xl border border-orange-50">
                <h2 className="text-xl sm:text-2xl font-black text-gray-800 uppercase tracking-tight mb-6 sm:mb-8">Add New Work Record</h2>
                <form onSubmit={handleWorksSubmit} className="space-y-4 sm:space-y-6">
                  <input required type="text" placeholder="Work Heading" className="w-full px-4 sm:px-6 py-3.5 sm:py-4 min-h-[44px] rounded-2xl bg-gray-50 border border-gray-100 outline-none" value={worksFormData.title} onChange={(e)=>setWorksFormData({...worksFormData, title: e.target.value})} />
                  <input required type="date" className="w-full px-4 sm:px-6 py-3.5 sm:py-4 min-h-[44px] rounded-2xl bg-gray-50 border border-gray-100 outline-none" value={worksFormData.date} onChange={(e)=>setWorksFormData({...worksFormData, date: e.target.value})} />
                  <textarea required placeholder="Work Description" className="w-full px-4 sm:px-6 py-3.5 sm:py-4 rounded-2xl bg-gray-50 border border-gray-100 outline-none h-32" value={worksFormData.description} onChange={(e)=>setWorksFormData({...worksFormData, description: e.target.value})} />
                  <input type="text" placeholder="YouTube Video ID (e.g. dQw4w9WgXcQ)" className="w-full px-4 sm:px-6 py-3.5 sm:py-4 min-h-[44px] rounded-2xl bg-gray-50 border border-gray-100 outline-none" value={worksFormData.youtubeLink} onChange={(e)=>setWorksFormData({...worksFormData, youtubeLink: e.target.value})} />
                  
                  <div className="space-y-3 sm:space-y-4">
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">Photos (Multiple)</label>
                    <input type="file" multiple accept="image/*" className="hidden" ref={workPhotosRef} onChange={(e) => setWorkPhotos(Array.from(e.target.files || []))} />
                    <button type="button" onClick={() => workPhotosRef.current?.click()} className="w-full py-4 min-h-[48px] border-2 border-dashed border-gray-200 rounded-2xl text-gray-400 font-bold uppercase text-xs">
                      {workPhotos.length > 0 ? `${workPhotos.length} Photos Selected` : 'Select Photos'}
                    </button>
                  </div>

                  <div className="space-y-3 sm:space-y-4">
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">Documents (PDF, etc.)</label>
                    <input type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx" className="hidden" ref={workDocsRef} onChange={(e) => setWorkDocs(Array.from(e.target.files || []))} />
                    <button type="button" onClick={() => workDocsRef.current?.click()} className="w-full py-4 min-h-[48px] border-2 border-dashed border-gray-200 rounded-2xl text-gray-400 font-bold uppercase text-xs">
                      {workDocs.length > 0 ? `${workDocs.length} Documents Selected` : 'Select Documents'}
                    </button>
                  </div>

                  <button type="submit" disabled={status === 'uploading' || status === 'submitting'} className="w-full py-4 sm:py-5 min-h-[48px] bg-orange-600 text-white rounded-2xl font-black uppercase tracking-widest shadow-xl shadow-orange-200 transition-all active:scale-95 disabled:opacity-50">
                    {status === 'uploading' ? 'Uploading Files...' : status === 'submitting' ? 'Saving Record...' : 'Publish Work Record'}
                  </button>
                  
                  {status === 'success' && <p className="text-green-600 font-bold text-center animate-bounce">Work record added successfully!</p>}
                  {status === 'error' && <p className="text-red-600 font-bold text-center">Failed to add record. Try again.</p>}
                </form>
              </div>

              {/* Works Table */}
              <div className="bg-white rounded-2xl sm:rounded-[36px] p-4 sm:p-8 md:p-12 shadow-2xl border border-gray-100">
                <div className="flex justify-between items-center gap-3 mb-6 sm:mb-8">
                  <h2 className="text-xl sm:text-2xl font-black text-gray-800 uppercase tracking-tight">Recent Work Records</h2>
                  <button onClick={fetchSpreadsheetWorks} className="text-orange-600 font-bold text-xs sm:text-sm min-h-[38px]">Sync Data</button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead className="border-b border-gray-100">
                      <tr className="text-[10px] font-black uppercase text-gray-400 tracking-widest">
                        <th className="pb-4">Date</th>
                        <th className="pb-4">Title</th>
                        <th className="pb-4">Photos</th>
                        <th className="pb-4">Docs</th>
                        <th className="pb-4">Live Link</th>
                        <th className="pb-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {spreadsheetWorks.map((w, idx) => {
                        let photoCount = 0;
                        let docCount = 0;
                        try {
                          if (Array.isArray(w.photos)) photoCount = w.photos.length;
                          else if (w.photos && typeof w.photos === 'string' && w.photos.trim() !== '') {
                            const parsed = JSON.parse(w.photos);
                            photoCount = Array.isArray(parsed) ? parsed.length : 1;
                          }
                        } catch {
                          photoCount = w.photos ? 1 : 0;
                        }
                        try {
                          if (Array.isArray(w.documents)) docCount = w.documents.length;
                          else if (w.documents && typeof w.documents === 'string' && w.documents.trim() !== '') {
                            const parsed = JSON.parse(w.documents);
                            docCount = Array.isArray(parsed) ? parsed.length : 1;
                          }
                        } catch {
                          docCount = w.documents ? 1 : 0;
                        }

                        const liveLink = w.youtubeLink || w.youtube_link || w.liveLink || w.live_link || w.video || '';

                        return (
                          <tr key={idx}>
                            <td className="py-4 text-sm font-bold text-gray-500">{formatDisplayDate(w.date)}</td>
                            <td className="py-4 font-bold">{w.title}</td>
                            <td className="py-4 text-sm text-gray-500">{photoCount}</td>
                            <td className="py-4 text-sm text-gray-500">{docCount}</td>
                            <td className="py-4 text-sm text-gray-500">
                              {liveLink ? (
                                <a 
                                  href={liveLink.startsWith('http') ? liveLink : `https://www.youtube.com/watch?v=${liveLink}`} 
                                  target="_blank" 
                                  rel="noreferrer" 
                                  className="text-red-600 font-bold hover:underline flex items-center gap-1.5 text-xs"
                                >
                                  <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse"></span>
                                  Live / Video
                                </a>
                              ) : (
                                <span className="text-gray-300 text-xs">None</span>
                              )}
                            </td>
                            <td className="py-4 text-right">
                              <button 
                                onClick={() => handleDeleteWork(w.title)}
                                className="text-red-500 font-bold hover:underline text-xs"
                              >
                                Delete
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      {spreadsheetWorks.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-gray-400 italic">No work records found in spreadsheet.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'accounting' && (
            <div className="space-y-8 sm:space-y-12 animate-fadeIn">
              <div className="max-w-3xl mx-auto bg-white rounded-2xl sm:rounded-[36px] p-4 sm:p-8 md:p-12 shadow-2xl border border-gray-900">
                <h2 className="text-xl sm:text-2xl font-black text-gray-800 uppercase tracking-tight mb-6 sm:mb-8">Village Financial Entry</h2>
                <form onSubmit={handleAccountingSubmit} className="space-y-4 sm:space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                    <select className="px-4 sm:px-6 py-3.5 sm:py-4 min-h-[44px] rounded-2xl bg-gray-50 font-bold" value={accountingFormData.FinancialYear} onChange={(e)=>setAccountingFormData({...accountingFormData, FinancialYear: e.target.value})}>
                      {getFinancialYearsList().map(y => (
                        <option key={y} value={y}>{y} FY</option>
                      ))}
                    </select>
                    <select className="px-4 sm:px-6 py-3.5 sm:py-4 min-h-[44px] rounded-2xl bg-gray-50" value={accountingFormData.Month} onChange={(e)=>setAccountingFormData({...accountingFormData, Month: e.target.value})}>{['January','February','March','April','May','June','July','August','September','October','November','December'].map(m=><option key={m}>{m}</option>)}</select>
                  </div>
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    {['Income', 'Expenditure', 'No Income', 'No Expenditure'].map(t => (
                      <button 
                        type="button" 
                        key={t} 
                        onClick={() => {
                          setAccountingFormData({
                            ...accountingFormData, 
                            Type: t,
                            Description: (t === 'No Income' || t === 'No Expenditure') ? '' : accountingFormData.Description,
                            BillLink: (t === 'No Income' || t === 'No Expenditure') ? '#' : (accountingFormData.BillLink === '#' ? '' : accountingFormData.BillLink)
                          });
                        }} 
                        className={`py-3 min-h-[44px] px-2 rounded-2xl border-2 font-black text-xs uppercase text-center transition-all ${
                          accountingFormData.Type === t 
                            ? t.startsWith('No') 
                              ? 'bg-amber-600 text-white border-amber-600' 
                              : 'bg-orange-600 text-white border-orange-600' 
                            : 'bg-gray-50 text-gray-400 border-gray-100 hover:bg-gray-100'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                  
                  {(accountingFormData.Type === 'No Income' || accountingFormData.Type === 'No Expenditure') ? (
                    <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-amber-800 text-xs font-bold leading-relaxed">
                      💡 You are marking this month as having <span className="font-black underline">{accountingFormData.Type}</span>. Custom description and official bill link fields are optional and will default to compliance values if left empty.
                    </div>
                  ) : null}

                  <input 
                    required={!(accountingFormData.Type === 'No Income' || accountingFormData.Type === 'No Expenditure')} 
                    type="text" 
                    placeholder={(accountingFormData.Type === 'No Income' || accountingFormData.Type === 'No Expenditure') ? "Custom Description / Note (Optional)" : "Description"} 
                    className="w-full px-4 sm:px-6 py-3.5 sm:py-4 min-h-[44px] rounded-2xl bg-gray-50" 
                    value={accountingFormData.Description} 
                    onChange={(e)=>setAccountingFormData({...accountingFormData, Description: e.target.value})} 
                  />
                  
                  <input 
                    required={!(accountingFormData.Type === 'No Income' || accountingFormData.Type === 'No Expenditure')} 
                    type={(accountingFormData.Type === 'No Income' || accountingFormData.Type === 'No Expenditure') ? "text" : "url"} 
                    placeholder={(accountingFormData.Type === 'No Income' || accountingFormData.Type === 'No Expenditure') ? "Official Link (Optional, defaults to 'none')" : "Official Link (Bill/Receipt URL)"} 
                    className="w-full px-4 sm:px-6 py-3.5 sm:py-4 min-h-[44px] rounded-2xl bg-gray-50" 
                    value={accountingFormData.BillLink === '#' ? '' : accountingFormData.BillLink} 
                    onChange={(e)=>setAccountingFormData({...accountingFormData, BillLink: e.target.value || '#'})} 
                  />
                  
                  <button type="submit" disabled={status === 'submitting'} className="w-full py-4 sm:py-5 min-h-[48px] bg-gray-900 text-white rounded-2xl font-black uppercase tracking-widest hover:bg-orange-600 transition-all disabled:opacity-50">
                    {status === 'submitting' 
                      ? 'Submitting...' 
                      : (accountingFormData.Type.startsWith('No') ? `Confirm ${accountingFormData.Type} Status` : "Log Financial Record")
                    }
                  </button>
                </form>
              </div>

              {/* Accounting Table */}
              <div className="bg-white rounded-2xl sm:rounded-[36px] p-4 sm:p-8 md:p-12 shadow-2xl border border-gray-100">
                <div className="flex justify-between items-center gap-3 mb-6 sm:mb-8">
                  <h2 className="text-xl sm:text-2xl font-black text-gray-800 uppercase tracking-tight">Recent Financial Entries</h2>
                  <button onClick={fetchSpreadsheetAccounting} className="text-orange-600 font-bold text-xs sm:text-sm min-h-[38px]">Sync Data</button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead className="border-b border-gray-100">
                      <tr className="text-[10px] font-black uppercase text-gray-400 tracking-widest">
                        <th className="pb-4">Year</th>
                        <th className="pb-4">Month</th>
                        <th className="pb-4">Type</th>
                        <th className="pb-4">Description</th>
                        <th className="pb-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {spreadsheetAccounting.map((a, idx) => (
                        <tr key={idx}>
                          <td className="py-4 text-sm font-bold text-gray-500">{a.FinancialYear}</td>
                          <td className="py-4 text-sm font-bold text-gray-500">{a.Month}</td>
                          <td className="py-4">
                            <span className={`px-2 py-1 rounded text-[9px] font-black uppercase ${
                              a.Type === 'Income' 
                                ? 'bg-green-100 text-green-700' 
                                : a.Type === 'Expenditure' 
                                  ? 'bg-red-100 text-red-700' 
                                  : 'bg-amber-100 text-amber-700'
                            }`}>
                              {a.Type}
                            </span>
                          </td>
                          <td className="py-4 font-bold text-sm truncate max-w-[200px]">{a.Description}</td>
                          <td className="py-4 text-right">
                            <button 
                              disabled={deletingAccountingDesc !== null}
                              onClick={() => handleDeleteAccounting(a.Description)}
                              className="text-red-500 font-bold hover:underline text-xs disabled:opacity-50"
                            >
                              {deletingAccountingDesc === a.Description ? 'Deleting...' : 'Delete'}
                            </button>
                          </td>
                        </tr>
                      ))}
                      {spreadsheetAccounting.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-gray-400 italic">No financial records found.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Direct Database Accounting Architecture Card */}
              <div className="bg-slate-900 text-white rounded-2xl sm:rounded-[36px] p-4 sm:p-8 md:p-12 shadow-2xl border border-slate-800">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                  <div>
                    <div className="inline-flex items-center gap-2 px-3 py-1 bg-emerald-500/20 text-emerald-300 rounded-full text-xs font-black uppercase tracking-wider mb-2">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Direct Database Accounting &bull; No Google Sheet Dependency</span>
                    </div>
                    <h3 className="text-lg sm:text-xl font-black uppercase tracking-wider text-orange-400">Village Accounting &amp; Vouchers (2026-27)</h3>
                    <p className="text-xs sm:text-sm text-gray-400 mt-1">
                      All monthly income and expenditure vouchers are stored directly in your Supabase table <code className="text-white bg-slate-800 px-1.5 py-0.5 rounded">village_panchayat_accounting</code> with instant cloud sync.
                    </p>
                  </div>
                  <button
                    onClick={fetchSpreadsheetAccounting}
                    disabled={isRefreshing}
                    className="w-full sm:w-auto px-5 py-2.5 min-h-[42px] bg-orange-600 hover:bg-orange-500 text-white rounded-xl text-xs font-bold transition-all shadow-lg flex items-center justify-center gap-2 whitespace-nowrap self-start sm:self-auto"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                    <span>Sync Vouchers</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-slate-800 text-xs text-gray-300">
                  <div className="p-4 bg-slate-800/50 rounded-2xl border border-slate-700/50">
                    <strong className="block text-orange-400 font-black mb-1">1. Live Database Table</strong>
                    Records sync seamlessly with <code className="text-white bg-slate-900 px-1 py-0.5 rounded">village_panchayat_accounting</code>.
                  </div>
                  <div className="p-4 bg-slate-800/50 rounded-2xl border border-slate-700/50">
                    <strong className="block text-orange-400 font-black mb-1">2. Offline Fallback Cache</strong>
                    Cached locally in browser storage so vouchers remain accessible 24/7 even offline.
                  </div>
                  <div className="p-4 bg-slate-800/50 rounded-2xl border border-slate-700/50">
                    <strong className="block text-orange-400 font-black mb-1">3. Document &amp; Bill Attachments</strong>
                    Bill vouchers and receipt links can be PDF documents or cloud storage links.
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'joinRequests' && (() => {
            const getNormalizedStatus = (statusStr?: string) => {
              const s = String(statusStr || '').trim().toLowerCase();
              if (s === 'approved') return 'Approved';
              if (s === 'rejected') return 'Rejected';
              return 'In Progress';
            };

            const inProgressCount = spreadsheetJoinRequests.filter(r => getNormalizedStatus(r.status) === 'In Progress').length;
            const approvedCount = spreadsheetJoinRequests.filter(r => getNormalizedStatus(r.status) === 'Approved').length;
            const rejectedCount = spreadsheetJoinRequests.filter(r => getNormalizedStatus(r.status) === 'Rejected').length;

            const visibleRequests = spreadsheetJoinRequests.filter(req => {
              const st = getNormalizedStatus(req.status);
              if (joinRequestFilter === 'in_progress') return st === 'In Progress';
              if (joinRequestFilter === 'approved') return st === 'Approved';
              if (joinRequestFilter === 'rejected') return st === 'Rejected';
              return true;
            });

            return (
              <div className="space-y-6 sm:space-y-8 animate-fadeIn">
                <div className="bg-white rounded-2xl sm:rounded-[36px] p-4 sm:p-8 md:p-12 shadow-2xl border border-gray-100">
                  {/* Header & Controls */}
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 sm:gap-6 mb-6 sm:mb-8">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 mb-2">
                        <span className="text-[10px] font-black uppercase tracking-widest text-blue-600 bg-blue-50 px-3 py-1 rounded-full border border-blue-100">
                          Database: membership_requests
                        </span>
                        <span className="text-[10px] font-black uppercase tracking-widest text-amber-700 bg-amber-50 px-3 py-1 rounded-full border border-amber-200">
                          {inProgressCount} In Progress
                        </span>
                      </div>
                      <h2 className="text-xl sm:text-2xl font-black text-gray-900 uppercase tracking-tight">
                        Membership Join Requests
                      </h2>
                      <p className="text-xs text-gray-500 mt-1">
                        Review submitted applications. New submissions default to <strong>In Progress</strong>. Approving a request marks their status as <strong>Approved</strong>, adds them to <strong>Users</strong>, and moves them directly into the public <strong>Members</strong> directory.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
                      <div className="flex items-center bg-gray-100 p-1.5 rounded-2xl gap-1 overflow-x-auto no-scrollbar w-full sm:w-auto">
                        <button
                          type="button"
                          onClick={() => setJoinRequestFilter('in_progress')}
                          className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                            joinRequestFilter === 'in_progress'
                              ? 'bg-amber-500 text-white shadow-sm'
                              : 'text-gray-600 hover:bg-gray-200'
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>In Progress ({inProgressCount})</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setJoinRequestFilter('approved')}
                          className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                            joinRequestFilter === 'approved'
                              ? 'bg-emerald-600 text-white shadow-sm'
                              : 'text-gray-600 hover:bg-gray-200'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Approved ({approvedCount})</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setJoinRequestFilter('rejected')}
                          className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                            joinRequestFilter === 'rejected'
                              ? 'bg-rose-600 text-white shadow-sm'
                              : 'text-gray-600 hover:bg-gray-200'
                          }`}
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Rejected ({rejectedCount})</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setJoinRequestFilter('all')}
                          className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-black uppercase tracking-wider transition-all whitespace-nowrap shrink-0 ${
                            joinRequestFilter === 'all'
                              ? 'bg-slate-800 text-white shadow-sm'
                              : 'text-gray-600 hover:bg-gray-200'
                          }`}
                        >
                          All ({spreadsheetJoinRequests.length})
                        </button>
                      </div>

                      <button 
                        onClick={fetchSpreadsheetJoinRequests} 
                        disabled={isRefreshing}
                        className="w-full sm:w-auto px-5 py-2.5 min-h-[42px] bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-2xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 border border-blue-100 disabled:opacity-50"
                      >
                        <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                        <span>{isRefreshing ? 'Syncing...' : 'Sync Requests'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Summary Metric Badges */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 mb-6 sm:mb-8">
                    <div className="bg-gray-50 border border-gray-100 p-3.5 sm:p-4 rounded-2xl">
                      <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Total Submissions</p>
                      <p className="text-xl font-black text-gray-900 mt-1">{spreadsheetJoinRequests.length}</p>
                    </div>
                    <div className="bg-amber-50/60 border border-amber-100 p-3.5 sm:p-4 rounded-2xl">
                      <p className="text-[10px] font-black uppercase tracking-widest text-amber-700">In Progress</p>
                      <p className="text-xl font-black text-amber-700 mt-1">{inProgressCount}</p>
                    </div>
                    <div className="bg-emerald-50/60 border border-emerald-100 p-3.5 sm:p-4 rounded-2xl">
                      <p className="text-[10px] font-black uppercase tracking-widest text-emerald-700">Approved (In Members)</p>
                      <p className="text-xl font-black text-emerald-700 mt-1">{approvedCount}</p>
                    </div>
                    <div className="bg-rose-50/60 border border-rose-100 p-3.5 sm:p-4 rounded-2xl">
                      <p className="text-[10px] font-black uppercase tracking-widest text-rose-700">Rejected</p>
                      <p className="text-xl font-black text-rose-700 mt-1">{rejectedCount}</p>
                    </div>
                  </div>

                  {/* Mobile Join Request Cards (<md) */}
                  <div className="md:hidden space-y-3 mb-2">
                    {visibleRequests.map((req, idx) => {
                      const currentStatus = getNormalizedStatus(req.status);
                      const isProcessing = processingRequest === req.fullName;
                      return (
                        <div key={idx} className="p-4 rounded-2xl bg-gray-50 border border-gray-200 space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-3 min-w-0">
                              {req.photoUrl ? (
                                <img
                                  src={req.photoUrl}
                                  alt={req.fullName}
                                  className="w-12 h-12 object-cover rounded-2xl border border-gray-200 shrink-0"
                                />
                              ) : (
                                <div className="w-12 h-12 bg-orange-50 rounded-2xl flex items-center justify-center text-sm font-black text-orange-600 border border-orange-100 shrink-0">
                                  {(req.fullName || 'A').charAt(0).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="font-bold text-gray-900 text-sm truncate">{req.fullName}</p>
                                {req.email ? (
                                  <p className="text-xs text-blue-600 font-medium break-all">{req.email}</p>
                                ) : (
                                  <p className="text-xs text-amber-600 italic">No email</p>
                                )}
                              </div>
                            </div>
                            <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase shrink-0 ${
                              currentStatus === 'Approved'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : currentStatus === 'Rejected'
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                  : 'bg-amber-50 text-amber-700 border border-amber-200'
                            }`}>
                              {currentStatus}
                            </span>
                          </div>
                          <div className="text-xs text-gray-600 space-y-1">
                            {req.phone && <div>Phone: <span className="font-semibold text-gray-800">{req.phone}</span></div>}
                            {req.qualification && <div>Qualification: <span className="font-semibold text-gray-800">{req.qualification}</span></div>}
                            {req.reason && <p className="text-gray-600 leading-relaxed">{req.reason}</p>}
                          </div>
                          <div className="flex flex-wrap gap-2 pt-2 border-t border-gray-200">
                            {currentStatus === 'In Progress' && (
                              <>
                                <button
                                  disabled={isProcessing}
                                  onClick={() => handleApproveJoinRequest(req)}
                                  className="flex-1 min-h-[42px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase tracking-wider disabled:opacity-50 flex items-center justify-center gap-1.5"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>{isProcessing ? 'Saving...' : 'Approve'}</span>
                                </button>
                                <button
                                  disabled={isProcessing}
                                  onClick={() => handleRejectJoinRequest(req)}
                                  className="flex-1 min-h-[42px] px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-black uppercase tracking-wider disabled:opacity-50 flex items-center justify-center gap-1.5"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>Reject</span>
                                </button>
                              </>
                            )}
                            {currentStatus === 'Rejected' && (
                              <>
                                <button
                                  disabled={isProcessing}
                                  onClick={() => handleApproveJoinRequest(req)}
                                  className="flex-1 min-h-[40px] px-3 py-2 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-black uppercase"
                                >
                                  Re-Approve
                                </button>
                                <button
                                  disabled={isProcessing}
                                  onClick={() => handleDeleteJoinRequest(req)}
                                  className="min-h-[40px] px-3 py-2 bg-gray-100 text-gray-600 hover:text-red-600 rounded-xl text-xs font-bold uppercase"
                                >
                                  Remove
                                </button>
                              </>
                            )}
                            {currentStatus === 'Approved' && (
                              <button
                                onClick={() => {
                                  setApprovedCredentials({
                                    name: req.fullName || req.email?.split('@')[0] || 'Member',
                                    email: req.email || '',
                                    phone: req.phone || '',
                                    role: 'PHDY Member',
                                    password: ''
                                  });
                                }}
                                className="w-full min-h-[40px] px-3 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-[10px] font-black uppercase tracking-wider"
                              >
                                ✉️ Send / Resend Email
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {visibleRequests.length === 0 && (
                      <div className="py-10 text-center text-gray-400 text-xs">
                        {joinRequestFilter === 'in_progress'
                          ? 'No pending join requests in progress.'
                          : 'No join requests found for this filter.'}
                      </div>
                    )}
                  </div>

                  {/* Requests Table (Desktop) */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left">
                      <thead className="border-b border-gray-100">
                        <tr className="text-[10px] font-black uppercase text-gray-400 tracking-widest">
                          <th className="pb-4">Photo</th>
                          <th className="pb-4">Applicant</th>
                          <th className="pb-4">Qualification & DOB</th>
                          <th className="pb-4">Reason / Motivation</th>
                          <th className="pb-4">Request Status</th>
                          <th className="pb-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-50">
                        {visibleRequests.map((req, idx) => {
                          const currentStatus = getNormalizedStatus(req.status);
                          const isProcessing = processingRequest === req.fullName;

                          return (
                            <tr key={idx} className="hover:bg-gray-50/50 transition-colors">
                              <td className="py-4 pr-4 align-top">
                                {req.photoUrl ? (
                                  <img 
                                    src={req.photoUrl} 
                                    alt={req.fullName} 
                                    className="w-16 h-16 object-cover rounded-2xl border border-gray-200 shadow-sm" 
                                  />
                                ) : (
                                  <div className="w-16 h-16 bg-orange-50 rounded-2xl flex items-center justify-center text-sm font-black text-orange-600 border border-orange-100">
                                    {(req.fullName || 'A').charAt(0).toUpperCase()}
                                  </div>
                                )}
                              </td>

                              <td className="py-4 pr-4 align-top">
                                <p className="font-bold text-gray-900 text-sm">{req.fullName}</p>
                                {req.email ? (
                                  <p className="text-xs text-blue-600 font-medium break-all">{req.email}</p>
                                ) : (
                                  <p className="text-xs text-amber-600 italic">No email provided</p>
                                )}
                                {req.phone && (
                                  <p className="text-xs text-gray-500 mt-0.5">Phone: {req.phone}</p>
                                )}
                                {req.date && (
                                  <p className="text-[10px] text-gray-400 font-mono mt-1">Submitted: {formatDisplayDate(req.date)}</p>
                                )}
                              </td>

                              <td className="py-4 pr-4 text-xs text-gray-600 max-w-[200px] break-words align-top leading-relaxed">
                                <p className="font-semibold text-gray-800">{req.qualification || <span className="text-gray-300 italic font-normal">Not provided</span>}</p>
                                {req.dob && <p className="text-[11px] text-gray-500 mt-0.5">DOB: {formatDisplayDate(req.dob)}</p>}
                              </td>

                              <td className="py-4 pr-4 text-xs text-gray-600 max-w-[220px] break-words align-top leading-relaxed">
                                {req.reason || <span className="text-gray-300 italic">No reason provided</span>}
                              </td>

                              <td className="py-4 pr-4 align-top">
                                {currentStatus === 'Approved' && (
                                  <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full text-[11px] font-black uppercase tracking-wider">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Approved
                                  </span>
                                )}
                                {currentStatus === 'Rejected' && (
                                  <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-rose-50 text-rose-700 border border-rose-200 rounded-full text-[11px] font-black uppercase tracking-wider">
                                    <XCircle className="w-3.5 h-3.5" />
                                    Rejected
                                  </span>
                                )}
                                {currentStatus === 'In Progress' && (
                                  <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-50 text-amber-700 border border-amber-200 rounded-full text-[11px] font-black uppercase tracking-wider">
                                    <Clock className="w-3.5 h-3.5" />
                                    In progress
                                  </span>
                                )}
                              </td>

                              <td className="py-4 text-right align-top">
                                <div className="flex flex-col sm:flex-row items-end sm:items-center justify-end gap-2">
                                  {currentStatus === 'In Progress' && (
                                    <>
                                      <button
                                        disabled={isProcessing}
                                        onClick={() => handleApproveJoinRequest(req)}
                                        className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-sm disabled:opacity-50 flex items-center gap-1.5"
                                      >
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        <span>{isProcessing ? 'Saving...' : 'Approve'}</span>
                                      </button>
                                      <button
                                        disabled={isProcessing}
                                        onClick={() => handleRejectJoinRequest(req)}
                                        className="px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-black uppercase tracking-wider transition-all disabled:opacity-50 flex items-center gap-1.5"
                                      >
                                        <XCircle className="w-3.5 h-3.5" />
                                        <span>Reject</span>
                                      </button>
                                    </>
                                  )}

                                  {currentStatus === 'Rejected' && (
                                    <>
                                      <button
                                        disabled={isProcessing}
                                        onClick={() => handleApproveJoinRequest(req)}
                                        className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-black uppercase tracking-wider transition-all disabled:opacity-50"
                                      >
                                        Re-Approve
                                      </button>
                                      <button
                                        disabled={isProcessing}
                                        onClick={() => handleDeleteJoinRequest(req)}
                                        className="px-3 py-1.5 bg-gray-100 hover:bg-red-50 text-gray-500 hover:text-red-600 rounded-xl text-xs font-bold uppercase transition-all"
                                      >
                                        Remove
                                      </button>
                                    </>
                                  )}

                                  {currentStatus === 'Approved' && (
                                    <div className="flex flex-col items-end gap-1">
                                      <span className="text-xs font-bold text-emerald-700 flex items-center justify-end gap-1">
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        Approved Member
                                      </span>
                                      <button
                                        onClick={() => {
                                          setApprovedCredentials({
                                            name: req.fullName || req.email?.split('@')[0] || 'Member',
                                            email: req.email || '',
                                            phone: req.phone || '',
                                            role: 'PHDY Member',
                                            password: ''
                                          });
                                        }}
                                        className="px-3 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1 mt-0.5"
                                        title="Open Email & WhatsApp notification modal"
                                      >
                                        <span>✉️ Send / Resend Email</span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}

                        {visibleRequests.length === 0 && (
                          <tr>
                            <td colSpan={6} className="py-14 text-center text-gray-400">
                              <p className="font-bold text-sm text-gray-700 mb-1">
                                {joinRequestFilter === 'in_progress' 
                                  ? 'No pending join requests in progress.' 
                                  : joinRequestFilter === 'approved'
                                    ? 'No approved membership requests found.'
                                    : joinRequestFilter === 'rejected'
                                      ? 'No rejected requests found.'
                                      : 'No join requests found in history.'}
                              </p>
                              <p className="text-xs text-gray-400 max-w-md mx-auto">
                                {joinRequestFilter === 'in_progress'
                                  ? 'All incoming membership applications have been reviewed and processed.'
                                  : 'Membership applications will appear here when submitted through the public Join page.'}
                              </p>
                              {joinRequestFilter === 'in_progress' && approvedCount > 0 && (
                                <button
                                  onClick={() => setJoinRequestFilter('approved')}
                                  className="mt-3 inline-flex items-center gap-1.5 text-xs text-emerald-600 font-bold hover:underline"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>View {approvedCount} approved members in history</span>
                                </button>
                              )}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            );
          })()}
          {activeTab === 'users' && loggedInUser?.role === 'admin' && (() => {
            const roleCount = {
              total: spreadsheetUsers.length,
              admin: spreadsheetUsers.filter(u => String(u.role || '').toLowerCase() === 'admin').length,
              treasurer: spreadsheetUsers.filter(u => {
                const r = String(u.role || '').toLowerCase();
                return r === 'treasurer' || r === 'tressurer';
              }).length,
              member: spreadsheetUsers.filter(u => String(u.role || '').toLowerCase() === 'phdy_member').length,
              user: spreadsheetUsers.filter(u => {
                const r = String(u.role || '').toLowerCase();
                return r !== 'admin' && r !== 'treasurer' && r !== 'tressurer' && r !== 'phdy_member';
              }).length
            };

            const term = String(userSearchTerm || '').trim().toLowerCase();
            const filteredUsers = spreadsheetUsers.filter(u => {
              const r = String(u.role || '').toLowerCase();
              const matchesSearch = 
                !term ||
                String(u.name || '').toLowerCase().includes(term) ||
                String(u.email || '').toLowerCase().includes(term);
              
              if (!matchesSearch) return false;
              if (userRoleFilter === 'all') return true;
              if (userRoleFilter === 'admin') return r === 'admin';
              if (userRoleFilter === 'treasurer') return r === 'treasurer' || r === 'tressurer';
              if (userRoleFilter === 'phdy_member') return r === 'phdy_member';
              if (userRoleFilter === 'user') return r !== 'admin' && r !== 'treasurer' && r !== 'tressurer' && r !== 'phdy_member';
              return true;
            });

            const getRoleBadgeConfig = (roleStr: string) => {
              const r = String(roleStr || '').toLowerCase();
              if (r === 'admin') {
                return {
                  label: 'Admin',
                  badgeCls: 'bg-indigo-50 text-indigo-700 border border-indigo-200',
                  icon: <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" />
                };
              }
              if (r === 'treasurer' || r === 'tressurer') {
                return {
                  label: 'Treasurer',
                  badgeCls: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
                  icon: <Coins className="w-3.5 h-3.5 text-emerald-600" />
                };
              }
              if (r === 'Phdy_member') {
                return {
                  label: 'PHDY Member',
                  badgeCls: 'bg-orange-50 text-orange-700 border border-orange-200',
                  icon: <Users className="w-3.5 h-3.5 text-orange-600" />
                };
              }
              return {
                label: 'User',
                badgeCls: 'bg-gray-100 text-gray-600 border border-gray-200',
                icon: <UserCheck className="w-3.5 h-3.5 text-gray-500" />
              };
            };

            return (
              <div className="space-y-6 sm:space-y-8 animate-fadeIn">
                {/* Header & Sync */}
                <div className="bg-white rounded-2xl sm:rounded-[32px] p-4 sm:p-6 md:p-8 shadow-xl border border-gray-100">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-black uppercase tracking-wider">
                          Admin-Only Access
                        </span>
                      </div>
                      <h2 className="text-xl sm:text-2xl font-black text-gray-900 uppercase tracking-tight mt-1">
                        Manage Users & Access Roles
                      </h2>
                      <p className="text-xs text-gray-500 font-medium mt-0.5">
                        Promote, assign, and govern roles for village members and portal users.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                      <button 
                        onClick={() => setIsAddUserModalOpen(true)}
                        className="flex-1 sm:flex-initial px-4 py-2.5 min-h-[42px] bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-2 shadow-md shadow-indigo-200"
                      >
                        <UserPlus className="w-4 h-4" />
                        <span>Add User</span>
                      </button>

                      <button 
                        onClick={fetchSpreadsheetUsers} 
                        disabled={isRefreshing}
                        className="flex-1 sm:flex-initial px-4 py-2.5 min-h-[42px] bg-indigo-50 hover:bg-indigo-100 active:scale-95 text-indigo-700 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-2 border border-indigo-200 shadow-sm"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                        <span>{isRefreshing ? 'Syncing...' : 'Sync Users'}</span>
                      </button>
                    </div>
                  </div>

                  {userRoleSuccess && (
                    <div className="mb-6 p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2 animate-fadeIn">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                      <span>{userRoleSuccess}</span>
                    </div>
                  )}

                  {/* Summary Metric Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-6">
                    <div className="bg-gray-50 border border-gray-100 rounded-2xl p-3.5 sm:p-4">
                      <div className="text-[10px] font-black uppercase text-gray-400 tracking-wider">Total Users</div>
                      <div className="text-xl sm:text-2xl font-black text-gray-900 mt-1">{roleCount.total}</div>
                    </div>
                    <div className="bg-indigo-50/60 border border-indigo-100 rounded-2xl p-3.5 sm:p-4">
                      <div className="text-[10px] font-black uppercase text-indigo-500 tracking-wider flex items-center gap-1">
                        <ShieldCheck className="w-3 h-3" /> Admins
                      </div>
                      <div className="text-xl sm:text-2xl font-black text-indigo-700 mt-1">{roleCount.admin}</div>
                    </div>
                    <div className="bg-emerald-50/60 border border-emerald-100 rounded-2xl p-3.5 sm:p-4">
                      <div className="text-[10px] font-black uppercase text-emerald-600 tracking-wider flex items-center gap-1">
                        <Coins className="w-3 h-3" /> Treasurers
                      </div>
                      <div className="text-xl sm:text-2xl font-black text-emerald-700 mt-1">{roleCount.treasurer}</div>
                    </div>
                    <div className="bg-orange-50/60 border border-orange-100 rounded-2xl p-3.5 sm:p-4">
                      <div className="text-[10px] font-black uppercase text-orange-500 tracking-wider flex items-center gap-1">
                        <Users className="w-3 h-3" /> Members
                      </div>
                      <div className="text-xl sm:text-2xl font-black text-orange-700 mt-1">{roleCount.member}</div>
                    </div>
                    <div className="bg-gray-50 border border-gray-100 rounded-2xl p-3.5 sm:p-4 col-span-2 sm:col-span-1">
                      <div className="text-[10px] font-black uppercase text-gray-400 tracking-wider flex items-center gap-1">
                        <UserCheck className="w-3 h-3" /> Normal Users
                      </div>
                      <div className="text-xl sm:text-2xl font-black text-gray-700 mt-1">{roleCount.user}</div>
                    </div>
                  </div>

                  {/* Role Permissions Guide */}
                  <div className="p-3.5 sm:p-4 rounded-2xl bg-amber-50/60 border border-amber-200/60 text-xs text-amber-900 mb-6">
                    <div className="font-black uppercase tracking-wider text-[10px] text-amber-800 mb-1 flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                      Role Privileges & Rules:
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2 mt-2 text-[11px] leading-relaxed">
                      <div className="bg-white/70 p-2.5 rounded-xl border border-amber-200/40">
                        <strong className="text-indigo-800">Admin:</strong> Full control over all data tabs, members, works, accounting, funds, and user roles.
                      </div>
                      <div className="bg-white/70 p-2.5 rounded-xl border border-amber-200/40">
                        <strong className="text-emerald-800">Treasurer:</strong> Direct access to PHDY Internal and financial records, with rights to record and manage funds.
                      </div>
                      <div className="bg-white/70 p-2.5 rounded-xl border border-amber-200/40">
                        <strong className="text-orange-800">PHDY Member:</strong> Verified access to PHDY Internal portal, resolutions, member lists, and minutes.
                      </div>
                    </div>
                  </div>

                  {/* Search and Filters */}
                  <div className="flex flex-col md:flex-row gap-3 justify-between items-stretch md:items-center pt-2 border-t border-gray-100">
                    <div className="relative flex-1 max-w-md">
                      <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input 
                        type="text"
                        placeholder="Search by user name or email..."
                        value={userSearchTerm}
                        onChange={(e) => setUserSearchTerm(e.target.value)}
                        className="w-full pl-9 pr-4 py-2.5 min-h-[42px] bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-800 placeholder-gray-400 outline-none focus:ring-2 focus:ring-indigo-400 focus:bg-white transition-all"
                      />
                    </div>

                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                      <span className="text-[10px] font-black uppercase text-gray-400 mr-1 flex items-center gap-1 shrink-0">
                        <Filter className="w-3 h-3" /> Filter:
                      </span>
                      {[
                        { id: 'all', label: `All (${roleCount.total})` },
                        { id: 'admin', label: `Admins (${roleCount.admin})` },
                        { id: 'treasurer', label: `Treasurers (${roleCount.treasurer})` },
                        { id: 'phdy_member', label: `Members (${roleCount.member})` },
                        { id: 'user', label: `Users (${roleCount.user})` },
                      ].map(f => (
                        <button
                          key={f.id}
                          onClick={() => setUserRoleFilter(f.id as any)}
                          className={`px-3 py-1.5 min-h-[38px] rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                            userRoleFilter === f.id
                              ? 'bg-indigo-600 text-white shadow-sm'
                              : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Users Table */}
                <div className="bg-white rounded-2xl sm:rounded-[32px] p-4 sm:p-6 md:p-8 shadow-xl border border-gray-100 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left">
                      <thead className="border-b border-gray-100">
                        <tr className="text-[10px] font-black uppercase text-gray-400 tracking-widest">
                          <th className="pb-4">User</th>
                          <th className="pb-4">Email Address</th>
                          <th className="pb-4">Current Role</th>
                          <th className="pb-4 text-right">Promote / Change Role</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-50">
                        {filteredUsers.map((u, idx) => {
                          const roleInfo = getRoleBadgeConfig(u.role);
                          const isUpdating = updatingUserEmail === u.email;
                          const isCurrentUser = Boolean(loggedInUser?.email && String(loggedInUser.email).toLowerCase() === String(u.email || '').toLowerCase());
                          const currentNormRole = (String(u.role || '').toLowerCase() === 'tressurer') ? 'treasurer' : (u.role || 'user');

                          return (
                            <tr key={idx} className="hover:bg-gray-50/50 transition-colors">
                              <td className="py-4">
                                <div className="flex items-center gap-3">
                                  <div className="w-9 h-9 rounded-xl bg-orange-100 text-orange-800 font-black text-xs flex items-center justify-center border border-orange-200 flex-shrink-0">
                                    {(u.name || u.email || '?')[0].toUpperCase()}
                                  </div>
                                  <div>
                                    <div className="font-bold text-gray-900 text-sm flex items-center gap-1.5">
                                      <span>{u.name || u.email.split('@')[0]}</span>
                                      {isCurrentUser && (
                                        <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                                          You
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[11px] text-gray-400 sm:hidden">
                                      {u.email}
                                    </div>
                                  </div>
                                </div>
                              </td>

                              <td className="py-4 text-xs font-semibold text-gray-600 hidden sm:table-cell">
                                {u.email}
                              </td>

                              <td className="py-4">
                                <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider ${roleInfo.badgeCls}`}>
                                  {roleInfo.icon}
                                  <span>{roleInfo.label}</span>
                                </span>
                              </td>

                              <td className="py-4 text-right">
                                <div className="flex items-center justify-end gap-2 flex-wrap sm:flex-nowrap">
                                  {/* Roles Dropdown to promote as admin, treasurer, phdy_member, user */}
                                  <div className="relative inline-block">
                                    <select
                                      value={currentNormRole}
                                      onChange={(e) => handleUpdateUserRole(u.email, e.target.value)}
                                      disabled={isUpdating}
                                      className="px-3 py-1.5 bg-gray-50 hover:bg-white focus:bg-white border border-gray-200 rounded-xl text-xs font-bold text-gray-800 outline-none focus:ring-2 focus:ring-indigo-400 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
                                      title="Select role to promote/change"
                                    >
                                      <option value="admin">👑 Promote to Admin</option>
                                      <option value="treasurer">💰 Promote to Treasurer</option>
                                      <option value="phdy_member">🛡️ Set as PHDY Member</option>
                                      <option value="user">👤 Set as Standard User</option>
                                    </select>
                                  </div>

                                  {!isCurrentUser && (
                                    <button
                                      onClick={() => handleDeleteUser(u)}
                                      disabled={isUpdating}
                                      className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all disabled:opacity-50"
                                      title="Permanently delete user from DB"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  )}

                                  {isUpdating && (
                                    <RefreshCw className="w-4 h-4 text-indigo-600 animate-spin flex-shrink-0" />
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}

                        {filteredUsers.length === 0 && (
                          <tr>
                            <td colSpan={4} className="py-12 text-center text-gray-400 italic text-sm">
                              {userSearchTerm || userRoleFilter !== 'all'
                                ? 'No users matched your search/filter criteria.'
                                : 'No registered users found in the system.'}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Add User Modal */}
                {isAddUserModalOpen && (
                  <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-950/60 backdrop-blur-sm p-3 sm:p-4 animate-fadeIn">
                    <div className="bg-white rounded-2xl sm:rounded-[32px] p-5 sm:p-6 md:p-8 max-w-md w-full shadow-2xl border border-gray-100 max-h-[90vh] overflow-y-auto">
                      <div className="flex justify-between items-center mb-6">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100 shrink-0">
                            <UserPlus className="w-5 h-5" />
                          </div>
                          <div>
                            <h3 className="text-lg font-black text-gray-900 uppercase tracking-tight">Add New User</h3>
                            <p className="text-xs text-gray-500">Create and assign access role</p>
                          </div>
                        </div>
                        <button
                          onClick={() => setIsAddUserModalOpen(false)}
                          className="w-9 h-9 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 flex items-center justify-center text-sm font-bold transition-all shrink-0"
                        >
                          ✕
                        </button>
                      </div>

                      <form onSubmit={handleCreateUser} className="space-y-4">
                        <div>
                          <label className="block text-[10px] font-black uppercase tracking-wider text-gray-400 mb-1">Full Name</label>
                          <input
                            type="text"
                            required
                            placeholder="e.g. Ramesh Kumar"
                            value={newUserData.name}
                            onChange={(e) => setNewUserData({ ...newUserData, name: e.target.value })}
                            className="w-full px-4 py-2.5 min-h-[44px] bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-800 outline-none focus:ring-2 focus:ring-indigo-400 focus:bg-white transition-all"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-black uppercase tracking-wider text-gray-400 mb-1">Email Address</label>
                          <input
                            type="email"
                            required
                            placeholder="e.g. ramesh@example.com"
                            value={newUserData.email}
                            onChange={(e) => setNewUserData({ ...newUserData, email: e.target.value })}
                            className="w-full px-4 py-2.5 min-h-[44px] bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-800 outline-none focus:ring-2 focus:ring-indigo-400 focus:bg-white transition-all"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-black uppercase tracking-wider text-gray-400 mb-1">Assign Initial Role</label>
                          <select
                            value={newUserData.role}
                            onChange={(e) => setNewUserData({ ...newUserData, role: e.target.value })}
                            className="w-full px-4 py-2.5 min-h-[44px] bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-800 outline-none focus:ring-2 focus:ring-indigo-400 focus:bg-white transition-all cursor-pointer"
                          >
                            <option value="admin">👑 Admin (Full Access)</option>
                            <option value="treasurer">💰 Treasurer (Funds & Internal Access)</option>
                            <option value="Phdy_member">🛡️ PHDY Member (Internal Portal)</option>
                            <option value="user">👤 Standard User</option>
                          </select>
                        </div>

                        <div className="pt-4 flex gap-3">
                          <button
                            type="button"
                            onClick={() => setIsAddUserModalOpen(false)}
                            className="flex-1 py-3 min-h-[44px] bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-bold text-xs uppercase tracking-wider transition-all"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            className="flex-1 py-3 min-h-[44px] bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-black text-xs uppercase tracking-wider shadow-lg shadow-indigo-200 transition-all"
                          >
                            Save User
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>
      
      {/* Approved Member Confirmation Modal (No Password Displayed) */}
      {approvedCredentials && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-950/60 backdrop-blur-sm p-3 sm:p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl sm:rounded-[32px] p-4 sm:p-6 md:p-8 max-w-md w-full shadow-2xl border border-gray-100 max-h-[90vh] overflow-y-auto">
            <div className="text-center mb-6">
              <div className="w-14 h-14 bg-emerald-100 text-emerald-600 rounded-2xl flex items-center justify-center mx-auto mb-3">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-black text-gray-900 uppercase tracking-tight">Member Approved!</h3>
              <p className="text-xs text-gray-500 mt-1">
                Application status updated to <strong>&quot;Approved&quot;</strong> in database and added to <strong>Members Directory</strong>.
              </p>
            </div>

            <div className="bg-gray-50 p-4 rounded-2xl border border-gray-200 space-y-3 mb-6 text-xs">
              <div className="flex justify-between items-center py-1 border-b border-gray-200/60">
                <span className="font-bold text-gray-400 uppercase text-[10px]">Member Name</span>
                <span className="font-black text-gray-900">{approvedCredentials.name}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-gray-200/60">
                <span className="font-bold text-gray-400 uppercase text-[10px]">Email Address</span>
                <span className="font-bold font-mono text-gray-800">{approvedCredentials.email}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-gray-200/60">
                <span className="font-bold text-gray-400 uppercase text-[10px]">Membership Role</span>
                <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 text-[10px]">
                  {approvedCredentials.role}
                </span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="font-bold text-gray-400 uppercase text-[10px]">Automated Email</span>
                <span className="font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200 text-[10px]">
                  ✉️ Activation Email Dispatched
                </span>
              </div>
            </div>

            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3 text-xs text-emerald-900 mb-5 leading-relaxed">
              <p className="font-bold mb-0.5">🔒 Automated Email & Activation:</p>
              <p className="text-[11px] text-emerald-800">
                Activation request was sent via Supabase. You can also send a pre-filled approval letter directly using Gmail or your default email app below.
              </p>
            </div>

            <div className="space-y-2.5">
              {/* Direct Gmail Web 1-Click Send */}
              <a
                href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(approvedCredentials.email)}&su=${encodeURIComponent('PHDY Membership Application Approved - Welcome to Pedda Harivanam Youth!')}&body=${encodeURIComponent(`Dear ${approvedCredentials.name},\n\nCongratulations! Your PHDY Membership application has been officially APPROVED by the Administrator.\n\nYour account details:\n• Name: ${approvedCredentials.name}\n• Email: ${approvedCredentials.email}\n• Role: Official PHDY Member (Tier 2 Access)\n• Status: Active\n\nPlease click the link below to set your password and activate your account:\n👉 Set Password: https://phdy.vercel.app/#set-password?email=${encodeURIComponent(approvedCredentials.email)}\n\nPortal Sign In: https://phdy.vercel.app/#login\n\nWarm regards,\nPedda Harivanam Development Youth (PHDY)`)}`}
                target="_blank"
                rel="noreferrer"
                className="w-full py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl font-bold text-xs uppercase tracking-wider text-center transition-all flex items-center justify-center gap-1.5 shadow-sm"
              >
                <span>✉️ Send via Gmail (Web)</span>
              </a>

              {/* Default Mail Client mailto: */}
              <a
                href={`mailto:${approvedCredentials.email}?subject=${encodeURIComponent('PHDY Membership Application Approved - Welcome to Pedda Harivanam Youth!')}&body=${encodeURIComponent(`Dear ${approvedCredentials.name},\n\nCongratulations! Your PHDY Membership application has been officially APPROVED by the Administrator.\n\nYour account details:\n• Name: ${approvedCredentials.name}\n• Email: ${approvedCredentials.email}\n• Role: Official PHDY Member (Tier 2 Access)\n• Status: Active\n\nPlease click the link below to set your password and activate your account:\n👉 Set Password: https://phdy.vercel.app/#set-password?email=${encodeURIComponent(approvedCredentials.email)}\n\nPortal Sign In: https://phdy.vercel.app/#login\n\nWarm regards,\nPedda Harivanam Development Youth (PHDY)`)}`}
                className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs uppercase tracking-wider text-center transition-all flex items-center justify-center gap-1.5 shadow-sm"
              >
                <span>📧 Open Default Email App</span>
              </a>

              {/* WhatsApp Notification */}
              {approvedCredentials.phone && (
                <a
                  href={`https://api.whatsapp.com/send?phone=91${approvedCredentials.phone.replace(/\D/g, '')}&text=${encodeURIComponent(`Hello ${approvedCredentials.name},\n\nCongratulations! Your PHDY Membership application has been APPROVED by the Administrator.\n\nPlease set your password to activate your account:\n👉 https://phdy.vercel.app/#set-password?email=${encodeURIComponent(approvedCredentials.email)}\n\nPortal: https://phdy.vercel.app/#login\n\nPedda Harivanam Youth (PHDY)`)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs uppercase tracking-wider text-center transition-all flex items-center justify-center gap-1.5 shadow-sm"
                >
                  <span>📲 Notify on WhatsApp</span>
                </a>
              )}

              {/* Copy Email Letter Button */}
              <button
                type="button"
                onClick={() => {
                  const letter = `Dear ${approvedCredentials.name},\n\nCongratulations! Your PHDY Membership application has been officially APPROVED by the Administrator.\n\nYour account details:\n• Name: ${approvedCredentials.name}\n• Email: ${approvedCredentials.email}\n• Role: Official PHDY Member (Tier 2 Access)\n• Status: Active\n\nPlease set your password and activate your account:\n👉 https://phdy.vercel.app/#set-password?email=${encodeURIComponent(approvedCredentials.email)}\n\nPortal Sign In: https://phdy.vercel.app/#login\n\nWarm regards,\nPedda Harivanam Development Youth (PHDY)`;
                  navigator.clipboard.writeText(letter);
                  setCopiedCreds(true);
                  setTimeout(() => setCopiedCreds(false), 3000);
                }}
                className="w-full py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-bold text-xs uppercase tracking-wider text-center transition-all flex items-center justify-center gap-1.5"
              >
                <span>{copiedCreds ? '✅ Copied to Clipboard!' : '📋 Copy Approval Letter Text'}</span>
              </button>

              <button
                type="button"
                onClick={() => setApprovedCredentials(null)}
                className="w-full py-2.5 bg-slate-900 hover:bg-black text-white rounded-xl font-bold text-xs uppercase tracking-wider transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {showResetPopup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/60 backdrop-blur-sm p-3 sm:p-4">
          <div className="bg-white rounded-2xl sm:rounded-3xl p-5 sm:p-8 max-w-sm w-full shadow-2xl animate-fadeIn max-h-[90vh] overflow-y-auto">
            <h2 className="text-xl font-black uppercase text-gray-900 mb-4">Update Password</h2>
            
            {resetPopupState === 'idle' && (
              <>
                <p className="text-sm text-gray-500 mb-6">We will send a one-time password (OTP) to <b>{loggedInUser.email}</b> to verify it's you.</p>
                <div className="flex gap-3">
                  <button onClick={() => setShowResetPopup(false)} className="flex-1 py-3 min-h-[44px] bg-gray-100 text-gray-600 rounded-xl font-bold uppercase text-xs">Cancel</button>
                  <button onClick={handlePopupRequestOtp} className="flex-1 py-3 min-h-[44px] bg-orange-600 text-white rounded-xl font-bold uppercase text-xs">Send OTP</button>
                </div>
              </>
            )}

            {resetPopupState === 'sending_otp' && (
              <div className="py-8 text-center text-orange-600 font-bold animate-pulse">Sending OTP...</div>
            )}

            {(resetPopupState === 'awaiting_otp' || resetPopupState === 'resetting') && (
              <form onSubmit={handlePopupResetPassword} className="space-y-4">
                <input 
                  required 
                  placeholder="Enter 6-digit OTP" 
                  type="text"
                  className="w-full px-4 py-3 min-h-[44px] bg-gray-50 border border-gray-100 rounded-xl font-bold outline-none"
                  value={resetData.otp}
                  onChange={e => setResetData({...resetData, otp: e.target.value})}
                />
                <input 
                  required 
                  placeholder="New Password" 
                  type="password"
                  className="w-full px-4 py-3 min-h-[44px] bg-gray-50 border border-gray-100 rounded-xl font-bold outline-none"
                  value={resetData.newPassword}
                  onChange={e => setResetData({...resetData, newPassword: e.target.value})}
                />
                {resetError && <p className="text-xs text-red-600 font-bold">{resetError}</p>}
                <div className="flex gap-3 pt-2">
                  <button type="button" onClick={() => {setShowResetPopup(false); setResetPopupState('idle');}} className="flex-1 py-3 min-h-[44px] bg-gray-100 text-gray-600 rounded-xl font-bold uppercase text-xs">Cancel</button>
                  <button type="submit" disabled={resetPopupState === 'resetting'} className="flex-1 py-3 min-h-[44px] bg-orange-600 text-white rounded-xl font-bold uppercase text-xs disabled:opacity-50">
                    {resetPopupState === 'resetting' ? 'Saving...' : 'Update'}
                  </button>
                </div>
              </form>
            )}

            {resetPopupState === 'success' && (
              <div className="py-8 text-center">
                <div className="text-green-500 font-black mb-2 text-xl">SUCCESS!</div>
                <p className="text-gray-500 text-sm">Your password has been updated.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Admin Member ID Card Modal */}
      {selectedMemberForCard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-950/70 backdrop-blur-sm p-3 sm:p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl sm:rounded-3xl max-w-2xl w-full p-4 sm:p-6 shadow-2xl relative max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base sm:text-lg font-black text-gray-950">Official Member ID Card</h3>
              <button 
                onClick={() => {
                  setSelectedMemberForCard(null);
                  setAdminCardDownloadError(null);
                }}
                className="p-2 text-gray-400 hover:text-gray-600 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {adminCardDownloadError && (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-bold text-red-700">
                {adminCardDownloadError}
              </div>
            )}

            <div className="mb-6">
              <MemberIdCard data={getAdminCardData(selectedMemberForCard)} />
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 sm:gap-3">
              <button 
                onClick={() => {
                  setSelectedMemberForCard(null);
                  setAdminCardDownloadError(null);
                }}
                className="px-5 py-2.5 min-h-[44px] bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-bold text-xs"
              >
                Close
              </button>
              <button 
                onClick={handleDownloadAdminCard}
                disabled={isDownloadingAdminCard}
                className="px-6 py-2.5 min-h-[44px] bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-orange-200 disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                <span>{isDownloadingAdminCard ? 'Generating PNG...' : 'Download PNG'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminPage;