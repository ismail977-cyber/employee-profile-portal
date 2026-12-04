import { isSupabaseConfigured } from '@/lib/supabase';
import { assertActivityAccess, requireActivityUser } from '@/lib/activity-auth';
import { activityErrorResponse, exportActivityReportCsv, todayDhakaIso } from '@/lib/activity';
import {
  addDaysIso,
  type ActivityReportReconciliation,
  type ActivityReportStatus,
} from '@/lib/activity-format';

export const dynamic = 'force-dynamic';

/** GET /api/activity/reports/export?from=&to=&advisorId=&activityId=
 *  &status=&reconciliationStatus=&team= — the full filtered set as a
 *  CSV download. Same filters and role scoping as /api/activity/reports.
 *  Errors are returned as JSON, never as a CSV with an error body. */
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
    const statusRaw = searchParams.get('status');
    const reconRaw = searchParams.get('reconciliationStatus');
    const csv = await exportActivityReportCsv(user, {
      from,
      to,
      advisorId: searchParams.get('advisorId') || undefined,
      activityId: searchParams.get('activityId') || undefined,
      status: statusRaw && statusRaw !== 'all' ? (statusRaw as ActivityReportStatus) : undefined,
      reconciliationStatus:
        reconRaw && reconRaw !== 'all' ? (reconRaw as ActivityReportReconciliation) : undefined,
      team: searchParams.get('team') || undefined,
    });
    // from/to are validated inside exportActivityReportCsv before this
    // line is reached, so they are safe yyyy-MM-dd values for the name.
    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="activity-report-${from}-to-${to}.csv"`,
      },
    });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
