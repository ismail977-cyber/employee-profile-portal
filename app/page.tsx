// Employee directory home page — async SERVER component.
//
// LOGIN GATE: the directory is login-only. A signed-out visitor gets
// the Welcome Page (components/WelcomePage.tsx) — the portal's public
// entry point — and no employee data is fetched or rendered for them.
// Signed-in visitors see the existing directory exactly as before.
// (The directory used to be public; that changed 2026-12-08 at the
// Team Leader's request — see the Phase 01 audit finding on the
// publicly enumerable employee APIs.)
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import WelcomePage from '@/components/WelcomePage';
import { callAppsScript } from '@/lib/appscript';
import EmployeeDirectory from '@/components/EmployeeDirectory';
import type { Employee, EmployeesResponse } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function DirectoryPage() {
  const session = await getServerSession(authOptions);
  if (!session) return <WelcomePage />;

  let initialEmployees: Employee[] = [];
  let initialTotal = 0;
  let initialLastSyncedAt = '';
  let initialError = '';

  try {
    const { json } = await callAppsScript({
      action: 'employees',
      page: '1',
      pageSize: '50',
      sort: 'name_asc',
    });
    const data = json as EmployeesResponse;
    if (!data || !data.ok) throw new Error(data?.error || 'Sync failed.');
    initialEmployees = data.data || [];
    initialTotal = data.pagination?.total ?? data.data?.length ?? 0;
    initialLastSyncedAt = data.lastSyncedAt || '';
  } catch (e) {
    initialError = e instanceof Error ? e.message : 'Could not load employees.';
  }

  return (
    <EmployeeDirectory
      initialEmployees={initialEmployees}
      initialTotal={initialTotal}
      initialLastSyncedAt={initialLastSyncedAt}
      initialError={initialError}
    />
  );
}
