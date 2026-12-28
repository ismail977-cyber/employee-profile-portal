import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getSupabase } from '@/lib/supabase';
import { getPortalUser } from '@/lib/leads-supabase';
import { callbackCallsFor, normalizeAdvisorName as norm } from '@/lib/callback-requests';
import { normalizeBdMobile } from '@/lib/ihelp';

export const dynamic = 'force-dynamic';

// Call Back Request (2026-12-18): helpline form -> sheet -> Supabase
// (instant onFormSubmit + 5-min backup) -> portal. Advisors see and
// update only requests assigned to their own name; TL/reviewers see
// all; viewer blocked (student phone numbers).

/** Newest lead id per mobile number, so the page can show which requests
 *  are already in Potential Leads. */
async function leadIdsByPhone(phones: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const sb = getSupabase();
  const unique = Array.from(new Set(phones.filter(Boolean)));
  if (!sb) return out;
  for (let i = 0; i < unique.length; i += 200) {
    const { data } = await sb
      .from('leads')
      .select('sheet_row,phone_digits')
      .in('phone_digits', unique.slice(i, i + 200).flatMap((p) => [p, p.slice(1)]))
      .order('sheet_row', { ascending: true });
    for (const l of data || []) out.set(normalizeBdMobile(l.phone_digits), `LEAD-${l.sheet_row}`);
  }
  return out;
}

export async function GET() {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized.' }, { status: 401 });
  if (user.role === 'viewer') {
    return Response.json({ ok: false, error: 'Access denied.' }, { status: 403 });
  }
  const sb = getSupabase();
  if (!sb) return Response.json({ ok: false, error: 'Supabase not configured.' }, { status: 503 });
  // Egress fix 2026-12-22: prune to the columns the page uses (was
  // select('*')), and for advisors pre-filter in the query by name
  // tokens so only a handful of rows leave Supabase instead of 500.
  // The exact normalized-name filter below still runs on the result,
  // so who sees what is unchanged.
  let query = sb
    .from('callback_requests')
    .select(
      'source_row,submitted_at,inbound_advisor,digital_advisor,student_name,student_phone,reason,preferred_time,remark,call_status,sales_status,portal_call_status,portal_sales_status,portal_remark,updated_by',
    )
    .order('submitted_at', { ascending: false })
    .limit(500);
  if (user.role === 'advisor') {
    const tokens = norm(user.advisorName || '')
      .split(' ')
      .filter((t) => t.length >= 3);
    if (tokens.length > 0) {
      query = query.or(tokens.map((t) => `digital_advisor.ilike.%${t}%`).join(','));
    }
  }
  const { data, error } = await query;
  if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
  let rows = data || [];
  // Heal pre-sync rows: Sales Purchased but Call not Purchased (and the
  // reverse) get aligned once, then stay aligned via POST sync above.
  const heal = rows.filter((r) => {
    const call = r.portal_call_status || r.call_status || 'Pending';
    const sales = r.portal_sales_status || r.sales_status || 'Pending';
    return (sales === 'Purchased') !== (call === 'Purchased');
  });
  for (const r of heal) {
    await sb.from('callback_requests')
      .update({ portal_call_status: 'Purchased', portal_sales_status: 'Purchased' })
      .eq('source_row', r.source_row);
    r.portal_call_status = 'Purchased';
    r.portal_sales_status = 'Purchased';
  }
  if (user.role === 'advisor') {
    const mine = norm(user.advisorName || '');
    rows = rows.filter((r) => norm(String(r.digital_advisor || '')) === mine);
  }
  const requests = rows.map((r) => ({ sourceRow: r.source_row, number: normalizeBdMobile(r.student_phone) }));
  const [leadIds, calls] = await Promise.all([
    leadIdsByPhone(requests.map((r) => r.number)),
    callbackCallsFor(requests),
  ]);
  return Response.json({
    ok: true,
    role: user.role,
    rows: rows.map((r) => ({
      ...r,
      lead_id: leadIds.get(normalizeBdMobile(r.student_phone)) || null,
      calls: calls.get(r.source_row) || [],
    })),
  });
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const user = await getPortalUser(email);
  if (!user || user.role === 'viewer') {
    return Response.json({ ok: false, error: 'Access denied.' }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const sourceRow = Number(body.source_row);
  if (!sourceRow) return Response.json({ ok: false, error: 'Missing request id.' }, { status: 400 });
  const sb = getSupabase();
  if (!sb) return Response.json({ ok: false, error: 'Supabase not configured.' }, { status: 503 });
  if (user.role === 'advisor') {
    const { data: existing } = await sb
      .from('callback_requests')
      .select('digital_advisor')
      .eq('source_row', sourceRow)
      .maybeSingle();
    if (!existing || norm(String(existing.digital_advisor || '')) !== norm(user.advisorName || '')) {
      return Response.json({ ok: false, error: 'Access denied: not your request.' }, { status: 403 });
    }
  }
  const patch: Record<string, unknown> = {
    updated_by: email,
    updated_at: new Date().toISOString(),
  };
  if (typeof body.portal_call_status === 'string') patch.portal_call_status = body.portal_call_status;
  if (typeof body.portal_sales_status === 'string') patch.portal_sales_status = body.portal_sales_status;
  // Purchased sync (Ismail 2026-12-21): Call Purchased => Sales Purchased
  // and vice versa, so cards/charts never split.
  if (patch.portal_call_status === 'Purchased') patch.portal_sales_status = 'Purchased';
  if (patch.portal_sales_status === 'Purchased') patch.portal_call_status = 'Purchased';
  if (typeof body.portal_remark === 'string') patch.portal_remark = body.portal_remark.slice(0, 1000);
  const { error } = await sb
    .from('callback_requests')
    .update(patch)
    .eq('source_row', sourceRow);
  if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
  return Response.json({ ok: true });
}
