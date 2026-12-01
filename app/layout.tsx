import type { Metadata } from 'next';
import Nav from '@/components/Nav';
import AuthSessionProvider from '@/components/SessionProvider';
import './globals.css';

export const metadata: Metadata = {
  title: 'Employee Profile — 10 Minute School Employee Portal',
  description: 'Employee directory for the Customer Experience Digital Team at 10 Minute School.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      {/* Apply the saved theme before first paint so the page never flashes
          the wrong theme. Reads localStorage 'portal-theme' ('light' |
          'dark' | 'blue'); Light is the default when nothing is saved. */}
      <script
        dangerouslySetInnerHTML={{
          __html: `(function(){try{var t=localStorage.getItem('portal-theme');if(t==='dark'||t==='blue'||t==='light'){document.documentElement.setAttribute('data-theme',t);}}catch(e){}})();`,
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
