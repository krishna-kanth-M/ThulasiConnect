import React, { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './features/authentication/AuthContext';
import { LoadingState, ToastProvider } from './components/ui';
import { LoginPage } from './pages/LoginPage';

const AppLayout = lazy(() => import('./layouts/AppLayout').then((m) => ({ default: m.AppLayout })));
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const LiveCallDeskPage = lazy(() => import('./pages/LiveCallDeskPage').then((m) => ({ default: m.LiveCallDeskPage })));
const CallsPage = lazy(() => import('./pages/CallsPage').then((m) => ({ default: m.CallsPage })));
const CallDetailPage = lazy(() => import('./pages/CallDetailPage').then((m) => ({ default: m.CallDetailPage })));
const CustomersPage = lazy(() => import('./pages/CustomersPage').then((m) => ({ default: m.CustomersPage })));
const RequestsPage = lazy(() => import('./pages/RequestsPage').then((m) => ({ default: m.RequestsPage })));
const FollowUpsPage = lazy(() => import('./pages/FollowUpsPage').then((m) => ({ default: m.FollowUpsPage })));
const EmployeesPage = lazy(() => import('./pages/EmployeesPage').then((m) => ({ default: m.EmployeesPage })));
const BranchesPage = lazy(() => import('./pages/BranchesPage').then((m) => ({ default: m.BranchesPage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })));
const AdministrationPage = lazy(() => import('./pages/AdministrationPage').then((m) => ({ default: m.AdministrationPage })));
const SystemHealthPage = lazy(() => import('./pages/SystemHealthPage').then((m) => ({ default: m.SystemHealthPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 300_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function ProtectedRoute({
  children,
  permissions,
  excludeRoles,
}: {
  children: React.ReactNode;
  permissions?: string[];
  excludeRoles?: string[];
}) {
  const { user, loading, hasPermission, hasRole } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F7FB] p-6">
        <LoadingState message="Verifying ThulasiConnect session..." />
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (excludeRoles && hasRole(...excludeRoles)) {
    return <Navigate to="/" replace />;
  }
  if (permissions && !hasPermission(...permissions)) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  const basename = (import.meta.env.BASE_URL || '/').replace(/\/$/, '') || '/';
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter basename={basename === '/' ? undefined : basename}>
            <Suspense
              fallback={
                <div className="flex min-h-screen items-center justify-center bg-[#F4F7FB] p-6">
                  <LoadingState message="Loading ThulasiConnect workspace..." />
                </div>
              }
            >
              <Routes>
              <Route
                path="/login"
                element={
                  <PublicOnlyRoute>
                    <LoginPage />
                  </PublicOnlyRoute>
                }
              />
              <Route
                element={
                  <ProtectedRoute>
                    <AppLayout />
                  </ProtectedRoute>
                }
              >
                <Route path="/" element={<DashboardPage />} />
                <Route
                  path="/live-call"
                  element={
                    <ProtectedRoute permissions={['live_call:use']} excludeRoles={['owner']}>
                      <LiveCallDeskPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/calls"
                  element={
                    <ProtectedRoute
                      permissions={['calls:read_own', 'calls:read_branch', 'calls:read_org']}
                    >
                      <CallsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/calls/:id"
                  element={
                    <ProtectedRoute
                      permissions={['calls:read_own', 'calls:read_branch', 'calls:read_org']}
                    >
                      <CallDetailPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/customers"
                  element={
                    <ProtectedRoute permissions={['customers:read']}>
                      <CustomersPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/requests"
                  element={
                    <ProtectedRoute
                      permissions={[
                        'requests:read_own',
                        'requests:read_branch',
                        'requests:read_org',
                      ]}
                    >
                      <RequestsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/followups"
                  element={
                    <ProtectedRoute
                      permissions={[
                        'followups:read_own',
                        'followups:read_branch',
                        'followups:read_org',
                      ]}
                    >
                      <FollowUpsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/employees"
                  element={
                    <ProtectedRoute
                      permissions={[
                        'performance:read_own',
                        'performance:read_branch',
                        'performance:read_org',
                      ]}
                    >
                      <EmployeesPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/branches"
                  element={
                    <ProtectedRoute permissions={['branches:read', 'admin:branches']}>
                      <BranchesPage />
                    </ProtectedRoute>
                  }
                />
                {/* Decommissioned /zones route redirects cleanly to /branches */}
                <Route path="/zones" element={<Navigate to="/branches" replace />} />
                <Route
                  path="/reports"
                  element={
                    <ProtectedRoute permissions={['reports:branch', 'reports:org']}>
                      <ReportsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/notifications"
                  element={
                    <ProtectedRoute permissions={['notifications:read']}>
                      <NotificationsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/administration"
                  element={
                    <ProtectedRoute
                      permissions={['admin:users', 'admin:roles', 'admin:settings']}
                    >
                      <AdministrationPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/system-health"
                  element={
                    <ProtectedRoute permissions={['admin:audit_logs', 'admin:settings']}>
                      <SystemHealthPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="/settings" element={<SettingsPage />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            </Suspense>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}