import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser, type PortalUser } from '@/lib/leads-supabase';
import { isReviewerRole } from '@/lib/roles';

export const dynamic = 'force-dynamic';

const TYPES = ['Sales', 'Quality', 'Login/Logout', 'Follow-up Call', 'Lag Time', 'Attendance', 'Behavior/Attitude', 'Product Knowledge', 'Activity Tracker', 'Other'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function authUser(): Promise<{ user: PortalUser } | { error: Response }> {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return { error: Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 }) };
  if (!isSupabaseConfigured()) return { error: Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 }) };
  const user = await getPortalUser(email);
  if (!user) return { error: Response.json({ ok: false, error: 'Unauthorized: sign-in required.' }, { status: 401 }) };
  if (user.role === 'viewer') return { error: Response.json({ ok: false, error: 'Advisor Feedback is not available for Viewer accounts.' }, { status: 403 }) };
  return { user };
}

/** GET /api/feedback — TL/reviewers: all; advisor: own only (email, fallback name). */
export async function GET() {
  const auth = await authUser();
  if ('error' in auth) return auth.error;
  const { user } = auth;
  const sb = getSupabase()!;
  const { data, error } = await sb.from('advisor_feedback').select('*')
    .order('feedback_date', { ascending: false }).order('created_at', { ascending: false }).limit(1000);
  if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
  let rows = data || [];
  if (user.role === 'advisor') {
    const email = user.email.toLowerCase();
    const name = user.advisorName.trim().toLowerCase();
    rows = rows.filter((r) =>
      (r.advisor_email && String(r.advisor_email).toLowerCase() === email) ||
      (!r.advisor_email && name && String(r.advisor_name || '').trim().toLowerCase() === name));
  }
  let advisors: { name: string; email: string }[] = [];
  if (user.role === 'team-leader' || isReviewerRole(user.role)) {
    const { data: emps } = await sb.from('employees')
      .select('employee_name,email,employment_status').order('employee_name');
    advisors = (emps || [])
      .filter((e) => String(e.employment_status || '').toLowerCase() !== 'inactive' && e.email)
      .map((e) => ({ name: e.employee_name, email: String(e.email).toLowerCase() }));
  }
  return Response.json({ ok: true, data: { feedback: rows, advisors, role: user.role } });
}

/** POST /api/feedback — Team Leader only. */
export async function POST(request: Request) {
  const auth = await authUser();
  if ('error' in auth) return auth.error;
  const { user } = auth;
  if (user.role !== 'team-leader') return Response.json({ ok: false, error: 'Only the Team Leader can give feedback.' }, { status: 403 });
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return Response.json({ ok: false, error: 'Invalid request.' }, { status: 400 }); }
  const advisorEmail = String(body.advisorEmail || '').trim().toLowerCase();
  const feedbackDate = String(body.feedbackDate || '').trim();
  // Multiple types per entry: accept feedback_types array (or feedbackTypes),
  // fall back to legacy single feedbackType string. Stored joined ', '.
  const rawTypes = Array.isArray(body.feedback_types) ? body.feedback_types
    : Array.isArray(body.feedbackTypes) ? body.feedbackTypes
    : body.feedbackType ? [body.feedbackType] : [];
  const categories = [...new Set(rawTypes.map((t) => String(t || '').trim()).filter(Boolean))];
  const note = String(body.note || '').trim();
  const followUpDate = String(body.followUpDate || '').trim();
  if (!advisorEmail || !DATE_RE.test(feedbackDate) || categories.length === 0 ||
      !categories.every((c) => TYPES.includes(c)) || !note) {
    return Response.json({ ok: false, error: 'Advisor, date, at least one feedback type and feedback note are required.' }, { status: 400 });
  }
  if (followUpDate && !DATE_RE.test(followUpDate)) return Response.json({ ok: false, error: 'Invalid follow-up date.' }, { status: 400 });
  const sb = getSupabase()!;
  const { data: emp } = await sb.from('employees').select('employee_name,email').ilike('email', advisorEmail).maybeSingle();
  if (!emp) return Response.json({ ok: false, error: 'Advisor not found.' }, { status: 404 });
  const { data, error } = await sb.from('advisor_feedback').insert({
    advisor_name: emp.employee_name,
    advisor_email: String(emp.email).toLowerCase(),
    feedback_date: feedbackDate,
    feedback_type: categories.join(', '),
    note: note.slice(0, 2000),
    follow_up_date: followUpDate || null,
    status: 'open',
    created_by: user.email,
  }).select().single();
  if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
  return Response.json({ ok: true, data });
}

/** PATCH /api/feedback {id,status} — Team Leader only. */
export async function PATCH(request: Request) {
  const auth = await authUser();
  if ('error' in auth) return auth.error;
  if (auth.user.role !== 'team-leader') return Response.json({ ok: false, error: 'Only the Team Leader can update feedback.' }, { status: 403 });
  let body: Record<string, string>;
  try { body = await request.json(); } catch { return Response.json({ ok: false, error: 'Invalid request.' }, { status: 400 }); }
  if (!body.id || !['open', 'done'].includes(body.status)) return Response.json({ ok: false, error: 'Invalid status.' }, { status: 400 });
  const { error } = await getSupabase()!.from('advisor_feedback').update({ status: body.status }).eq('id', body.id);
  if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
  return Response.json({ ok: true });
}

/** DELETE /api/feedback?id= — Team Leader, own entries only. */
export async function DELETE(request: Request) {
  const auth = await authUser();
  if ('error' in auth) return auth.error;
  if (auth.user.role !== 'team-leader') return Response.json({ ok: false, error: 'Only the Team Leader can delete feedback.' }, { status: 403 });
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!id) return Response.json({ ok: false, error: 'Missing id.' }, { status: 400 });
  const { error } = await getSupabase()!.from('advisor_feedback').delete().eq('id', id).eq('created_by', auth.user.email);
  if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
  return Response.json({ ok: true });
}
