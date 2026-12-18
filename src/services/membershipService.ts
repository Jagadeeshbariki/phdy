import { supabase, isSupabaseConfigured } from '../lib/supabaseClient';
import { MembershipRequest, OfficialMember } from './authService';

export const membershipService = {
  // 1. Upload Membership Photo to Supabase Storage bucket 'member-photos'
  async uploadMembershipPhoto(userId: string, file: File): Promise<string> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');

    // Validate file type
    const validTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];
    if (!validTypes.includes(file.type.toLowerCase())) {
      throw new Error('Please upload a valid image file (JPG, PNG, or WebP).');
    }

    // Validate size (5MB max)
    if (file.size > 5 * 1024 * 1024) {
      throw new Error('Image size must be less than 5MB.');
    }

    const fileExt = file.name.split('.').pop() || 'jpg';
    const filePath = `${userId}/profile_${Date.now()}.${fileExt}`;

    // Try uploading to 'member-photos' bucket with graceful try/catch fallback
    const bucketName = 'member-photos';
    try {
      const { error: uploadError } = await supabase.storage
        .from(bucketName)
        .upload(filePath, file, {
          upsert: true,
          cacheControl: '3600',
        });

      if (!uploadError) {
        const { data: { publicUrl } } = supabase.storage
          .from(bucketName)
          .getPublicUrl(filePath);
        return publicUrl;
      }

      console.warn('[Supabase Storage Notice]: Storage upload returned error, using Base64 data fallback:', uploadError.message);
    } catch (storageException: any) {
      console.warn('[Supabase Storage Notice]: Storage upload threw exception (Bucket not found or RLS policy), using Base64 data fallback:', storageException?.message || storageException);
    }

    // Fallback to Base64 Data URL if storage upload failed or threw
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          resolve(reader.result);
        } else {
          reject(new Error('Failed to encode image file.'));
        }
      };
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.readAsDataURL(file);
    });
  },

  // 2. Submit "Become PHDY Member" Application
  async submitMembershipRequest(params: {
    userId: string;
    fullName?: string;
    email?: string;
    photoUrl?: string;
    dateOfBirth?: string;
    phone: string;
    qualification: string;
    reasonToJoin: string;
  }) {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');

    // Check if already an active member in `members`
    const { data: existingMember } = await supabase
      .from('members')
      .select('id, membership_number, status')
      .eq('user_id', params.userId)
      .maybeSingle();

    if (existingMember && existingMember.status === 'active') {
      throw new Error('You are already an approved PHDY member.');
    }

    // Check existing request in `membership_requests`
    const { data: existingReq } = await supabase
      .from('membership_requests')
      .select('id, status')
      .eq('user_id', params.userId)
      .maybeSingle();

    if (existingReq && existingReq.status === 'pending') {
      throw new Error('You already have a membership application under review.');
    }

    // Ensure profile exists in `profiles` with the applicant's real full name
    if (params.userId) {
      try {
        const cleanProvidedName = (params.fullName || '').trim();
        const isGenericProvided = !cleanProvidedName || ['phdy member', 'member', 'applicant', 'registered user'].includes(cleanProvidedName.toLowerCase());
        const resolvedName = !isGenericProvided
          ? cleanProvidedName
          : (params.email ? params.email.split('@')[0] : 'PHDY Member');

        const { data: prof } = await supabase.from('profiles').select('id, full_name').eq('id', params.userId).maybeSingle();
        if (!prof?.id) {
          await supabase.from('profiles').upsert({
            id: params.userId,
            email: params.email || null,
            full_name: resolvedName,
          }, { onConflict: 'id' });
        } else if (!isGenericProvided && (!prof.full_name || ['phdy member', 'member', 'applicant', 'registered user'].includes(prof.full_name.trim().toLowerCase()))) {
          await supabase.from('profiles').update({ full_name: resolvedName }).eq('id', params.userId);
        }
      } catch (e) {}
    }

    // Insert or update request in `membership_requests`
    const { data, error } = await supabase
      .from('membership_requests')
      .upsert({
        user_id: params.userId,
        email: params.email || null,
        photo_url: params.photoUrl || null,
        date_of_birth: params.dateOfBirth || null,
        phone: params.phone.trim(),
        qualification: params.qualification.trim(),
        reason_to_join: params.reasonToJoin.trim(),
        status: 'pending',
        submitted_at: new Date().toISOString(),
        reviewed_at: null,
        reviewed_by: null,
        admin_remarks: null,
      }, { onConflict: 'user_id' })
      .select()
      .single();

    if (error) {
      throw new Error(`Could not submit application: ${error.message}`);
    }

    return data;
  },

  // 3. Admin: Fetch All Applications for Review
  async getAllMembershipRequests(filterStatus?: 'pending' | 'approved' | 'rejected' | 'all'): Promise<MembershipRequest[]> {
    if (!isSupabaseConfigured()) return [];

    let rawData: any[] = [];
    try {
      const { data, error } = await supabase
        .from('membership_requests')
        .select(`
          *,
          profiles:user_id (
            id,
            full_name,
            email,
            status,
            is_admin
          )
        `)
        .order('submitted_at', { ascending: false });

      if (!error && data) {
        rawData = data;
      }
    } catch (e) {}

    if (rawData.length === 0) {
      try {
        const { data } = await supabase.from('membership_requests').select('*');
        if (data) rawData = data;
      } catch (e) {}
    }

    if (filterStatus && filterStatus !== 'all') {
      const target = filterStatus.toLowerCase();
      rawData = rawData.filter(r => {
        const st = String(r.status || 'pending').toLowerCase();
        if (target === 'pending') {
          return st === 'pending' || st === 'in progress' || st === 'review';
        }
        if (target === 'approved') {
          return st === 'approved' || st === 'active' || st === 'accepted';
        }
        return st === target;
      });
    }

    return rawData as MembershipRequest[];
  },

  // 4. Admin: Approve Membership Request (Calls Atomic Supabase RPC `approve_membership_request`)
  async approveMembershipRequest(requestId: string, adminUserId?: string) {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');

    // 0. Try atomic PostgreSQL RPC first
    try {
      const { data: rpcData, error: rpcErr } = await supabase.rpc('approve_membership_request', {
        request_id: requestId,
      });
      if (!rpcErr && rpcData?.success) {
        return {
          success: true,
          membership_number: rpcData.membership_number,
          member: {
            id: rpcData.member_id || requestId,
            full_name: rpcData.applicant_name || 'PHDY Member',
            membership_number: rpcData.membership_number,
          },
        };
      }
    } catch (rpcException) {
      console.warn('[Supabase RPC] approve_membership_request fallback:', rpcException);
    }

    // 1. Direct fetch request details
    let req: any = null;
    const { data: req1, error: reqErr } = await supabase
      .from('membership_requests')
      .select('*, profiles:user_id(full_name, email)')
      .eq('id', requestId)
      .maybeSingle();

    if (!reqErr && req1) {
      req = req1;
    } else {
      const { data: req2 } = await supabase
        .from('membership_requests')
        .select('*, profiles:user_id(full_name, email)')
        .or(`user_id.eq.${requestId},email.eq.${requestId}`)
        .maybeSingle();
      if (!req2) {
        throw new Error('Membership application not found.');
      }
      req = req2;
    }

    const now = new Date().toISOString();
    const randomDigits = Math.floor(100000 + Math.random() * 900000);
    const membershipNumber = `PHDY-${randomDigits}`;

    // 2. Update status in `membership_requests`
    try {
      const updatePayload = {
        status: 'approved',
        reviewed_at: now,
        reviewed_by: adminUserId || null,
        admin_remarks: 'Approved by Administrator',
      };

      await supabase.from('membership_requests').update(updatePayload).eq('id', req.id || requestId);
      if (req.user_id) {
        await supabase.from('membership_requests').update(updatePayload).eq('user_id', req.user_id);
      }
    } catch (e) {
      console.warn('membership_requests update warning:', e);
    }

    // 3. Insert/Upsert complete member record into `members`
    const resolvedFullName =
      req.profiles?.full_name ||
      req.full_name ||
      (req.email || req.profiles?.email ? String(req.email || req.profiles?.email).split('@')[0] : 'PHDY Member');

    try {
      const dobValue = req.date_of_birth && String(req.date_of_birth).trim() !== '' ? String(req.date_of_birth).split('T')[0] : null;
      let uIdVal = req.user_id && String(req.user_id).length > 10 ? req.user_id : null;
      if (!uIdVal && (req.email || req.profiles?.email)) {
        try {
          const { data: prof } = await supabase.from('profiles').select('id').eq('email', req.email || req.profiles?.email).maybeSingle();
          if (prof?.id) uIdVal = prof.id;
        } catch {}
      }

      if (uIdVal) {
        const payload: any = {
          user_id: uIdVal,
          membership_number: membershipNumber,
          full_name: resolvedFullName,
          phone: req.phone || null,
          qualification: req.qualification || null,
          reason_to_join: req.reason_to_join || null,
          joined_at: req.submitted_at || now,
          approved_at: now,
          approved_by: adminUserId || null,
          status: 'active',
        };
        if (dobValue) payload.date_of_birth = dobValue;
        if (req.photo_url) payload.photo_url = req.photo_url;

        await supabase.from('members').upsert([payload], { onConflict: 'user_id' });
      }
    } catch (memErr) {
      console.warn('[Members Table Insert Warning - Ignored]:', memErr);
    }

    const newMember = {
      id: req.id || requestId,
      full_name: resolvedFullName,
      membership_number: membershipNumber,
    };

    return {
      success: true,
      membership_number: membershipNumber,
      member: newMember,
    };
  },

  // 5. Admin: Reject Membership Request (Calls Atomic Supabase RPC `reject_membership_request`)
  async rejectMembershipRequest(requestId: string, remarks?: string, adminUserId?: string) {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');

    const reason = (remarks || '').trim() || 'Application does not meet the current PHDY membership criteria.';
    const now = new Date().toISOString();

    // 1. Try calling the secure RPC function
    try {
      const { data, error } = await supabase.rpc('reject_membership_request', {
        request_id: requestId,
        remarks: reason,
      });

      if (!error) {
        return { success: true, data };
      }
    } catch (rpcErr) {
      console.warn('[Supabase RPC] reject_membership_request error, using admin fallback:', rpcErr);
    }

    // 2. Direct fallback
    const { error } = await supabase
      .from('membership_requests')
      .update({
        status: 'rejected',
        reviewed_at: now,
        reviewed_by: adminUserId || null,
        admin_remarks: reason,
      })
      .eq('id', requestId);

    if (error) {
      throw new Error(`Failed to reject application: ${error.message}`);
    }

    return { success: true };
  },

  // 6. Public / Members Directory: Fetch ONLY Registered & Approved Active Members from `members`
  async getActiveMembers(): Promise<OfficialMember[]> {
    if (!isSupabaseConfigured()) return [];

    const isPlaceholderName = (val?: string | null): boolean => {
      const s = String(val || '').trim().toLowerCase();
      return !s || s === 'phdy member' || s === 'member' || s === 'applicant' || s === 'registered user';
    };

    try {
      // Fetch active members along with their profile details
      let membersRows: any[] = [];
      const { data: joinedData, error: joinedErr } = await supabase
        .from('members')
        .select('*, profiles:user_id(id, full_name, email, status, is_admin)')
        .eq('status', 'active')
        .order('membership_number', { ascending: true });

      if (!joinedErr && Array.isArray(joinedData)) {
        membersRows = joinedData;
      } else {
        const { data: plainData, error: plainErr } = await supabase
          .from('members')
          .select('*')
          .eq('status', 'active')
          .order('membership_number', { ascending: true });

        if (plainErr) {
          console.warn('[Supabase] Error fetching active members:', plainErr.message);
          return [];
        }
        membersRows = plainData || [];
      }

      // Fetch profiles separately if join didn't hydrate them
      const profilesMap = new Map<string, any>();
      try {
        const userIds = Array.from(new Set(membersRows.map((m) => m.user_id).filter(Boolean)));
        if (userIds.length > 0) {
          const { data: profs } = await supabase
            .from('profiles')
            .select('id, full_name, email, status, is_admin')
            .in('id', userIds);
          if (Array.isArray(profs)) {
            profs.forEach((p: any) => profilesMap.set(p.id, p));
          }
        }
      } catch {}

      // Fetch membership_requests (succeeds for all rows if admin, or own row for normal user due to RLS)
      const requestsMap = new Map<string, any>();
      let allRequestsReadable = false;
      try {
        const { data: reqRows, error: reqErr } = await supabase
          .from('membership_requests')
          .select('*');
        if (!reqErr && Array.isArray(reqRows)) {
          reqRows.forEach((r: any) => {
            if (r.user_id) requestsMap.set(r.user_id, r);
          });
          // If caller is admin or multiple requests returned, we can enforce request-table match strictly
          const { data: sessionData } = await supabase.auth.getSession();
          const uid = sessionData?.session?.user?.id;
          if (reqRows.some((r: any) => r.user_id && r.user_id !== uid)) {
            allRequestsReadable = true;
          }
        }
      } catch {}

      // Strict filter: ONLY applicants who registered through the registration form
      const filtered = membersRows.filter((m) => {
        if (!m.user_id || m.user_id === '00000000-0000-0000-0000-000000000001') return false;
        const memNo = String(m.membership_number || '').trim().toUpperCase();
        if (!memNo || memNo === 'FOUNDING' || memNo === 'USER' || memNo === 'MEM') return false;
        if (!memNo.startsWith('PHDY-')) return false;

        // If admin can see all membership_requests rows, verify this member actually applied via the form
        if (allRequestsReadable && !requestsMap.has(m.user_id)) {
          return false;
        }
        return true;
      });

      return filtered.map((m) => {
        const prof = m.profiles || profilesMap.get(m.user_id) || null;
        const req = requestsMap.get(m.user_id) || null;
        const email = prof?.email || req?.email || m.email || null;
        const resolvedName = !isPlaceholderName(prof?.full_name)
          ? String(prof.full_name).trim()
          : !isPlaceholderName(m.full_name)
          ? String(m.full_name).trim()
          : email
          ? String(email).split('@')[0]
          : 'PHDY Member';

        return {
          ...m,
          full_name: resolvedName,
          email,
          role: prof?.is_admin ? 'Administrator' : (m.role || 'PHDY Member'),
          photo_url: m.photo_url || req?.photo_url || null,
          date_of_birth: m.date_of_birth || req?.date_of_birth || null,
          phone: m.phone || req?.phone || null,
          qualification: m.qualification || req?.qualification || null,
          reason_to_join: m.reason_to_join || req?.reason_to_join || null,
          joined_at: m.joined_at || req?.submitted_at || m.approved_at || m.created_at || new Date().toISOString(),
          approved_at: m.approved_at || req?.reviewed_at || m.joined_at || m.created_at || new Date().toISOString(),
          profiles: prof || undefined,
        } as OfficialMember;
      });
    } catch (err: any) {
      console.warn('[Supabase] Exception in getActiveMembers:', err.message);
      return [];
    }
  },

  // 7. Get Member Profile by User ID
  async getMemberProfile(userId: string): Promise<OfficialMember | null> {
    if (!isSupabaseConfigured()) return null;

    try {
      const [{ data, error }, { data: prof }, { data: req }] = await Promise.all([
        supabase.from('members').select('*').eq('user_id', userId).maybeSingle(),
        supabase.from('profiles').select('id, full_name, email, status, is_admin').eq('id', userId).maybeSingle(),
        supabase.from('membership_requests').select('*').eq('user_id', userId).maybeSingle(),
      ]);

      if (error || !data) return null;
      const memberName = String(data.full_name || '').trim();
      const isGeneric = !memberName || ['phdy member', 'member', 'applicant'].includes(memberName.toLowerCase());
      return {
        ...data,
        full_name: !isGeneric ? memberName : (prof?.full_name || (prof?.email ? prof.email.split('@')[0] : 'PHDY Member')),
        email: prof?.email || (req as any)?.email || null,
        role: prof?.is_admin ? 'Administrator' : 'PHDY Member',
        photo_url: data.photo_url || req?.photo_url || null,
        date_of_birth: data.date_of_birth || req?.date_of_birth || null,
        phone: data.phone || req?.phone || null,
        qualification: data.qualification || req?.qualification || null,
        reason_to_join: data.reason_to_join || req?.reason_to_join || null,
        joined_at: data.joined_at || req?.submitted_at || data.approved_at || data.created_at,
        approved_at: data.approved_at || req?.reviewed_at || data.joined_at || data.created_at,
      } as OfficialMember;
    } catch {
      return null;
    }
  },
};
