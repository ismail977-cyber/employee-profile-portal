'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const items = [
  { label: 'Dashboard', href: '#', soon: true },
  { label: 'Employee Profile', href: '/', soon: false },
  { label: 'KPI Performance', href: '#', soon: true },
  { label: 'Sales Performance', href: '#', soon: true },
  { label: 'Potential Lead Management', href: '/leads', soon: false },
  { label: 'Settings', href: '#', soon: true },
];

export default function Nav() {
  const pathname = usePathname();

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-4 sm:px-6">
        <Link href="/" className="text-lg font-bold text-slate-900">
          10 Minute School <span className="text-brand-600">· Employee Portal</span>
        </Link>
        <nav className="flex flex-wrap gap-1 text-sm">
          {items.map((item) => (
            <span key={item.label}>
              {item.soon ? (
                <span className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-full px-3 py-1.5 text-slate-400">
                  {item.label}
                  <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Coming Soon
                  </span>
                </span>
              ) : (
                <Link
                  href={item.href}
                  aria-current={pathname === item.href ? 'page' : undefined}
                  className={
                    pathname === item.href
                      ? 'rounded-full bg-brand-50 px-3 py-1.5 font-semibold text-brand-700'
                      : 'rounded-full px-3 py-1.5 font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }
                >
                  {item.label}
                </Link>
              )}
            </span>
          ))}
        </nav>
      </div>
    </header>
  );
}
