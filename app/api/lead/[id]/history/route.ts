import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { callAppsScript } from '@/lib/appscript';

export const dynamic = 'force-dynamic';

/** GET /api/lead/[id]/history — the append-only follow-up history for one
 *  lead, newest first. Requires a signed-in session; ownership is enforced
 *  server-side by Apps Script. */
export async function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const { status, json } = await callAppsScript({ action: 'leadHistory', id: params.id, userEmail: email });
  return Response.json(json, { status });
}
