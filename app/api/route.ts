import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { callAppsScript } from '@/lib/appscript';

export const dynamic = 'force-dynamic';

/** GET /api/dashboard — Sales Analytics Dashboard data for Potential Lead
 *  Management. Requires a signed-in session; figures are scoped
 *  server-side to the signed-in advisor (Team Leader sees the whole
 *  team). dateFrom/dateTo (yyyy-MM-dd) select the chart window; the
 *  Apps Script action compares it with the previous equal-length window.
 *  All figures are real sheet data — no trend is ever fabricated. */
export async function GET(req: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const url = new URL(req.url);
  const params: Record<string, string> = { action: 'dashboard', userEmail: email };
  const dateFrom = url.searchParams.get('dateFrom') || '';
  const dateTo = url.searchParams.get('dateTo') || '';
  if (dateFrom) params.dateFrom = dateFrom;
  if (dateTo) params.dateTo = dateTo;
  const { status, json } = await callAppsScript(params);
  return Response.json(json, { status });
}
