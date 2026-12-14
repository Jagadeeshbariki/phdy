import React from 'react';
import { Award, ShieldCheck, User } from 'lucide-react';
import {
  MemberIdCardData,
  PHDY_LOGO_URL,
  formatCardDate,
  formatMemberRole,
} from '../utils/memberIdCardGenerator';

interface MemberIdCardProps {
  data: MemberIdCardData;
}

export const MemberIdCard: React.FC<MemberIdCardProps> = ({ data }) => {
  const roleLabel = formatMemberRole(data.role);
  const joinedFormatted = formatCardDate(data.joinedDate) || 'Active Member';
  const approvedFormatted =
    formatCardDate(data.approvedDate) || formatCardDate(data.joinedDate) || 'Verified';
  const dobFormatted = formatCardDate(data.dateOfBirth);
  const statusLabel = (data.status || 'Active').toUpperCase();

  return (
    <div className="bg-gradient-to-br from-slate-900 via-slate-800 to-orange-950 rounded-3xl text-white shadow-2xl relative overflow-hidden border border-slate-700">
      {/* Top Orange Accent Bar */}
      <div className="h-1.5 w-full bg-gradient-to-r from-orange-500 via-amber-400 to-orange-600" />

      <div className="p-6 sm:p-8 relative">
        {/* Decorative background watermark */}
        <div className="absolute -right-16 -bottom-16 opacity-10 pointer-events-none">
          <Award className="w-80 h-80 text-orange-500" />
        </div>

        {/* Card Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-700/60 pb-5 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-white rounded-2xl flex items-center justify-center p-1 shadow-md flex-shrink-0">
              <img
                src={PHDY_LOGO_URL}
                alt="PHDY"
                className="w-10 h-10 object-contain"
              />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black tracking-tight text-white leading-tight">
                Pedda Harivanam Development Youth
              </h2>
              <p className="text-[11px] font-bold text-orange-400 uppercase tracking-widest">
                Official Digital Member Card
              </p>
            </div>
          </div>

          <div className="text-right flex-shrink-0">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-black uppercase tracking-widest rounded-full">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              {statusLabel}
            </span>
          </div>
        </div>

        {/* Card Content */}
        <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6">
          {/* Left Column: Member Photo & Membership Number */}
          <div className="flex flex-col items-center gap-3 flex-shrink-0">
            <div className="relative w-32 h-36 rounded-2xl overflow-hidden bg-slate-800 border-2 border-orange-500/50 shadow-xl flex items-center justify-center">
              {data.photoUrl ? (
                <img
                  src={data.photoUrl}
                  alt={data.fullName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <User className="w-16 h-16 text-slate-500" />
              )}
            </div>

            <div className="w-32 px-2 py-2 rounded-xl bg-slate-950/70 border border-orange-500/30 text-center">
              <span className="text-[9px] font-bold uppercase tracking-widest text-orange-400 block">
                Membership No.
              </span>
              <span className="text-xs font-black font-mono tracking-wider text-white break-all">
                {data.membershipNumber || 'PHDY-MEMBER'}
              </span>
            </div>
          </div>

          {/* Right Column: Member Identity, Role & Dates */}
          <div className="flex-grow space-y-4 text-center sm:text-left w-full">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 block">
                Member Full Name
              </span>
              <h3 className="text-xl sm:text-2xl font-black text-white tracking-tight mt-0.5">
                {data.fullName}
              </h3>

              {/* Role Badge */}
              <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-orange-500/20 border border-orange-400/40 text-orange-200 text-[11px] font-black uppercase tracking-wider">
                <ShieldCheck className="w-3.5 h-3.5 text-orange-400" />
                <span>Role: {roleLabel}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-3 pt-3 border-t border-slate-700/70">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-orange-400 block">
                  Member Role
                </span>
                <span className="text-xs font-bold text-white">
                  {roleLabel}
                </span>
              </div>

              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 block">
                  Joined Date
                </span>
                <span className="text-xs font-bold text-slate-200">
                  {joinedFormatted}
                </span>
              </div>

              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 block">
                  Approved Date
                </span>
                <span className="text-xs font-bold text-slate-200">
                  {approvedFormatted}
                </span>
              </div>

              {dobFormatted && (
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 block">
                    Date of Birth
                  </span>
                  <span className="text-xs font-bold text-slate-200">
                    {dobFormatted}
                  </span>
                </div>
              )}

              {data.qualification && (
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 block">
                    Qualification
                  </span>
                  <span className="text-xs font-bold text-slate-200">
                    {data.qualification}
                  </span>
                </div>
              )}

              {data.phone && (
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 block">
                    Phone
                  </span>
                  <span className="text-xs font-bold text-slate-200">
                    {data.phone}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Card Footer */}
        <div className="mt-6 pt-4 border-t border-slate-700/70 flex items-center justify-between text-[11px] text-slate-400">
          <span>Pedda Harivanam Village, Adoni Mandal, Kurnool Dist.</span>
          <span className="font-mono text-orange-400/90 font-bold">phdy.org</span>
        </div>
      </div>
    </div>
  );
};
