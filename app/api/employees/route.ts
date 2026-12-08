import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { callAppsScript } from '@/lib/appscript';

export const dynamic = 'force-dynamic';

/** GET /api/employees?page=&pageSize=&search=&designation=&status=&team=&sort=&refresh=1
 *  Login-only: a valid session is required (2026-12-08 — the employee
 *  APIs used to be publicly enumerable). Signed-out callers get 401 JSON. */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  }
  const { searchParams } = new URL(request.url);
  const params: Record<string, string> = { action: 'employees', pageSize: '50' };
  for (const key of ['page', 'pageSize', 'search', 'designation', 'status', 'team', 'sort', 'refresh']) {
    const v = searchParams.get(key);
    if (v) params[key] = v;
  }
  const { status, json } = await callAppsScript(params);
  return Response.json(json, { status });
}
