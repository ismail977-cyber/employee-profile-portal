import { isSupabaseConfigured } from '@/lib/supabase';
import {
  ActivityAuthError,
  assertActivityAccess,
  canManageActivity,
  canViewTeamActivity,
  requireActivityUser,
} from '@/lib/activity-auth';
import {
  ActivityError,
  activityErrorResponse,
  createCategory,
  listAllCategories,
  listCategories,
} from '@/lib/activity';

export const dynamic = 'force-dynamic';

/** GET /api/activity/categories — active activity categories, display order.
 *  Any non-viewer role may read them (advisors need the dropdown; TL/reviewers
 *  need them for the team views). ?all=1 returns inactive categories too,
 *  but only for the Team Leader and reviewers — advisors always get active only. */
export async function GET(request: Request) {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    if (!isSupabaseConfigured()) {
      return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
    }
    const { searchParams } = new URL(request.url);
    const wantAll = searchParams.get('all') === '1';
    if (wantAll && canViewTeamActivity(user)) {
      const data = await listAllCategories();
      return Response.json({ ok: true, data });
    }
    const data = await listCategories();
    return Response.json({ ok: true, data });
  } catch (e) {
    return activityErrorResponse(e);
  }
}

/** POST /api/activity/categories {name, icon?, description?} — Team Leader
 *  only. The new category is appended at the end of the display order. */
export async function POST(request: Request) {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    if (!canManageActivity(user)) {
      throw new ActivityAuthError(403, 'Only the Team Leader can manage activity categories.');
    }
    if (!isSupabaseConfigured()) {
      return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
    }
    const body = (await request.json().catch(() => null)) as {
      name?: unknown;
      icon?: unknown;
      description?: unknown;
    } | null;
    if (!body || typeof body.name !== 'string' || !body.name.trim()) {
      throw new ActivityError(400, 'A category name is required.');
    }
    const data = await createCategory(user, {
      name: body.name,
      icon: typeof body.icon === 'string' ? body.icon : undefined,
      description: typeof body.description === 'string' ? body.description : undefined,
    });
    return Response.json({ ok: true, data });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
