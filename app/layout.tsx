import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Nav from '@/components/Nav';
import AuthSessionProvider from '@/components/SessionProvider';
import './globals.css';

export const metadata: Metadata = {
  title: 'Employee Profile — 10 Minute School Employee Portal',
  description: 'Employee directory for the Customer Experience Digital Team at 10 Minute School.',
};

type PortalTheme = 'light' | 'dark' | 'blue' | 'brand';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // Render the saved theme on <html> server-side, from the portal-theme
  // cookie set by components/ThemeSwitcher.tsx. This is what makes the
  // choice survive a reload: the page is served already themed, with no
  // flash and no dependence on localStorage.
  const saved = cookies().get('portal-theme')?.value;
  const theme: PortalTheme =
    saved === 'dark' || saved === 'blue' || saved === 'brand' ? saved : 'light';

  return (
    <html lang="en" data-theme={theme} suppressHydrationWarning>
      {/* Apply the saved theme before first paint so the page never flashes
          the wrong theme. Reads localStorage 'portal-theme' ('light' |
          'dark' | 'blue' | 'brand'); Light is the default when nothing is
          saved. The server-rendered data-theme above already agrees with
          this whenever the cookie is set; this script covers the
          localStorage backup and any case where the cookie is missing. */}
      <script
        dangerouslySetInnerHTML={{
          __html: `(function(){try{var t=localStorage.getItem('portal-theme');if(t==='dark'||t==='blue'||t==='brand'||t==='light'){document.documentElement.setAttribute('data-theme',t);}}catch(e){}})();`,
        }}
      />
      <body>
        <AuthSessionProvider>
          <Nav />
          <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">{children}</main>
          <footer className="mx-auto max-w-7xl px-4 pb-8 text-center text-xs text-slate-400 sm:px-6">
            Employee Profile · Customer Experience Digital Team · 10 Minute School
          </footer>
        </AuthSessionProvider>
      </body>
    </html>
  );
}
