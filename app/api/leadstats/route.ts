import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser, leadStatsFromSupabase } from '@/lib/leads-supabase';

export const dynamic = 'force-dynamic';

/** GET /api/leadstats — dashboard counts for Potential Lead Management.
 *  Reads from Supabase (portal switch, 2026-12-02). Requires a signed-in
 *  session; counts are scoped server-side to the signed-in advisor
 *  (Team Leader sees the whole team). */
export async function GET() {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  if (!isSupabaseConfigured()) {
    return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
  }
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized: sign-in required.' }, { status: 401 });
  if (user.role === 'viewer') return Response.json({ ok: false, error: 'View-only access: viewers cannot view individual leads.' }, { status: 403 });
  try {
    const result = await leadStatsFromSupabase(user);
    return Response.json(result);
  } catch (err) {
    return Response.json({ ok: false, error: String((err as Error)?.message || err) }, { status: 500 });
  }
}
