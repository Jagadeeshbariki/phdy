import {
  supabase,
  isSupabaseConfigured,
  getAuthRedirectUrl,
  invalidateActiveMembersCache,
} from '../lib/supabaseClient';

export interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  status: 'active' | 'blocked';
  is_admin: boolean;
  photo_url?: string | null;
  phone?: string | null;
  date_of_birth?: string | null;
  qualification?: string | null;
  reason_to_join?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface MembershipRequest {
  id: string;
  user_id: string;
  photo_url: string | null;
  date_of_birth: string | null;
  phone: string | null;
  qualification: string | null;
  reason_to_join: string | null;
  status: 'pending' | 'approved' | 'rejected';
  submitted_at: string;
  reviewed_at?: string | null;
  reviewed_by?: string | null;
  admin_remarks?: string | null;
  profiles?: UserProfile;
}

export interface OfficialMember {
  id: string;
  user_id: string;
  membership_number: string;
  full_name: string;
  email?: string | null;
  role?: string | null;
  photo_url: string | null;
  date_of_birth: string | null;
  phone: string | null;
  qualification: string | null;
  reason_to_join: string | null;
  joined_at: string;
  approved_at: string;
  approved_by?: string | null;
  status: 'active' | 'inactive' | 'suspended';
  created_at?: string;
  updated_at?: string;
  profiles?: UserProfile;
}

export const authService = {
  // 1. Sign Up (creates auth.users + profiles record)
  async register(fullName: string, email: string, password: string) {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase is not configured.');
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanName = fullName.trim();

    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        emailRedirectTo: getAuthRedirectUrl('#login'),
        data: {
          full_name: cleanName,
          name: cleanName,
          role: 'user',
        },
      },
    });

    if (error) {
      const errLower = error.message?.toLowerCase() || '';
      if (errLower.includes('already registered') || errLower.includes('already exists') || errLower.includes('user already registered')) {
        throw new Error('This email address is already registered. Please log in.');
      }
      if (errLower.includes('password should be at least')) {
        throw new Error('Password must be at least 6 characters long.');
      }
      if (
        errLower.includes('rate limit') || 
        errLower.includes('too many requests') ||
        errLower.includes('over_email_send_rate_limit') ||
        errLower.includes('security purposes')
      ) {
        throw new Error('Supabase email verification rate limit reached (1 request per 60 seconds). Please check your email inbox and spam folder, or wait 60 seconds before trying again.');
      }
      throw error;
    }

    // Auto-create/upsert corresponding profiles record
    if (data?.user?.id) {
      try {
        await supabase.from('profiles').upsert({
          id: data.user.id,
          full_name: cleanName,
          email: cleanEmail,
          status: 'active',
          is_admin: false,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }, { onConflict: 'id' });
      } catch (profErr) {
        console.warn('[Profiles upsert notice]:', profErr);
      }
    }

    return data;
  },

  // 2. Sign In with Password
  async login(email: string, password: string) {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase is not configured.');
    }

    const cleanEmail = email.trim().toLowerCase();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (error) {
      const errLower = error.message?.toLowerCase() || '';
      if (errLower.includes('email not confirmed') || errLower.includes('not confirmed')) {
        throw new Error('Please verify your email address before logging in.');
      }
      if (errLower.includes('invalid login credentials') || errLower.includes('invalid credentials')) {
        throw new Error('Invalid email or password.');
      }
      throw error;
    }

    return data;
  },

  // 3. Resend Confirmation Email
  async resendVerificationEmail(email: string) {
    if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
    const cleanEmail = email.trim().toLowerCase();
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: cleanEmail,
      options: {
        emailRedirectTo: getAuthRedirectUrl('#login'),
      },
    });
    if (error) throw error;
  },

  // 4. Sign Out
  async logout() {
    if (isSupabaseConfigured()) {
      await supabase.auth.signOut();
    }
    sessionStorage.removeItem('phdy_admin_session');
  },

  // 5. Request Password Reset Link
  async requestPasswordReset(email: string) {
    if (!isSupabaseConfigured()) throw new Error('Supabase not configured.');

    const cleanEmail = email.trim().toLowerCase();
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: getAuthRedirectUrl('#set-password'),
    });

    if (error) throw error;
  },

  // 6. Update Password
  async updatePassword(newPassword: string) {
    if (!isSupabaseConfigured()) throw new Error('Supabase not configured.');

    const { error } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (error) throw error;
  },

  // 7. Get Current User Profile from `profiles` (merged with auth metadata fallbacks)
  async getCurrentProfile(userId: string): Promise<UserProfile | null> {
    if (!isSupabaseConfigured()) return null;

    try {
      const [{ data, error }, { data: authData }] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
        supabase.auth.getUser(),
      ]);

      if (error) {
        console.warn('[Supabase Profile] Error fetching profile:', error.message);
        return null;
      }
      if (!data) return null;

      const meta = authData?.user?.id === userId ? (authData.user.user_metadata || {}) : {};
      return {
        ...data,
        full_name: data.full_name || meta.full_name || meta.name || '',
        photo_url: data.photo_url || meta.photo_url || null,
        phone: data.phone || meta.phone || null,
        date_of_birth: data.date_of_birth || meta.date_of_birth || null,
        qualification: data.qualification || meta.qualification || null,
        reason_to_join: data.reason_to_join || meta.reason_to_join || null,
      } as UserProfile;
    } catch {
      return null;
    }
  },

  // 8. Get Membership Request for User from `membership_requests`
  async getMembershipRequest(userId: string): Promise<MembershipRequest | null> {
    if (!isSupabaseConfigured()) return null;

    try {
      const { data, error } = await supabase
        .from('membership_requests')
        .select('*')
        .eq('user_id', userId)
        .order('submitted_at', { ascending: false })
        .maybeSingle();

      if (error) {
        console.warn('[Supabase Membership Request] Fetch notice:', error.message);
        return null;
      }
      return data as MembershipRequest;
    } catch {
      return null;
    }
  },

  // 9. Get Approved Member Record for User from `members`
  async getCurrentMember(userId: string): Promise<OfficialMember | null> {
    if (!isSupabaseConfigured()) return null;

    const isPlaceholderName = (val?: string | null): boolean => {
      const s = String(val || '').trim().toLowerCase();
      return !s || s === 'phdy member' || s === 'member' || s === 'applicant' || s === 'registered user';
    };

    try {
      const [{ data }, { data: prof }, { data: reqData }, { data: authData }] = await Promise.all([
        supabase.from('members').select('*').eq('user_id', userId).maybeSingle(),
        supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
        supabase.from('membership_requests').select('*').eq('user_id', userId).maybeSingle(),
        supabase.auth.getUser(),
      ]);

      const meta = authData?.user?.id === userId ? (authData.user.user_metadata || {}) : {};

      const resolvedName = !isPlaceholderName(prof?.full_name)
        ? String(prof!.full_name).trim()
        : !isPlaceholderName(data?.full_name)
        ? String(data!.full_name).trim()
        : !isPlaceholderName(meta.full_name)
        ? String(meta.full_name).trim()
        : prof?.email
        ? String(prof.email).split('@')[0]
        : 'PHDY Member';

      if (data && ['active', 'approved'].includes(String(data.status || '').toLowerCase())) {
        return {
          ...data,
          full_name: resolvedName,
          email: prof?.email || (reqData as any)?.email || null,
          role: prof?.is_admin ? 'Administrator' : 'PHDY Member',
          photo_url: data.photo_url || reqData?.photo_url || prof?.photo_url || meta.photo_url || null,
          date_of_birth: data.date_of_birth || reqData?.date_of_birth || prof?.date_of_birth || meta.date_of_birth || null,
          phone: data.phone || reqData?.phone || prof?.phone || meta.phone || null,
          qualification: data.qualification || reqData?.qualification || prof?.qualification || meta.qualification || null,
          reason_to_join: data.reason_to_join || reqData?.reason_to_join || prof?.reason_to_join || meta.reason_to_join || null,
          joined_at: data.joined_at || reqData?.submitted_at || data.approved_at || data.created_at,
          approved_at: data.approved_at || reqData?.reviewed_at || data.joined_at || data.created_at,
        } as OfficialMember;
      }

      // Fallback: Check membership_requests table if approved manually in database
      if (reqData) {
        const st = String(reqData.status || '').trim().toLowerCase();
        if (st === 'approved' || st === 'active' || st === 'accepted') {
          const officialMember: OfficialMember = {
            id: reqData.id,
            user_id: userId,
            membership_number: `PHDY-${Math.floor(100000 + Math.random() * 900000)}`,
            full_name: !isPlaceholderName(resolvedName) ? resolvedName : (reqData.full_name || 'PHDY Member'),
            email: prof?.email || reqData.email || null,
            role: prof?.is_admin ? 'Administrator' : 'PHDY Member',
            photo_url: reqData.photo_url || null,
            date_of_birth: reqData.date_of_birth || null,
            phone: reqData.phone || null,
            qualification: reqData.qualification || null,
            reason_to_join: reqData.reason_to_join || null,
            joined_at: reqData.submitted_at || new Date().toISOString(),
            approved_at: reqData.reviewed_at || new Date().toISOString(),
            status: 'active',
          };

          try {
            await supabase.from('members').upsert({
              user_id: userId,
              membership_number: officialMember.membership_number,
              full_name: officialMember.full_name,
              photo_url: officialMember.photo_url,
              date_of_birth: officialMember.date_of_birth,
              phone: officialMember.phone,
              qualification: officialMember.qualification,
              reason_to_join: officialMember.reason_to_join,
              joined_at: officialMember.joined_at,
              approved_at: officialMember.approved_at,
              status: 'active',
            }, { onConflict: 'user_id' });
          } catch (e) {}

          return officialMember;
        }
      }
    } catch {}

    return null;
  },

  // 10. Self-Service Account Details Update (Auth Metadata + RPC + Table Sync)
  async updateMyAccountDetails(params: {
    userId: string;
    fullName: string;
    photoUrl?: string | null;
    phone?: string;
    dateOfBirth?: string;
    qualification?: string;
    reasonToJoin?: string;
  }) {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase is not configured.');
    }

    const cleanName = params.fullName.trim();
    if (!cleanName) {
      throw new Error('Full name is required.');
    }

    const cleanPhoto = params.photoUrl !== undefined ? (params.photoUrl || null) : undefined;
    const cleanPhone = params.phone !== undefined ? params.phone.trim() : undefined;
    const cleanDob = params.dateOfBirth !== undefined ? (params.dateOfBirth.trim() || null) : undefined;
    const cleanQual = params.qualification !== undefined ? params.qualification.trim() : undefined;
    const cleanReason = params.reasonToJoin !== undefined ? params.reasonToJoin.trim() : undefined;

    // 1. Sync into Supabase Auth user_metadata so details persist across every account
    const metadataUpdate: Record<string, any> = {
      full_name: cleanName,
      name: cleanName,
    };
    if (cleanPhoto !== undefined) metadataUpdate.photo_url = cleanPhoto;
    if (cleanPhone !== undefined) metadataUpdate.phone = cleanPhone || null;
    if (cleanDob !== undefined) metadataUpdate.date_of_birth = cleanDob;
    if (cleanQual !== undefined) metadataUpdate.qualification = cleanQual || null;
    if (cleanReason !== undefined) metadataUpdate.reason_to_join = cleanReason || null;

    const { error: authErr } = await supabase.auth.updateUser({
      data: metadataUpdate,
    });
    if (authErr) {
      console.warn('[Auth metadata update notice]:', authErr.message);
    }

    // 2. Try atomic SECURITY DEFINER RPC first (updates profiles, members & membership_requests safely)
    let rpcSucceeded = false;
    try {
      const { error: rpcError } = await supabase.rpc('update_my_account_details', {
        p_full_name: cleanName,
        p_photo_url: cleanPhoto !== undefined ? (cleanPhoto ?? '') : null,
        p_phone: cleanPhone !== undefined ? cleanPhone : null,
        p_date_of_birth: cleanDob || null,
        p_qualification: cleanQual !== undefined ? cleanQual : null,
        p_reason_to_join: cleanReason !== undefined ? cleanReason : null,
      });
      if (!rpcError) {
        rpcSucceeded = true;
      }
    } catch {}

    // 3. Direct table fallback updates if RPC isn't installed yet
    if (!rpcSucceeded) {
      // Update `profiles` (full_name guaranteed, extended columns if migrated)
      const fullProfilePayload: Record<string, any> = {
        full_name: cleanName,
        updated_at: new Date().toISOString(),
      };
      if (cleanPhoto !== undefined) fullProfilePayload.photo_url = cleanPhoto;
      if (cleanPhone !== undefined) fullProfilePayload.phone = cleanPhone || null;
      if (cleanDob !== undefined) fullProfilePayload.date_of_birth = cleanDob;
      if (cleanQual !== undefined) fullProfilePayload.qualification = cleanQual || null;
      if (cleanReason !== undefined) fullProfilePayload.reason_to_join = cleanReason || null;

      const { error: fullProfErr } = await supabase
        .from('profiles')
        .update(fullProfilePayload)
        .eq('id', params.userId);

      if (fullProfErr) {
        // Fallback if optional profile columns aren't created yet
        await supabase
          .from('profiles')
          .update({ full_name: cleanName, updated_at: new Date().toISOString() })
          .eq('id', params.userId);
      }

      // Sync `members` row (succeeds if members_update_own RLS or admin policy is active)
      const memberPayload: Record<string, any> = {
        full_name: cleanName,
        updated_at: new Date().toISOString(),
      };
      if (cleanPhoto !== undefined) memberPayload.photo_url = cleanPhoto;
      if (cleanPhone !== undefined) memberPayload.phone = cleanPhone || null;
      if (cleanDob !== undefined) memberPayload.date_of_birth = cleanDob;
      if (cleanQual !== undefined) memberPayload.qualification = cleanQual || null;
      if (cleanReason !== undefined) memberPayload.reason_to_join = cleanReason || null;

      try {
        await supabase.from('members').update(memberPayload).eq('user_id', params.userId);
      } catch {}

      // Sync `membership_requests` if still pending
      const reqPayload: Record<string, any> = {};
      if (cleanPhoto !== undefined) reqPayload.photo_url = cleanPhoto;
      if (cleanPhone !== undefined) reqPayload.phone = cleanPhone || null;
      if (cleanDob !== undefined) reqPayload.date_of_birth = cleanDob;
      if (cleanQual !== undefined) reqPayload.qualification = cleanQual || null;
      if (cleanReason !== undefined) reqPayload.reason_to_join = cleanReason || null;
      if (Object.keys(reqPayload).length > 0) {
        try {
          await supabase
            .from('membership_requests')
            .update(reqPayload)
            .eq('user_id', params.userId)
            .eq('status', 'pending');
        } catch {}
      }
    }

    invalidateActiveMembersCache();
    return { success: true };
  },
};
