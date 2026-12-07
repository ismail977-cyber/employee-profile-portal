import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { callAppsScript } from '@/lib/appscript';
import { isReviewerRole } from '@/lib/roles';

export const dynamic = 'force-dynamic';

/** POST /api/submit-lead — append a new lead to the SAME Google Sheet the
 *  Google Form writes to (Submit New Lead form). Requires a signed-in
 *  session; the session email is passed to Apps Script, which re-derives
 *  the advisor server-side and enforces the duplicate guard, so the
 *  advisor identity can never be spoofed from the frontend. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  if (session?.user?.role === 'viewer') return Response.json({ ok: false, error: 'View-only access: viewers cannot submit leads.' }, { status: 403 });
  if (isReviewerRole(session?.user?.role)) return Response.json({ ok: false, error: 'View-only access: reviewers cannot submit leads.' }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const appsParams: Record<string, string> = { action: 'submitLead', userEmail: email };
  const userName = session?.user?.name;
  if (userName) appsParams.userName = userName;
  for (const key of ['studentName', 'phone', 'course', 'channel', 'remarks']) {
    if (typeof body[key] === 'string') appsParams[key] = body[key] as string;
  }
  const { status, json } = await callAppsScript(appsParams);
  return Response.json(json, { status });
}
