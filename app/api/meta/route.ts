import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { employeesMeta } from '@/lib/employees-db';

export const dynamic = 'force-dynamic';

/** GET /api/meta — login-only. Directory filter values from Supabase
 *  public.employees (Employee Profile moved into the portal 2026-12-13). */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  }
  try {
    const meta = await employeesMeta();
    return Response.json({ ok: true, ...meta });
  } catch (e) {
    return Response.json(
      { ok: false, error: e instanceof Error ? e.message : 'Could not load directory info.' },
      { status: 500 },
    );
  }
}
