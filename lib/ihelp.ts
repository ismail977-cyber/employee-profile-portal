/** Server-side i-help click-to-call helper, shared by every page that can
 *  place a call. The API key comes only from the server env and is never
 *  logged or returned. */

/** Normalize to 01XXXXXXXXX (accepts 8801…, +880…, or a stripped leading 0).
 *  Returns '' when it is not a valid Bangladeshi mobile number. */
export function normalizeBdMobile(raw: string | null | undefined): string {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('880')) digits = digits.slice(2);
  if (/^1\d{9}$/.test(digits)) digits = `0${digits}`;
  return /^01\d{9}$/.test(digits) ? digits : '';
}

/** Ring the agent's i-help dialer and connect it to `number`. Failures use
 *  500, not 502/504: Cloudflare can replace those with its own HTML page,
 *  which hides the i-help reason from the agent. */
export async function placeIHelpCall(
  iHelpId: string,
  number: string,
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const agentUser = String(iHelpId || '').trim();
  if (!agentUser) {
    return { ok: false, status: 400, error: 'Your I-help ID is not set in your profile. Please inform your Team Leader.' };
  }
  const apiKey = (process.env.IHELP_API_KEY || '').trim();
  if (!apiKey) return { ok: false, status: 503, error: 'Call Now is not configured on the server yet.' };
  try {
    const res = await fetch('https://10msin.ihelpbd.com/ihelp_call_api/click_to_call.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: apiKey },
      body: JSON.stringify({ agent_user: agentUser, value: number }),
      signal: AbortSignal.timeout(20000),
    });
    const result = (await res.json().catch(() => ({}))) as { status?: string; data?: { result_reason?: string } };
    if (!res.ok || result.status !== 'SUCCESS') {
      const reason = result.data?.result_reason || `i-help HTTP ${res.status}`;
      console.warn(`[call] i-help rejected call for agent ${agentUser}: HTTP ${res.status} ${reason}`);
      return { ok: false, status: 500, error: `Call failed: ${reason.replace(/\.+$/, '')}. Make sure you are logged in to i-help.` };
    }
  } catch (err) {
    console.warn(`[call] i-help unreachable: ${(err as Error)?.message || err}`);
    return { ok: false, status: 500, error: 'Could not reach i-help. Please try again.' };
  }
  return { ok: true };
}
