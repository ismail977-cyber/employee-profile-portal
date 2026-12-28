import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser } from '@/lib/leads-supabase';
import { isReviewerRole } from '@/lib/roles';

export const dynamic = 'force-dynamic';

/** POST /api/leads/call/hangup
 *  Ends the signed-in user's own click-to-call call in i-help. The API
 *  hangs up by agent, not by lead, so agent_user is always derived from
 *  the session and never accepted from the client. */
export async function POST() {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  if (!isSupabaseConfigured()) {
    return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
  }
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized: sign-in required.' }, { status: 401 });
  if (user.role === 'viewer' || isReviewerRole(user.role)) {
    return Response.json({ ok: false, error: 'Hang Up is not available for your role.' }, { status: 403 });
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
    return Response.json({ ok: false, error: 'Hang Up is not configured on the server yet.' }, { status: 503 });
  }

  // Not 502/504: Cloudflare can replace those with its own HTML page,
  // which hides the i-help reason from the agent.
  try {
    const res = await fetch('https://10msin.ihelpbd.com/ihelp_call_api/call_hangup.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: apiKey },
      body: JSON.stringify({ agent_user: agentUser, call_type: 'Click2Call' }),
      signal: AbortSignal.timeout(20000),
    });
    const result = (await res.json().catch(() => ({}))) as { status?: string; data?: { result_reason?: string } };
    if (!res.ok || result.status !== 'SUCCESS') {
      console.warn(`[hangup] i-help rejected hangup for agent ${agentUser}: HTTP ${res.status} ${result.data?.result_reason || 'no reason given'}`);
      return Response.json(
        { ok: false, error: `Hang up failed: ${(result.data?.result_reason || `i-help HTTP ${res.status}`).replace(/\.+$/, '')}. If the call is still active, end it in i-help.` },
        { status: 500 },
      );
    }
  } catch (err) {
    console.warn(`[hangup] i-help unreachable: ${(err as Error)?.message || err}`);
    return Response.json({ ok: false, error: 'Could not reach i-help. If the call is still active, end it in i-help.' }, { status: 500 });
  }
  return Response.json({ ok: true, message: 'Call ended.' });
}
