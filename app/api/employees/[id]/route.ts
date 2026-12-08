import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { callAppsScript } from '@/lib/appscript';

export const dynamic = 'force-dynamic';

/** GET /api/employees/TE225?refresh=1
 *  Login-only: a valid session is required (2026-12-08 — the employee
 *  APIs used to be publicly enumerable). Signed-out callers get 401 JSON. */
export async function GET(request: Request, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  }
  const { searchParams } = new URL(request.url);
  const p: Record<string, string> = { action: 'employee', id: params.id };
  const refresh = searchParams.get('refresh');
  if (refresh) p.refresh = refresh;
  const { status, json } = await callAppsScript(p);
  return Response.json(json, { status });
}
