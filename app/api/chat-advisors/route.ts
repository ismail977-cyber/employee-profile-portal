import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser } from '@/lib/leads-supabase';
import { previousPeriod } from '@/lib/chat-analytics';

export const dynamic = 'force-dynamic';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Chat Advisor Performance API.
 *  GET ?from&to[&channel&department]            -> all-advisor table data
 *  GET ?from&to&agent=NAME[&channel&department] -> individual detail +
 *       previous-period KPIs + coaching feedback history
 *  GET ?from&to&agent=NAME&sessions=1&page=1[&channel&tag&search]
 *       -> paginated session rows
 *  POST {agent, feedbackDate, strengths, improvementAreas,
 *        coachingNotes, followUpDate, reviewStatus, id?}
 *       -> save coaching feedback (Team Leader/Admin only)
 *  Roles re-derived server-side; viewers blocked. */
async function guard() {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return { error: Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 }) };
  if (!isSupabaseConfigured()) {
    return { error: Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 }) };
  }
  const user = await getPortalUser(email);
  if (!user) return { error: Response.json({ ok: false, error: 'Unauthorized.' }, { status: 401 }) };
  if (user.role === 'viewer') {
    return { error: Response.json({ ok: false, error: 'Viewers cannot view Chat Performance.' }, { status: 403 }) };
  }
  return { user, email };
}

export async function GET(request: Request) {
  const g = await guard();
  if (g.error) return g.error;
  const supabase = getSupabase()!;
  const url = new URL(request.url);
  const from = url.searchParams.get('from') || '';
  const to = url.searchParams.get('to') || '';
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) {
    return Response.json({ ok: false, error: 'Valid from/to dates are required.' }, { status: 400 });
  }
  const agent = url.searchParams.get('agent') || null;
  const channel = url.searchParams.get('channel') || null;
  const department = url.searchParams.get('department') || null;
  try {
    if (agent && url.searchParams.get('sessions') === '1') {
      const page = Math.max(1, Number(url.searchParams.get('page') || 1));
      const { data, error } = await supabase.rpc('chat_sessions_page', {
        p_from: from, p_to: to, p_agent: agent,
        p_channel: channel,
        p_tag: url.searchParams.get('tag') || null,
        p_search: url.searchParams.get('search') || null,
        p_limit: 25, p_offset: (page - 1) * 25,
      });
      if (error) throw new Error(error.message);
      return Response.json({ ok: true, data: { ...data, page } });
    }
    if (agent) {
      const prev = previousPeriod(from, to);
      const [cur, prv, fb] = await Promise.all([
        supabase.rpc('chat_agent_detail', {
          p_from: from, p_to: to, p_agent: agent,
          p_channel: channel, p_department: department,
        }),
        supabase.rpc('chat_agent_detail', {
          p_from: prev.from, p_to: prev.to, p_agent: agent,
          p_channel: channel, p_department: department,
        }),
        supabase.from('chat_coaching_feedback').select('*')
          .eq('agent_name', agent)
          .order('feedback_date', { ascending: false }).limit(20),
      ]);
      if (cur.error) throw new Error(cur.error.message);
      if (prv.error) throw new Error(prv.error.message);
      return Response.json({
        ok: true,
        data: {
          detail: cur.data,
          previousKpis: prv.data?.kpis ?? null,
          feedback: fb.data ?? [],
          canCoach: g.user!.role === 'team-leader',
        },
      });
    }
    const [overview, options, mapping] = await Promise.all([
      supabase.rpc('chat_overview', {
        p_from: from, p_to: to, p_agent: null,
        p_department: department, p_channel: channel, p_sub_channel: null,
      }),
      supabase.rpc('chat_filter_options'),
      supabase.from('chat_agent_mapping')
        .select('agent_name, employee_id, employee_name'),
    ]);
    if (overview.error) throw new Error(overview.error.message);
    if (options.error) throw new Error(options.error.message);
    const mapByAgent = new Map(
      (mapping.data ?? []).map((m: any) => [m.agent_name, m]),
    );
    const agents = (overview.data?.agents ?? []).map((a: any) => ({
      ...a,
      employee_id: mapByAgent.get(a.agent)?.employee_id ?? null,
      employee_name: mapByAgent.get(a.agent)?.employee_name ?? null,
    }));
    return Response.json({
      ok: true,
      data: { agents, options: options.data },
    });
  } catch (err) {
    return Response.json(
      { ok: false, error: String((err as Error)?.message || err) },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  const g = await guard();
  if (g.error) return g.error;
  if (g.user!.role !== 'team-leader') {
    return Response.json(
      { ok: false, error: 'Only a Team Leader/Admin can save coaching feedback.' },
      { status: 403 },
    );
  }
  const body = await request.json().catch(() => null);
  if (!body?.agent) {
    return Response.json({ ok: false, error: 'Advisor is required.' }, { status: 400 });
  }
  const supabase = getSupabase()!;
  const row = {
    agent_name: String(body.agent),
    feedback_date: DATE_RE.test(body.feedbackDate || '')
      ? body.feedbackDate
      : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }),
    strengths: body.strengths ? String(body.strengths).slice(0, 4000) : null,
    improvement_areas: body.improvementAreas ? String(body.improvementAreas).slice(0, 4000) : null,
    coaching_notes: body.coachingNotes ? String(body.coachingNotes).slice(0, 4000) : null,
    follow_up_date: DATE_RE.test(body.followUpDate || '') ? body.followUpDate : null,
    review_status: ['Open', 'In Progress', 'Completed'].includes(body.reviewStatus)
      ? body.reviewStatus : 'Open',
    updated_by: g.email,
    updated_at: new Date().toISOString(),
  };
  try {
    if (body.id) {
      const { error } = await supabase.from('chat_coaching_feedback')
        .update(row).eq('id', Number(body.id));
      if (error) throw new Error(error.message);
    } else {
      const { error } = await supabase.from('chat_coaching_feedback')
        .insert({ ...row, created_by: g.email });
      if (error) throw new Error(error.message);
    }
    return Response.json({ ok: true });
  } catch (err) {
    return Response.json(
      { ok: false, error: String((err as Error)?.message || err) },
      { status: 500 },
    );
  }
}
