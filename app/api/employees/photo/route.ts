import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getPortalUser } from '@/lib/leads-supabase';
import { getSupabase } from '@/lib/supabase';
import { EMPLOYEE_PHOTO_BUCKET } from '@/lib/employees-db';

export const dynamic = 'force-dynamic';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/** POST /api/employees/photo — upload an employee photo from the portal.
 *  Team Leader only, re-derived server-side. Multipart form: `file`
 *  (jpg/png/webp, max 5 MB) and `employeeId` (used in the file name).
 *  Stores in the Supabase Storage bucket `employee-photos` (public, like
 *  the old anyone-with-the-link Drive photos) and returns the public URL
 *  to save into employees.photo_url. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized: sign-in required.' }, { status: 401 });
  if (user.role !== 'team-leader') {
    return Response.json(
      { ok: false, error: 'Only the Team Leader can upload employee photos.' },
      { status: 403 },
    );
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ ok: false, error: 'Invalid upload.' }, { status: 400 });
  }
  const file = form.get('file');
  const employeeId = String(form.get('employeeId') || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!(file instanceof File) || file.size === 0) {
    return Response.json({ ok: false, error: 'Please choose a photo to upload.' }, { status: 400 });
  }
  const ext = ALLOWED_TYPES[file.type];
  if (!ext) {
    return Response.json(
      { ok: false, error: 'Photo must be a JPG, PNG or WebP image.' },
      { status: 400 },
    );
  }
  if (file.size > MAX_PHOTO_BYTES) {
    return Response.json({ ok: false, error: 'Photo must be 5 MB or smaller.' }, { status: 400 });
  }

  const supabase = getSupabase();
  if (!supabase) {
    return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 500 });
  }

  const random = Math.random().toString(36).slice(2, 10);
  const path = `${employeeId || 'employee'}-${Date.now()}-${random}.${ext}`;
  const { error } = await supabase.storage
    .from(EMPLOYEE_PHOTO_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) {
    return Response.json(
      { ok: false, error: `Photo upload failed: ${error.message}` },
      { status: 500 },
    );
  }
  const { data } = supabase.storage.from(EMPLOYEE_PHOTO_BUCKET).getPublicUrl(path);
  return Response.json({ ok: true, photoUrl: data.publicUrl });
}
