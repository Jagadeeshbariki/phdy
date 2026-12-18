import React, { useState, useEffect } from 'react';
import { useAuth } from '../src/auth/AuthProvider';
import { Page, LoggedInUser } from '../App';
import { PWAInstallButton } from './PWAInstallButton';
import { Award, ShieldCheck, User, LogOut, FileText } from 'lucide-react';

interface NavbarProps {
  currentPage: string;
  onNavClick: (page: Page) => void;
  loggedInUser?: LoggedInUser | null;
  onLogout?: () => void;
}

const Navbar: React.FC<NavbarProps> = ({ currentPage, onNavClick, onLogout }) => {
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const { user, profile, membership, membershipRequest, isAdmin, isMember, logout } = useAuth();

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 20);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const handleSignOut = async () => {
    if (onLogout) onLogout();
    await logout();
    onNavClick('home');
    setIsMenuOpen(false);
  };

  const displayName = profile?.full_name || user?.user_metadata?.full_name || user?.email?.split('@')[0] || '';
  const avatarUrl =
    membership?.photo_url ||
    profile?.photo_url ||
    membershipRequest?.photo_url ||
    user?.user_metadata?.photo_url ||
    null;

  // Construct dynamic navigation items:
  // 1. Not Logged In: Home, Village Map, Members, Accounting, Contact Us
  // 2. Normal User: Home, Dashboard, Profile, Members, (Become PHDY Member or Membership Status), Village Map, Accounting, Contact Us
  // 3. Approved Member: Home, Dashboard, Profile, Members, My Membership, Village Map, Accounting, PHDY Internal, Contact Us
  // 4. Admin: All above + Admin Portal
  const navItems: { id: Page; label: string }[] = [];

  if (!user) {
    // 1. Unregistered users: Home, Village Map, Contact Us only
    navItems.push({ id: 'home', label: 'Home' });
    navItems.push({ id: 'villagemap', label: 'Village Map' });
    navItems.push({ id: 'contact', label: 'Contact Us' });
  } else if (isAdmin) {
    // 4. Admin: Show all sections
    navItems.push({ id: 'home', label: 'Home' });
    navItems.push({ id: 'dashboard', label: 'Dashboard' });
    navItems.push({ id: 'members', label: 'Members' });
    navItems.push({ id: 'villagemap', label: 'Village Map' });
    navItems.push({ id: 'ourworks', label: 'Our Works' });
    navItems.push({ id: 'accounting', label: 'Accounting' });
    navItems.push({ id: 'finance', label: 'Finance' });
    navItems.push({ id: 'my-membership', label: 'My Membership' });
    navItems.push({ id: 'internal', label: 'PHDY Internal' });
    navItems.push({ id: 'admin', label: 'Admin Portal' });
    navItems.push({ id: 'contact', label: 'Contact Us' });
  } else if (isMember) {
    // 3. PHDY Member: Home, Members, Village Map, Accounting, Finance, My Membership, PHDY Internal, Contact Us
    navItems.push({ id: 'home', label: 'Home' });
    navItems.push({ id: 'dashboard', label: 'Dashboard' });
    navItems.push({ id: 'members', label: 'Members' });
    navItems.push({ id: 'villagemap', label: 'Village Map' });
    navItems.push({ id: 'ourworks', label: 'Our Works' });
    navItems.push({ id: 'accounting', label: 'Accounting' });
    navItems.push({ id: 'finance', label: 'Finance' });
    navItems.push({ id: 'my-membership', label: 'My Membership' });
    navItems.push({ id: 'internal', label: 'PHDY Internal' });
    navItems.push({ id: 'contact', label: 'Contact Us' });
  } else {
    // 2. Registered user: Home, Members, Village Map, Accounting, Become Member, Contact Us
    navItems.push({ id: 'home', label: 'Home' });
    navItems.push({ id: 'dashboard', label: 'Dashboard' });
    navItems.push({ id: 'members', label: 'Members' });
    navItems.push({ id: 'villagemap', label: 'Village Map' });
    navItems.push({ id: 'ourworks', label: 'Our Works' });
    navItems.push({ id: 'accounting', label: 'Accounting' });
    
    if (membershipRequest && (membershipRequest.status === 'pending' || membershipRequest.status === 'rejected' || membershipRequest.status === 'Pending' || membershipRequest.status === 'Rejected')) {
      navItems.push({ id: 'membership-status', label: 'Membership Status' });
    } else {
      navItems.push({ id: 'become-member', label: 'Become Member' });
    }

    navItems.push({ id: 'contact', label: 'Contact Us' });
  }

  const handleMobileNavClick = (page: Page) => {
    onNavClick(page);
    setIsMenuOpen(false);
  };

  return (
    <nav className={`fixed w-full z-50 transition-all duration-300 pt-safe ${isScrolled || isMenuOpen ? 'bg-white shadow-md py-2 lg:py-3' : 'bg-white/95 backdrop-blur-md py-2 lg:py-4'}`}>
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 flex justify-between items-center h-[36px] lg:h-auto">
        
        {/* Brand Logo */}
        <div 
          className="flex items-center space-x-2.5 cursor-pointer group min-h-[44px]" 
          onClick={() => handleMobileNavClick('home' as Page)}
        >
          <div className="w-8 h-8 lg:w-10 lg:h-10 bg-white rounded-xl flex items-center justify-center shadow-md border border-orange-50 overflow-hidden transition-transform group-hover:scale-105">
            <img 
              src="https://res.cloudinary.com/dbohmpxko/image/upload/v1729417549/LogoWithoutBG_qzoqus.png" 
              alt="PHDY Logo" 
              className="w-6 h-6 lg:w-8 lg:h-8 object-contain"
            />
          </div>
          <span className="text-xl lg:text-2xl font-black text-orange-600 tracking-tighter">PHDY</span>
        </div>
        
        {/* Desktop Navigation Links */}
        <div className="hidden lg:flex items-center space-x-0.5">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => onNavClick(item.id as Page)}
              className={`px-3 py-2 rounded-xl font-bold text-[11px] transition-all duration-200 whitespace-nowrap ${
                currentPage === item.id 
                ? 'text-orange-700 bg-orange-50 font-black shadow-sm' 
                : 'text-gray-600 hover:text-orange-600 hover:bg-orange-50/60'
              }`}
            >
              {item.label}
            </button>
          ))}

          {/* PWA Install Button */}
          <div className="ml-1">
            <PWAInstallButton />
          </div>

          {/* User Account / Auth Button */}
          {user ? (
            <div className="flex items-center space-x-1.5 ml-2">
              <button
                onClick={() => onNavClick('profile')}
                className={`px-2.5 py-1.5 rounded-xl font-bold text-[11px] flex items-center gap-2 transition-all border ${
                  currentPage === 'profile' 
                    ? 'bg-orange-600 border-orange-600 text-white shadow-sm' 
                    : 'bg-orange-50/70 hover:bg-orange-100 border-orange-200 text-orange-950'
                }`}
                title="Open User Account & Edit Profile"
              >
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={displayName || 'Account'}
                    className="w-5 h-5 rounded-full object-cover border border-white/80 flex-shrink-0"
                  />
                ) : (
                  <div className="w-5 h-5 rounded-full bg-orange-500 text-white text-[10px] font-black flex items-center justify-center flex-shrink-0">
                    {displayName ? displayName.charAt(0).toUpperCase() : 'U'}
                  </div>
                )}
                <div className="flex flex-col items-start leading-none text-left">
                  <span className={`text-[9px] uppercase tracking-wider font-black ${currentPage === 'profile' ? 'text-orange-100' : 'text-orange-600'}`}>
                    My Account
                  </span>
                  <span className="max-w-[90px] truncate font-bold">
                    {displayName || user.email?.split('@')[0]}
                  </span>
                </div>
              </button>

              <button
                onClick={handleSignOut}
                className="p-2 bg-gray-50 hover:bg-red-50 text-gray-400 hover:text-red-600 rounded-xl transition-all border border-gray-200 hover:border-red-100"
                title="Sign Out"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              onClick={() => onNavClick('login' as Page)}
              className={`ml-2 px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-black text-[11px] uppercase tracking-wider transition-all shadow-md shadow-orange-200 ${
                currentPage === 'login' ? 'ring-4 ring-orange-100' : ''
              }`}
            >
              Sign In
            </button>
          )}
        </div>

        {/* Mobile Quick Actions + Menu Button */}
        <div className="lg:hidden flex items-center gap-1.5">
          {user ? (
            <button
              onClick={() => handleMobileNavClick('profile')}
              className={`flex items-center gap-1.5 px-2.5 min-h-[38px] rounded-xl border text-xs font-bold transition-colors ${
                currentPage === 'profile'
                  ? 'bg-orange-600 border-orange-600 text-white'
                  : 'bg-orange-50/80 border-orange-200 text-orange-950'
              }`}
              aria-label="Open My Account"
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={displayName || 'Account'}
                  className="w-6 h-6 rounded-full object-cover border border-white flex-shrink-0"
                />
              ) : (
                <div className="w-6 h-6 rounded-full bg-orange-500 text-white text-[10px] font-black flex items-center justify-center flex-shrink-0">
                  {displayName ? displayName.charAt(0).toUpperCase() : 'U'}
                </div>
              )}
              <span className="max-w-[78px] truncate text-[11px] font-bold">
                {displayName || 'Account'}
              </span>
            </button>
          ) : (
            <button
              onClick={() => handleMobileNavClick('login' as Page)}
              className="px-3 min-h-[38px] bg-orange-600 text-white rounded-xl font-black text-[11px] uppercase tracking-wider"
            >
              Sign In
            </button>
          )}

          <button 
            onClick={() => setIsMenuOpen(!isMenuOpen)}
            aria-label={isMenuOpen ? 'Close menu' : 'Open menu'}
            className="text-gray-700 min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-gray-100 rounded-xl transition-colors outline-none"
          >
            {isMenuOpen ? (
              <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            ) : (
              <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16m-7 6h7" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* Mobile Menu Content */}
      {isMenuOpen && (
        <div className="lg:hidden bg-white border-t border-gray-100 animate-fadeIn shadow-2xl max-h-[calc(100vh-52px)] overflow-y-auto overscroll-contain">
          <div className="px-4 py-4 pb-24 space-y-1.5">
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => handleMobileNavClick(item.id as Page)}
                className={`w-full text-left px-4 min-h-[46px] rounded-xl font-bold text-sm flex items-center justify-between transition-all ${
                  currentPage === item.id 
                  ? 'text-orange-700 bg-orange-50 shadow-sm' 
                  : 'text-gray-700 hover:text-orange-600 hover:bg-orange-50'
                }`}
              >
                <span>{item.label}</span>
                {currentPage === item.id && <span className="w-2 h-2 rounded-full bg-orange-600" />}
              </button>
            ))}

            <div className="pt-3 border-t border-gray-100 mt-3 space-y-2.5">
              <PWAInstallButton isMobileNav />
              {user ? (
                <div className="space-y-2">
                  <button
                    onClick={() => handleMobileNavClick('profile')}
                    className={`w-full px-4 py-3 min-h-[52px] rounded-xl text-xs font-bold flex items-center justify-between border ${
                      currentPage === 'profile'
                        ? 'bg-orange-50 border-orange-200 text-orange-900'
                        : 'bg-gray-50 border-gray-100 text-gray-800'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {avatarUrl ? (
                        <img
                          src={avatarUrl}
                          alt={displayName || 'Account'}
                          className="w-9 h-9 rounded-full object-cover border border-orange-200 flex-shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-orange-500 text-white text-xs font-black flex items-center justify-center flex-shrink-0">
                          {displayName ? displayName.charAt(0).toUpperCase() : 'U'}
                        </div>
                      )}
                      <div className="text-left min-w-0">
                        <div className="text-[10px] uppercase tracking-wider font-black text-orange-600">
                          My Account
                        </div>
                        <div className="truncate font-bold text-gray-900">
                          {displayName || user.email}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] uppercase font-black text-orange-600 flex-shrink-0 ml-2">
                      Edit Profile
                    </span>
                  </button>

                  <button
                    onClick={handleSignOut}
                    className="w-full min-h-[48px] bg-red-50 hover:bg-red-100 text-red-600 rounded-xl font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2 transition-colors"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Sign Out</span>
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => handleMobileNavClick('login' as Page)}
                  className="w-full min-h-[48px] bg-orange-600 text-white rounded-xl font-black uppercase tracking-widest text-xs shadow-lg shadow-orange-200"
                >
                  Sign In / Register
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </nav>
  );
};

export default Navbar;
