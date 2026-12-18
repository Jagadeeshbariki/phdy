import React, { useState } from 'react';
import { useAuth } from '../src/auth/AuthProvider';
import { Page } from '../App';
import { 
  Award, 
  CheckCircle2, 
  ArrowRight,
  Download,
  UserCog
} from 'lucide-react';
import { MemberIdCard } from '../components/MemberIdCard';
import {
  MemberIdCardData,
  downloadMemberIdCardPng,
  formatMemberRole,
} from '../utils/memberIdCardGenerator';

interface MyMembershipPageProps {
  onNavigate: (page: Page) => void;
}

export const MyMembershipPage: React.FC<MyMembershipPageProps> = ({ onNavigate }) => {
  const { user, profile, membership, membershipRequest, isAdmin, loading, isAuthenticated } = useAuth();
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-orange-500 border-t-transparent"></div>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <h2 className="text-2xl font-black text-gray-900 mb-4">Authentication Required</h2>
        <p className="text-gray-600 mb-6">Please log in to access your official membership details.</p>
        <button
          onClick={() => onNavigate('login')}
          className="px-6 py-3 bg-orange-600 text-white font-bold rounded-xl"
        >
          Sign In
        </button>
      </div>
    );
  }

  if (!membership || membership.status !== 'active') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="w-16 h-16 bg-amber-100 text-amber-600 rounded-3xl flex items-center justify-center mx-auto mb-4">
          <Award className="w-8 h-8" />
        </div>
        <h2 className="text-2xl font-black text-gray-900 mb-2">No Active Membership</h2>
        <p className="text-gray-600 mb-6">You are registered as a standard user. Apply for official PHDY membership to unlock full member features.</p>
        <button
          onClick={() => onNavigate('become-member')}
          className="px-6 py-3 bg-orange-600 text-white font-bold rounded-xl shadow-lg shadow-orange-200"
        >
          Apply for Membership
        </button>
      </div>
    );
  }

  const fullName = membership.full_name || profile?.full_name || 'PHDY Member';
  const rawRole =
    (membership as any)?.role ||
    (profile as any)?.role ||
    user?.user_metadata?.role ||
    'PHDY Member';

  const cardData: MemberIdCardData = {
    fullName,
    role: formatMemberRole(rawRole, isAdmin),
    membershipNumber: membership.membership_number || 'PHDY-MEMBER',
    status: membership.status || 'Active',
    photoUrl:
      membership.photo_url ||
      profile?.photo_url ||
      membershipRequest?.photo_url ||
      user?.user_metadata?.photo_url ||
      null,
    joinedDate:
      membership.joined_at ||
      membershipRequest?.submitted_at ||
      membership.created_at ||
      null,
    approvedDate:
      membership.approved_at ||
      membershipRequest?.reviewed_at ||
      membership.joined_at ||
      null,
    dateOfBirth:
      membership.date_of_birth ||
      profile?.date_of_birth ||
      membershipRequest?.date_of_birth ||
      null,
    qualification:
      membership.qualification ||
      profile?.qualification ||
      membershipRequest?.qualification ||
      null,
    phone:
      membership.phone ||
      profile?.phone ||
      membershipRequest?.phone ||
      null,
  };

  const handleDownloadCard = async () => {
    setIsDownloading(true);
    setDownloadError(null);
    try {
      await downloadMemberIdCardPng(cardData);
    } catch (e) {
      console.error('Download card error:', e);
      setDownloadError('Could not generate the ID card image. Please try again.');
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-10">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6 sm:mb-8">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-black uppercase tracking-wider mb-2">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Verified Official Member</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-gray-950 tracking-tight">
            My PHDY Membership
          </h1>
        </div>
        
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full sm:w-auto">
          <button
            onClick={() => onNavigate('profile')}
            className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 bg-white hover:bg-orange-50 text-gray-800 border border-gray-200 hover:border-orange-200 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all"
          >
            <UserCog className="w-4 h-4 text-orange-600" />
            <span>Edit Account &amp; Photo</span>
          </button>

          <button
            onClick={handleDownloadCard}
            disabled={isDownloading}
            className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-orange-200 transition-all disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>{isDownloading ? 'Generating PNG...' : 'Download ID Card (PNG)'}</span>
          </button>
        </div>
      </div>

      {downloadError && (
        <div className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-bold text-red-700">
          {downloadError}
        </div>
      )}

      {/* Official Digital Membership Card */}
      <div className="mb-8">
        <MemberIdCard data={cardData} />
      </div>

      {/* Quick Navigation Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div 
          onClick={() => onNavigate('members')}
          className="bg-white border border-gray-200 hover:border-orange-300 rounded-2xl p-5 cursor-pointer transition-all shadow-sm group"
        >
          <div className="flex items-center justify-between">
            <h4 className="font-black text-gray-900 group-hover:text-orange-600 transition-colors">
              Members Directory
            </h4>
            <ArrowRight className="w-4 h-4 text-gray-400 group-hover:text-orange-600 group-hover:translate-x-1 transition-all" />
          </div>
          <p className="text-xs text-gray-500 mt-1">
            Browse other approved PHDY members in our community.
          </p>
        </div>

        <div 
          onClick={() => onNavigate('internal')}
          className="bg-white border border-gray-200 hover:border-orange-300 rounded-2xl p-5 cursor-pointer transition-all shadow-sm group"
        >
          <div className="flex items-center justify-between">
            <h4 className="font-black text-gray-900 group-hover:text-orange-600 transition-colors">
              PHDY Internal Portal
            </h4>
            <ArrowRight className="w-4 h-4 text-gray-400 group-hover:text-orange-600 group-hover:translate-x-1 transition-all" />
          </div>
          <p className="text-xs text-gray-500 mt-1">
            Access internal youth association treasury, documents & meetings.
          </p>
        </div>
      </div>
    </div>
  );
};
