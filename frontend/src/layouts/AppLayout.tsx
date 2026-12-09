import React, { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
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
  excludeRoles?: string[];
}

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Overview',
  '/live-call': 'Live Call Desk',
  '/calls': 'Calls',
  '/customers': 'Customers',
  '/requests': 'Medicine Requests',
  '/followups': 'Follow-ups & Escalations',
  '/employees': 'Staff Performance',
  '/branches': 'Branches',
  '/reports': 'Reports & Analytics',
  '/notifications': 'Notifications',
  '/administration': 'System Administration',
  '/system-health': 'System Health',
  '/settings': 'Settings',
};

const ROLE_DISPLAY_NAMES: Record<string, string> = {
  pharmacist: 'Pharmacist',
  branch_manager: 'Branch Manager',
  owner: 'Owner',
};

export function AppLayout() {
  const { user, logout, hasPermission, hasRole } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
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

  const navItems: NavItem[] = [
    { to: '/', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" />, permissions: ['dashboard:view'] },
    {
      to: '/live-call',
      label: 'Live Call Desk',
      icon: <Headphones className="h-4 w-4" />,
      permissions: ['live_call:use'],
      excludeRoles: ['owner'],
    },
    {
      to: '/calls',
      label: 'Calls',
      icon: <PhoneCall className="h-4 w-4" />,
      permissions: ['calls:read_own', 'calls:read_branch', 'calls:read_org'],
    },
    {
      to: '/customers',
      label: 'Customers',
      icon: <UserRound className="h-4 w-4" />,
      permissions: ['customers:read'],
    },
    {
      to: '/requests',
      label: 'Medicine Requests',
      icon: <ClipboardList className="h-4 w-4" />,
      permissions: ['requests:read_own', 'requests:read_branch', 'requests:read_org'],
    },
    {
      to: '/followups',
      label: 'Follow-ups',
      icon: <Clock className="h-4 w-4" />,
      permissions: ['followups:read_own', 'followups:read_branch', 'followups:read_org'],
    },
    {
      to: '/employees',
      label: 'Employees',
      icon: <Users className="h-4 w-4" />,
      permissions: ['performance:read_own', 'performance:read_branch', 'performance:read_org'],
    },
    {
      to: '/branches',
      label: 'Branches',
      icon: <Building2 className="h-4 w-4" />,
      permissions: ['branches:read', 'admin:branches'],
    },
    {
      to: '/reports',
      label: 'Reports',
      icon: <BarChart3 className="h-4 w-4" />,
      permissions: ['reports:branch', 'reports:org'],
    },
    {
      to: '/notifications',
      label: 'Notifications',
      icon: <Bell className="h-4 w-4" />,
      permissions: ['notifications:read'],
    },
    {
      to: '/administration',
      label: 'Administration',
      icon: <ShieldCheck className="h-4 w-4" />,
      permissions: ['admin:users', 'admin:roles', 'admin:settings'],
    },
    {
      to: '/system-health',
      label: 'System Health',
      icon: <HeartPulse className="h-4 w-4" />,
      permissions: ['admin:audit_logs', 'admin:settings'],
    },
    { to: '/settings', label: 'Settings', icon: <Settings className="h-4 w-4" /> },
  ];

  const visibleNav = navItems.filter((item) => {
    if (item.excludeRoles && hasRole(...item.excludeRoles)) return false;
    return !item.permissions || hasPermission(...item.permissions);
  });

  const baseSegment = '/' + (location.pathname.split('/')[1] || '');
  const currentTitle = ROUTE_TITLES[baseSegment] || 'ThulasiConnect';

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const roleName = user?.primary_role ? (ROLE_DISPLAY_NAMES[user.primary_role] || user.primary_role) : '';
  const canStartCall = !hasRole('owner') && hasPermission('live_call:use');

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#17365D] text-white">
      {/* Brand Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
        <Link to="/" className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#2F6BBA] text-white shadow-xs">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <div className="text-base font-bold tracking-tight text-white">ThulasiConnect</div>
            <div className="text-[11px] text-[#EAF1F8]/80 font-medium">Pharmacy Operations</div>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 lg:hidden cursor-pointer"
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Nav List */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {visibleNav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              clsx(
                'flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-[#2F6BBA] text-white shadow-xs font-semibold'
                  : 'text-[#EAF1F8]/80 hover:bg-white/10 hover:text-white',
              )
            }
          >
            <span className="flex items-center gap-2.5">
              {item.icon}
              <span>{item.label}</span>
            </span>
            {item.to === '/notifications' && (unreadData?.unread_count || 0) > 0 && (
              <span className="rounded-full bg-[#C74646] px-1.5 py-0.5 text-[10px] font-bold text-white">
                {unreadData?.unread_count}
              </span>
            )}
          </NavLink>
        ))}
      </nav>

      {/* User Information & Role */}
      <div className="border-t border-white/10 p-4">
        <div className="mb-3 rounded-lg bg-white/5 border border-white/10 p-3 text-xs">
          <div className="truncate font-semibold text-white">{user?.full_name}</div>
          <div className="mt-1 flex items-center gap-1.5">
            <span className="inline-block rounded bg-[#2F6BBA]/30 px-1.5 py-0.5 text-[10px] font-medium text-[#EAF1F8]">
              {roleName}
            </span>
          </div>
          {user?.branch_name ? (
            <div className="mt-1.5 flex items-center gap-1 truncate text-[11px] text-[#EAF1F8]/75">
              <Building2 className="h-3 w-3 shrink-0" />
              <span className="truncate">{user.branch_name}</span>
            </div>
          ) : (
            <div className="mt-1.5 flex items-center gap-1 truncate text-[11px] text-[#EAF1F8]/75">
              <Building2 className="h-3 w-3 shrink-0" />
              <span>All Branches</span>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-xs font-medium text-[#EAF1F8] hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F6F8FB]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 lg:block">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-64 shrink-0 shadow-2xl">{sidebarContent}</div>
          <div className="flex-1 bg-[#17365D]/60 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-15 items-center justify-between border-b border-[#E4E9F0] bg-white px-4 sm:px-6 shadow-xs">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-1.5 text-[#172B4D] hover:bg-[#F6F8FB] lg:hidden cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-[#667085]">
              <span className="font-semibold text-[#2F6BBA]">ThulasiConnect</span>
              <span>/</span>
              <span className="font-semibold text-[#172B4D]">{currentTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            {/* Zero-Audio Storage Compliance Badge */}
            <span className="hidden xl:inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              <span>Transcript-Only Privacy</span>
            </span>

            {/* Current Branch indicator */}
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-[#E4E9F0] bg-[#F6F8FB] px-2.5 py-1 text-xs font-medium text-[#172B4D]">
              <Building2 className="h-3.5 w-3.5 text-[#2F6BBA]" />
              <span>{user?.branch_name || 'All Branches'}</span>
            </span>

            {/* Quick Action: Start Call / Live Call Desk (Hidden for Owner) */}
            {canStartCall && (
              <Link
                to="/live-call"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2F6BBA] hover:bg-[#245494] text-white px-3 py-1.5 text-xs font-semibold shadow-xs transition-colors"
              >
                <Headphones className="h-3.5 w-3.5" />
                <span>Start / Log Call</span>
              </Link>
            )}

            {/* User Profile & Quick Logout */}
            <Link
              to="/settings"
              className="hidden md:inline-flex items-center gap-2 rounded-lg border border-[#E4E9F0] bg-white px-2.5 py-1 text-xs text-[#172B4D] hover:bg-[#F6F8FB]"
              title="Account settings"
            >
              <UserRound className="h-3.5 w-3.5 text-[#2F6BBA]" />
              <span className="max-w-28 truncate font-medium">{user?.full_name}</span>
              <span className="rounded bg-[#EAF1F8] px-1.5 py-0.5 text-[10px] font-semibold text-[#17365D]">
                {roleName}
              </span>
            </Link>

            {/* Notification Bell */}
            <Link
              to="/notifications"
              className="relative rounded-lg border border-[#E4E9F0] p-2 text-[#172B4D] hover:bg-[#F6F8FB] transition-colors"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              {(unreadData?.unread_count || 0) > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#C74646] px-1 text-[10px] font-bold text-white">
                  {unreadData?.unread_count}
                </span>
              )}
            </Link>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}