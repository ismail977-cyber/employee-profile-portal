import { isSupabaseConfigured } from '@/lib/supabase';
import { assertActivityAccess, requireActivityUser } from '@/lib/activity-auth';
import { activityErrorResponse, listCategories } from '@/lib/activity';

export const dynamic = 'force-dynamic';

/** GET /api/activity/categories — active activity categories, display order.
 *  Any non-viewer role may read them (advisors need the dropdown; TL/QA
 *  need them for the later team views). */
export async function GET() {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    if (!isSupabaseConfigured()) {
      return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
    }
    const data = await listCategories();
    return Response.json({ ok: true, data });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
