import React from 'react';
import { Page } from '../App';
import { useAuth } from '../src/auth/AuthProvider';
import {
  Home,
  MapPin,
  Wallet,
  ShieldCheck,
  User,
  LayoutDashboard,
  UserPlus,
  Clock,
  Phone,
  LogIn,
  Lock,
} from 'lucide-react';

interface MobileBottomNavProps {
  currentPage: Page;
  onNavClick: (page: Page) => void;
}

interface BottomNavItem {
  id: Page;
  label: string;
  icon: React.FC<{ className?: string }>;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({ currentPage, onNavClick }) => {
  const { user, membershipRequest, isAdmin, isMember } = useAuth();

  const items: BottomNavItem[] = [];

  if (!user) {
    items.push({ id: 'home', label: 'Home', icon: Home });
    items.push({ id: 'villagemap', label: 'Map', icon: MapPin });
    items.push({ id: 'contact', label: 'Contact', icon: Phone });
    items.push({ id: 'login', label: 'Sign In', icon: LogIn });
  } else if (isAdmin) {
    items.push({ id: 'home', label: 'Home', icon: Home });
    items.push({ id: 'finance', label: 'Finance', icon: Wallet });
    items.push({ id: 'internal', label: 'Internal', icon: Lock });
    items.push({ id: 'admin', label: 'Admin', icon: ShieldCheck });
    items.push({ id: 'profile', label: 'Account', icon: User });
  } else if (isMember) {
    items.push({ id: 'home', label: 'Home', icon: Home });
    items.push({ id: 'finance', label: 'Finance', icon: Wallet });
    items.push({ id: 'villagemap', label: 'Map', icon: MapPin });
    items.push({ id: 'internal', label: 'Internal', icon: Lock });
    items.push({ id: 'profile', label: 'Account', icon: User });
  } else {
    items.push({ id: 'home', label: 'Home', icon: Home });
    items.push({ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard });
    if (
      membershipRequest &&
      ['pending', 'rejected', 'Pending', 'Rejected'].includes(membershipRequest.status)
    ) {
      items.push({ id: 'membership-status', label: 'Status', icon: Clock });
    } else {
      items.push({ id: 'become-member', label: 'Join PHDY', icon: UserPlus });
    }
    items.push({ id: 'villagemap', label: 'Map', icon: MapPin });
    items.push({ id: 'profile', label: 'Account', icon: User });
  }

  return (
    <nav
      aria-label="Mobile navigation"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-gray-200 shadow-[0_-4px_20px_rgba(0,0,0,0.06)] pb-safe"
    >
      <div className="flex items-stretch justify-around h-[58px] max-w-lg mx-auto px-1">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = currentPage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavClick(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex-1 min-w-0 min-h-[44px] flex flex-col items-center justify-center gap-0.5 px-1 transition-colors ${
                isActive ? 'text-orange-600' : 'text-gray-500 active:text-orange-600'
              }`}
            >
              {isActive && (
                <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[2.5px] bg-orange-600 rounded-b-full" />
              )}
              <Icon className={`w-5 h-5 flex-shrink-0 ${isActive ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
              <span className={`text-[10px] leading-tight truncate max-w-full ${isActive ? 'font-black' : 'font-semibold'}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
