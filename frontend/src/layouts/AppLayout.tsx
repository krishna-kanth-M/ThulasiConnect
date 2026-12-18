import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  Bell,
  Building2,
  ChevronDown,
  ClipboardList,
  Clock,
  Headphones,
  HeartPulse,
  LayoutDashboard,
  LogOut,
  Menu,
  PhoneCall,
  Settings,
  ShieldCheck,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';
import { useAuth } from '../features/authentication/AuthContext';
import { apiRequest } from '../services/api';

interface NavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
  permissions?: string[];
  roles?: string[];
  excludeRoles?: string[];
}

const ROLE_DISPLAY_NAMES: Record<string, string> = {
  pharmacist: 'Pharmacist',
  branch_manager: 'Branch Manager',
  owner: 'Owner',
};

export function AppLayout() {
  const { user, logout, hasPermission, hasRole } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement | null>(null);
  const location = useLocation();
  const navigate = useNavigate();

  const { data: unreadData } = useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: () => apiRequest<{ unread_count: number }>('/api/notifications/unread-count'),
    enabled: Boolean(user),
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    setMobileMenuOpen(false);
    setProfileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [profileMenuOpen]);

  // Primary Band 2 horizontal menu (strictly ordered left-to-right, role-filtered, zero duplication)
  const primaryNavItems: NavItem[] = [
    {
      to: '/',
      label: 'Dashboard',
      icon: <LayoutDashboard className="h-4 w-4 shrink-0" />,
      permissions: ['dashboard:view'],
    },
    {
      to: '/live-call',
      label: 'Live Calls',
      icon: <Headphones className="h-4 w-4 shrink-0" />,
      permissions: ['live_call:use'],
      excludeRoles: ['owner'],
    },
    {
      to: '/customers',
      label: 'Customers',
      icon: <UserRound className="h-4 w-4 shrink-0" />,
      permissions: ['customers:read'],
    },
    {
      to: '/requests',
      label: 'Medicine Requests',
      icon: <ClipboardList className="h-4 w-4 shrink-0" />,
      permissions: ['requests:read_own', 'requests:read_branch', 'requests:read_org'],
    },
    {
      to: '/followups',
      label: 'Follow-ups',
      icon: <Clock className="h-4 w-4 shrink-0" />,
      permissions: ['followups:read_own', 'followups:read_branch', 'followups:read_org'],
    },
    {
      to: '/employees',
      label: 'Employees',
      icon: <Users className="h-4 w-4 shrink-0" />,
      permissions: ['performance:read_branch', 'performance:read_org'],
    },
    {
      to: '/reports',
      label: 'Reports',
      icon: <BarChart3 className="h-4 w-4 shrink-0" />,
      permissions: ['reports:branch', 'reports:org'],
    },
    {
      to: '/settings',
      label: 'Settings',
      icon: <Settings className="h-4 w-4 shrink-0" />,
      roles: ['owner'],
    },
  ];

  // Secondary routes surfaced via Profile Dropdown & Mobile Menu without needing a sidebar
  const secondaryNavItems: NavItem[] = [
    {
      to: '/calls',
      label: 'Calls',
      icon: <PhoneCall className="h-4 w-4 shrink-0" />,
      permissions: ['calls:read_own', 'calls:read_branch', 'calls:read_org'],
    },
    {
      to: '/branches',
      label: 'Branches',
      icon: <Building2 className="h-4 w-4 shrink-0" />,
      permissions: ['branches:read', 'admin:branches'],
    },
    {
      to: '/notifications',
      label: 'Notifications',
      icon: <Bell className="h-4 w-4 shrink-0" />,
      permissions: ['notifications:read'],
    },
    {
      to: '/administration',
      label: 'Administration',
      icon: <ShieldCheck className="h-4 w-4 shrink-0" />,
      permissions: ['admin:users', 'admin:roles', 'admin:settings'],
    },
    {
      to: '/system-health',
      label: 'System Health',
      icon: <HeartPulse className="h-4 w-4 shrink-0" />,
      permissions: ['admin:audit_logs', 'admin:settings'],
    },
    {
      to: '/settings',
      label: 'Settings',
      icon: <Settings className="h-4 w-4 shrink-0" />,
      excludeRoles: ['owner'],
    },
  ];

  const isVisible = (item: NavItem) => {
    if (item.excludeRoles && hasRole(...item.excludeRoles)) return false;
    if (item.roles && !hasRole(...item.roles)) return false;
    return !item.permissions || hasPermission(...item.permissions);
  };

  const visiblePrimaryNav = primaryNavItems.filter(isVisible);
  const visibleSecondaryNav = secondaryNavItems.filter(isVisible);
  const unreadCount = unreadData?.unread_count || 0;
  const roleName = user?.primary_role ? ROLE_DISPLAY_NAMES[user.primary_role] || user.primary_role : '';

  const handleLogout = async () => {
    setProfileMenuOpen(false);
    setMobileMenuOpen(false);
    await logout();
    navigate('/login');
  };

  return (
    <div className="flex min-h-screen flex-col text-[#182B25]">
      {/* Sticky Full-Width Yellow Thulasi Pharmacy Header + Green Horizontal Navigation */}
      <header className="sticky top-0 z-40 shadow-sm">
        {/* Band 1: Full-Width Bright Thulasi Pharmacy Yellow Header */}
        <div className="w-full bg-[#FFF000] border-b border-[#E5D700]">
          <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
            <Link to="/" className="flex items-center gap-3 min-w-0">
              <img
                src="/brand/thulasi-pharmacy-header-logo.jpg"
                alt="THULASI PHARMACY"
                className="h-12 sm:h-14 w-auto object-contain select-none"
                draggable={false}
              />
              <span className="hidden sm:inline-block border-l border-[#075C32]/25 pl-3 text-xs sm:text-sm font-semibold tracking-tight text-[#075C32]">
                Pharmacy Operations &amp; AI CRM
              </span>
            </Link>
            <span className="sm:hidden text-xs font-semibold text-[#075C32]">
              Pharmacy Operations &amp; AI CRM
            </span>
          </div>
        </div>

        {/* Band 2: Horizontal Navigation & User Controls */}
        <div className="w-full bg-[#087F3D] text-white">
          <div className="mx-auto flex w-full max-w-[1440px] items-center justify-between gap-2 px-4 py-1.5 sm:px-6">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                className="inline-flex items-center justify-center rounded-lg border border-white/25 p-1.5 text-white hover:bg-white/10 md:hidden cursor-pointer"
                aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={mobileMenuOpen}
              >
                {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>

              <nav
                aria-label="Primary horizontal navigation"
                className="no-scrollbar hidden md:flex items-center gap-1.5 overflow-x-auto"
              >
                {visiblePrimaryNav.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    className={({ isActive }) =>
                      clsx(
                        'inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-[13px] font-medium whitespace-nowrap transition-all sm:text-sm',
                        isActive
                          ? 'bg-[#FFF000] font-bold text-[#075C32] shadow-xs'
                          : 'text-white/90 hover:bg-white/15 hover:text-white',
                      )
                    }
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </NavLink>
                ))}
              </nav>
            </div>

            {/* Right: Notifications, Profile Dropdown & Sign Out */}
            <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">

            <Link
              to="/notifications"
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#172B4D] hover:bg-[#F4F7FB] transition-colors"
              aria-label="Notifications"
              title="Notifications"
            >
              <Bell className="h-4 w-4 text-[#172B4D]" />
              {unreadCount > 0 && (
                <span
                  data-testid="unread-notification-count"
                  className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DC2626] px-1 text-[10px] font-bold text-white"
                >
                  {unreadCount}
                </span>
              )}
            </Link>

            {/* Profile Dropdown */}
            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => setProfileMenuOpen((prev) => !prev)}
                aria-haspopup="menu"
                aria-expanded={profileMenuOpen}
                aria-label="User profile menu"
                className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs text-[#172B4D] hover:bg-[#F4F7FB] transition-colors cursor-pointer"
              >
                <UserRound className="h-4 w-4 shrink-0 text-[#1D4ED8]" />
                <span className="hidden max-w-32 truncate font-semibold sm:inline">
                  {user?.full_name}
                </span>
                <span className="rounded bg-[#E2E8F0]/80 px-1.5 py-0.5 text-[10px] font-semibold text-[#172B4D]">
                  {roleName}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
              </button>

              {profileMenuOpen && (
                <div
                  role="menu"
                  aria-label="Account and secondary navigation"
                  className="absolute right-0 mt-1.5 w-64 rounded-xl border border-[#E2E8F0] bg-white py-1.5 shadow-lg z-50"
                >
                  <div className="border-b border-[#E2E8F0] px-3.5 py-2">
                    <div className="truncate text-xs font-bold text-[#172B4D]">{user?.full_name}</div>
                    <div className="truncate text-[11px] text-slate-500">{user?.email}</div>
                    <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-600">
                      <Building2 className="h-3 w-3 text-[#1D4ED8]" />
                      <span className="truncate">{user?.branch_name || 'All Branches'}</span>
                    </div>
                  </div>

                  {visibleSecondaryNav.length > 0 && (
                    <div className="border-b border-[#E2E8F0] py-1">
                      <div className="px-3.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Workspace & Tools
                      </div>
                      {visibleSecondaryNav.map((item) => (
                        <Link
                          key={item.to}
                          to={item.to}
                          role="menuitem"
                          onClick={() => setProfileMenuOpen(false)}
                          className="flex items-center justify-between px-3.5 py-2 text-xs font-medium text-[#172B4D] hover:bg-[#F4F7FB]"
                        >
                          <span className="flex items-center gap-2">
                            <span className="text-[#1D4ED8]">{item.icon}</span>
                            <span>{item.label}</span>
                          </span>
                          {item.to === '/notifications' && unreadCount > 0 && (
                            <span className="rounded-full bg-[#DC2626] px-1.5 py-0.5 text-[10px] font-bold text-white">
                              {unreadCount}
                            </span>
                          )}
                        </Link>
                      ))}
                    </div>
                  )}

                  <div className="pt-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleLogout}
                      className="flex w-full items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#DC2626] hover:bg-rose-50 cursor-pointer"
                    >
                      <LogOut className="h-4 w-4" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleLogout}
              title="Sign Out"
              className="hidden lg:inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#172B4D] hover:border-rose-200 hover:bg-rose-50 hover:text-[#DC2626] transition-colors cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
        </div>

        {/* Mobile Dropdown Navigation Menu (Touch-Friendly, Zero Left Sidebar) */}
        {mobileMenuOpen && (
          <nav
            aria-label="Mobile navigation"
            className="border-t border-[#244B77] bg-[#173B67] px-4 py-3 md:hidden"
          >
            <div className="space-y-1">
              {visiblePrimaryNav.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    clsx(
                      'flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium',
                      isActive
                        ? 'bg-white/10 font-semibold text-white'
                        : 'text-white/85 hover:bg-white/10 hover:text-white',
                    )
                  }
                >
                  <span className="text-teal-300">{item.icon}</span>
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </div>

            {visibleSecondaryNav.length > 0 && (
              <div className="mt-3 border-t border-[#244B77] pt-3 space-y-1">
                <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  More
                </div>
                {visibleSecondaryNav.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      clsx(
                        'flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium',
                        isActive
                          ? 'bg-white/10 font-semibold text-white'
                          : 'text-white/85 hover:bg-white/10 hover:text-white',
                      )
                    }
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="text-teal-300">{item.icon}</span>
                      <span>{item.label}</span>
                    </span>
                    {item.to === '/notifications' && unreadCount > 0 && (
                      <span className="rounded-full bg-[#DC2626] px-2 py-0.5 text-[10px] font-bold text-white">
                        {unreadCount}
                      </span>
                    )}
                  </NavLink>
                ))}
              </div>
            )}

            <div className="mt-3 border-t border-[#244B77] pt-3">
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/5 px-3 py-2.5 text-sm font-semibold text-white hover:bg-white/10 cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </nav>
        )}
      </header>

      {/* Main Content Workspace */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6">
        <Outlet />
      </main>
    </div>
  );
}
