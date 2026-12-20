import { ActivityError, activityErrorResponse } from '@/lib/activity';
import { assertActivityAccess, requireActivityUser } from '@/lib/activity-auth';
import { getSwapAudit, getSwapRequest, requireSwapDb } from '@/lib/swap-db';

export const dynamic = 'force-dynamic';

/** GET /api/roster/swap/requests/[id] — detail + audit trail. Advisors
 *  must be the requester or the partner (anything else is a 404, so the
 *  request's existence is not leaked); Team Leader / QA may view any. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    const supabase = requireSwapDb();
    const request = await getSwapRequest(supabase, id);
    if (!request) throw new ActivityError(404, 'Swap request not found.');
    if (
      user.role === 'advisor' &&
      user.iHelpId !== request.requesterIHelpId &&
      user.iHelpId !== request.partnerIHelpId
    ) {
      throw new ActivityError(404, 'Swap request not found.');
    }
    const audit = await getSwapAudit(supabase, request.id);
    return Response.json({ ok: true, data: { request, audit } });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
