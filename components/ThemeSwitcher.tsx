'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { useEffect, useState } from 'react';

export type PortalTheme = 'light' | 'dark' | 'blue' | 'brand';

const THEMES: { id: PortalTheme; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'blue', label: 'Blue' },
  { id: 'brand', label: 'Brand' },
];

const STORAGE_KEY = 'portal-theme';

/** Write the theme to a cookie as well as localStorage, so the server can
 * render data-theme on <html> for the next page load (see app/layout.tsx).
 * This is what makes the choice survive a reload even when localStorage
 * is unavailable or cleared. */
function saveTheme(next: PortalTheme) {
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Private browsing etc. — theme still applies for this session.
  }
  try {
    document.cookie = `${STORAGE_KEY}=${next}; path=/; max-age=31536000; SameSite=Lax`;
  } catch {
    // Cookie blocked — localStorage / the pre-paint script still apply it.
  }
}

/**
 * Light / Dark / Blue / Brand theme switcher shown in the Nav on every page.
 * The choice is saved in localStorage, so each advisor keeps their own
 * theme on their own device. The active theme is applied as
 * data-theme on <html>; see app/globals.css for the theme variables.
 */
export default function ThemeSwitcher() {
  const [theme, setTheme] = useState<PortalTheme>('light');

  // The pre-paint script in app/layout.tsx already set data-theme from
  // localStorage; read it back so the switcher matches on first render.
  useEffect(() => {
    const current = document.documentElement.getAttribute('data-theme');
    if (current === 'dark' || current === 'blue' || current === 'brand' || current === 'light') {
      setTheme(current);
    }
  }, []);

  const applyTheme = (next: PortalTheme) => {
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    saveTheme(next);
  };

  return (
    <div
      role="group"
      aria-label="Theme"
      className="flex items-center rounded-lg border border-slate-300 bg-white p-0.5"
    >
      {THEMES.map((t) => (
        <UiSdkButton variant="unstyled" size="unstyled"
          key={t.id}
          type="button"
          aria-pressed={theme === t.id}
          onClick={() => applyTheme(t.id)}
          className={
            theme === t.id
              ? 'rounded-md bg-brand-600 px-2.5 py-1 text-xs font-semibold text-white'
              : 'rounded-md px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }
        >
          {t.label}
        </UiSdkButton>
      ))}
    </div>
  );
}
