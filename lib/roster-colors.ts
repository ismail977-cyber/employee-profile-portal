// Sheet-faithful shift colors — CLIENT-SAFE (pure helpers, no server
// imports). The roster sheet colors its shift cells with MANUAL fills,
// one color per shift value. The Apps Script `rosterMonth` / `rosterDay`
// / `roster` actions read each cell's fill with getBackgrounds() and
// send it as `bg` on the cell. These helpers turn that fill into
// rendering — the portal NEVER maps a shift value to a color itself, so
// a cell that is mis-filled in the sheet shows exactly as filled in the
// portal too. Cells with no fill come back '#ffffff' and fall back to
// the existing status pills.
import type { CSSProperties } from 'react';
import type { RosterMonthAdvisor, RosterMonthCell } from '@/lib/activity-format';

/** The sheet's manual fill for a cell, or null when the cell has no
 *  fill (white / empty / unparseable). */
export function sheetFillBg(cell: { bg?: string } | null | undefined): string | null {
  const bg = (cell?.bg || '').trim();
  if (!bg) return null;
  const lower = bg.toLowerCase();
  if (lower === '#ffffff' || lower === '#fff' || lower === 'white') return null;
  return bg;
}

/** Text color for a filled background, by the YIQ luminance rule:
 *  brightness = (r*299 + g*587 + b*114) / 1000; >= 128 -> dark slate
 *  text, below -> white text. (The same rule the web uses for
 *  readable text on a colored chip.) */
export function textColorForBg(hex: string): string {
  const m = hex.trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return '#1e293b'; // slate-800 — safe fallback
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 >= 128 ? '#1e293b' : '#ffffff';
}

/** Inline style that paints a cell with its sheet fill, or null when
 *  the cell has no fill (caller keeps the existing status pill). */
export function sheetCellStyle(cell: { bg?: string } | null | undefined): CSSProperties | null {
  const bg = sheetFillBg(cell);
  if (!bg) return null;
  return { backgroundColor: bg, color: textColorForBg(bg) };
}

/** Legend entries for a loaded grid: one chip per distinct shift label
 *  present in the month, with the FIRST-seen fill for that label. A
 *  label whose cells disagree on color in the sheet (e.g. a mis-filled
 *  '11:00-20:00') still shows one chip — the grid cells themselves
 *  always render their own per-cell fill. `indexes` are the valid date
 *  column indexes of the loaded month. */
export function legendEntries(
  advisors: RosterMonthAdvisor[],
  indexes: number[],
): { label: string; bg: string }[] {
  const seen = new Map<string, string>();
  for (const adv of advisors) {
    for (const i of indexes) {
      const cell = adv.cells[i];
      if (!cell || cell.status === 'no-roster') continue;
      const bg = sheetFillBg(cell);
      if (!bg) continue;
      if (!seen.has(cell.label)) seen.set(cell.label, bg);
    }
  }
  return [...seen.entries()].map(([label, bg]) => ({ label, bg }));
}
