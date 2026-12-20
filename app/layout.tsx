import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import PortalShell from '@/components/PortalShell';
import AuthSessionProvider from '@/components/SessionProvider';
import './globals.css';

export const metadata: Metadata = {
  title: 'Employee Profile — 10 Minute School Employee Portal',
  description: 'Employee directory for the Customer Experience Digital Team at 10 Minute School.',
};

type PortalTheme = 'light' | 'dark' | 'blue' | 'brand';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Render the saved theme on <html> server-side, from the portal-theme
  // cookie set by components/ThemeSwitcher.tsx. This is what makes the
  // choice survive a reload: the page is served already themed, with no
  // flash and no dependence on localStorage.
  const saved = (await cookies()).get('portal-theme')?.value;
  const theme: PortalTheme =
    saved === 'dark' || saved === 'blue' || saved === 'brand' ? saved : 'light';

  // Read the session on the server and hand it to the client provider, so
  // useSession() is already resolved on first paint. Without this the Nav
  // renders with an empty auth area while /api/auth/session loads, then
  // the header reflows when the user name / Sign out button appears — and
  // a nav click landing in that reflow window could get lost (the nav
  // links themselves move). getServerSession only decodes the JWT from
  // the cookie (the Apps Script auth call happens at sign-in time only),
  // so this adds no network call to page loads.
  const session = await getServerSession(authOptions);

  // The Welcome Page is a standalone full-screen landing page with no
  // portal chrome: signed-out visitors render WITHOUT PortalShell (no
  // sidebar/header) and WITHOUT the centred <main> wrapper, so the
  // welcome page can be full-bleed. (Side effect: the small footer line
  // the PortalShell /login branch used to render is gone for signed-out
  // /login visitors; the login card itself is unchanged.)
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
        <AuthSessionProvider session={session}>
          {session ? <PortalShell>{children}</PortalShell> : <>{children}</>}
        </AuthSessionProvider>
      </body>
    </html>
  );
}
