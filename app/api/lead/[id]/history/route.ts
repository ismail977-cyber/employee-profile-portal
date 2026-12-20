import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser, getLeadHistoryFromSupabase } from '@/lib/leads-supabase';

export const dynamic = 'force-dynamic';

/** GET /api/lead/[id]/history — the append-only follow-up history for one
 *  lead, newest first. Reads from Supabase (portal switch, 2026-12-02).
 *  Requires a signed-in session; ownership is enforced server-side (the
 *  lead is fetched first and advisors may only read history for their
 *  own leads). */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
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
    const result = await getLeadHistoryFromSupabase(user, id);
    return Response.json(result);
  } catch (err) {
    return Response.json({ ok: false, error: String((err as Error)?.message || err) }, { status: 500 });
  }
}
