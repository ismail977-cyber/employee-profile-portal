import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getPortalUser } from '@/lib/leads-supabase';
import { getActionableCallback, logCallbackCall } from '@/lib/callback-requests';
import { normalizeBdMobile, placeIHelpCall } from '@/lib/ihelp';

export const dynamic = 'force-dynamic';

/** POST /api/callback-requests/call { source_row }
 *  Click-to-call for a call back request. The number is read from the
 *  database, never from the client. Hang up uses /api/leads/call/hangup. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized.' }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { source_row?: unknown };
  const found = await getActionableCallback(user, Number(body.source_row));
  if (!found.ok) return Response.json({ ok: false, error: found.error }, { status: found.status });
  const number = normalizeBdMobile(found.row.student_phone);
  if (!number) {
    return Response.json({ ok: false, error: 'This request has no valid mobile number (01XXXXXXXXX).' }, { status: 400 });
  }
  const call = await placeIHelpCall(user.iHelpId, number);
  if (!call.ok) return Response.json({ ok: false, error: call.error }, { status: call.status });
  const logged = await logCallbackCall(user, found.row.source_row, number);
  return Response.json({ ok: true, call: logged, message: `Calling ${number}… please stay logged in to i-help.` });
}
