import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser } from '@/lib/leads-supabase';
import { getIndividualSales } from '@/lib/sales-individual';

export const dynamic = 'force-dynamic';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** GET /api/sales-individual?email=<agent_email>&from&to
 *  Individual Advisor Sales (raw transactions incl. customer contact).
 *  Server-side authorization, role re-derived per request:
 *  - Team Leader / QA / Trainer / Assistant Manager: any advisor.
 *  - Advisor: ONLY their own authenticated email — the requested
 *    email is ignored/rejected if it differs (URL tampering safe).
 *  - Viewer: blocked (customer contact details). */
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
      { ok: false, error: 'Individual sales reports are not available to viewers.' },
      { status: 403 },
    );
  }
  const url = new URL(request.url);
  const from = url.searchParams.get('from') || '';
  const to = url.searchParams.get('to') || '';
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) {
    return Response.json({ ok: false, error: 'Valid from/to dates are required.' }, { status: 400 });
  }
  const requested = (url.searchParams.get('email') || '').trim().toLowerCase();
  let agentEmail = requested;
  if (user.role === 'advisor') {
    if (requested && requested !== email) {
      return Response.json(
        { ok: false, error: 'Access denied: advisors can view only their own sales report.' },
        { status: 403 },
      );
    }
    agentEmail = email;
  }
  if (!agentEmail) {
    return Response.json({ ok: false, error: 'Advisor email is required.' }, { status: 400 });
  }
  try {
    const data = await getIndividualSales(agentEmail, from, to);
    return Response.json({ ok: true, data: { ...data, role: user.role } });
  } catch (err) {
    return Response.json(
      { ok: false, error: String((err as Error)?.message || err) },
      { status: 500 },
    );
  }
}
