import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BranchManagerDashboard } from '../components/dashboard/BranchManagerDashboard';
import { OwnerDashboard } from '../components/dashboard/OwnerDashboard';
import { PharmacistDashboard } from '../components/dashboard/PharmacistDashboard';
import { ErrorBanner, LoadingState } from '../components/ui';
import { useAuth } from '../features/authentication/AuthContext';
import { apiRequest, ApiError } from '../services/api';
import type {
  CallOut,
  DashboardOverview,
  EmployeeMetric,
  EscalationOut,
  FollowUpOut,
  MedicineRequestOut,
} from '../types/api';

export function DashboardPage() {
  const { user, hasPermission } = useAuth();
  const [days, setDays] = useState(7);

  const role = user?.primary_role || 'pharmacist';
  const isOwner = role === 'owner';
  const isBranchManager = role === 'branch_manager';

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['dashboard', 'overview', days],
    queryFn: () => apiRequest<DashboardOverview>(`/api/dashboard/overview?days=${days}`),
  });

  const { data: recentCalls = [] } = useQuery({
    queryKey: ['dashboard', 'recent-calls', role],
    queryFn: () => apiRequest<CallOut[]>('/api/calls?limit=6'),
    enabled: Boolean(user),
  });

  const { data: myFollowupsRaw = [] } = useQuery({
    queryKey: ['dashboard', 'my-followups'],
    queryFn: () => apiRequest<FollowUpOut[]>('/api/followups?limit=10'),
    enabled: !isOwner && !isBranchManager && hasPermission('followups:read_own', 'followups:read_branch'),
  });
  const myFollowups = myFollowupsRaw
    .filter((f) => f.status !== 'completed' && f.status !== 'cancelled')
    .slice(0, 5);

  const { data: myRequestsRaw = [] } = useQuery({
    queryKey: ['dashboard', 'my-requests'],
    queryFn: () => apiRequest<MedicineRequestOut[]>('/api/requests?limit=10'),
    enabled: !isOwner && !isBranchManager && hasPermission('requests:read_own', 'requests:read_branch'),
  });
  const myRequests = myRequestsRaw
    .filter((r) => r.status !== 'completed' && r.status !== 'cancelled' && r.status !== 'resolved')
    .slice(0, 5);

  const { data: openEscalations = [] } = useQuery({
    queryKey: ['dashboard', 'open-escalations'],
    queryFn: () => apiRequest<EscalationOut[]>('/api/escalations?status=open'),
    enabled: isOwner || isBranchManager,
  });

  const { data: employeesPerf } = useQuery({
    queryKey: ['dashboard', 'employees-overview', days],
    queryFn: () => apiRequest<{ employees: EmployeeMetric[] }>(`/api/performance/employees?days=${days}`),
    enabled: isOwner && hasPermission('performance:read_org'),
  });

  if (isLoading) {
    return <LoadingState message="Loading ThulasiConnect dashboard..." />;
  }

  if (error || !data) {
    return (
      <ErrorBanner
        message={error instanceof ApiError ? error.detail : 'Unable to load dashboard data.'}
        onRetry={() => refetch()}
      />
    );
  }

  if (isOwner) {
    return (
      <OwnerDashboard
        data={data}
        days={days}
        onDaysChange={setDays}
        openEscalations={openEscalations}
        recentCalls={recentCalls}
        employeesOverview={employeesPerf?.employees || []}
      />
    );
  }

  if (isBranchManager) {
    return (
      <BranchManagerDashboard
        user={user}
        data={data}
        days={days}
        onDaysChange={setDays}
        openEscalations={openEscalations}
        recentCalls={recentCalls}
      />
    );
  }

  return (
    <PharmacistDashboard
      user={user}
      data={data}
      days={days}
      onDaysChange={setDays}
      myFollowups={myFollowups}
      myRequests={myRequests}
      recentCalls={recentCalls}
    />
  );
}
