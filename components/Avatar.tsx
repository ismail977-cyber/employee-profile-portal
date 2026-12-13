'use client';

import { useState } from 'react';
import { initials } from '@/lib/types';

export default function Avatar({
  name,
  photoUrl,
  size = 'md',
}: {
  name: string;
  photoUrl?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [failed, setFailed] = useState(false);
  const sizeCls =
    size === 'lg' ? 'h-24 w-24 text-3xl' : size === 'sm' ? 'h-10 w-10 text-sm' : 'h-16 w-16 text-xl';

  // Drive thumbnail URLs (drive.google.com/thumbnail) fail to load as
  // <img> on the live site even though the files are public — the
  // endpoint redirects and the image request is rejected in-page.
  // Use the direct lh3 image URL instead, which loads reliably in <img>.
  const src = toDirectImageUrl(photoUrl);

  if (!src || failed) {
    return (
      <div
        className={`${sizeCls} flex shrink-0 items-center justify-center rounded-full bg-brand-500 font-semibold text-white`}
        aria-label={name}
      >
        {initials(name)}
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return (
    <img
      src={src}
      alt={name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeCls} shrink-0 rounded-full object-cover ring-2 ring-white`}
    />
  );
}

/** Convert a Google Drive share/thumbnail link to a direct lh3 image URL.
 *  Plain filenames (e.g. "IMG-....jpg") and empty values return '' so the
 *  initials avatar is shown instead of a broken image. */
function toDirectImageUrl(url?: string): string {
  const s = String(url || '').trim();
  if (!s) return '';
  const thumb = s.match(/drive\.google\.com\/thumbnail\?(?:[^#]*&)?id=([^&#]+)/);
  if (thumb) return `https://lh3.googleusercontent.com/d/${thumb[1]}=w400`;
  const file = s.match(/drive\.google\.com\/file\/d\/([^/?#]+)/);
  if (file) return `https://lh3.googleusercontent.com/d/${file[1]}=w400`;
  const open = s.match(/drive\.google\.com\/open\?(?:[^#]*&)?id=([^&#]+)/);
  if (open) return `https://lh3.googleusercontent.com/d/${decodeURIComponent(open[1])}=w400`;
  const lh3 = s.match(/lh3\.googleusercontent\.com\/d\/([^/?#=]+)/);
  if (lh3) return `https://lh3.googleusercontent.com/d/${lh3[1]}=w400`;
  // Only keep values that are already a direct http(s) image URL.
  if (/^https?:\/\/.+\.(jpg|jpeg|png|webp|gif)(\?.*)?$/i.test(s)) return s;
  // Supabase Storage public URLs (portal photo uploads, 2026-12-13).
  if (/^https?:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\/public\//i.test(s)) return s;
  return '';
}
