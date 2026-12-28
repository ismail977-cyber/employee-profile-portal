import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';
import { getLeadFromSupabase, getPortalUser } from '@/lib/leads-supabase';
import { isReviewerRole } from '@/lib/roles';

export const dynamic = 'force-dynamic';

/** POST /api/leads/call { leadId }
 *  Call Now (i-help click-to-call, Ismail approved 2026-12-27).
 *  Advisor: own leads only (enforced by getLeadFromSupabase).
 *  Team Leader/Admin: any lead. Viewer/reviewer: blocked.
 *  agent_user = advisor's I-help ID number. API key only from
 *  server env IHELP_API_KEY — never logged or returned. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  if (!isSupabaseConfigured()) {
    return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
  }
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized: sign-in required.' }, { status: 401 });
  if (user.role === 'viewer' || isReviewerRole(user.role)) {
    return Response.json({ ok: false, error: 'Call Now is not available for your role.' }, { status: 403 });
  }
  let leadId = '';
  try {
    const body = (await request.json()) as { leadId?: string };
    leadId = String(body.leadId || '').trim();
  } catch {
    return Response.json({ ok: false, error: 'Invalid request.' }, { status: 400 });
  }
  if (!leadId) return Response.json({ ok: false, error: 'Missing leadId.' }, { status: 400 });

  const leadRes = await getLeadFromSupabase(user, leadId);
  if (!leadRes.ok || !leadRes.data) {
    const notAuth = (leadRes.error || '').includes('Not authorized');
    return Response.json(
      { ok: false, error: notAuth ? 'You can call only your own leads.' : leadRes.error || 'Lead not found.' },
      { status: notAuth ? 403 : 404 },
    );
  }
  const lead = leadRes.data;
  let digits = (lead.phoneDigits || lead.phoneNumber || '').replace(/\D/g, '');
  if (digits.startsWith('880')) digits = digits.slice(2);
  if (!/^01\d{9}$/.test(digits)) {
    return Response.json({ ok: false, error: 'This lead has no valid mobile number (01XXXXXXXXX).' }, { status: 400 });
  }
  const agentUser = String(user.iHelpId || '').trim();
  if (!agentUser) {
    return Response.json(
      { ok: false, error: 'Your I-help ID is not set in your profile. Please inform your Team Leader.' },
      { status: 400 },
    );
  }
  const apiKey = (process.env.IHELP_API_KEY || '').trim();
  if (!apiKey) {
    return Response.json({ ok: false, error: 'Call Now is not configured on the server yet.' }, { status: 503 });
  }

  // Not 502/504: Cloudflare can replace those with its own HTML page,
  // which hides the i-help reason from the agent.
  let result: { status?: string; data?: { result_reason?: string } } = {};
  try {
    const res = await fetch('https://10msin.ihelpbd.com/ihelp_call_api/click_to_call.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: apiKey },
      body: JSON.stringify({ agent_user: agentUser, value: digits }),
      signal: AbortSignal.timeout(20000),
    });
    result = (await res.json().catch(() => ({}))) as typeof result;
    if (!res.ok || result.status !== 'SUCCESS') {
      console.warn(`[call] i-help rejected call for agent ${agentUser}: HTTP ${res.status} ${result.data?.result_reason || 'no reason given'}`);
      return Response.json(
        { ok: false, error: `Call failed: ${(result.data?.result_reason || `i-help HTTP ${res.status}`).replace(/\.+$/, '')}. Make sure you are logged in to i-help.` },
        { status: 500 },
      );
    }
  } catch (err) {
    console.warn(`[call] i-help unreachable: ${(err as Error)?.message || err}`);
    return Response.json({ ok: false, error: 'Could not reach i-help. Please try again.' }, { status: 500 });
  }

  // Log attempt in follow-up history (best effort, never blocks the call).
  try {
    const sb = getSupabase();
    if (sb) {
      await sb.from('follow_up_history').insert({
        changed_at: new Date().toISOString(),
        lead_code: lead.leadId,
        sheet_row: lead.rowNumber,
        updated_by_email: user.email,
        updated_by_name: user.advisorName || user.email,
        role: user.role,
        old_lead_status: lead.status,
        new_lead_status: lead.status,
        old_calling_status: lead.callingStatus,
        new_calling_status: lead.callingStatus,
        old_remarks: lead.remarks || '',
        new_remarks: lead.remarks || '',
        old_follow_up_note: lead.followUpNote || '',
        new_follow_up_note: `Call Now: call placed to ${digits} via i-help.`,
        new_expiry_date: lead.deadline || '',
      });
    }
  } catch {
    // history log is best-effort
  }
  return Response.json({ ok: true, message: `Calling ${digits}… please stay logged in to i-help.` });
}
