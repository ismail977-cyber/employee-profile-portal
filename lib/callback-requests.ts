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
