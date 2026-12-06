// Roster (Activity Tracker Phase 2) — SERVER ONLY.
// Calls the Apps Script `roster` / `rosterDay` / `rosterMonth` actions
// (same API key as the rest of the portal, via lib/appscript — never in
// the client). The monthly roster file is found by Drive title search in
// Apps Script, never by a hardcoded spreadsheet ID. Types and pure time
// math live in lib/activity-format.ts so client components can use them.
import { callAppsScript } from '@/lib/appscript';
import type {
  RosterDay,
  RosterDayResponse,
  RosterMonthResponse,
} from '@/lib/activity-format';

export type {
  RosterDay,
  RosterDayAdvisor,
  RosterDayResponse,
  RosterMonthAdvisor,
  RosterMonthCell,
  RosterMonthResponse,
  RosterShift,
  RosterSlot,
  RosterStatus,
} from '@/lib/activity-format';
export {
  coveringIntervals,
  dayIntervals,
  dhakaMinutesOfDay,
  isWithinShift,
  overlapsShift,
  parseShiftMinutes,
  prevDayStr,
  shiftHours,
  slotInterval,
} from '@/lib/activity-format';

/** yyyy-MM-dd and a real calendar day. */
export function isValidDateStr(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const d = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)));
  return d.getUTCFullYear() === +date.slice(0, 4) && d.getUTCMonth() === +date.slice(5, 7) - 1 && d.getUTCDate() === +date.slice(8, 10);
}

function rosterError_(message: string): Error {
  return new Error(`Roster could not be loaded: ${message}`);
}

function assertOk_(json: unknown, what: string): void {
  const data = json as { ok?: boolean; error?: string };
  if (!data || data.ok !== true) throw rosterError_(data?.error || `${what} returned an unexpected response`);
}

/** One advisor's roster day. Missing file / row / cell -> status
 *  'no-roster' (never invented). Throws only when Apps Script itself
 *  cannot be reached or returns an error. */
export async function getRosterDay(iHelpId: string, date: string): Promise<RosterDay> {
  let json: unknown;
  try {
    ({ json } = await callAppsScript({ action: 'roster', iHelpId, date }));
  } catch (e) {
    throw rosterError_(String((e as Error)?.message || e));
  }
  assertOk_(json, 'roster');
  const d = json as RosterDay & { ok?: boolean };
  return {
    iHelpId: d.iHelpId || iHelpId,
    date: d.date || date,
    weekday: d.weekday || '',
    raw: d.raw || '',
    status: d.status || 'no-roster',
    shift: d.shift || null,
    bg: d.bg || '',
  };
}

/** Every advisor's roster day (Live board use — every signed-in team
 *  member reads the same day grid). Missing file / date -> empty
 *  advisors list. */
export async function getRosterDayForAll(date: string): Promise<RosterDayResponse> {
  let json: unknown;
  try {
    ({ json } = await callAppsScript({ action: 'rosterDay', date }));
  } catch (e) {
    throw rosterError_(String((e as Error)?.message || e));
  }
  assertOk_(json, 'rosterDay');
  const d = json as RosterDayResponse & { ok?: boolean };
  return {
    date: d.date || date,
    weekday: d.weekday || '',
    title: d.title || null,
    advisors: Array.isArray(d.advisors) ? d.advisors : [],
  };
}

/** The whole roster tab for one month. Every signed-in team member
 *  reads the same full grid (Team Roster page, Live board, Reports).
 *  `refresh` forces a fresh sheet read, bypassing the Apps Script cache
 *  — honored by the caller only for the Team Leader. Missing file ->
 *  empty dates/advisors. */
export async function getRosterMonth(
  year: number,
  month: number,
  refresh = false,
): Promise<RosterMonthResponse> {
  let json: unknown;
  try {
    ({ json } = await callAppsScript({
      action: 'rosterMonth',
      year: String(year),
      month: String(month),
      ...(refresh ? { refresh: '1' } : {}),
    }));
  } catch (e) {
    throw rosterError_(String((e as Error)?.message || e));
  }
  assertOk_(json, 'rosterMonth');
  const d = json as RosterMonthResponse & { ok?: boolean };
  return {
    year: d.year || year,
    month: d.month || month,
    title: d.title || null,
    fetchedAt: d.fetchedAt || null,
    dates: Array.isArray(d.dates) ? d.dates : [],
    advisors: Array.isArray(d.advisors)
      ? d.advisors.map((a) => ({
          iHelpId: a.iHelpId || '',
          name: a.name || '',
          designation: a.designation || '',
          device: (a as { device?: string }).device || '',
          gender: (a as { gender?: string }).gender || '',
          cells: Array.isArray(a.cells) ? a.cells : [],
        }))
      : [],
  };
}
