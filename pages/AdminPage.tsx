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
  Download,
  Menu,
  Briefcase,
  FileSpreadsheet,
  MapPin,
  LogOut,
  ExternalLink,
  Upload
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
import { financeService } from '../src/services/financeService';
import { FinanceRole } from '../src/types/finance';
import {
  downloadWorksSupabaseCSV,
  downloadWorksSupabaseExcel,
  normalizeWorksList,
  toSupabaseWorkExportRows
} from '../src/utils/ourWorksExport';
import { ourWorksService, WorkRecord } from '../src/services/ourWorksService';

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
  role: 'admin' | 'treasurer' | 'phdy_member' | 'Phdy_member' | 'user' | string;
  financeRole?: FinanceRole;
  membershipNumber?: string;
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
  const [worksSyncSource, setWorksSyncSource] = useState<'supabase' | 'fallback'>('fallback');
  const [worksSyncMessage, setWorksSyncMessage] = useState<string>('');
  const [worksErrorMessage, setWorksErrorMessage] = useState<string>('');
  const [isSyncingWorks, setIsSyncingWorks] = useState<boolean>(false);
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
  const [userRoleError, setUserRoleError] = useState<string>('');
  const [userSearchTerm, setUserSearchTerm] = useState<string>('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | 'admin' | 'finance_admin' | 'financial_officer' | 'member_viewer'>('all');
  const [isCameraModalOpen, setIsCameraModalOpen] = useState(false);
  const [updatingMemberTarget, setUpdatingMemberTarget] = useState<{ id?: string; userId?: string; email?: string; name?: string } | null>(null);
  const [failedMemberImages, setFailedMemberImages] = useState<Record<string, boolean>>({});
  const [adminResetModalUser, setAdminResetModalUser] = useState<SystemUserRecord | null>(null);
  const [adminNewPassword, setAdminNewPassword] = useState<string>('');
  const [adminResetSuccess, setAdminResetSuccess] = useState<string>('');
  const [gisStatus, setGisStatus] = useState<string>('');
  const [adminSidebarOpen, setAdminSidebarOpen] = useState<boolean>(false);
  const [memberSearchTerm, setMemberSearchTerm] = useState<string>('');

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
      const result = await ourWorksService.getWorks();
      setSpreadsheetWorks(result.works);
      setWorksSyncSource(result.source);
      if (result.error) {
        setWorksErrorMessage(result.error);
      } else {
        setWorksErrorMessage('');
      }
    } catch (e: any) {
      console.warn("Failed to fetch works:", e);
      setSpreadsheetWorks(WORKS_DATA);
      setWorksSyncSource('fallback');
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

      // 1. Fetch authoritative approved members + portal admins directly from Supabase
      if (isSupabaseConfigured()) {
        try {
          const dbUsers = await adminUsersService.getAllUsers();
          dbUsers.forEach((u: any) => {
            if (u && u.email) {
              userMap.set(String(u.email).toLowerCase().trim(), u);
            }
          });
        } catch (err) {
          console.warn("[Supabase] Failed to fetch approved users:", err);
        }

        // Ensure current logged-in admin is present if not returned
        const currentAdminKey = loggedInUser?.email?.toLowerCase().trim();
        if (currentAdminKey && !userMap.has(currentAdminKey)) {
          userMap.set(currentAdminKey, {
            name: loggedInUser?.name || currentAdminKey.split('@')[0],
            email: currentAdminKey,
            role: loggedInUser?.role || 'admin',
            financeRole: 'finance_admin',
            joinedDate: new Date().toISOString().split('T')[0],
            status: 'Active',
          });
        }
      } else {
        // Offline fallback when Supabase is not configured
        try {
          const saved: any[] = JSON.parse(localStorage.getItem('phdy_registered_users_list') || '[]');
          if (Array.isArray(saved)) {
            saved.forEach((u) => {
              if (u && u.email) {
                const email = String(u.email).toLowerCase().trim();
                userMap.set(email, {
                  name: u.name || email.split('@')[0],
                  email,
                  role: u.role || 'phdy_member',
                  financeRole: u.financeRole || (u.role === 'admin' ? 'finance_admin' : u.role === 'treasurer' ? 'financial_officer' : 'member_viewer'),
                  joinedDate: u.joinedDate || '2026-01-01',
                  status: u.status || 'Active',
                });
              }
            });
          }
        } catch {}
      }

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
      setUserRoleError('');

    try {
      const nextFinRole: FinanceRole =
        targetRole === 'admin'
          ? 'finance_admin'
          : targetRole === 'treasurer'
          ? 'financial_officer'
          : targetUser?.financeRole && targetUser.financeRole !== 'finance_admin'
          ? targetUser.financeRole
          : 'member_viewer';

      // Immediately update local state
      setSpreadsheetUsers(prev => {
        const exists = prev.some(u => String(u.email || '').toLowerCase().trim() === targetEmail);
        if (exists) {
          return prev.map(u => String(u.email || '').toLowerCase().trim() === targetEmail ? { ...u, role: targetRole, financeRole: nextFinRole } : u);
        }
        return [...prev, { name: email.split('@')[0], email, role: targetRole, financeRole: nextFinRole }];
      });

      // Update in localStorage
      try {
        const existingList: any[] = JSON.parse(localStorage.getItem('phdy_registered_users_list') || '[]');
        const updatedList = existingList.map(u => String(u.email || '').toLowerCase().trim() === targetEmail ? { ...u, role: targetRole, financeRole: nextFinRole } : u);
        localStorage.setItem('phdy_registered_users_list', JSON.stringify(updatedList));
      } catch (e) {}

      // Persist directly to Supabase database tables
      if (isSupabaseConfigured()) {
        try {
          const { data: authData } = await supabase.auth.getUser();
          const actorUid = authData?.user?.id;

          // 1. Update public.profiles
          const { data: existingProf } = await supabase
            .from('profiles')
            .select('id')
            .eq('email', targetEmail)
            .maybeSingle();

          const profId = existingProf?.id;
          if (profId) {
            try {
              await supabase.from('profiles').update({
                full_name: targetUser?.name || targetEmail.split('@')[0],
                is_admin: targetRole === 'admin',
              }).eq('id', profId);
            } catch (e) {}

            // Sync finance_user_roles for non-self targets
            if (actorUid && profId !== actorUid) {
              try {
                await financeService.assignFinanceRole(profId, nextFinRole, actorUid);
              } catch (finErr) {
                console.warn('[finance_user_roles sync notice]:', finErr);
              }
            }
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
            if (roleData?.id && profId) {
              await supabase.from('user_roles').insert([{
                user_id: profId,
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

      setUserRoleSuccess(`Portal role for ${email} updated to ${targetRoleLabel}.`);
      setTimeout(() => setUserRoleSuccess(''), 5000);
    } catch (err: any) {
      console.error("Failed to update user role:", err);
      setUserRoleError(err?.message || `Could not complete role update for ${email}.`);
    } finally {
      setUpdatingUserEmail(null);
    }
  };

  const handleUpdateFinanceRole = async (userRecord: SystemUserRecord, targetFinanceRole: FinanceRole) => {
    if (!loggedInUser || loggedInUser.role !== 'admin') {
      setUserRoleError('Permission denied: Only an Administrator can assign finance roles.');
      return;
    }

    const targetEmail = String(userRecord.email || '').toLowerCase().trim();
    const financeRoleLabels: Record<FinanceRole, string> = {
      finance_admin: 'Financial Approval Authority (Finance Admin)',
      financial_officer: 'Financial Officer / Treasurer (Maker)',
      member_viewer: 'Member Viewer (Read-Only)',
    };

    setUpdatingUserEmail(targetEmail);
    setUserRoleSuccess('');
    setUserRoleError('');

    try {
      const { data: authData } = await supabase.auth.getUser();
      const actorUid = authData?.user?.id || '';
      let targetUid = userRecord.id || '';

      if (!targetUid && isSupabaseConfigured() && targetEmail) {
        const { data: prof } = await supabase
          .from('profiles')
          .select('id')
          .ilike('email', targetEmail)
          .maybeSingle();
        if (prof?.id) targetUid = prof.id;
      }

      if (!targetUid) {
        throw new Error(`Could not locate user profile ID for ${userRecord.email}.`);
      }

      if (actorUid && targetUid === actorUid) {
        throw new Error('For security, administrators cannot modify their own finance role. Portal Admins hold Financial Approval Authority automatically.');
      }

      if (isSupabaseConfigured()) {
        await financeService.assignFinanceRole(targetUid, targetFinanceRole, actorUid);
      }

      const nextPortalRole =
        String(userRecord.role || '').toLowerCase() === 'admin'
          ? 'admin'
          : targetFinanceRole === 'financial_officer'
          ? 'treasurer'
          : 'phdy_member';

      setSpreadsheetUsers((prev) =>
        prev.map((u) =>
          String(u.email || '').toLowerCase().trim() === targetEmail
            ? { ...u, financeRole: targetFinanceRole, role: nextPortalRole }
            : u
        )
      );

      setUserRoleSuccess(
        `Finance role for ${userRecord.name || targetEmail} updated to ${financeRoleLabels[targetFinanceRole]}.`
      );
      setTimeout(() => setUserRoleSuccess(''), 5000);
    } catch (err: any) {
      setUserRoleError(err?.message || `Failed to update finance role for ${userRecord.email}.`);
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
    setWorksErrorMessage('');
    setWorksSyncMessage('');
    setStatus('uploading');
    try {
      // Upload Photos
      const photoUrls: string[] = [];
      for (const file of workPhotos) {
        const data = await uploadToCloudinary(file, 'image');
        photoUrls.push(data.secure_url);
      }

      // Upload Documents
      const docUrls: Array<{ name: string; url: string }> = [];
      for (const file of workDocs) {
        const data = await uploadToCloudinary(file, 'image');
        docUrls.push({ name: file.name, url: data.secure_url });
      }

      setStatus('submitting');
      const result = await ourWorksService.createWork({
        title: worksFormData.title,
        date: worksFormData.date,
        description: worksFormData.description,
        youtubeLink: worksFormData.youtubeLink,
        photos: photoUrls,
        documents: docUrls
      });

      if (!result.savedToSupabase) {
        setWorksErrorMessage(result.error || 'Could not save work record to Supabase.');
        setStatus('error');
        return;
      }

      setStatus('success');
      setWorksSyncMessage('New work record saved to Supabase.');
      setWorksFormData({ title: '', date: '', description: '', youtubeLink: '' });
      setWorkPhotos([]);
      setWorkDocs([]);
      if (workPhotosRef.current) workPhotosRef.current.value = '';
      if (workDocsRef.current) workDocsRef.current.value = '';
      await fetchSpreadsheetWorks();
      setTimeout(() => setStatus('idle'), 2500);
    } catch (err: any) { 
      console.error(err);
      setWorksErrorMessage(err?.message || 'Failed to add record. Please try again.');
      setStatus('error'); 
    }
  };

  const handleSyncWorksToSupabase = async () => {
    if (loggedInUser?.role !== 'admin') return alert("Admin access required.");
    setIsSyncingWorks(true);
    setWorksErrorMessage('');
    setWorksSyncMessage('');
    try {
      const result = await ourWorksService.syncWorksToSupabase(spreadsheetWorks);
      if (result.error) {
        setWorksErrorMessage(result.error);
      } else {
        setWorksSyncMessage(`Synced ${result.syncedCount} work records to Supabase.`);
        await fetchSpreadsheetWorks();
      }
    } catch (err: any) {
      setWorksErrorMessage(err?.message || 'Failed to sync works to Supabase.');
    } finally {
      setIsSyncingWorks(false);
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

  const handleDeleteWork = async (work: WorkRecord | string) => {
    const label = typeof work === 'string' ? work : work.title;
    if (!window.confirm(`Are you sure you want to delete the work record: "${label}"?`)) return;
    setStatus('submitting');
    setWorksErrorMessage('');
    setWorksSyncMessage('');
    try {
      const result = await ourWorksService.deleteWork(work);
      if (!result.success) {
        setWorksErrorMessage(result.error || 'Failed to delete work record from Supabase.');
        setStatus('error');
        return;
      }
      setWorksSyncMessage(
        result.deletedFromSupabase
          ? 'Work record deleted from Supabase.'
          : 'Work record deleted.'
      );
      await fetchSpreadsheetWorks();
      setStatus('idle');
    } catch (err: any) {
      setWorksErrorMessage(err?.message || 'Failed to delete work record.');
      setStatus('error');
    }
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

  const pendingJoinCount = spreadsheetJoinRequests.filter(
    (r) => normalizeStatus(r.status) === 'In Progress'
  ).length;

  const adminNavItems: {
    id: AdminTab;
    label: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
    badgeHighlight?: boolean;
  }[] = [
    {
      id: 'members',
      label: 'Members',
      subtitle: 'Approved registration-form member directory',
      icon: Users,
      count: spreadsheetMembers.length,
    },
    {
      id: 'joinRequests',
      label: 'Join Requests',
      subtitle: 'Review and approve new membership applications',
      icon: UserCheck,
      count: pendingJoinCount > 0 ? pendingJoinCount : spreadsheetJoinRequests.length,
      badgeHighlight: pendingJoinCount > 0,
    },
    {
      id: 'works',
      label: 'Our Works',
      subtitle: 'Publish and manage village development records',
      icon: Briefcase,
      count: spreadsheetWorks.length,
    },
    {
      id: 'accounting',
      label: 'Accounting',
      subtitle: 'Village panchayat income, expenses, and vouchers',
      icon: FileSpreadsheet,
      count: spreadsheetAccounting.length,
    },
    {
      id: 'users',
      label: 'Manage Users',
      subtitle: 'Approved members, portal access & financial approval authority',
      icon: ShieldCheck,
      count: spreadsheetUsers.length,
    },
    {
      id: 'gis',
      label: 'Village Map GIS',
      subtitle: 'Upload GeoJSON layers for map landmarks and roads',
      icon: MapPin,
    },
  ];

  const activeNavMeta = adminNavItems.find((item) => item.id === activeTab) || adminNavItems[0];

  const handleAdminSyncActive = () => {
    if (activeTab === 'members') fetchSpreadsheetMembers(true);
    else if (activeTab === 'works') fetchSpreadsheetWorks();
    else if (activeTab === 'accounting') fetchSpreadsheetAccounting();
    else if (activeTab === 'joinRequests') fetchSpreadsheetJoinRequests();
    else if (activeTab === 'users') fetchSpreadsheetUsers();
  };

  const filteredMembers = spreadsheetMembers.filter((m) => {
    const q = memberSearchTerm.trim().toLowerCase();
    if (!q) return true;
    return (
      String(m.Name || '').toLowerCase().includes(q) ||
      String(m['Id.No'] || '').toLowerCase().includes(q) ||
      String(m.Email || '').toLowerCase().includes(q) ||
      String(m.Phone || '').toLowerCase().includes(q) ||
      String(m.Qualification || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="animate-fadeIn min-h-[calc(100vh-5rem)] bg-slate-50 pb-20 lg:pb-0">
      <CameraModal 
        isOpen={isCameraModalOpen} 
        onClose={() => setIsCameraModalOpen(false)} 
        onCapture={handleCameraCapture} 
      />

      {/* Admin Portal Top Workspace Bar */}
      <div className="border-b border-slate-200 bg-white px-3.5 py-3 sm:px-6">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setAdminSidebarOpen(!adminSidebarOpen)}
              className="lg:hidden min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 flex items-center justify-center shrink-0"
              aria-label="Toggle admin sidebar"
            >
              {adminSidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="font-semibold text-orange-600">Admin Portal</span>
                <span aria-hidden="true">/</span>
                <span className="font-medium text-slate-700 truncate">{activeNavMeta.label}</span>
              </div>
              <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight truncate">
                {activeNavMeta.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeTab === 'users' && (
              <button
                type="button"
                onClick={() => setIsAddUserModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 hover:bg-orange-700 px-3.5 min-h-[40px] text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Add User</span>
              </button>
            )}
            {activeTab !== 'gis' && (
              <button
                type="button"
                onClick={handleAdminSyncActive}
                disabled={isRefreshing}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3.5 min-h-[40px] text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{isRefreshing ? 'Syncing...' : 'Sync Data'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Mobile Quick Section Bar (<lg) */}
      <div className="lg:hidden border-b border-slate-200 bg-white px-3 py-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {adminNavItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setAdminSidebarOpen(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 min-h-[40px] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-orange-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? 'text-white' : 'text-slate-500'}`} />
              <span>{item.label}</span>
              {typeof item.count === 'number' && (
                <span
                  className={`text-[11px] font-mono tabular-nums ${
                    active ? 'text-orange-100' : item.badgeHighlight ? 'text-orange-600 font-bold' : 'text-slate-400'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Admin Portal Shell: Dedicated Left Sidebar + Main Content */}
      <div className="mx-auto flex max-w-[1440px]">
        {adminSidebarOpen && (
          <div
            onClick={() => setAdminSidebarOpen(false)}
            className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-[1px] lg:hidden"
          />
        )}

        {/* Dedicated Admin-Only Sidebar */}
        <aside
          className={`${
            adminSidebarOpen
              ? 'fixed top-[54px] bottom-[58px] left-0 z-50 flex w-[272px] shadow-xl'
              : 'hidden'
          } lg:flex lg:static lg:w-[264px] lg:min-h-[calc(100vh-9rem)] shrink-0 flex-col justify-between border-r border-slate-200 bg-white`}
        >
          <div className="p-3.5 space-y-5 overflow-y-auto">
            {/* Admin Identity Block */}
            <div className="flex items-start justify-between gap-2 pb-3.5 border-b border-slate-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-orange-600 text-white flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 truncate">
                    {loggedInUser.email.split('@')[0]}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    System Administrator
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAdminSidebarOpen(false)}
                className="lg:hidden p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
                aria-label="Close sidebar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Admin Portal Section Links */}
            <div>
              <p className="px-2.5 mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Admin Sections
              </p>
              <nav className="space-y-1">
                {adminNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setAdminSidebarOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-orange-50 text-orange-700 font-bold'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-orange-600' : 'text-slate-400'}`} />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {typeof item.count === 'number' && (
                        <span
                          className={`text-[11px] font-mono tabular-nums shrink-0 ${
                            active
                              ? 'text-orange-700 font-bold'
                              : item.badgeHighlight
                                ? 'text-orange-600 font-bold'
                                : 'text-slate-400'
                          }`}
                        >
                          {item.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* Related Portals (shortcuts for Admins) */}
            {onNavigate && (
              <div className="pt-3 border-t border-slate-100">
                <p className="px-2.5 mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Portals
                </p>
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setAdminSidebarOpen(false);
                      onNavigate('finance');
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 min-h-[40px] rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                  >
                    <span className="flex items-center gap-2.5">
                      <Coins className="w-4 h-4 text-slate-400" />
                      <span>PHDY Finance</span>
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAdminSidebarOpen(false);
                      onNavigate('internal');
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 min-h-[40px] rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                  >
                    <span className="flex items-center gap-2.5">
                      <Lock className="w-4 h-4 text-slate-400" />
                      <span>PHDY Internal</span>
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Account Actions */}
          <div className="p-3.5 border-t border-slate-100 space-y-1.5">
            <button
              type="button"
              onClick={() => {
                setAdminSidebarOpen(false);
                setShowResetPopup(true);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 min-h-[40px] rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            >
              <KeyRound className="w-4 h-4 text-slate-400 shrink-0" />
              <span>Change Password</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="w-full flex items-center gap-2.5 px-3 py-2 min-h-[40px] rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Sign Out</span>
            </button>
          </div>
        </aside>

        {/* Main Workspace Content */}
        <main className="flex-1 min-w-0 p-3.5 sm:p-6 lg:p-8 space-y-6">
          {/* TAB 1: MEMBERS */}
          {activeTab === 'members' && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden animate-fadeIn">
              <div className="p-4 sm:p-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Official PHDY Members</h2>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    Registration-form verified members · {filteredMembers.length} of {spreadsheetMembers.length} shown
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <div className="relative sm:w-64">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Search name, ID, phone..."
                      value={memberSearchTerm}
                      onChange={(e) => setMemberSearchTerm(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 min-h-[40px] bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 placeholder-slate-400 outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 focus:bg-white transition-all"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => fetchSpreadsheetMembers(true)}
                    disabled={isRefreshing}
                    className="px-4 py-2 min-h-[40px] bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                    <span>Sync Members</span>
                  </button>
                </div>
              </div>

              {/* Mobile Member Cards (<md) */}
              <div className="md:hidden divide-y divide-slate-100">
                {filteredMembers.map((m, idx) => {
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
                    <div key={rowKey} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          {hasPhoto ? (
                            <img
                              src={m.ImageURL}
                              alt={m.Name}
                              className="w-11 h-11 object-cover rounded-xl border border-slate-200 shrink-0"
                              onError={() => setFailedMemberImages(prev => ({ ...prev, [rowKey]: true }))}
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-xl bg-orange-50 text-orange-700 font-bold text-xs flex items-center justify-center border border-orange-200 shrink-0">
                              {initials}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 text-sm truncate">{m.Name}</p>
                            <p className="text-xs text-slate-500 font-mono tabular-nums">
                              #{m["Id.No"] || 'MEMBER'} · {formatMemberRole(m.Role)}
                            </p>
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Approved
                        </span>
                      </div>

                      <div className="text-xs text-slate-600 space-y-1 pl-14">
                        {m.Qualification && <div>Qualification: <span className="text-slate-800 font-medium">{m.Qualification}</span></div>}
                        {m.Phone && <div className="tabular-nums">Phone: <span className="text-slate-800 font-medium">{m.Phone}</span></div>}
                        {m.Email && <div className="text-slate-500 break-all">{m.Email}</div>}
                      </div>

                      <div className="flex items-center gap-2 pt-1 pl-14">
                        <button
                          type="button"
                          onClick={() => setSelectedMemberForCard(m)}
                          className="flex-1 min-h-[40px] px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                        >
                          <Award className="w-3.5 h-3.5 text-orange-600" />
                          <span>ID Card</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setUpdatingMemberTarget({
                              id: m.supabaseId,
                              userId: m.userId,
                              email: m.Email || m.email,
                              name: m.Name,
                            });
                            setIsCameraModalOpen(true);
                          }}
                          className="flex-1 min-h-[40px] px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                        >
                          <Camera className="w-3.5 h-3.5 text-slate-600" />
                          <span>Photo</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(m)}
                          className="min-h-[40px] px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-xl text-xs font-semibold"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  );
                })}
                {filteredMembers.length === 0 && (
                  <div className="py-12 px-4 text-center text-slate-500 text-xs">
                    {memberSearchTerm
                      ? 'No members matched your search.'
                      : 'No registration-form members currently found. Approved join requests will appear here automatically.'}
                  </div>
                )}
              </div>

              {/* Desktop Members Table (>=md) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-6">Member</th>
                      <th className="py-3 px-4">Role &amp; Qualification</th>
                      <th className="py-3 px-4">Contact &amp; Dates</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-6 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredMembers.map((m, idx) => {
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
                        <tr key={rowKey} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3.5 px-6">
                            <div className="flex items-center gap-3">
                              {hasPhoto ? (
                                <img
                                  src={m.ImageURL}
                                  alt={m.Name}
                                  className="w-10 h-10 object-cover rounded-xl border border-slate-200 shrink-0"
                                  onError={() => setFailedMemberImages(prev => ({ ...prev, [rowKey]: true }))}
                                />
                              ) : (
                                <div className="w-10 h-10 rounded-xl bg-orange-50 text-orange-700 font-bold text-xs flex items-center justify-center border border-orange-200 shrink-0">
                                  {initials}
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-900 text-sm">{m.Name}</p>
                                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                                  #{m["Id.No"] || 'MEMBER'}{m.Email ? ` · ${m.Email}` : ''}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <p className="font-semibold text-slate-800">{formatMemberRole(m.Role)}</p>
                            <p className="text-slate-500 mt-0.5">{m.Qualification || '—'}</p>
                          </td>
                          <td className="py-3.5 px-4 tabular-nums">
                            <p className="font-medium text-slate-800">{m.Phone || '—'}</p>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {m.DOB ? `DOB: ${formatDisplayDate(m.DOB)}` : ''}
                              {m.DOB && m.JoinedDate ? ' · ' : ''}
                              {m.JoinedDate ? `Joined: ${formatDisplayDate(m.JoinedDate)}` : ''}
                            </p>
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Approved
                            </span>
                          </td>
                          <td className="py-3.5 px-6 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setSelectedMemberForCard(m)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-orange-50 text-slate-700 hover:text-orange-700 rounded-lg font-semibold transition-colors whitespace-nowrap"
                                title="View / Download ID Card"
                              >
                                <Award className="w-3.5 h-3.5" />
                                <span>ID Card</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setUpdatingMemberTarget({
                                    id: m.supabaseId,
                                    userId: m.userId,
                                    email: m.Email || m.email,
                                    name: m.Name,
                                  });
                                  setIsCameraModalOpen(true);
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold transition-colors whitespace-nowrap"
                                title="Update Photo"
                              >
                                <Camera className="w-3.5 h-3.5" />
                                <span>Photo</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(m)}
                                className="px-2.5 py-1.5 text-rose-600 hover:bg-rose-50 rounded-lg font-semibold transition-colors whitespace-nowrap"
                              >
                                Remove
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredMembers.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-12 text-center text-slate-400">
                          {memberSearchTerm
                            ? 'No members matched your search.'
                            : 'No registration-form members currently found. Approved join requests will appear here automatically.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: JOIN REQUESTS */}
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
              <div className="space-y-5 animate-fadeIn">
                {/* Summary Strip */}
                <div className="bg-white rounded-2xl border border-slate-200 grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 overflow-hidden">
                  <div className="p-4 sm:p-5">
                    <p className="text-xs font-medium text-slate-500">Total Submissions</p>
                    <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{spreadsheetJoinRequests.length}</p>
                  </div>
                  <div className="p-4 sm:p-5">
                    <p className="text-xs font-medium text-amber-700">In Progress</p>
                    <p className="text-2xl font-bold text-amber-700 mt-1 tabular-nums">{inProgressCount}</p>
                  </div>
                  <div className="p-4 sm:p-5">
                    <p className="text-xs font-medium text-emerald-700">Approved</p>
                    <p className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">{approvedCount}</p>
                  </div>
                  <div className="p-4 sm:p-5">
                    <p className="text-xs font-medium text-rose-700">Rejected</p>
                    <p className="text-2xl font-bold text-rose-700 mt-1 tabular-nums">{rejectedCount}</p>
                  </div>
                </div>

                {/* Requests Panel */}
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                  <div className="p-4 sm:p-6 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div>
                      <h2 className="text-lg font-bold text-slate-900">Membership Join Requests</h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Approve applications to grant member access and add them to the official directory.
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                      <div className="flex items-center bg-slate-100 p-1 rounded-xl gap-1 overflow-x-auto no-scrollbar">
                        <button
                          type="button"
                          onClick={() => setJoinRequestFilter('in_progress')}
                          className={`px-3 py-1.5 min-h-[38px] rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 tabular-nums ${
                            joinRequestFilter === 'in_progress'
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5 text-amber-600" />
                          <span>Pending ({inProgressCount})</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setJoinRequestFilter('approved')}
                          className={`px-3 py-1.5 min-h-[38px] rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 tabular-nums ${
                            joinRequestFilter === 'approved'
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Approved ({approvedCount})</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setJoinRequestFilter('rejected')}
                          className={`px-3 py-1.5 min-h-[38px] rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 tabular-nums ${
                            joinRequestFilter === 'rejected'
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <XCircle className="w-3.5 h-3.5 text-rose-600" />
                          <span>Rejected ({rejectedCount})</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setJoinRequestFilter('all')}
                          className={`px-3 py-1.5 min-h-[38px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                            joinRequestFilter === 'all'
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          All ({spreadsheetJoinRequests.length})
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={fetchSpreadsheetJoinRequests}
                        disabled={isRefreshing}
                        className="px-4 py-2 min-h-[40px] bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                        <span>{isRefreshing ? 'Syncing...' : 'Sync Requests'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Mobile Join Request Cards (<md) */}
                  <div className="md:hidden divide-y divide-slate-100">
                    {visibleRequests.map((req, idx) => {
                      const currentStatus = getNormalizedStatus(req.status);
                      const isProcessing = processingRequest === req.fullName;
                      return (
                        <div key={idx} className="p-4 space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-3 min-w-0">
                              {req.photoUrl ? (
                                <img
                                  src={req.photoUrl}
                                  alt={req.fullName}
                                  className="w-11 h-11 object-cover rounded-xl border border-slate-200 shrink-0"
                                />
                              ) : (
                                <div className="w-11 h-11 bg-orange-50 rounded-xl flex items-center justify-center text-sm font-bold text-orange-700 border border-orange-200 shrink-0">
                                  {(req.fullName || 'A').charAt(0).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-900 text-sm truncate">{req.fullName}</p>
                                {req.email ? (
                                  <p className="text-xs text-slate-600 break-all">{req.email}</p>
                                ) : (
                                  <p className="text-xs text-amber-700">No email provided</p>
                                )}
                              </div>
                            </div>
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 ${
                                currentStatus === 'Approved'
                                  ? 'text-emerald-700'
                                  : currentStatus === 'Rejected'
                                    ? 'text-rose-700'
                                    : 'text-amber-700'
                              }`}
                            >
                              {currentStatus}
                            </span>
                          </div>
                          <div className="text-xs text-slate-600 space-y-1">
                            {req.phone && <div className="tabular-nums">Phone: <span className="font-medium text-slate-800">{req.phone}</span></div>}
                            {req.qualification && <div>Qualification: <span className="font-medium text-slate-800">{req.qualification}</span></div>}
                            {req.reason && <p className="text-slate-600 leading-relaxed">{req.reason}</p>}
                          </div>
                          <div className="flex flex-wrap gap-2 pt-1">
                            {currentStatus === 'In Progress' && (
                              <>
                                <button
                                  type="button"
                                  disabled={isProcessing}
                                  onClick={() => handleApproveJoinRequest(req)}
                                  className="flex-1 min-h-[42px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>{isProcessing ? 'Saving...' : 'Approve'}</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isProcessing}
                                  onClick={() => handleRejectJoinRequest(req)}
                                  className="flex-1 min-h-[42px] px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-semibold disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>Reject</span>
                                </button>
                              </>
                            )}
                            {currentStatus === 'Rejected' && (
                              <>
                                <button
                                  type="button"
                                  disabled={isProcessing}
                                  onClick={() => handleApproveJoinRequest(req)}
                                  className="flex-1 min-h-[40px] px-3 py-2 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-semibold"
                                >
                                  Re-Approve
                                </button>
                                <button
                                  type="button"
                                  disabled={isProcessing}
                                  onClick={() => handleDeleteJoinRequest(req)}
                                  className="min-h-[40px] px-3 py-2 bg-slate-100 text-slate-600 hover:text-rose-600 rounded-xl text-xs font-semibold"
                                >
                                  Remove
                                </button>
                              </>
                            )}
                            {currentStatus === 'Approved' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setApprovedCredentials({
                                    name: req.fullName || req.email?.split('@')[0] || 'Member',
                                    email: req.email || '',
                                    phone: req.phone || '',
                                    role: 'PHDY Member',
                                    password: ''
                                  });
                                }}
                                className="w-full min-h-[40px] px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                              >
                                <Mail className="w-3.5 h-3.5 text-slate-600" />
                                <span>Send / Resend Approval Email</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {visibleRequests.length === 0 && (
                      <div className="py-12 px-4 text-center text-slate-500 text-xs">
                        {joinRequestFilter === 'in_progress'
                          ? 'No pending join requests in progress.'
                          : 'No join requests found for this filter.'}
                      </div>
                    )}
                  </div>

                  {/* Desktop Requests Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          <th className="py-3 px-6">Applicant</th>
                          <th className="py-3 px-4">Qualification &amp; DOB</th>
                          <th className="py-3 px-4">Reason</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-6 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {visibleRequests.map((req, idx) => {
                          const currentStatus = getNormalizedStatus(req.status);
                          const isProcessing = processingRequest === req.fullName;

                          return (
                            <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                              <td className="py-3.5 px-6 align-top">
                                <div className="flex items-start gap-3">
                                  {req.photoUrl ? (
                                    <img
                                      src={req.photoUrl}
                                      alt={req.fullName}
                                      className="w-11 h-11 object-cover rounded-xl border border-slate-200 shrink-0"
                                    />
                                  ) : (
                                    <div className="w-11 h-11 bg-orange-50 rounded-xl flex items-center justify-center text-sm font-bold text-orange-700 border border-orange-200 shrink-0">
                                      {(req.fullName || 'A').charAt(0).toUpperCase()}
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <p className="font-semibold text-slate-900 text-sm">{req.fullName}</p>
                                    {req.email ? (
                                      <p className="text-slate-600 break-all">{req.email}</p>
                                    ) : (
                                      <p className="text-amber-700">No email provided</p>
                                    )}
                                    <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                                      {req.phone ? req.phone : ''}
                                      {req.phone && req.date ? ' · ' : ''}
                                      {req.date ? `Submitted ${formatDisplayDate(req.date)}` : ''}
                                    </p>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3.5 px-4 align-top max-w-[200px]">
                                <p className="font-medium text-slate-800">{req.qualification || '—'}</p>
                                {req.dob && <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">DOB: {formatDisplayDate(req.dob)}</p>}
                              </td>
                              <td className="py-3.5 px-4 align-top max-w-[240px] text-slate-600 leading-relaxed">
                                {req.reason || '—'}
                              </td>
                              <td className="py-3.5 px-4 align-top">
                                {currentStatus === 'Approved' && (
                                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Approved
                                  </span>
                                )}
                                {currentStatus === 'Rejected' && (
                                  <span className="inline-flex items-center gap-1.5 font-semibold text-rose-700">
                                    <XCircle className="w-3.5 h-3.5" />
                                    Rejected
                                  </span>
                                )}
                                {currentStatus === 'In Progress' && (
                                  <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700">
                                    <Clock className="w-3.5 h-3.5" />
                                    In Progress
                                  </span>
                                )}
                              </td>
                              <td className="py-3.5 px-6 text-right align-top">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  {currentStatus === 'In Progress' && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={isProcessing}
                                        onClick={() => handleApproveJoinRequest(req)}
                                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold transition-colors disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap"
                                      >
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        <span>{isProcessing ? 'Saving...' : 'Approve'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isProcessing}
                                        onClick={() => handleRejectJoinRequest(req)}
                                        className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg font-semibold transition-colors disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap"
                                      >
                                        <XCircle className="w-3.5 h-3.5" />
                                        <span>Reject</span>
                                      </button>
                                    </>
                                  )}
                                  {currentStatus === 'Rejected' && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={isProcessing}
                                        onClick={() => handleApproveJoinRequest(req)}
                                        className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg font-semibold transition-colors whitespace-nowrap"
                                      >
                                        Re-Approve
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isProcessing}
                                        onClick={() => handleDeleteJoinRequest(req)}
                                        className="px-3 py-1.5 bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 rounded-lg font-semibold transition-colors whitespace-nowrap"
                                      >
                                        Remove
                                      </button>
                                    </>
                                  )}
                                  {currentStatus === 'Approved' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setApprovedCredentials({
                                          name: req.fullName || req.email?.split('@')[0] || 'Member',
                                          email: req.email || '',
                                          phone: req.phone || '',
                                          role: 'PHDY Member',
                                          password: ''
                                        });
                                      }}
                                      className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                                    >
                                      <Mail className="w-3.5 h-3.5" />
                                      <span>Send Email</span>
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}

                        {visibleRequests.length === 0 && (
                          <tr>
                            <td colSpan={5} className="py-14 text-center text-slate-400">
                              <p className="font-semibold text-sm text-slate-700 mb-1">
                                {joinRequestFilter === 'in_progress'
                                  ? 'No pending join requests in progress.'
                                  : joinRequestFilter === 'approved'
                                    ? 'No approved membership requests found.'
                                    : joinRequestFilter === 'rejected'
                                      ? 'No rejected requests found.'
                                      : 'No join requests found in history.'}
                              </p>
                              <p className="text-xs text-slate-400">
                                {joinRequestFilter === 'in_progress'
                                  ? 'All incoming membership applications have been reviewed.'
                                  : 'Applications will appear here when submitted through the Join page.'}
                              </p>
                              {joinRequestFilter === 'in_progress' && approvedCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setJoinRequestFilter('approved')}
                                  className="mt-3 inline-flex items-center gap-1.5 text-xs text-orange-600 font-semibold hover:underline"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>View {approvedCount} approved members</span>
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

          {/* TAB 3: OUR WORKS */}
          {activeTab === 'works' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start animate-fadeIn">
              {/* Left Form */}
              <div className="xl:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6">
                <div className="pb-4 mb-5 border-b border-slate-100">
                  <h2 className="text-base font-bold text-slate-900">Publish Work Record</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Add village activities with photos, reports, or YouTube video links.
                  </p>
                </div>

                <form onSubmit={handleWorksSubmit} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">Work Title</label>
                    <input
                      required
                      type="text"
                      placeholder="e.g., Main Road Solar Streetlights"
                      className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl bg-slate-50 border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 focus:bg-white transition-all"
                      value={worksFormData.title}
                      onChange={(e) => setWorksFormData({ ...worksFormData, title: e.target.value })}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">Activity Date</label>
                    <input
                      required
                      type="date"
                      className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl bg-slate-50 border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 focus:bg-white transition-all"
                      value={worksFormData.date}
                      onChange={(e) => setWorksFormData({ ...worksFormData, date: e.target.value })}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">Description</label>
                    <textarea
                      required
                      placeholder="Describe the impact, scope, and outcome..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 focus:bg-white transition-all h-28"
                      value={worksFormData.description}
                      onChange={(e) => setWorksFormData({ ...worksFormData, description: e.target.value })}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">YouTube Video ID (Optional)</label>
                    <input
                      type="text"
                      placeholder="e.g., dQw4w9WgXcQ"
                      className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 focus:bg-white transition-all"
                      value={worksFormData.youtubeLink}
                      onChange={(e) => setWorksFormData({ ...worksFormData, youtubeLink: e.target.value })}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">Photos</label>
                      <input type="file" multiple accept="image/*" className="hidden" ref={workPhotosRef} onChange={(e) => setWorkPhotos(Array.from(e.target.files || []))} />
                      <button
                        type="button"
                        onClick={() => workPhotosRef.current?.click()}
                        className="w-full py-2.5 px-3 min-h-[44px] border border-dashed border-slate-300 hover:border-orange-400 hover:bg-orange-50/40 rounded-xl text-slate-600 font-semibold text-xs transition-colors"
                      >
                        {workPhotos.length > 0 ? `${workPhotos.length} Photos Selected` : 'Select Photos'}
                      </button>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">Documents (PDF)</label>
                      <input type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx" className="hidden" ref={workDocsRef} onChange={(e) => setWorkDocs(Array.from(e.target.files || []))} />
                      <button
                        type="button"
                        onClick={() => workDocsRef.current?.click()}
                        className="w-full py-2.5 px-3 min-h-[44px] border border-dashed border-slate-300 hover:border-orange-400 hover:bg-orange-50/40 rounded-xl text-slate-600 font-semibold text-xs transition-colors"
                      >
                        {workDocs.length > 0 ? `${workDocs.length} Docs Selected` : 'Select Documents'}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={status === 'uploading' || status === 'submitting'}
                    className="w-full py-3 min-h-[46px] bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-semibold text-sm transition-colors disabled:opacity-50"
                  >
                    {status === 'uploading' ? 'Uploading Files...' : status === 'submitting' ? 'Saving Record...' : 'Publish Work Record'}
                  </button>

                  {status === 'success' && <p className="text-emerald-700 text-xs font-semibold text-center">{worksSyncMessage || 'Work record published to Supabase successfully.'}</p>}
                  {status === 'error' && <p className="text-rose-600 text-xs font-semibold text-center">{worksErrorMessage || 'Failed to add record. Please try again.'}</p>}
                </form>
              </div>

              {/* Right Records List */}
              <div className="xl:col-span-7 bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <div className="p-4 sm:p-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">Recent Work Records</h2>
                    <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      {spreadsheetWorks.length} total records · {worksSyncSource === 'supabase' ? 'Synced with Supabase' : 'Local fallback'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSyncWorksToSupabase}
                      disabled={isSyncingWorks}
                      className="px-3 py-2 min-h-[38px] bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Upload className={`w-3.5 h-3.5 ${isSyncingWorks ? 'animate-pulse' : ''}`} />
                      <span>{isSyncingWorks ? 'Syncing...' : 'Sync to Supabase'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadWorksSupabaseCSV(toSupabaseWorkExportRows(normalizeWorksList(spreadsheetWorks)))}
                      disabled={spreadsheetWorks.length === 0}
                      className="px-3 py-2 min-h-[38px] bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export CSV (Supabase)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadWorksSupabaseExcel(toSupabaseWorkExportRows(normalizeWorksList(spreadsheetWorks)))}
                      disabled={spreadsheetWorks.length === 0}
                      className="px-3 py-2 min-h-[38px] bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>Export Excel</span>
                    </button>
                    <button
                      type="button"
                      onClick={fetchSpreadsheetWorks}
                      className="px-3.5 py-2 min-h-[38px] bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                      <span>Refresh</span>
                    </button>
                  </div>
                </div>

                {(worksSyncMessage || worksErrorMessage) && (
                  <div className={`px-4 sm:px-6 py-2.5 text-xs font-medium border-b ${worksErrorMessage ? 'bg-rose-50 text-rose-700 border-rose-100' : 'bg-emerald-50 text-emerald-700 border-emerald-100'}`}>
                    {worksErrorMessage || worksSyncMessage}
                  </div>
                )}

                {/* Mobile Cards (<md) */}
                <div className="md:hidden divide-y divide-slate-100">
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
                      <div key={idx} className="p-4 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 text-sm">{w.title}</p>
                            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                              {formatDisplayDate(w.date)} · {photoCount} photos · {docCount} docs
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteWork(w)}
                            className="px-2.5 py-1.5 text-rose-600 hover:bg-rose-50 rounded-lg text-xs font-semibold shrink-0"
                          >
                            Delete
                          </button>
                        </div>
                        {liveLink && (
                          <a
                            href={liveLink.startsWith('http') ? liveLink : `https://www.youtube.com/watch?v=${liveLink}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-semibold text-orange-600 hover:underline"
                          >
                            <span>Watch Video</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    );
                  })}
                  {spreadsheetWorks.length === 0 && (
                    <div className="py-12 px-4 text-center text-slate-400 text-xs">No work records found.</div>
                  )}
                </div>

                {/* Desktop Table (>=md) */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <th className="py-3 px-6">Date</th>
                        <th className="py-3 px-4">Title</th>
                        <th className="py-3 px-4">Media</th>
                        <th className="py-3 px-4">Video</th>
                        <th className="py-3 px-6 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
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
                          <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                            <td className="py-3.5 px-6 font-medium text-slate-500 tabular-nums whitespace-nowrap">
                              {formatDisplayDate(w.date)}
                            </td>
                            <td className="py-3.5 px-4 font-semibold text-slate-900">{w.title}</td>
                            <td className="py-3.5 px-4 text-slate-500 tabular-nums whitespace-nowrap">
                              {photoCount} photos · {docCount} docs
                            </td>
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              {liveLink ? (
                                <a
                                  href={liveLink.startsWith('http') ? liveLink : `https://www.youtube.com/watch?v=${liveLink}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-orange-600 font-semibold hover:underline inline-flex items-center gap-1"
                                >
                                  <span>Watch</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                            <td className="py-3.5 px-6 text-right">
                              <button
                                type="button"
                                onClick={() => handleDeleteWork(w)}
                                className="text-rose-600 font-semibold hover:underline"
                              >
                                Delete
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      {spreadsheetWorks.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-12 text-center text-slate-400">No work records found.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: ACCOUNTING */}
          {activeTab === 'accounting' && (
            <div className="space-y-6 animate-fadeIn">
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                {/* Left Form */}
                <div className="xl:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6">
                  <div className="pb-4 mb-5 border-b border-slate-100">
                    <h2 className="text-base font-bold text-slate-900">Village Financial Entry</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Log monthly Gram Panchayat accounting entries and voucher links.
                    </p>
                  </div>

                  <form onSubmit={handleAccountingSubmit} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">Financial Year</label>
                        <select
                          className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl bg-slate-50 border border-slate-200 text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500"
                          value={accountingFormData.FinancialYear}
                          onChange={(e) => setAccountingFormData({ ...accountingFormData, FinancialYear: e.target.value })}
                        >
                          {getFinancialYearsList().map((y) => (
                            <option key={y} value={y}>{y} FY</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">Month</label>
                        <select
                          className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl bg-slate-50 border border-slate-200 text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500"
                          value={accountingFormData.Month}
                          onChange={(e) => setAccountingFormData({ ...accountingFormData, Month: e.target.value })}
                        >
                          {['January','February','March','April','May','June','July','August','September','October','November','December'].map((m) => (
                            <option key={m}>{m}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">Entry Type</label>
                      <div className="grid grid-cols-2 gap-2">
                        {['Income', 'Expenditure', 'No Income', 'No Expenditure'].map((t) => (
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
                            className={`py-2.5 px-3 min-h-[42px] rounded-xl border text-xs font-semibold text-center transition-colors ${
                              accountingFormData.Type === t
                                ? t.startsWith('No')
                                  ? 'bg-amber-600 text-white border-amber-600'
                                  : 'bg-orange-600 text-white border-orange-600'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {t}
                          </button>
                        ))}
                      </div>
                    </div>

                    {(accountingFormData.Type === 'No Income' || accountingFormData.Type === 'No Expenditure') && (
                      <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-xs leading-relaxed">
                        Marking this month as <strong>{accountingFormData.Type}</strong>. Description and bill link are optional.
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">Description</label>
                      <input
                        required={!(accountingFormData.Type === 'No Income' || accountingFormData.Type === 'No Expenditure')}
                        type="text"
                        placeholder={(accountingFormData.Type === 'No Income' || accountingFormData.Type === 'No Expenditure') ? 'Custom note (Optional)' : 'Voucher / work description'}
                        className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl bg-slate-50 border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 focus:bg-white transition-all"
                        value={accountingFormData.Description}
                        onChange={(e) => setAccountingFormData({ ...accountingFormData, Description: e.target.value })}
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">Official Bill / Receipt URL</label>
                      <input
                        required={!(accountingFormData.Type === 'No Income' || accountingFormData.Type === 'No Expenditure')}
                        type={(accountingFormData.Type === 'No Income' || accountingFormData.Type === 'No Expenditure') ? 'text' : 'url'}
                        placeholder={(accountingFormData.Type === 'No Income' || accountingFormData.Type === 'No Expenditure') ? "Optional (defaults to 'none')" : 'https://...'}
                        className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 focus:bg-white transition-all"
                        value={accountingFormData.BillLink === '#' ? '' : accountingFormData.BillLink}
                        onChange={(e) => setAccountingFormData({ ...accountingFormData, BillLink: e.target.value || '#' })}
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={status === 'submitting'}
                      className="w-full py-3 min-h-[46px] bg-slate-900 hover:bg-orange-600 text-white rounded-xl font-semibold text-sm transition-colors disabled:opacity-50"
                    >
                      {status === 'submitting'
                        ? 'Submitting...'
                        : (accountingFormData.Type.startsWith('No') ? `Confirm ${accountingFormData.Type} Status` : 'Log Financial Record')}
                    </button>
                  </form>
                </div>

                {/* Right Table */}
                <div className="xl:col-span-7 space-y-5">
                  <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                    <div className="p-4 sm:p-6 border-b border-slate-200 flex items-center justify-between gap-3">
                      <div>
                        <h2 className="text-base font-bold text-slate-900">Recent Financial Entries</h2>
                        <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          {spreadsheetAccounting.length} synced voucher records
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={fetchSpreadsheetAccounting}
                        disabled={isRefreshing}
                        className="px-3.5 py-2 min-h-[38px] bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                        <span>Sync Vouchers</span>
                      </button>
                    </div>

                    {/* Mobile Cards (<md) */}
                    <div className="md:hidden divide-y divide-slate-100">
                      {spreadsheetAccounting.map((a, idx) => (
                        <div key={idx} className="p-4 flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
                              <span>{a.FinancialYear}</span>
                              <span aria-hidden="true">·</span>
                              <span>{a.Month}</span>
                              <span aria-hidden="true">·</span>
                              <span className={`font-semibold ${
                                a.Type === 'Income'
                                  ? 'text-emerald-700'
                                  : a.Type === 'Expenditure'
                                    ? 'text-rose-700'
                                    : 'text-amber-700'
                              }`}>
                                {a.Type}
                              </span>
                            </div>
                            <p className="font-semibold text-slate-900 text-sm break-words">{a.Description}</p>
                          </div>
                          <button
                            type="button"
                            disabled={deletingAccountingDesc !== null}
                            onClick={() => handleDeleteAccounting(a.Description)}
                            className="px-2.5 py-1.5 text-rose-600 hover:bg-rose-50 rounded-lg text-xs font-semibold shrink-0 disabled:opacity-50"
                          >
                            {deletingAccountingDesc === a.Description ? '...' : 'Delete'}
                          </button>
                        </div>
                      ))}
                      {spreadsheetAccounting.length === 0 && (
                        <div className="py-12 px-4 text-center text-slate-400 text-xs">No financial records found.</div>
                      )}
                    </div>

                    {/* Desktop Table (>=md) */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                            <th className="py-3 px-6">Year</th>
                            <th className="py-3 px-4">Month</th>
                            <th className="py-3 px-4">Type</th>
                            <th className="py-3 px-4">Description</th>
                            <th className="py-3 px-6 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {spreadsheetAccounting.map((a, idx) => (
                            <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                              <td className="py-3.5 px-6 font-medium text-slate-600 tabular-nums whitespace-nowrap">{a.FinancialYear}</td>
                              <td className="py-3.5 px-4 font-medium text-slate-600 whitespace-nowrap">{a.Month}</td>
                              <td className="py-3.5 px-4 whitespace-nowrap">
                                <span className={`font-semibold ${
                                  a.Type === 'Income'
                                    ? 'text-emerald-700'
                                    : a.Type === 'Expenditure'
                                      ? 'text-rose-700'
                                      : 'text-amber-700'
                                }`}>
                                  {a.Type}
                                </span>
                              </td>
                              <td className="py-3.5 px-4 font-semibold text-slate-900 max-w-[240px] truncate">{a.Description}</td>
                              <td className="py-3.5 px-6 text-right">
                                <button
                                  type="button"
                                  disabled={deletingAccountingDesc !== null}
                                  onClick={() => handleDeleteAccounting(a.Description)}
                                  className="text-rose-600 font-semibold hover:underline disabled:opacity-50"
                                >
                                  {deletingAccountingDesc === a.Description ? 'Deleting...' : 'Delete'}
                                </button>
                              </td>
                            </tr>
                          ))}
                          {spreadsheetAccounting.length === 0 && (
                            <tr>
                              <td colSpan={5} className="py-12 text-center text-slate-400">No financial records found.</td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Clean Database Sync Architecture Note */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 text-xs text-slate-600">
                    <div className="font-semibold text-slate-900 mb-1 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Village Accounting &amp; Vouchers Sync</span>
                    </div>
                    <p className="leading-relaxed">
                      Monthly vouchers are stored in Supabase table <code className="text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded">village_panchayat_accounting</code> with offline browser cache fallback and PDF/receipt link attachments.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: MANAGE USERS */}
          {activeTab === 'users' && loggedInUser?.role === 'admin' && (() => {
            const getEffectiveFinanceRole = (u: any): FinanceRole => {
              const r = String(u.role || '').toLowerCase();
              if (r === 'admin' || u.financeRole === 'finance_admin') return 'finance_admin';
              if (r === 'treasurer' || r === 'tressurer' || u.financeRole === 'financial_officer') return 'financial_officer';
              return 'member_viewer';
            };

            const roleCount = {
              total: spreadsheetUsers.length,
              admin: spreadsheetUsers.filter(u => String(u.role || '').toLowerCase() === 'admin').length,
              approvers: spreadsheetUsers.filter(u => getEffectiveFinanceRole(u) === 'finance_admin').length,
              officers: spreadsheetUsers.filter(u => getEffectiveFinanceRole(u) === 'financial_officer').length,
              viewers: spreadsheetUsers.filter(u => getEffectiveFinanceRole(u) === 'member_viewer').length,
            };

            const term = String(userSearchTerm || '').trim().toLowerCase();
            const filteredUsers = spreadsheetUsers.filter(u => {
              const r = String(u.role || '').toLowerCase();
              const finRole = getEffectiveFinanceRole(u);
              const matchesSearch =
                !term ||
                String(u.name || '').toLowerCase().includes(term) ||
                String(u.email || '').toLowerCase().includes(term) ||
                String(u.membershipNumber || '').toLowerCase().includes(term);

              if (!matchesSearch) return false;
              if (userRoleFilter === 'all') return true;
              if (userRoleFilter === 'admin') return r === 'admin';
              if (userRoleFilter === 'finance_admin') return finRole === 'finance_admin';
              if (userRoleFilter === 'financial_officer') return finRole === 'financial_officer';
              if (userRoleFilter === 'member_viewer') return finRole === 'member_viewer';
              return true;
            });

            const getRoleBadgeConfig = (roleStr: string) => {
              const r = String(roleStr || '').toLowerCase();
              if (r === 'admin') {
                return {
                  label: 'Portal Admin',
                  textCls: 'text-orange-700',
                  icon: <ShieldCheck className="w-3.5 h-3.5 text-orange-600" />
                };
              }
              return {
                label: 'PHDY Member',
                textCls: 'text-slate-800',
                icon: <Users className="w-3.5 h-3.5 text-slate-600" />
              };
            };

            const getFinanceBadgeConfig = (finRole: FinanceRole) => {
              if (finRole === 'finance_admin') {
                return {
                  label: 'Approval Authority',
                  cls: 'bg-orange-50 text-orange-800 border-orange-200',
                };
              }
              if (finRole === 'financial_officer') {
                return {
                  label: 'Financial Officer / Treasurer',
                  cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
                };
              }
              return {
                label: 'Member Viewer',
                cls: 'bg-slate-100 text-slate-700 border-slate-200',
              };
            };

            return (
              <div className="space-y-5 animate-fadeIn">
                {/* Summary Strip */}
                <div className="bg-white rounded-2xl border border-slate-200 grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 overflow-hidden">
                  <div className="p-4">
                    <p className="text-xs font-medium text-slate-500">Approved Members</p>
                    <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{roleCount.total}</p>
                  </div>
                  <div className="p-4">
                    <p className="text-xs font-medium text-orange-700">Approval Authorities</p>
                    <p className="text-2xl font-bold text-orange-700 mt-1 tabular-nums">{roleCount.approvers}</p>
                  </div>
                  <div className="p-4">
                    <p className="text-xs font-medium text-emerald-700">Finance Officers</p>
                    <p className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">{roleCount.officers}</p>
                  </div>
                  <div className="p-4">
                    <p className="text-xs font-medium text-slate-700">Portal Admins</p>
                    <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{roleCount.admin}</p>
                  </div>
                  <div className="p-4 col-span-2 sm:col-span-1">
                    <p className="text-xs font-medium text-slate-500">Member Viewers</p>
                    <p className="text-2xl font-bold text-slate-700 mt-1 tabular-nums">{roleCount.viewers}</p>
                  </div>
                </div>

                {/* Users Workspace Panel */}
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                  <div className="p-4 sm:p-6 border-b border-slate-200 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <h2 className="text-lg font-bold text-slate-900">Manage Approved Members &amp; Financial Roles</h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Showing only approved registration-form members and active administrators.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={fetchSpreadsheetUsers}
                          disabled={isRefreshing}
                          className="flex-1 sm:flex-initial px-4 py-2 min-h-[40px] bg-white hover:bg-slate-50 text-slate-700 rounded-xl font-semibold text-xs transition-colors inline-flex items-center justify-center gap-1.5 border border-slate-200"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                          <span>{isRefreshing ? 'Syncing...' : 'Sync Approved Members'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Financial Approval Authority Explanation Strip */}
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 grid grid-cols-1 md:grid-cols-3 gap-3 text-[11px]">
                      <div>
                        <p className="font-bold text-orange-700">Financial Approval Authority (Finance Admin)</p>
                        <p className="text-slate-600 mt-0.5">
                          Reviews and approves/returns/rejects submitted Income, Expense Requests &amp; Fund Transfers (cannot self-approve). Needed for dual-approver checks.
                        </p>
                      </div>
                      <div>
                        <p className="font-bold text-emerald-700">Financial Officer / Treasurer (Maker)</p>
                        <p className="text-slate-600 mt-0.5">
                          Records income/donations, submits expense requests, records approved payouts &amp; reconciles bank statements (cannot approve).
                        </p>
                      </div>
                      <div>
                        <p className="font-bold text-slate-700">Member Viewer (Transparency)</p>
                        <p className="text-slate-600 mt-0.5">
                          Read-only access to published transparency dashboards, fund balances &amp; personal contribution receipts.
                        </p>
                      </div>
                    </div>

                    {userRoleSuccess && (
                      <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>{userRoleSuccess}</span>
                      </div>
                    )}

                    {userRoleError && (
                      <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        <span>{userRoleError}</span>
                      </div>
                    )}

                    {/* Search & Filter Controls */}
                    <div className="flex flex-col md:flex-row gap-3 justify-between items-stretch md:items-center">
                      <div className="relative flex-1 max-w-md">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          placeholder="Search by member name, ID #, or email..."
                          value={userSearchTerm}
                          onChange={(e) => setUserSearchTerm(e.target.value)}
                          className="w-full pl-9 pr-3 py-2 min-h-[40px] bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 placeholder-slate-400 outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 focus:bg-white transition-all"
                        />
                      </div>

                      <div className="flex items-center bg-slate-100 p-1 rounded-xl gap-1 overflow-x-auto no-scrollbar">
                        {[
                          { id: 'all', label: `All (${roleCount.total})` },
                          { id: 'finance_admin', label: `Approval Auth (${roleCount.approvers})` },
                          { id: 'financial_officer', label: `Officers (${roleCount.officers})` },
                          { id: 'admin', label: `Admins (${roleCount.admin})` },
                          { id: 'member_viewer', label: `Viewers (${roleCount.viewers})` },
                        ].map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setUserRoleFilter(f.id as any)}
                            className={`px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                              userRoleFilter === f.id
                                ? 'bg-white text-slate-900 shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Mobile User Cards (<md) */}
                  <div className="md:hidden divide-y divide-slate-100">
                    {filteredUsers.map((u, idx) => {
                      const roleInfo = getRoleBadgeConfig(u.role);
                      const finRole = getEffectiveFinanceRole(u);
                      const finBadge = getFinanceBadgeConfig(finRole);
                      const isUpdating = updatingUserEmail === u.email;
                      const isCurrentUser = Boolean(
                        loggedInUser?.email &&
                          String(loggedInUser.email).toLowerCase() === String(u.email || '').toLowerCase()
                      );
                      const isPortalAdmin = String(u.role || '').toLowerCase() === 'admin';
                      const portalSelectVal = isPortalAdmin ? 'admin' : 'phdy_member';

                      return (
                        <div key={idx} className="p-4 space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-10 h-10 rounded-xl bg-orange-50 text-orange-700 font-bold text-xs flex items-center justify-center border border-orange-200 shrink-0">
                                {(u.name || u.email || '?')[0].toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-900 text-sm truncate">
                                  {u.name || u.email.split('@')[0]}
                                  {isCurrentUser ? ' (You)' : ''}
                                </p>
                                <p className="text-xs text-slate-500 break-all">
                                  {u.membershipNumber ? `${u.membershipNumber} · ` : ''}{u.email}
                                </p>
                              </div>
                            </div>
                            <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border shrink-0 ${finBadge.cls}`}>
                              {finBadge.label}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">Portal Role</label>
                              <select
                                value={portalSelectVal}
                                onChange={(e) => handleUpdateUserRole(u.email, e.target.value)}
                                disabled={isUpdating}
                                className="w-full px-3 py-2 min-h-[42px] bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-orange-500/20"
                              >
                                <option value="phdy_member">PHDY Member</option>
                                <option value="admin">Portal Admin (Full Access)</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">Finance &amp; Approval Role</label>
                              <select
                                value={finRole}
                                onChange={(e) => handleUpdateFinanceRole(u, e.target.value as FinanceRole)}
                                disabled={isUpdating || isPortalAdmin || isCurrentUser}
                                className="w-full px-3 py-2 min-h-[42px] bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-orange-500/20 disabled:opacity-60"
                              >
                                <option value="finance_admin">Financial Approval Authority</option>
                                <option value="financial_officer">Financial Officer / Treasurer</option>
                                <option value="member_viewer">Member Viewer (Read-Only)</option>
                              </select>
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-1">
                            <span className={`inline-flex items-center gap-1 text-xs font-semibold ${roleInfo.textCls}`}>
                              {roleInfo.icon}
                              <span>{roleInfo.label}</span>
                            </span>
                            {!isCurrentUser && (
                              <button
                                type="button"
                                onClick={() => handleDeleteUser(u)}
                                disabled={isUpdating}
                                className="px-3 py-1.5 min-h-[38px] inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-xl border border-rose-200 disabled:opacity-50"
                                title="Delete user"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Remove</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {filteredUsers.length === 0 && (
                      <div className="py-12 px-4 text-center text-slate-400 text-xs">
                        {userSearchTerm || userRoleFilter !== 'all'
                          ? 'No approved members matched your search/filter criteria.'
                          : 'No approved registration-form members found in the system.'}
                      </div>
                    )}
                  </div>

                  {/* Desktop Users Table (>=md) */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          <th className="py-3 px-6">Approved Member</th>
                          <th className="py-3 px-4">Email Address</th>
                          <th className="py-3 px-4">Portal Role</th>
                          <th className="py-3 px-4">Finance &amp; Approval Role</th>
                          <th className="py-3 px-6 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {filteredUsers.map((u, idx) => {
                          const roleInfo = getRoleBadgeConfig(u.role);
                          const finRole = getEffectiveFinanceRole(u);
                          const finBadge = getFinanceBadgeConfig(finRole);
                          const isUpdating = updatingUserEmail === u.email;
                          const isCurrentUser = Boolean(
                            loggedInUser?.email &&
                              String(loggedInUser.email).toLowerCase() === String(u.email || '').toLowerCase()
                          );
                          const isPortalAdmin = String(u.role || '').toLowerCase() === 'admin';
                          const portalSelectVal = isPortalAdmin ? 'admin' : 'phdy_member';

                          return (
                            <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                              <td className="py-3.5 px-6">
                                <div className="flex items-center gap-3">
                                  <div className="w-9 h-9 rounded-xl bg-orange-50 text-orange-700 font-bold text-xs flex items-center justify-center border border-orange-200 shrink-0">
                                    {(u.name || u.email || '?')[0].toUpperCase()}
                                  </div>
                                  <div>
                                    <div className="font-semibold text-slate-900 text-sm">
                                      {u.name || u.email.split('@')[0]}
                                      {isCurrentUser && (
                                        <span className="ml-2 text-xs font-medium text-orange-600">(You)</span>
                                      )}
                                    </div>
                                    {u.membershipNumber && (
                                      <div className="text-[11px] font-mono text-slate-500">{u.membershipNumber}</div>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="py-3.5 px-4 font-medium text-slate-600">{u.email}</td>
                              <td className="py-3.5 px-4">
                                <div className="space-y-1">
                                  <select
                                    value={portalSelectVal}
                                    onChange={(e) => handleUpdateUserRole(u.email, e.target.value)}
                                    disabled={isUpdating}
                                    className="px-2.5 py-1.5 bg-slate-50 hover:bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-orange-500/20 cursor-pointer disabled:opacity-50"
                                    title="Select portal role"
                                  >
                                    <option value="phdy_member">PHDY Member</option>
                                    <option value="admin">Portal Admin</option>
                                  </select>
                                  <div className={`inline-flex items-center gap-1 text-[11px] font-semibold ml-2 ${roleInfo.textCls}`}>
                                    {roleInfo.icon}
                                  </div>
                                </div>
                              </td>
                              <td className="py-3.5 px-4">
                                <div className="flex flex-col gap-1">
                                  <select
                                    value={finRole}
                                    onChange={(e) => handleUpdateFinanceRole(u, e.target.value as FinanceRole)}
                                    disabled={isUpdating || isPortalAdmin || isCurrentUser}
                                    className="px-2.5 py-1.5 bg-slate-50 hover:bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-orange-500/20 cursor-pointer disabled:opacity-60"
                                    title={isPortalAdmin ? 'Portal Admins automatically hold Financial Approval Authority' : 'Select Finance & Approval Role'}
                                  >
                                    <option value="finance_admin">Financial Approval Authority</option>
                                    <option value="financial_officer">Financial Officer / Treasurer</option>
                                    <option value="member_viewer">Member Viewer (Read-Only)</option>
                                  </select>
                                  <span className={`inline-block w-fit text-[10px] font-semibold px-2 py-0.5 rounded border ${finBadge.cls}`}>
                                    {finBadge.label}{isPortalAdmin ? ' (Auto)' : ''}
                                  </span>
                                </div>
                              </td>
                              <td className="py-3.5 px-6 text-right">
                                <div className="inline-flex items-center justify-end gap-2">
                                  {!isCurrentUser && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteUser(u)}
                                      disabled={isUpdating}
                                      className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors disabled:opacity-50"
                                      title="Delete user"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  )}

                                  {isUpdating && <RefreshCw className="w-4 h-4 text-orange-600 animate-spin shrink-0" />}
                                </div>
                              </td>
                            </tr>
                          );
                        })}

                        {filteredUsers.length === 0 && (
                          <tr>
                            <td colSpan={5} className="py-12 text-center text-slate-400">
                              {userSearchTerm || userRoleFilter !== 'all'
                                ? 'No approved members matched your search/filter criteria.'
                                : 'No approved registration-form members found in the system.'}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Add User Modal */}
                {isAddUserModalOpen && (
                  <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-3 sm:p-4 animate-fadeIn">
                    <div className="bg-white rounded-2xl p-5 sm:p-6 max-w-md w-full shadow-xl border border-slate-200 max-h-[90vh] overflow-y-auto">
                      <div className="flex justify-between items-center mb-5">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center border border-orange-200 shrink-0">
                            <UserPlus className="w-5 h-5" />
                          </div>
                          <div>
                            <h3 className="text-base font-bold text-slate-900">Add New User</h3>
                            <p className="text-xs text-slate-500">Create account and assign access role</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsAddUserModalOpen(false)}
                          className="w-9 h-9 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors shrink-0"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <form onSubmit={handleCreateUser} className="space-y-4">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Full Name</label>
                          <input
                            type="text"
                            required
                            placeholder="e.g. Ramesh Kumar"
                            value={newUserData.name}
                            onChange={(e) => setNewUserData({ ...newUserData, name: e.target.value })}
                            className="w-full px-3.5 py-2.5 min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-800 outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 focus:bg-white transition-all"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Email Address</label>
                          <input
                            type="email"
                            required
                            placeholder="e.g. ramesh@example.com"
                            value={newUserData.email}
                            onChange={(e) => setNewUserData({ ...newUserData, email: e.target.value })}
                            className="w-full px-3.5 py-2.5 min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-800 outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 focus:bg-white transition-all"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Assign Initial Role</label>
                          <select
                            value={newUserData.role}
                            onChange={(e) => setNewUserData({ ...newUserData, role: e.target.value })}
                            className="w-full px-3.5 py-2.5 min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 cursor-pointer"
                          >
                            <option value="admin">Admin (Full Access)</option>
                            <option value="treasurer">Treasurer (Funds &amp; Internal)</option>
                            <option value="Phdy_member">PHDY Member (Internal Portal)</option>
                            <option value="user">Standard User</option>
                          </select>
                        </div>

                        <div className="pt-3 flex flex-col-reverse sm:flex-row gap-2.5">
                          <button
                            type="button"
                            onClick={() => setIsAddUserModalOpen(false)}
                            className="flex-1 py-2.5 min-h-[44px] bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-semibold text-xs transition-colors"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            className="flex-1 py-2.5 min-h-[44px] bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-semibold text-xs transition-colors"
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

          {/* TAB 6: VILLAGE MAP GIS */}
          {activeTab === 'gis' && (
            <div className="space-y-5 animate-fadeIn">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-6">
                <div className="border-b border-slate-100 pb-4">
                  <h2 className="text-lg font-bold text-slate-900">Village Map GeoJSON Layers</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Upload WGS84 GeoJSON FeatureCollection files for points, boundary polygons, and road/canal lines.
                  </p>
                </div>

                {gisStatus && (
                  <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
                    {gisStatus}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="bg-slate-50 rounded-xl p-5 border border-slate-200 flex flex-col justify-between gap-4">
                    <div>
                      <div className="w-9 h-9 bg-orange-100 text-orange-700 rounded-lg flex items-center justify-center mb-3">
                        <MapPin className="w-4 h-4" />
                      </div>
                      <h3 className="font-bold text-slate-900 text-sm">Point Data</h3>
                      <p className="text-xs text-slate-500 mt-1">
                        Schools, temples, borewells, and landmark markers (.geojson / .json).
                      </p>
                    </div>
                    <label className="cursor-pointer inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[42px] bg-orange-600 hover:bg-orange-700 text-white font-semibold text-xs rounded-xl transition-colors">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload Points</span>
                      <input type="file" accept=".geojson,.json" className="hidden" onChange={(e) => handleGeoJsonUpload('points', e)} />
                    </label>
                  </div>

                  <div className="bg-slate-50 rounded-xl p-5 border border-slate-200 flex flex-col justify-between gap-4">
                    <div>
                      <div className="w-9 h-9 bg-amber-100 text-amber-700 rounded-lg flex items-center justify-center mb-3">
                        <MapPin className="w-4 h-4" />
                      </div>
                      <h3 className="font-bold text-slate-900 text-sm">Polygon Boundaries</h3>
                      <p className="text-xs text-slate-500 mt-1">
                        Village limits, wards, zones, and land use polygons (.geojson / .json).
                      </p>
                    </div>
                    <label className="cursor-pointer inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[42px] bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-xl transition-colors">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload Boundaries</span>
                      <input type="file" accept=".geojson,.json" className="hidden" onChange={(e) => handleGeoJsonUpload('polygons', e)} />
                    </label>
                  </div>

                  <div className="bg-slate-50 rounded-xl p-5 border border-slate-200 flex flex-col justify-between gap-4">
                    <div>
                      <div className="w-9 h-9 bg-emerald-100 text-emerald-700 rounded-lg flex items-center justify-center mb-3">
                        <MapPin className="w-4 h-4" />
                      </div>
                      <h3 className="font-bold text-slate-900 text-sm">Line Data</h3>
                      <p className="text-xs text-slate-500 mt-1">
                        Roads, streets, canals, and pathway lines (.geojson / .json).
                      </p>
                    </div>
                    <label className="cursor-pointer inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[42px] bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl transition-colors">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload Lines</span>
                      <input type="file" accept=".geojson,.json" className="hidden" onChange={(e) => handleGeoJsonUpload('lines', e)} />
                    </label>
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-600 space-y-1.5">
                  <p className="font-semibold text-slate-800">How GeoJSON layer updates work</p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>Uploaded layers save directly to Supabase and sync to the public Village Map immediately.</li>
                    <li>Files must use standard GeoJSON FeatureCollection format with WGS84 coordinates.</li>
                  </ul>
                </div>
              </div>
            </div>
          )}
        </main>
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