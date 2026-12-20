import { ActivityError, activityErrorResponse } from '@/lib/activity';
import {
  assertActivityAccess,
  canManageActivity,
  requireActivityUser,
} from '@/lib/activity-auth';
import {
  assertSwapWritable,
  getSwapRequest,
  insertSwapAudit,
  loadSwapGrid,
  requireSwapDb,
  runSwapSync,
  updateSwapRequest,
} from '@/lib/swap-db';

export const dynamic = 'force-dynamic';

/** POST /api/roster/swap/requests/[id]/retry-sync — Team Leader only;
 *  status must be sync_failed. First revalidates: both current cells in
 *  the freshly loaded month grid must still equal the stored current
 *  raws — if either differs, the request stays sync_failed with a clear
 *  error and a 'sync_failed' audit row. Otherwise the sync runs again
 *  via the shared runSwapSync (audit 'sync_retried' first). */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    assertSwapWritable(user);
    if (!canManageActivity(user)) {
      throw new ActivityError(403, 'Only the Team Leader can retry a swap sync.');
    }
    const supabase = requireSwapDb();
    const swap = await getSwapRequest(supabase, id);
    if (!swap) throw new ActivityError(404, 'Swap request not found.');
    if (swap.status !== 'sync_failed') {
      throw new ActivityError(400, 'Only a sync-failed swap request can be retried.');
    }
    const grid = await loadSwapGrid(swap.effectiveDate);
    const norm = (s: string) => String(s || '').trim().replace(/\s+/g, '');
    const dateIndex = grid.dates.findIndex((d) => d.date === swap.effectiveDate);
    const rosterChanged = (iHelpId: string, storedRaw: string): boolean => {
      const advisor = grid.advisors.find((a) => a.iHelpId === iHelpId);
      if (!advisor || dateIndex < 0) return true;
      const cell = advisor.cells[dateIndex];
      if (!cell || !cell.raw) return true;
      return norm(cell.raw) !== norm(storedRaw);
    };
    if (
      rosterChanged(swap.requesterIHelpId, swap.requesterCurrentRaw) ||
      rosterChanged(swap.partnerIHelpId, swap.partnerCurrentRaw)
    ) {
      const syncError = 'The roster has changed since submission — please review before retrying.';
      const updated = await updateSwapRequest(supabase, swap.id, {
        sync_error: syncError,
      });
      await insertSwapAudit(supabase, swap.id, user.email, user.role, 'sync_failed', {
        request_code: swap.requestCode,
        attempt: swap.syncAttempts,
        error: syncError,
      });
      return Response.json({ ok: true, data: { request: updated } });
    }
    const synced = await runSwapSync(supabase, swap, user.email, 'sync_retried');
    return Response.json({ ok: true, data: { request: synced } });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
