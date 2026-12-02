import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { callAppsScript } from '@/lib/appscript';

export const dynamic = 'force-dynamic';

/** GET /api/lead/[id] — one lead. POST /api/lead/[id] — update its Status /
 *  Calling Status / Remarks / Follow-up Note in the sheet (Phase 3).
 *  Requires a signed-in session; the session email is passed to Apps
 *  Script, which re-derives the role server-side and enforces ownership
 *  (advisors may only update their own leads). */
export async function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const { status, json } = await callAppsScript({ action: 'lead', id: params.id, userEmail: email });
  return Response.json(json, { status });
}

export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const appsParams: Record<string, string> = { action: 'updateLead', id: params.id, userEmail: email };
  const userName = session?.user?.name;
  if (userName) appsParams.userName = userName;
  for (const key of ['status', 'callingStatus', 'remarks', 'followUpNote', 'expectedPhoneDigits', 'expectedUserName', 'expectedSubmittedDate']) {
    if (typeof body[key] === 'string') appsParams[key] = body[key] as string;
  }
  const { status, json } = await callAppsScript(appsParams);
  return Response.json(json, { status });
}
