import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../src/auth/AuthProvider';
import { authService } from '../src/services/authService';
import { membershipService } from '../src/services/membershipService';
import { Page } from '../App';
import CameraModal from '../components/CameraModal';
import {
  User,
  Mail,
  Award,
  Calendar,
  CheckCircle2,
  LogOut,
  ArrowRight,
  Clock,
  Phone,
  Camera,
  Upload,
  Save,
  Lock,
  GraduationCap,
  FileText,
  Trash2,
  AlertCircle,
  Loader2,
  ShieldCheck,
} from 'lucide-react';

interface UserProfilePageProps {
  onNavigate: (page: Page) => void;
  onLogout: () => void;
}

export const UserProfilePage: React.FC<UserProfilePageProps> = ({ onNavigate, onLogout }) => {
  const {
    user,
    profile,
    membership,
    membershipRequest,
    isAdmin,
    isMember,
    loading,
    isAuthenticated,
    refreshAuth,
  } = useAuth();

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [qualification, setQualification] = useState('');
  const [reasonToJoin, setReasonToJoin] = useState('');
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);

  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [savingDetails, setSavingDetails] = useState(false);
  const [detailsSuccess, setDetailsSuccess] = useState<string | null>(null);
  const [detailsError, setDetailsError] = useState<string | null>(null);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    const meta = user.user_metadata || {};
    const resolvedName =
      profile?.full_name ||
      membership?.full_name ||
      meta.full_name ||
      meta.name ||
      user.email?.split('@')[0] ||
      '';
    const resolvedPhoto =
      membership?.photo_url ||
      profile?.photo_url ||
      membershipRequest?.photo_url ||
      meta.photo_url ||
      null;
    const resolvedPhone =
      membership?.phone ||
      profile?.phone ||
      membershipRequest?.phone ||
      meta.phone ||
      '';
    const rawDob =
      membership?.date_of_birth ||
      profile?.date_of_birth ||
      membershipRequest?.date_of_birth ||
      meta.date_of_birth ||
      '';
    const resolvedDob = rawDob ? String(rawDob).split('T')[0] : '';
    const resolvedQual =
      membership?.qualification ||
      profile?.qualification ||
      membershipRequest?.qualification ||
      meta.qualification ||
      '';
    const resolvedReason =
      membership?.reason_to_join ||
      profile?.reason_to_join ||
      membershipRequest?.reason_to_join ||
      meta.reason_to_join ||
      '';

    setFullName(resolvedName);
    setPhotoUrl(resolvedPhoto);
    setPhone(resolvedPhone);
    setDateOfBirth(resolvedDob);
    setQualification(resolvedQual);
    setReasonToJoin(resolvedReason);
  }, [user, profile, membership, membershipRequest]);

  if (loading) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-orange-500 border-t-transparent"></div>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center">
        <h2 className="text-2xl font-black text-gray-900 mb-4">Sign In Required</h2>
        <p className="text-gray-600 mb-6">Please log in to view and edit your account details.</p>
        <button
          onClick={() => onNavigate('login')}
          className="px-6 py-3 bg-orange-600 text-white font-bold rounded-xl"
        >
          Sign In
        </button>
      </div>
    );
  }

  const displayName =
    fullName.trim() ||
    profile?.full_name ||
    user.user_metadata?.full_name ||
    user.email?.split('@')[0] ||
    'User';
  const email = profile?.email || user.email || '';

  const handlePhotoUpload = async (fileOrBlob: File | Blob) => {
    if (!user) return;
    setUploadingPhoto(true);
    setDetailsError(null);
    setDetailsSuccess(null);
    try {
      const uploadedUrl = await membershipService.uploadMembershipPhoto(user.id, fileOrBlob);
      setPhotoUrl(uploadedUrl);

      // Persist photo immediately so user never loses an uploaded photo
      await authService.updateMyAccountDetails({
        userId: user.id,
        fullName: displayName,
        photoUrl: uploadedUrl,
      });
      await refreshAuth();
      setDetailsSuccess('Profile photo updated and saved to your account.');
    } catch (err: any) {
      setDetailsError(err?.message || 'Could not upload photo. Please try a smaller JPG or PNG image.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await handlePhotoUpload(file);
  };

  const handleRemovePhoto = async () => {
    if (!user) return;
    setUploadingPhoto(true);
    setDetailsError(null);
    setDetailsSuccess(null);
    try {
      setPhotoUrl(null);
      await authService.updateMyAccountDetails({
        userId: user.id,
        fullName: displayName,
        photoUrl: null,
      });
      await refreshAuth();
      setDetailsSuccess('Profile photo removed.');
    } catch (err: any) {
      setDetailsError(err?.message || 'Could not remove photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSaveAccountDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setDetailsError(null);
    setDetailsSuccess(null);

    if (!fullName.trim()) {
      setDetailsError('Please enter your full name.');
      return;
    }

    setSavingDetails(true);
    try {
      await authService.updateMyAccountDetails({
        userId: user.id,
        fullName: fullName.trim(),
        photoUrl,
        phone,
        dateOfBirth,
        qualification,
        reasonToJoin,
      });
      await refreshAuth();
      setDetailsSuccess('Your account details have been updated and synced across the portal.');
    } catch (err: any) {
      setDetailsError(err?.message || 'Failed to save account changes. Please try again.');
    } finally {
      setSavingDetails(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (newPassword.length < 6) {
      setPasswordError('Password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Passwords do not match.');
      return;
    }

    setSavingPassword(true);
    try {
      await authService.updatePassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSuccess('Your password has been updated.');
    } catch (err: any) {
      setPasswordError(err?.message || 'Could not update password. Please try again.');
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-10 space-y-5 sm:space-y-6 animate-fadeIn">
      <CameraModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onCapture={(blob) => handlePhotoUpload(blob)}
      />

      {/* Account Header & Photo Card */}
      <div className="bg-white border border-gray-200 rounded-2xl sm:rounded-3xl p-4 sm:p-8 shadow-sm">
        <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 sm:gap-6">
          {/* Avatar with quick photo actions */}
          <div className="relative flex-shrink-0 group">
            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl sm:rounded-3xl overflow-hidden bg-gradient-to-br from-orange-500 to-amber-600 text-white flex items-center justify-center shadow-lg shadow-orange-500/20 border-4 border-orange-50">
              {photoUrl ? (
                <img
                  src={photoUrl}
                  alt={displayName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-4xl font-black">
                  {displayName.charAt(0).toUpperCase()}
                </span>
              )}
              {uploadingPhoto && (
                <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                  <Loader2 className="w-7 h-7 text-white animate-spin" />
                </div>
              )}
            </div>
          </div>

          <div className="flex-grow text-center sm:text-left space-y-2">
            <div className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-orange-600">
              <User className="w-3.5 h-3.5" />
              <span>User Account & Profile Settings</span>
            </div>

            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <h1 className="text-2xl sm:text-3xl font-black text-gray-950 tracking-tight">
                {displayName}
              </h1>
              {isAdmin && (
                <span className="px-2.5 py-0.5 bg-indigo-100 text-indigo-800 text-[10px] font-black uppercase tracking-wider rounded-full">
                  Administrator
                </span>
              )}
              {isMember && !isAdmin && (
                <span className="px-2.5 py-0.5 bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase tracking-wider rounded-full">
                  Official Member
                </span>
              )}
              {!isMember && !isAdmin && (
                <span className="px-2.5 py-0.5 bg-gray-100 text-gray-700 text-[10px] font-black uppercase tracking-wider rounded-full">
                  Registered User
                </span>
              )}
            </div>

            <p className="text-sm font-bold text-gray-500 flex items-center justify-center sm:justify-start gap-1.5">
              <Mail className="w-4 h-4 text-gray-400" />
              <span>{email}</span>
            </p>

            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-3 pt-1 text-xs text-gray-500">
              <span>
                Status: <span className="font-bold text-emerald-600 uppercase">{profile?.status || 'Active'}</span>
              </span>
              {membership?.membership_number && (
                <span className="font-mono font-bold text-orange-700 bg-orange-50 px-2.5 py-0.5 rounded-lg border border-orange-100">
                  {membership.membership_number}
                </span>
              )}
            </div>

            {/* Photo Upload / Camera Controls */}
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileInputChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingPhoto}
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[42px] px-3.5 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all shadow-sm disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{photoUrl ? 'Change Photo' : 'Upload Photo'}</span>
              </button>
              <button
                type="button"
                disabled={uploadingPhoto}
                onClick={() => setIsCameraOpen(true)}
                className="min-h-[42px] px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Take Photo</span>
              </button>
              {photoUrl && (
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={handleRemovePhoto}
                  className="min-h-[42px] px-3 py-2 bg-red-50 hover:bg-red-100 text-red-700 rounded-xl font-bold text-xs flex items-center gap-1 transition-all disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove</span>
                </button>
              )}
            </div>
          </div>

          <button
            onClick={onLogout}
            className="w-full sm:w-auto min-h-[44px] px-4 py-2 bg-red-50 hover:bg-red-100 text-red-700 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all self-center sm:self-start flex-shrink-0"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* Edit Account & Profile Details Form */}
      <form
        onSubmit={handleSaveAccountDetails}
        className="bg-white border border-gray-200 rounded-2xl sm:rounded-3xl p-4 sm:p-8 shadow-sm space-y-5 sm:space-y-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 pb-4">
          <div>
            <h2 className="text-lg font-black text-gray-950 tracking-tight">
              Edit Account Details
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Update your personal information, photo, and contact details shown across your PHDY account and member card.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full self-start">
            <ShieldCheck className="w-3.5 h-3.5" />
            Verified Account
          </span>
        </div>

        {detailsSuccess && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-start gap-3 text-emerald-900 text-xs font-bold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
            <span>{detailsSuccess}</span>
          </div>
        )}

        {detailsError && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-2xl flex items-start gap-3 text-red-900 text-xs font-bold">
            <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
            <span>{detailsError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          {/* Full Name */}
          <div>
            <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-1.5">
              Full Name *
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Enter your full name"
                className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-semibold text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>
          </div>

          {/* Email (Read-only) */}
          <div>
            <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                value={email}
                readOnly
                className="w-full pl-10 pr-4 py-2.5 bg-gray-100 border border-gray-200 rounded-xl text-sm font-semibold text-gray-500 cursor-not-allowed"
              />
            </div>
          </div>

          {/* Phone Number */}
          <div>
            <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-1.5">
              Mobile Number
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-semibold text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>
          </div>

          {/* Date of Birth */}
          <div>
            <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-1.5">
              Date of Birth
            </label>
            <div className="relative">
              <Calendar className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="date"
                value={dateOfBirth}
                onChange={(e) => setDateOfBirth(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-semibold text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>
          </div>

          {/* Qualification / Occupation */}
          <div className="sm:col-span-2">
            <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-1.5">
              Qualification / Occupation
            </label>
            <div className="relative">
              <GraduationCap className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={qualification}
                onChange={(e) => setQualification(e.target.value)}
                placeholder="e.g., B.Tech Graduate, Farmer, Software Engineer, Student"
                className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-semibold text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>
          </div>

          {/* Reason to Join / Bio */}
          <div className="sm:col-span-2">
            <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-1.5">
              About / Community Contribution Goal
            </label>
            <div className="relative">
              <FileText className="w-4 h-4 text-gray-400 absolute left-3.5 top-3.5" />
              <textarea
                rows={3}
                value={reasonToJoin}
                onChange={(e) => setReasonToJoin(e.target.value)}
                placeholder="Share your skills, interests, or how you contribute to Pedda Harivanam Development Youth..."
                className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={savingDetails || uploadingPhoto}
            className="w-full sm:w-auto min-h-[46px] px-6 py-3 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-black text-xs uppercase tracking-wider shadow-md shadow-orange-200 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {savingDetails ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>{savingDetails ? 'Saving Changes...' : 'Save Account Details'}</span>
          </button>
        </div>
      </form>

      {/* Security & Password Section */}
      <form
        onSubmit={handleChangePassword}
        className="bg-white border border-gray-200 rounded-2xl sm:rounded-3xl p-4 sm:p-8 shadow-sm space-y-5"
      >
        <div className="border-b border-gray-100 pb-4">
          <h2 className="text-lg font-black text-gray-950 tracking-tight flex items-center gap-2">
            <Lock className="w-4 h-4 text-orange-600" />
            <span>Account Password</span>
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Set a new password for your PHDY portal login.
          </p>
        </div>

        {passwordSuccess && (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center gap-2.5 text-emerald-900 text-xs font-bold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
            <span>{passwordSuccess}</span>
          </div>
        )}

        {passwordError && (
          <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl flex items-center gap-2.5 text-red-900 text-xs font-bold">
            <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0" />
            <span>{passwordError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-1.5">
              New Password
            </label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-semibold text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>
          <div>
            <label className="block text-xs font-black text-gray-700 uppercase tracking-wider mb-1.5">
              Confirm New Password
            </label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-semibold text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingPassword || !newPassword}
            className="w-full sm:w-auto min-h-[46px] px-5 py-2.5 bg-gray-900 hover:bg-gray-800 text-white rounded-xl font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {savingPassword ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Lock className="w-4 h-4" />
            )}
            <span>{savingPassword ? 'Updating...' : 'Update Password'}</span>
          </button>
        </div>
      </form>

      {/* Membership Status Action Card */}
      <div className="bg-white border border-gray-200 rounded-3xl p-6 sm:p-8 shadow-sm">
        <h3 className="text-xs font-black text-gray-400 uppercase tracking-wider mb-4">
          Membership Status
        </h3>

        {membership && membership.status === 'active' ? (
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 bg-emerald-500 text-white rounded-2xl flex items-center justify-center shadow-md shadow-emerald-500/20 flex-shrink-0">
                <Award className="w-6 h-6" />
              </div>
              <div>
                <h4 className="font-black text-emerald-950 text-base">
                  Approved PHDY Member
                </h4>
                <p className="text-xs font-bold text-emerald-800 font-mono mt-0.5">
                  ID: {membership.membership_number}
                </p>
              </div>
            </div>

            <button
              onClick={() => onNavigate('my-membership')}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs uppercase tracking-wider rounded-xl shadow-md transition-all flex items-center gap-1.5"
            >
              <span>View ID Card</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        ) : membershipRequest && membershipRequest.status === 'pending' ? (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 bg-amber-500 text-white rounded-2xl flex items-center justify-center shadow-md shadow-amber-500/20 flex-shrink-0">
                <Clock className="w-6 h-6" />
              </div>
              <div>
                <h4 className="font-black text-amber-950 text-base">
                  Application Under Review
                </h4>
                <p className="text-xs text-amber-800 mt-0.5">
                  Submitted on {new Date(membershipRequest.submitted_at).toLocaleDateString()}
                </p>
              </div>
            </div>

            <button
              onClick={() => onNavigate('membership-status')}
              className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs uppercase tracking-wider rounded-xl shadow-md transition-all flex items-center gap-1.5"
            >
              <span>View Status</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="bg-orange-50 border border-orange-200 rounded-2xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h4 className="font-black text-orange-950 text-base">
                Want to become an official PHDY Member?
              </h4>
              <p className="text-xs text-orange-800 mt-1 max-w-md">
                Submit your details to join the official youth association of Pedda Harivanam.
              </p>
            </div>

            <button
              onClick={() => onNavigate('become-member')}
              className="px-5 py-2.5 bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs uppercase tracking-wider rounded-xl shadow-md transition-all flex items-center gap-1.5 flex-shrink-0"
            >
              <span>Become a Member</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Quick Links */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <button
          onClick={() => onNavigate('dashboard')}
          className="p-5 bg-white border border-gray-200 hover:border-orange-300 rounded-2xl text-left transition-all shadow-sm group"
        >
          <h4 className="font-black text-gray-900 group-hover:text-orange-600 transition-colors">
            Main Dashboard
          </h4>
          <p className="text-xs text-gray-500 mt-1">
            Access village map, accounting reports, and overview.
          </p>
        </button>

        <button
          onClick={() => onNavigate('members')}
          className="p-5 bg-white border border-gray-200 hover:border-orange-300 rounded-2xl text-left transition-all shadow-sm group"
        >
          <h4 className="font-black text-gray-900 group-hover:text-orange-600 transition-colors">
            Official Members Directory
          </h4>
          <p className="text-xs text-gray-500 mt-1">
            Browse verified active members of PHDY.
          </p>
        </button>
      </div>
    </div>
  );
};
