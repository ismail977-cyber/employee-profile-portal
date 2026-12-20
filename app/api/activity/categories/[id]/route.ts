import { isSupabaseConfigured } from '@/lib/supabase';
import {
  ActivityAuthError,
  assertActivityAccess,
  canManageActivity,
  requireActivityUser,
} from '@/lib/activity-auth';
import { ActivityError, activityErrorResponse, updateCategory } from '@/lib/activity';

export const dynamic = 'force-dynamic';

/** PATCH /api/activity/categories/[id] {name?, icon?, description?,
 *  isActive?, displayOrder?} — Team Leader only. Renaming, icon/description
 *  changes and deactivation never delete history (sessions join by id).
 *  A displayOrder that collides with another category swaps the two. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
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
      isActive?: unknown;
      displayOrder?: unknown;
    } | null;
    if (!body || typeof body !== 'object') {
      throw new ActivityError(400, 'Nothing to update.');
    }
    const data = await updateCategory(user, {
      id,
      name: typeof body.name === 'string' ? body.name : undefined,
      icon: typeof body.icon === 'string' ? body.icon : undefined,
      description: typeof body.description === 'string' ? body.description : undefined,
      isActive: typeof body.isActive === 'boolean' ? body.isActive : undefined,
      displayOrder: typeof body.displayOrder === 'number' ? body.displayOrder : undefined,
    });
    return Response.json({ ok: true, data });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
