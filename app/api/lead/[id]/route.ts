import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser, getLeadFromSupabase, invalidateLeadRowsCache } from '@/lib/leads-supabase';
import { updateLeadInSupabase } from '@/lib/leads-write';
import { isReviewerRole } from '@/lib/roles';

export const dynamic = 'force-dynamic';

/** GET /api/lead/[id] — one lead, read from Supabase (portal switch,
 *  2026-12-02). POST /api/lead/[id] — update its Status / Calling Status /
 *  Remarks / Follow-up Note in the sheet via Apps Script (Phase 3), which
 *  mirrors the change to Supabase. Requires a signed-in session; the
 *  session email is re-checked server-side and ownership is enforced
 *  (advisors may only view/update their own leads). */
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
    const result = await getLeadFromSupabase(user, id);
    return Response.json(result);
  } catch (err) {
    return Response.json({ ok: false, error: String((err as Error)?.message || err) }, { status: 500 });
  }
}

export async function POST(
  request: Request,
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
  if (user.role === 'viewer') return Response.json({ ok: false, error: 'View-only access: viewers cannot update leads.' }, { status: 403 });
  if (isReviewerRole(user.role)) return Response.json({ ok: false, error: 'View-only access: reviewers cannot update leads.' }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const fields: Record<string, string> = {};
  for (const key of ['status', 'callingStatus', 'remarks', 'followUpNote', 'expectedPhoneDigits', 'expectedUserName', 'expectedSubmittedDate']) {
    if (typeof body[key] === 'string') fields[key] = body[key] as string;
  }
  try {
    const result = await updateLeadInSupabase(user, session?.user?.name || '', id, fields);
    if (result.ok) invalidateLeadRowsCache();
    return Response.json(result);
  } catch (err) {
    return Response.json({ ok: false, error: String((err as Error)?.message || err) }, { status: 500 });
  }
}
