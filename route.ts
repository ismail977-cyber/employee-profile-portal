import { isSupabaseConfigured } from '@/lib/supabase';
import { assertActivityAccess, requireActivityUser } from '@/lib/activity-auth';
import { activityErrorResponse, getActivityReport, todayDhakaIso } from '@/lib/activity';
import {
  addDaysIso,
  type ActivityReportReconciliation,
  type ActivityReportStatus,
} from '@/lib/activity-format';

export const dynamic = 'force-dynamic';

/** GET /api/activity/reports?from=&to=&advisorId=&activityId=&status=
 *  &reconciliationStatus=&team=&page=&pageSize= — paginated activity
 *  report rows + a summary over the FULL filtered set. Advisor: own
 *  records only (advisorId/team ignored). TL/QA: team-wide. Defaults to
 *  the last 7 days, page size 25 (max 100). */
export async function GET(request: Request) {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    if (!isSupabaseConfigured()) {
      return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
    }
    const { searchParams } = new URL(request.url);
    const today = todayDhakaIso();
    const from = searchParams.get('from') || addDaysIso(today, -6);
    const to = searchParams.get('to') || today;
    const page = Math.max(1, Number(searchParams.get('page')) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(searchParams.get('pageSize')) || 25));
    const statusRaw = searchParams.get('status');
    const reconRaw = searchParams.get('reconciliationStatus');
    const data = await getActivityReport(user, {
      from,
      to,
      advisorId: searchParams.get('advisorId') || undefined,
      activityId: searchParams.get('activityId') || undefined,
      status: statusRaw && statusRaw !== 'all' ? (statusRaw as ActivityReportStatus) : undefined,
      reconciliationStatus:
        reconRaw && reconRaw !== 'all' ? (reconRaw as ActivityReportReconciliation) : undefined,
      team: searchParams.get('team') || undefined,
      page,
      pageSize,
    });
    return Response.json({ ok: true, data });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
