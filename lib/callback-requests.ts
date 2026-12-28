import { getSupabase } from '@/lib/supabase';
import type { PortalUser } from '@/lib/leads-supabase';

/** Lead source recorded on leads created from a call back request. */
export const CALLBACK_LEAD_CHANNEL = 'Call Back Request';

/** Sheet names carry nicknames in brackets ("Tanjila Merin Muna (Merin)")
 *  and spelling variants; normalize both sides so advisors see their rows. */
export function normalizeAdvisorName(s: string): string {
  let out = s.toLowerCase().replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  out = out.replace(/^(mst|md|mr)\s+/, '');
  out = out.replace(/\bmuntaha\b/g, 'munthana');
  return out;
}

export interface CallbackRequest {
  source_row: number;
  digital_advisor: string | null;
  student_name: string | null;
  student_phone: string | null;
}

/** One request the user may act on: advisors only their own, Team Leader any. */
export async function getActionableCallback(
  user: PortalUser,
  sourceRow: number,
): Promise<{ ok: true; row: CallbackRequest } | { ok: false; error: string; status: number }> {
  if (user.role !== 'advisor' && user.role !== 'team-leader') {
    return { ok: false, status: 403, error: 'This action is not available for your role.' };
  }
  if (!Number.isInteger(sourceRow) || sourceRow <= 0) return { ok: false, status: 400, error: 'Missing request id.' };
  const sb = getSupabase();
  if (!sb) return { ok: false, status: 503, error: 'Supabase not configured.' };
  const { data, error } = await sb
    .from('callback_requests')
    .select('source_row,digital_advisor,student_name,student_phone')
    .eq('source_row', sourceRow)
    .maybeSingle();
  if (error) return { ok: false, status: 500, error: error.message };
  if (!data) return { ok: false, status: 404, error: 'Call back request not found.' };
  const mine = normalizeAdvisorName(user.advisorName || '');
  if (user.role === 'advisor' && (!mine || normalizeAdvisorName(String(data.digital_advisor || '')) !== mine)) {
    return { ok: false, status: 403, error: 'Access denied: not your request.' };
  }
  return { ok: true, row: data as CallbackRequest };
}

/** The Employee Database spelling of a sheet advisor name, or '' if unknown. */
export async function employeeNameFor(sheetName: string): Promise<string> {
  const wanted = normalizeAdvisorName(sheetName);
  const sb = getSupabase();
  if (!sb || !wanted) return '';
  const { data } = await sb.from('employees').select('employee_name');
  return data?.find((e) => normalizeAdvisorName(String(e.employee_name || '')) === wanted)?.employee_name || '';
}

export interface CallbackCall {
  at: string;
  by: string;
}

// Calls are kept in follow_up_history next to the calls made from leads.
// The code keeps them apart from LEAD-… entries, and the dialled number
// ties each call to its student: a sheet row number can be reused.
const callCode = (sourceRow: number) => `CALLBACK-${sourceRow}`;
const callNote = (number: string) => `Call Back Request: call placed to ${number} via i-help.`;

/** Record a placed call. Returns null when saving fails: the call itself
 *  already went through, so this must never fail the request. */
export async function logCallbackCall(
  user: PortalUser, sourceRow: number, number: string,
): Promise<CallbackCall | null> {
  const call: CallbackCall = { at: new Date().toISOString(), by: user.advisorName || user.email };
  try {
    const sb = getSupabase();
    if (!sb) return null;
    const { error } = await sb.from('follow_up_history').insert({
      changed_at: call.at,
      lead_code: callCode(sourceRow),
      updated_by_email: user.email,
      updated_by_name: call.by,
      role: user.role,
      new_follow_up_note: callNote(number),
    });
    if (error) throw new Error(error.message);
    return call;
  } catch (err) {
    console.warn(`[call] could not save call history for request ${sourceRow}: ${(err as Error)?.message || err}`);
    return null;
  }
}

/** Calls placed from the portal for these requests, newest first, keyed by
 *  source_row. Empty when the history can't be read. */
export async function callbackCallsFor(
  requests: { sourceRow: number; number: string }[],
): Promise<Map<number, CallbackCall[]>> {
  const out = new Map<number, CallbackCall[]>();
  const sb = getSupabase();
  if (!sb) return out;
  const byCode = new Map(requests.filter((r) => r.number).map((r) => [callCode(r.sourceRow), r]));
  const codes = Array.from(byCode.keys());
  const batches: string[][] = [];
  for (let i = 0; i < codes.length; i += 200) batches.push(codes.slice(i, i + 200));
  const results = await Promise.all(batches.map((batch) => sb
    .from('follow_up_history')
    .select('changed_at,lead_code,updated_by_name,new_follow_up_note')
    .in('lead_code', batch)
    .order('changed_at', { ascending: false })
    .limit(1000)));
  results.forEach(({ data, error }) => {
    if (error) console.warn(`[call] could not read call history: ${error.message}`);
    (data || []).forEach((h) => {
      const request = byCode.get(h.lead_code);
      if (!request || h.new_follow_up_note !== callNote(request.number)) return;
      const calls = out.get(request.sourceRow) || [];
      calls.push({ at: h.changed_at, by: h.updated_by_name || '' });
      out.set(request.sourceRow, calls);
    });
  });
  return out;
}
