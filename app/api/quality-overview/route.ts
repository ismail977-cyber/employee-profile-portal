import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser } from '@/lib/leads-supabase';
import { getQualityReport, previousPeriod } from '@/lib/quality-analytics';

export const dynamic = 'force-dynamic';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** GET /api/quality-overview?from&to[&advisor&evaluator&channel&wing]
 *  Quality Performance (QA form mirror). Role re-derived server-side.
 *  TL/reviewers: team-wide. Advisor: own evaluations only (advisor
 *  filter forced to their name). Viewer: blocked. Read-only. */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  if (!isSupabaseConfigured()) {
    return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
  }
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized: sign-in required.' }, { status: 401 });
  if (user.role === 'viewer') {
    return Response.json(
      { ok: false, error: 'View-only access: viewers cannot view Quality Performance.' },
      { status: 403 },
    );
  }
  const url = new URL(request.url);
  const from = url.searchParams.get('from') || '';
  const to = url.searchParams.get('to') || '';
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) {
    return Response.json({ ok: false, error: 'Valid from/to dates are required.' }, { status: 400 });
  }
  const filters = {
    from, to,
    advisor: user.role === 'advisor'
      ? user.advisorName
      : url.searchParams.get('advisor') || null,
    evaluator: url.searchParams.get('evaluator') || null,
    chatType: url.searchParams.get('channel') || null,
    wing: url.searchParams.get('wing') || null,
  };
  try {
    const prev = previousPeriod(from, to);
    const [current, previous] = await Promise.all([
      getQualityReport(filters),
      getQualityReport({ ...filters, from: prev.from, to: prev.to }),
    ]);
    return Response.json({
      ok: true,
      data: {
        current, previousKpis: previous.kpis, previousPeriod: prev,
        role: user.role,
      },
    });
  } catch (err) {
    return Response.json(
      { ok: false, error: String((err as Error)?.message || err) },
      { status: 500 },
    );
  }
}
