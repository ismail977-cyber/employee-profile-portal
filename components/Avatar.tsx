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

  if (!photoUrl || failed) {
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
      src={photoUrl}
      alt={name}
      onError={() => setFailed(true)}
      className={`${sizeCls} shrink-0 rounded-full object-cover ring-2 ring-white`}
    />
  );
}
