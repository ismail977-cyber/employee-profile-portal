import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { callAppsScript } from '@/lib/appscript';

export const dynamic = 'force-dynamic';

/** GET /api/advisor-stats — per-advisor lead totals and rates (Phase 4).
 *  Requires a signed-in session; Apps Script scopes server-side: the Team
 *  Leader sees every advisor, an advisor sees only their own row. */
export async function GET() {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const { status, json } = await callAppsScript({ action: 'advisorStats', userEmail: email });
  return Response.json(json, { status });
}
