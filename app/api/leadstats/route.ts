import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { callAppsScript } from '@/lib/appscript';

export const dynamic = 'force-dynamic';

/** GET /api/leadstats — dashboard counts for Potential Lead Management.
 *  Requires a signed-in session; counts are scoped server-side to the
 *  signed-in advisor (Team Leader sees the whole team). */
export async function GET() {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const { status, json } = await callAppsScript({ action: 'leadstats', userEmail: email });
  return Response.json(json, { status });
}
