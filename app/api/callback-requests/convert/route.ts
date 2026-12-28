import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getPortalUser, invalidateLeadRowsCache } from '@/lib/leads-supabase';
import { submitLeadToSupabase } from '@/lib/leads-write';
import { CALLBACK_LEAD_CHANNEL, employeeNameFor, getActionableCallback } from '@/lib/callback-requests';

export const dynamic = 'force-dynamic';

/** POST /api/callback-requests/convert { source_row, studentName, phone, course, remarks }
 *  Adds a call back request to Potential Leads. The lead belongs to the
 *  request's own advisor; the channel is fixed server-side. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized.' }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const found = await getActionableCallback(user, Number(body.source_row));
  if (!found.ok) return Response.json({ ok: false, error: found.error }, { status: found.status });
  const text = (key: string) => (typeof body[key] === 'string' ? (body[key] as string) : '');
  try {
    const assignTo = user.role === 'team-leader' ? await employeeNameFor(found.row.digital_advisor || '') : undefined;
    const result = await submitLeadToSupabase(
      user,
      {
        studentName: text('studentName'),
        phone: text('phone'),
        course: text('course'),
        remarks: text('remarks'),
        channel: CALLBACK_LEAD_CHANNEL,
      },
      { assignTo },
    );
    if (result.ok) invalidateLeadRowsCache();
    return Response.json(result, { status: result.ok ? 200 : 400 });
  } catch (err) {
    return Response.json({ ok: false, error: String((err as Error)?.message || err) }, { status: 500 });
  }
}
