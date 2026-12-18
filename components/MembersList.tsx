import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { CheckCircle2, Search, Award, User, RefreshCw } from 'lucide-react';
import { membershipService } from '../src/services/membershipService';
import { OfficialMember } from '../src/services/authService';

export interface DisplayMember {
  id: string;
  membershipNumber: string;
  name: string;
  role: string;
  qualification: string;
  reasonToJoin?: string;
  image: string | null;
  joinedDate: string;
  status: 'active';
}

interface MembersListProps {
  onMembersCountChange?: (count: number) => void;
}

const getInitials = (name: string): string => {
  const parts = String(name || 'PM').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PM';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const MembersList: React.FC<MembersListProps> = ({ onMembersCountChange }) => {
  const [members, setMembers] = useState<DisplayMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const fetchMembers = useCallback(async (forceRefresh = false) => {
    try {
      if (forceRefresh) setRefreshing(true);
      else setLoading(true);

      // Fetch ONLY registered and approved active members from Supabase `members` table
      // (Existing/hardcoded members in AboutConfig.json are intentionally hidden here, not removed)
      let officialApprovedMembers: OfficialMember[] = [];
      try {
        officialApprovedMembers = await membershipService.getActiveMembers(forceRefresh);
      } catch (err) {
        console.warn('[Supabase Members Fetch]:', err);
      }

      const list: DisplayMember[] = officialApprovedMembers
        .filter((m) => Boolean(m.user_id))
        .map((m) => {
          const name = m.full_name?.trim() || 'PHDY Member';
          const rawJoined = m.joined_at || m.approved_at || m.created_at;
          const parsedJoined = rawJoined ? new Date(rawJoined) : null;
          const joinedDate =
            parsedJoined && !Number.isNaN(parsedJoined.getTime())
              ? parsedJoined.toLocaleDateString('en-IN', {
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                })
              : 'Active';

          return {
            id: m.id,
            membershipNumber: m.membership_number,
            name,
            role: m.role?.trim() || 'PHDY Member',
            qualification: m.qualification?.trim() || 'Active Contributor',
            reasonToJoin: m.reason_to_join?.trim() || undefined,
            image: m.photo_url?.trim() || null,
            joinedDate,
            status: 'active' as const,
          };
        });

      setMembers(list);
      onMembersCountChange?.(list.length);
    } catch (err) {
      console.error('Error fetching members:', err);
      onMembersCountChange?.(0);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [onMembersCountChange]);

  useEffect(() => {
    fetchMembers(false);
  }, [fetchMembers]);

  const filteredMembers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return members.filter((m) => {
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.membershipNumber.toLowerCase().includes(q) ||
        m.qualification.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q)
      );
    });
  }, [members, searchTerm]);

  return (
    <div className="max-w-7xl mx-auto px-1 sm:px-6 lg:px-8 py-4 sm:py-8 animate-fadeIn">
      
      {/* Header section */}
      <div className="text-center max-w-3xl mx-auto mb-6 sm:mb-10">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-orange-100 text-orange-800 text-[11px] font-black uppercase tracking-wider mb-3 shadow-sm">
          <Award className="w-4 h-4 text-orange-600" />
          <span>Registered Members Directory</span>
        </div>
        <h2 className="text-2xl sm:text-4xl font-black text-gray-950 tracking-tight">
          Pedda Harivanam Youth Members
        </h2>
        <p className="mt-2 sm:mt-3 text-xs sm:text-base text-gray-600 leading-relaxed">
          Meet the officially registered and approved members driving social progress, education, and development across Pedda Harivanam.
        </p>
      </div>

      {/* Controls: Search & Registered Count */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-4 mb-6 sm:mb-8">
        
        {/* Search Input */}
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by name, ID or qualification..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full min-h-[44px] pl-10 pr-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm sm:text-xs font-bold text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-transparent shadow-sm"
          />
        </div>

        {/* Registered Member Count & Refresh */}
        <div className="flex items-center justify-between sm:justify-end gap-2">
          <div className="flex-1 sm:flex-none text-center px-4 min-h-[44px] flex items-center justify-center bg-white border border-gray-200 rounded-xl text-xs font-bold text-gray-700 shadow-sm tabular-nums">
            Registered Members:&nbsp;<span className="text-orange-600 font-black">{members.length}</span>
          </div>
          <button
            onClick={() => fetchMembers(true)}
            disabled={loading || refreshing}
            title="Refresh directory"
            aria-label="Refresh members directory"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center bg-white hover:bg-orange-50 border border-gray-200 hover:border-orange-200 rounded-xl text-gray-600 hover:text-orange-600 shadow-sm transition-all disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Loading state */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="bg-white rounded-3xl p-4 sm:p-5 border border-gray-100 shadow-sm animate-pulse space-y-4">
              <div className="w-full h-48 bg-gray-200 rounded-2xl"></div>
              <div className="h-4 bg-gray-200 rounded w-3/4"></div>
              <div className="h-3 bg-gray-200 rounded w-1/2"></div>
            </div>
          ))}
        </div>
      ) : filteredMembers.length === 0 ? (
        <div className="bg-white rounded-3xl p-8 sm:p-12 text-center border border-gray-200 max-w-md mx-auto">
          <User className="w-12 h-12 text-gray-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-gray-800">No Registered Members Found</h3>
          <p className="text-xs text-gray-500 mt-1">Approved members who registered through the membership form will appear here.</p>
        </div>
      ) : (
        /* Members Cards Grid */
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
          {filteredMembers.map((member) => {
            const hasValidImage = Boolean(member.image && !failedImages[member.id]);
            return (
              <div 
                key={member.id}
                className="bg-white rounded-3xl overflow-hidden border border-gray-200 hover:border-orange-300 hover:shadow-xl transition-all duration-300 flex flex-col group"
              >
                {/* Photo Area */}
                <div className="relative w-full h-52 sm:h-56 bg-gradient-to-br from-slate-800 via-slate-900 to-orange-950 overflow-hidden flex items-center justify-center">
                  {hasValidImage ? (
                    <img 
                      src={member.image!} 
                      alt={member.name}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      onError={() => setFailedImages((prev) => ({ ...prev, [member.id]: true }))}
                    />
                  ) : (
                    <div className="w-20 h-20 rounded-2xl bg-orange-600/20 border border-orange-400/40 flex items-center justify-center text-orange-200 text-2xl font-black tracking-wider">
                      {getInitials(member.name)}
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent"></div>

                  {/* Membership Badge */}
                  <div className="absolute top-3 left-3">
                    <span className="px-2.5 py-1 bg-white/95 backdrop-blur-md text-orange-950 text-[10px] font-black uppercase tracking-wider rounded-lg shadow-sm font-mono border border-orange-100">
                      {member.membershipNumber}
                    </span>
                  </div>

                  <div className="absolute top-3 right-3">
                    <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-emerald-500 text-white shadow-sm">
                      Registered
                    </span>
                  </div>

                  {/* Bottom title inside image */}
                  <div className="absolute bottom-3 left-3 right-3 text-white">
                    <h3 className="font-black text-base tracking-tight truncate drop-shadow-sm">
                      {member.name}
                    </h3>
                    <p className="text-[11px] text-orange-200 font-bold truncate drop-shadow-sm">
                      {member.role}
                    </p>
                  </div>
                </div>

                {/* Card Details */}
                <div className="p-4 space-y-2.5 flex-grow flex flex-col justify-between">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-gray-500">
                      <span className="font-semibold text-gray-400">Qualification:</span>
                      <span className="font-bold text-gray-800 text-right truncate max-w-[150px]" title={member.qualification}>
                        {member.qualification}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-gray-500">
                      <span className="font-semibold text-gray-400">Joined Date:</span>
                      <span className="font-bold text-gray-700">
                        {member.joinedDate}
                      </span>
                    </div>
                    {member.reasonToJoin && (
                      <p className="text-[11px] text-gray-500 line-clamp-2 pt-1 border-t border-gray-50 italic" title={member.reasonToJoin}>
                        "{member.reasonToJoin}"
                      </p>
                    )}
                  </div>

                  <div className="pt-2 border-t border-gray-100 flex items-center justify-between text-[10px] text-emerald-700 font-bold">
                    <span className="flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Verified Member</span>
                    </span>
                    <span className="text-gray-400">Pedda Harivanam</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default MembersList;
