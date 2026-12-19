import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../src/auth/AuthProvider';
import { LoggedInUser, Page } from '../App';
import {
  downloadWorksSupabaseCSV,
  downloadWorksSupabaseExcel,
  normalizeWorksList,
  toSupabaseWorkExportRows,
} from '../src/utils/ourWorksExport';
import { ourWorksService, readWorksCache, WorkRecord } from '../src/services/ourWorksService';
import { 
  Award, 
  Clock, 
  XCircle, 
  UserCheck, 
  ArrowRight, 
  ShieldCheck, 
  FileText, 
  CheckCircle2,
  Sparkles,
  UserCog,
  Briefcase,
  Download,
  FileSpreadsheet,
  Table2,
  LayoutGrid,
  Image as ImageIcon,
  Video,
  Calendar
} from 'lucide-react';

interface DashboardPageProps {
  loggedInUser?: LoggedInUser | null;
  onNavigate: (page: Page) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({ loggedInUser, onNavigate }) => {
  const { user, profile, membership, membershipRequest, isAdmin } = useAuth();
  const [worksViewMode, setWorksViewMode] = useState<'cards' | 'table'>('cards');

  const [rawWorks, setRawWorks] = useState<WorkRecord[]>(() => readWorksCache());

  useEffect(() => {
    let active = true;
    ourWorksService
      .getWorks()
      .then((res) => {
        if (active && res.works.length > 0) {
          setRawWorks(res.works);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const worksRows = useMemo(() => normalizeWorksList(rawWorks), [rawWorks]);

  const supabaseExportRows = useMemo(() => toSupabaseWorkExportRows(worksRows), [worksRows]);

  const handleExportWorksCSV = () => {
    if (!isAdmin) return;
    downloadWorksSupabaseCSV(supabaseExportRows);
  };

  const handleExportWorksExcel = () => {
    if (!isAdmin) return;
    downloadWorksSupabaseExcel(supabaseExportRows);
  };

  const displayName = profile?.full_name || user?.user_metadata?.full_name || loggedInUser?.email?.split('@')[0] || 'Member';
  const avatarUrl =
    membership?.photo_url ||
    profile?.photo_url ||
    membershipRequest?.photo_url ||
    user?.user_metadata?.photo_url ||
    null;

  return (
    <div className="min-h-screen bg-slate-50 pt-4 sm:pt-6 pb-10 sm:pb-16">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        
        {/* Welcome Banner */}
        <div className="bg-gradient-to-r from-orange-600 via-amber-600 to-orange-700 rounded-2xl sm:rounded-3xl p-5 sm:p-8 text-white shadow-xl shadow-orange-600/10 mb-6 sm:mb-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 sm:gap-6">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/20 backdrop-blur-md text-white text-[11px] font-black uppercase tracking-wider mb-2">
              <Sparkles className="w-3.5 h-3.5 text-amber-200" />
              <span>PHDY Member Portal</span>
            </div>
            <h1 className="text-xl sm:text-3xl font-black tracking-tight">
              Welcome back, {displayName}!
            </h1>
            <p className="text-orange-100 text-xs sm:text-sm mt-1 max-w-xl">
              Access village analytics, GIS mapping, gram panchayat accounting, and official membership services.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row flex-wrap gap-2.5 w-full md:w-auto">
            {isAdmin && (
              <button
                onClick={() => onNavigate('admin')}
                className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 bg-white text-orange-900 rounded-xl font-black text-xs uppercase tracking-wider shadow-md hover:bg-orange-50 transition-all flex items-center justify-center gap-1.5"
              >
                <ShieldCheck className="w-4 h-4 text-orange-600" />
                <span>Admin Portal</span>
              </button>
            )}
            <button
              onClick={() => onNavigate('profile')}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 bg-black/25 hover:bg-black/35 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all border border-white/25"
            >
              {avatarUrl ? (
                <img src={avatarUrl} alt={displayName} className="w-5 h-5 rounded-full object-cover border border-white/70" />
              ) : (
                <UserCog className="w-4 h-4" />
              )}
              <span>My Account &amp; Edit Details</span>
            </button>
          </div>
        </div>

        {/* SECTION 7: DYNAMIC MEMBERSHIP STATUS CARD */}
        <div className="mb-8 sm:mb-10">
          {membership && membership.status === 'active' ? (
            /* APPROVED MEMBER CARD */
            <div className="bg-white border-2 border-emerald-300 rounded-2xl sm:rounded-3xl p-5 sm:p-8 shadow-lg shadow-emerald-500/5 relative overflow-hidden">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
                <div className="flex items-start gap-3.5 sm:gap-4">
                  <div className="w-12 h-12 sm:w-14 sm:h-14 bg-emerald-100 text-emerald-600 rounded-2xl flex items-center justify-center shadow-inner flex-shrink-0">
                    <Award className="w-7 h-7 sm:w-8 sm:h-8" />
                  </div>
                  <div>
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase tracking-wider mb-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Status: Active</span>
                    </div>
                    <h3 className="text-lg sm:text-xl font-black text-gray-950 tracking-tight">
                      Official PHDY Member
                    </h3>
                    <p className="text-xs font-mono font-bold text-emerald-800 mt-0.5">
                      Membership No: {membership.membership_number}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5 w-full sm:w-auto">
                  <button
                    onClick={() => onNavigate('my-membership')}
                    className="w-full sm:w-auto min-h-[44px] px-6 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-xs uppercase tracking-wider shadow-md shadow-emerald-200 transition-all flex items-center justify-center gap-2"
                  >
                    <span>View My Membership</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => onNavigate('internal')}
                    className="w-full sm:w-auto min-h-[44px] px-5 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-bold text-xs transition-all flex items-center justify-center"
                  >
                    Internal Portal
                  </button>
                </div>
              </div>
            </div>
          ) : membershipRequest && membershipRequest.status === 'pending' ? (
            /* PENDING APPLICATION CARD */
            <div className="bg-white border-2 border-amber-300 rounded-3xl p-6 sm:p-8 shadow-lg shadow-amber-500/5 relative overflow-hidden">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
                <div className="flex items-start gap-4">
                  <div className="w-14 h-14 bg-amber-100 text-amber-600 rounded-2xl flex items-center justify-center shadow-inner flex-shrink-0">
                    <Clock className="w-8 h-8 animate-pulse" />
                  </div>
                  <div>
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black uppercase tracking-wider mb-1">
                      <Clock className="w-3.5 h-3.5" />
                      <span>Status: Pending</span>
                    </div>
                    <h3 className="text-xl font-black text-gray-950 tracking-tight">
                      Membership Application Under Review
                    </h3>
                    <p className="text-xs text-gray-600 mt-1">
                      Your application submitted on {new Date(membershipRequest.submitted_at).toLocaleDateString()} is currently under review by our administrators.
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => onNavigate('membership-status')}
                  className="w-full sm:w-auto px-6 py-3 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-black text-xs uppercase tracking-wider shadow-md shadow-amber-200 transition-all flex items-center justify-center gap-2 flex-shrink-0"
                >
                  <span>View Application</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : membershipRequest && membershipRequest.status === 'rejected' ? (
            /* REJECTED APPLICATION CARD */
            <div className="bg-white border-2 border-red-300 rounded-3xl p-6 sm:p-8 shadow-lg shadow-red-500/5 relative overflow-hidden">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
                <div className="flex items-start gap-4">
                  <div className="w-14 h-14 bg-red-100 text-red-600 rounded-2xl flex items-center justify-center shadow-inner flex-shrink-0">
                    <XCircle className="w-8 h-8" />
                  </div>
                  <div>
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-100 text-red-800 text-[10px] font-black uppercase tracking-wider mb-1">
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Status: Rejected</span>
                    </div>
                    <h3 className="text-xl font-black text-gray-950 tracking-tight">
                      Membership Application Was Not Approved
                    </h3>
                    {membershipRequest.admin_remarks && (
                      <p className="text-xs text-red-800 italic mt-1 bg-red-50 p-2.5 rounded-xl border border-red-100">
                        Remarks: "{membershipRequest.admin_remarks}"
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-3 w-full sm:w-auto">
                  <button
                    onClick={() => onNavigate('become-member')}
                    className="w-full sm:w-auto px-6 py-3 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-black text-xs uppercase tracking-wider shadow-md shadow-orange-200 transition-all flex items-center justify-center gap-2"
                  >
                    <span>Apply Again</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => onNavigate('membership-status')}
                    className="w-full sm:w-auto px-5 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-bold text-xs transition-all"
                  >
                    View Status
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* BECOME A MEMBER PROMPT CARD FOR STANDARD USERS */
            <div className="bg-gradient-to-r from-orange-50 via-amber-50 to-orange-50 border-2 border-orange-200 rounded-3xl p-6 sm:p-8 shadow-md">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
                <div className="flex items-start gap-4">
                  <div className="w-14 h-14 bg-orange-500 text-white rounded-2xl flex items-center justify-center shadow-lg shadow-orange-500/20 flex-shrink-0">
                    <UserCheck className="w-8 h-8" />
                  </div>
                  <div>
                    <h3 className="text-xl font-black text-gray-950 tracking-tight">
                      Become a PHDY Member
                    </h3>
                    <p className="text-xs text-gray-600 mt-1 max-w-md">
                      Want to officially join PHDY? Submit your application to receive an official digital membership ID and participate in youth governance.
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => onNavigate('become-member')}
                  className="w-full sm:w-auto px-7 py-3.5 bg-orange-600 hover:bg-orange-700 text-white rounded-2xl font-black text-xs uppercase tracking-wider shadow-lg shadow-orange-500/20 transition-all flex items-center justify-center gap-2 flex-shrink-0"
                >
                  <span>Become a Member</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* OUR WORKS SECTION */}
        <section className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-4 sm:p-6 lg:p-8 shadow-sm">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-100">
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-orange-600 mb-1">
                <Briefcase className="w-3.5 h-3.5" />
                <span>PHDY Initiatives</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                Our Works ({worksRows.length})
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                Community development activities, governance initiatives, and infrastructure works completed by PHDY.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && (
                <>
                  <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1">
                    <button
                      type="button"
                      onClick={() => setWorksViewMode('cards')}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors ${
                        worksViewMode === 'cards'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      <span>Cards</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setWorksViewMode('table')}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors ${
                        worksViewMode === 'table'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Table2 className="w-3.5 h-3.5" />
                      <span>Supabase Table</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleExportWorksCSV}
                    className="min-h-[40px] px-3.5 py-2 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export CSV (Supabase)</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleExportWorksExcel}
                    className="min-h-[40px] px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Export Excel</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => onNavigate('ourworks')}
                className="min-h-[40px] px-3.5 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors"
              >
                <span>Open Full Page</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {worksViewMode === 'table' && isAdmin ? (
            <div className="mt-5 overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-mono">
                  <tr>
                    <th className="px-3 py-2.5 font-bold whitespace-nowrap">legacy_work_id</th>
                    <th className="px-3 py-2.5 font-bold whitespace-nowrap">project_code</th>
                    <th className="px-3 py-2.5 font-bold whitespace-nowrap">title</th>
                    <th className="px-3 py-2.5 font-bold whitespace-nowrap">description</th>
                    <th className="px-3 py-2.5 font-bold whitespace-nowrap">work_date</th>
                    <th className="px-3 py-2.5 font-bold whitespace-nowrap">photos</th>
                    <th className="px-3 py-2.5 font-bold whitespace-nowrap">videos</th>
                    <th className="px-3 py-2.5 font-bold whitespace-nowrap">documents</th>
                    <th className="px-3 py-2.5 font-bold whitespace-nowrap">status</th>
                    <th className="px-3 py-2.5 font-bold whitespace-nowrap">is_published</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {supabaseExportRows.map((row) => (
                    <tr key={row.legacy_work_id} className="hover:bg-slate-50 align-top">
                      <td className="px-3 py-2.5 font-mono text-slate-700 whitespace-nowrap">{row.legacy_work_id}</td>
                      <td className="px-3 py-2.5 font-mono text-slate-700 whitespace-nowrap">{row.project_code}</td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900 min-w-[200px]">{row.title}</td>
                      <td className="px-3 py-2.5 text-slate-600 min-w-[260px] max-w-sm">
                        <p className="line-clamp-3">{row.description}</p>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                        {row.work_date || '—'}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600 max-w-[180px] truncate" title={row.photos}>
                        {row.photos}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600 max-w-[140px] truncate" title={row.videos}>
                        {row.videos}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600 max-w-[180px] truncate" title={row.documents}>
                        {row.documents}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-emerald-700 whitespace-nowrap">{row.status}</td>
                      <td className="px-3 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                        {String(row.is_published)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {worksRows.map((work) => (
                <article
                  key={work.id}
                  onClick={() => onNavigate('ourworks')}
                  className="cursor-pointer rounded-2xl border border-slate-200 bg-slate-50/40 hover:bg-white hover:border-orange-300 hover:shadow-md transition-all overflow-hidden flex flex-col"
                >
                  <div className="h-40 bg-orange-50 relative overflow-hidden">
                    {work.photos[0] ? (
                      <img
                        src={work.photos[0]}
                        alt={work.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-orange-300">
                        <ImageIcon className="w-10 h-10" />
                      </div>
                    )}
                    <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-md bg-slate-900/80 text-white text-[10px] font-mono font-bold">
                        #{work.id}
                      </span>
                      {work.display_date && (
                        <span className="px-2 py-0.5 rounded-md bg-orange-600 text-white text-[10px] font-bold flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          {work.display_date}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="p-4 flex-1 flex flex-col">
                    <h3 className="text-sm font-bold text-slate-900 line-clamp-2">{work.title}</h3>
                    <p className="text-xs text-slate-600 mt-1.5 line-clamp-3 flex-1">{work.description}</p>
                    <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                      <div className="flex items-center gap-3">
                        <span className="inline-flex items-center gap-1">
                          <ImageIcon className="w-3.5 h-3.5 text-slate-400" />
                          {work.photos.length}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Video className="w-3.5 h-3.5 text-slate-400" />
                          {work.videos.length}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <FileText className="w-3.5 h-3.5 text-slate-400" />
                          {work.documents.length}
                        </span>
                      </div>
                      <span className="font-semibold text-orange-600">View Details</span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
