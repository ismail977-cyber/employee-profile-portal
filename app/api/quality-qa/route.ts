import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser } from '@/lib/leads-supabase';
import { getQualityQaReport } from '@/lib/quality-analytics';

export const dynamic = 'force-dynamic';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** GET /api/quality-qa?from&to[&evaluator]
 *  QA evaluator activity. TL/reviewers only (evaluator activity is
 *  management info); advisor + viewer blocked. Read-only. */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  if (!isSupabaseConfigured()) {
    return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
  }
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized: sign-in required.' }, { status: 401 });
  if (user.role === 'viewer' || user.role === 'advisor') {
    return Response.json(
      { ok: false, error: 'QA Wise Quality is available to Team Leader and reviewers only.' },
      { status: 403 },
    );
  }
  const url = new URL(request.url);
  const from = url.searchParams.get('from') || '';
  const to = url.searchParams.get('to') || '';
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) {
    return Response.json({ ok: false, error: 'Valid from/to dates are required.' }, { status: 400 });
  }
  try {
    const report = await getQualityQaReport(
      from, to, url.searchParams.get('evaluator') || null,
    );
    return Response.json({ ok: true, data: { report, role: user.role } });
  } catch (err) {
    return Response.json(
      { ok: false, error: String((err as Error)?.message || err) },
      { status: 500 },
    );
  }
}
