import { TtlCache } from '@/lib/ttl-cache';
import type { PortalUser } from '@/lib/leads-supabase';

/** Signed-in users' roles, kept for 60 seconds: the Apps Script `auth`
 *  lookup takes over a second and runs on nearly every API request.
 *  Refused lookups are not cached. Role and employee edits made in the
 *  portal clear this; edits made directly in the sheet apply within 60s. */
export const portalUserCache = new TtlCache<PortalUser | null>(60_000, 200, (user) => user !== null);
