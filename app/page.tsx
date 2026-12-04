// Employee directory home page — async SERVER component.
//
// The directory's first paint used to be a client fetch ("Loading
// employees…") that took ~2s, and a nav click landing in that window
// could get lost (the first-click-does-nothing issue). The initial list
// is now fetched here, on the server, with the same parameters the
// client used on first load (page 1, pageSize 50, sort name_asc), so the
// page paints with content immediately and the nav is usable from the
// first moment. The interactive directory itself lives in
// components/EmployeeDirectory.tsx and receives the data as props.
//
// If the server fetch fails, the page still renders — with empty data
// and the error message passed through, so it shows the same error
// state as a failed client fetch, never a crash or a blank screen.
import { callAppsScript } from '@/lib/appscript';
import EmployeeDirectory from '@/components/EmployeeDirectory';
import type { Employee, EmployeesResponse } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function DirectoryPage() {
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
