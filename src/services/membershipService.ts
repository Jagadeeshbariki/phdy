import {
  supabase,
  isSupabaseConfigured,
  fetchCanonicalActiveMembers,
  invalidateActiveMembersCache,
} from '../lib/supabaseClient';
import { MembershipRequest, OfficialMember } from './authService';

const CLOUDINARY_CLOUD_NAME = 'dbohmpxko';
const CLOUDINARY_UPLOAD_PRESET = 'phdy_preset';

const compressImageToJpeg = (file: File | Blob, maxDimension = 600, quality = 0.82): Promise<File> => {
  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve(file instanceof File ? file : new File([file], 'photo.jpg', { type: 'image/jpeg' }));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            if (blob) {
              resolve(new File([blob], `photo_${Date.now()}.jpg`, { type: 'image/jpeg' }));
            } else {
              resolve(file instanceof File ? file : new File([file], 'photo.jpg', { type: 'image/jpeg' }));
            }
          },
          'image/jpeg',
          quality
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve(file instanceof File ? file : new File([file], 'photo.jpg', { type: 'image/jpeg' }));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file instanceof File ? file : new File([file], 'photo.jpg', { type: 'image/jpeg' }));
    };
    img.src = objectUrl;
  });
};

export const membershipService = {
  // 1. Compress and upload Membership/Profile Photo (Supabase Storage -> Cloudinary -> compact Data URL)
  async uploadMembershipPhoto(userId: string, file: File | Blob): Promise<string> {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');

    if (file instanceof File) {
      const validTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];
      if (file.type && !validTypes.includes(file.type.toLowerCase())) {
        throw new Error('Please upload a valid image file (JPG, PNG, or WebP).');
      }
      if (file.size > 10 * 1024 * 1024) {
        throw new Error('Image size must be less than 10MB.');
      }
    }

    const optimizedFile = await compressImageToJpeg(file, 600, 0.82);
    const filePath = `${userId}/profile_${Date.now()}.jpg`;

    // 1. Try uploading compressed image to Supabase Storage ('membership-photos' first, then 'member-photos')
    for (const bucketName of ['membership-photos', 'member-photos']) {
      try {
        const { error: uploadError } = await supabase.storage
          .from(bucketName)
          .upload(filePath, optimizedFile, {
            upsert: true,
            cacheControl: '3600',
            contentType: 'image/jpeg',
          });

        if (!uploadError) {
          const { data: { publicUrl } } = supabase.storage
            .from(bucketName)
            .getPublicUrl(filePath);
          if (publicUrl) return publicUrl;
        }
      } catch {}
    }

    // 2. Fallback to Cloudinary fast CDN upload (avoiding multi-KB base64 DB payloads)
    try {
      const formData = new FormData();
      formData.append('file', optimizedFile);
      formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
      const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`, {
        method: 'POST',
        body: formData,
      });
      if (res.ok) {
        const cloudJson = await res.json();
        if (cloudJson?.secure_url) return cloudJson.secure_url;
      }
    } catch {}

    // 3. Last resort: compact (~40KB) compressed Base64 Data URL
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
      reader.readAsDataURL(optimizedFile);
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

    // Resolve applicant email and name
    let resolvedEmail = (params.email || '').trim();
    if (!resolvedEmail) {
      try {
        const { data: authUserData } = await supabase.auth.getUser();
        resolvedEmail = (authUserData?.user?.email || '').trim();
      } catch {}
    }

    const cleanProvidedName = (params.fullName || '').trim();
    const isGenericProvided =
      !cleanProvidedName ||
      ['phdy member', 'member', 'applicant', 'registered user'].includes(cleanProvidedName.toLowerCase());
    const resolvedName = !isGenericProvided
      ? cleanProvidedName
      : resolvedEmail
      ? resolvedEmail.split('@')[0]
      : 'PHDY Member';

    // 1. Prefer atomic SECURITY DEFINER RPC (auto-creates missing profiles row & avoids FK/RLS failures)
    try {
      const { data: rpcData, error: rpcError } = await supabase.rpc('submit_my_membership_request', {
        p_full_name: resolvedName,
        p_email: resolvedEmail || null,
        p_photo_url: params.photoUrl || null,
        p_date_of_birth: params.dateOfBirth || null,
        p_phone: params.phone.trim(),
        p_qualification: params.qualification.trim(),
        p_reason_to_join: params.reasonToJoin.trim(),
      });

      if (!rpcError && rpcData) {
        return rpcData;
      }

      if (rpcError) {
        const rpcMsg = String(rpcError.message || '');
        const isMissingRpc =
          rpcError.code === 'PGRST202' ||
          rpcError.code === '42883' ||
          rpcMsg.toLowerCase().includes('could not find the function') ||
          rpcMsg.toLowerCase().includes('does not exist');
        if (!isMissingRpc) {
          throw new Error(`Could not submit application: ${rpcMsg}`);
        }
      }
    } catch (rpcThrown: any) {
      if (rpcThrown?.message?.startsWith('Could not submit application:')) {
        throw rpcThrown;
      }
    }

    // 2. Fallback path when submit_my_membership_request RPC is not yet installed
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

    // Ensure parent profile row exists in `public.profiles` before inserting into `membership_requests`
    if (params.userId) {
      const { data: prof } = await supabase
        .from('profiles')
        .select('id, full_name')
        .eq('id', params.userId)
        .maybeSingle();

      if (!prof?.id) {
        const { error: profInsertErr } = await supabase
          .from('profiles')
          .upsert(
            {
              id: params.userId,
              email: resolvedEmail || `${params.userId}@phdy.local`,
              full_name: resolvedName,
              status: 'active',
              is_admin: false,
            },
            { onConflict: 'id' }
          );

        if (profInsertErr) {
          throw new Error(
            'Your user profile record is missing in the database and could not be created automatically due to database permissions. Please run the updated scripts/phdy_schema.sql in your Supabase SQL Editor and try again.'
          );
        }
      } else if (
        !isGenericProvided &&
        (!prof.full_name ||
          ['phdy member', 'member', 'applicant', 'registered user'].includes(prof.full_name.trim().toLowerCase()))
      ) {
        await supabase.from('profiles').update({ full_name: resolvedName }).eq('id', params.userId);
      }
    }

    // Insert or update request in `membership_requests`
    const basePayload = {
      user_id: params.userId,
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
    };

    let { data, error } = await supabase
      .from('membership_requests')
      .upsert({ ...basePayload, email: resolvedEmail || null }, { onConflict: 'user_id' })
      .select()
      .single();

    // Retry without `email` if the table hasn't added the optional `email` column yet
    if (error && (error.code === '42703' || String(error.message || '').toLowerCase().includes('email'))) {
      const retry = await supabase
        .from('membership_requests')
        .upsert(basePayload, { onConflict: 'user_id' })
        .select()
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      if (String(error.message || '').includes('membership_requests_user_id_fkey')) {
        throw new Error(
          'Your account is missing a profile record in `public.profiles`. Please run the updated scripts/phdy_schema.sql in your Supabase SQL Editor to sync existing accounts and retry.'
        );
      }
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
        invalidateActiveMembersCache();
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

    invalidateActiveMembersCache();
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

  // 6. Public / Members Directory: Fetch ONLY Registered & Approved Active Members (cached & deduplicated)
  async getActiveMembers(forceRefresh = false): Promise<OfficialMember[]> {
    return (await fetchCanonicalActiveMembers(forceRefresh)) as OfficialMember[];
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
