import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { callAppsScript } from '@/lib/appscript';

export const dynamic = 'force-dynamic';

/** GET /api/meta
 *  Login-only: a valid session is required (2026-12-08 — the employee
 *  APIs used to be publicly enumerable). Signed-out callers get 401 JSON. */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  }
  const { status, json } = await callAppsScript({ action: 'meta' });
  return Response.json(json, { status });
}
