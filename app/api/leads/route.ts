import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { callAppsScript } from '@/lib/appscript';

export const dynamic = 'force-dynamic';

/** GET /api/leads?page=&pageSize=&search=&advisor=&status=&channel=&course=&callingStatus=&overdue=1&due=1&sort=newest|oldest&dateFrom=yyyy-MM-dd&dateTo=yyyy-MM-dd
 *  Requires a signed-in advisor/Team Leader session. The session email is
 *  passed to Apps Script, which re-derives the role server-side and scopes
 *  the leads (advisors see only their own leads). */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const { searchParams } = new URL(request.url);
  const params: Record<string, string> = { action: 'leads', pageSize: '50', userEmail: email };
  for (const key of ['page', 'pageSize', 'search', 'advisor', 'status', 'channel', 'course', 'callingStatus', 'overdue', 'due', 'sort', 'unassigned', 'dateFrom', 'dateTo']) {
    const v = searchParams.get(key);
    if (v) params[key] = v;
  }
  const { status, json } = await callAppsScript(params);
  return Response.json(json, { status });
}
