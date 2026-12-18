import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getSupabase } from '@/lib/supabase';
import { getPortalUser } from '@/lib/leads-supabase';
import { listCategories, startSession, stopSession } from '@/lib/activity';

export const dynamic = 'force-dynamic';

// Follow-Up Schedule (2026-12-18): Expert/Executive advisors set daily
// 40-min follow-up slots; advisors Start/Complete their own slot, which
// also starts/stops the Activity Tracker "Follow-Up Call" activity so it
// shows live on the Live Activity Dashboard. Team Leader sees the report.

function norm(s: string): string {
  let out = s.toLowerCase().replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  out = out.replace(/^(mst|md|mr)\s+/, '');
  out = out.replace(/\bmuntaha\b/g, 'munthana');
  return out;
}

async function canSchedule(email: string, role: string): Promise<boolean> {
  if (role === 'team-leader') return true;
  const sb = getSupabase();
  if (!sb) return false;
  const { data } = await sb
    .from('employees')
    .select('designation')
    .ilike('email', email)
    .maybeSingle();
  const d = String(data?.designation || '').toLowerCase();
  return d.includes('expert') || d.includes('executive');
}

export async function GET(req: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized.' }, { status: 401 });
  const sb = getSupabase();
  if (!sb) return Response.json({ ok: false, error: 'Supabase not configured.' }, { status: 503 });
  const date = new URL(req.url).searchParams.get('date') ||
    new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
  const { data, error } = await sb
    .from('followup_schedules')
    .select('*')
    .eq('schedule_date', date)
    .order('slot_start');
  if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
  const { data: employees } = await sb
    .from('employees')
    .select('employee_name, email, designation')
    .eq('employment_status', 'Active')
    .order('employee_name');
  return Response.json({
    ok: true,
    role: user.role,
    advisorName: user.advisorName,
    canSchedule: await canSchedule(email, user.role),
    date,
    rows: data || [],
    advisors: (employees || []).map((e) => ({
      name: e.employee_name, email: e.email, designation: e.designation,
    })),
  });
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized.' }, { status: 401 });
  const sb = getSupabase();
  if (!sb) return Response.json({ ok: false, error: 'Supabase not configured.' }, { status: 503 });
  const body = await req.json().catch(() => ({}));

  if (body.action === 'create') {
    if (!(await canSchedule(email, user.role))) {
      return Response.json({ ok: false, error: 'Only Expert / Executive advisors can set the schedule.' }, { status: 403 });
    }
    const start = String(body.slot_start || '');
    if (!body.schedule_date || !body.advisor_name || !/^\d{2}:\d{2}/.test(start)) {
      return Response.json({ ok: false, error: 'Date, advisor and slot start time are required.' }, { status: 400 });
    }
    const [h, m] = start.split(':').map(Number);
    const endMin = h * 60 + m + 40;
    const end = `${String(Math.floor(endMin / 60) % 24).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;
    const { error } = await sb.from('followup_schedules').insert({
      schedule_date: body.schedule_date,
      advisor_name: body.advisor_name,
      advisor_email: body.advisor_email || null,
      roster: body.roster || null,
      slot_start: start,
      slot_end: end,
      created_by: email,
    });
    if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
    return Response.json({ ok: true });
  }

  if (body.action === 'delete') {
    if (!(await canSchedule(email, user.role))) {
      return Response.json({ ok: false, error: 'Access denied.' }, { status: 403 });
    }
    const { error } = await sb.from('followup_schedules').delete().eq('id', Number(body.id));
    if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
    return Response.json({ ok: true });
  }

  if (body.action === 'start' || body.action === 'complete') {
    const { data: row } = await sb
      .from('followup_schedules').select('*').eq('id', Number(body.id)).maybeSingle();
    if (!row) return Response.json({ ok: false, error: 'Schedule not found.' }, { status: 404 });
    const mine = norm(String(row.advisor_name)) === norm(user.advisorName || '') ||
      String(row.advisor_email || '').toLowerCase() === email;
    if (!mine && user.role !== 'team-leader') {
      return Response.json({ ok: false, error: 'This is not your slot.' }, { status: 403 });
    }
    if (body.action === 'start') {
      let sessionId: number | null = null;
      try {
        const cats = await listCategories();
        const cat = cats.find((c) => /follow/i.test(c.name));
        if (cat && user.employeeId) {
          const s = await startSession(user, user.employeeId, user.advisorName || row.advisor_name, String(cat.id));
          sessionId = Number(s.id) || null;
        }
      } catch (e) {
        return Response.json({ ok: false, error: String((e as Error)?.message || e) }, { status: 409 });
      }
      const { error } = await sb.from('followup_schedules').update({
        status: 'In Progress',
        started_at: new Date().toISOString(),
        activity_session_id: sessionId,
      }).eq('id', row.id);
      if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
      return Response.json({ ok: true });
    }
    try {
      if (user.employeeId) await stopSession(user, user.employeeId);
    } catch { /* activity may already be stopped */ }
    const { error } = await sb.from('followup_schedules').update({
      status: 'Completed',
      completed_at: new Date().toISOString(),
    }).eq('id', row.id);
    if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
    return Response.json({ ok: true });
  }

  return Response.json({ ok: false, error: 'Unknown action.' }, { status: 400 });
}
