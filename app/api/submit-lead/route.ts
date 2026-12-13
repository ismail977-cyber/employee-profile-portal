import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser, invalidateLeadRowsCache } from '@/lib/leads-supabase';
import { submitLeadToSupabase } from '@/lib/leads-write';
import { isReviewerRole } from '@/lib/roles';

export const dynamic = 'force-dynamic';

/** POST /api/submit-lead — insert a new lead direct into Supabase
 *  (Submit New Lead form; full Supabase migration Phase 2, 2026-12-13 —
 *  the Google Sheet is no longer written). Requires a signed-in
 *  session; the advisor identity is re-derived server-side and the
 *  duplicate guard enforced, so it can never be spoofed from the
 *  frontend. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  if (!isSupabaseConfigured()) {
    return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
  }
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized: sign-in required.' }, { status: 401 });
  if (user.role === 'viewer') return Response.json({ ok: false, error: 'View-only access: viewers cannot submit leads.' }, { status: 403 });
  if (isReviewerRole(user.role)) return Response.json({ ok: false, error: 'View-only access: reviewers cannot submit leads.' }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const fields: Record<string, string> = {};
  for (const key of ['studentName', 'phone', 'course', 'channel', 'remarks']) {
    if (typeof body[key] === 'string') fields[key] = body[key] as string;
  }
  try {
    const result = await submitLeadToSupabase(user, fields);
    if (result.ok) invalidateLeadRowsCache();
    return Response.json(result);
  } catch (err) {
    return Response.json({ ok: false, error: String((err as Error)?.message || err) }, { status: 500 });
  }
}
