// Premium left sidebar navigation for the portal.
//
// Dark navy sidebar, fixed on desktop (expanded 256px with icon + label,
// collapsed 64px icon-only with native tooltips), slide-in drawer on
// mobile with overlay + body scroll lock. Expandable groups (Lead
// Management, Activity Tracker, Team Roster) with chevron + smooth
// height animation; the group of the active route auto-expands and the
// active leaf + parent stay highlighted. Role visibility comes from
// lib/nav.ts and mirrors the existing page guards (hiding is not
// security — pages/APIs enforce their own authorization).
//
// The sidebar keeps its dark navy colours in ALL four portal themes
// (Light / Dark / Blue / Brand): it only uses Tailwind classes the
// theme remap in globals.css does not touch (raw white/slate/teal
// utilities and arbitrary hex values), never the remapped surface/text
// classes.
'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import {
  Activity,
  BarChart3,
  CalendarCheck,
  CalendarDays,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  Clock,
  Gauge,
  History,
  Inbox,
  LayoutDashboard,
  ListChecks,
  MessageSquare,
  Radio,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Target,
  Timer,
  TrendingUp,
  Users,
  Settings,
  X,
  type LucideIcon,
} from 'lucide-react';
import { pathMatches, visibleItems, type NavItem } from '@/lib/nav';

const ITEM_ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  users: Users,
  gauge: Gauge,
  trending: TrendingUp,
  target: Target,
  activity: Activity,
  calendar: CalendarDays,
  chat: MessageSquare,
  quality: ShieldCheck,
  feedback: ClipboardList,
  settings: Settings,
};

const CHILD_ICONS: Record<string, LucideIcon> = {
  '/leads': ListChecks,
  '/analytics': BarChart3,
  '/activity': Timer,
  '/activity/live': Radio,
  '/activity/reports': ClipboardList,
  '/activity/reconciliation': Clock,
  '/activity/settings': SlidersHorizontal,
  '/roster': CalendarDays,
  '/roster/my': CalendarCheck,
  '/roster/swap/new': Send,
  '/roster/swap/requests': Inbox,
  '/roster/swap/approvals': ShieldCheck,
  '/roster/swap/history': History,
};

function isItemActive(item: NavItem, pathname: string): boolean {
  if (item.children) return item.children.some((c) => pathMatches(c.href, pathname, c.exact));
  if (!item.href) return false;
  return pathMatches(item.href, pathname, item.exact);
}

export default function Sidebar({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  const pathname = usePathname();
  const { data: session } = useSession();
  const role = session?.user?.role;
  const items = useMemo(() => visibleItems(role), [role]);

  // Advisors link Employee Profile to their own profile page
  // (/employee/[employeeId] from the session); everyone else links to
  // the public directory (/). The session carries employeeId only for
  // advisors (Apps Script auth returns '' for TL / QA / viewer).
  const profileHref = session?.user?.employeeId ? `/employee/${session.user.employeeId}` : '/';

  // Which groups are expanded. The group of the active route is
  // auto-expanded on every navigation; the user can toggle the rest.
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  useEffect(() => {
    setOpenGroups((prev) => {
      const next = { ...prev };
      for (const item of items) {
        if (item.children && isItemActive(item, pathname)) next[item.label] = true;
      }
      return next;
    });
  }, [pathname, items]);

  const toggleGroup = (label: string) => {
    setOpenGroups((prev) => ({ ...prev, [label]: !prev[label] }));
  };

  const linkBase =
    'group flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors';
  const linkIdle = 'text-slate-300 hover:bg-white/5 hover:text-white';
  const linkActive = 'bg-teal-400/10 text-teal-300';
  const iconCls = 'h-[18px] w-[18px] shrink-0';

  const renderLeaf = (label: string, href: string, Icon: LucideIcon, indent: boolean, exact?: boolean) => {
    const active = pathMatches(href, pathname, exact);
    return (
      <Link
        key={href + label}
        href={href}
        onClick={onCloseMobile}
        aria-current={active ? 'page' : undefined}
        title={collapsed ? label : undefined}
        className={`${linkBase} ${indent ? 'pl-11' : ''} ${active ? linkActive : linkIdle}`}
      >
        <Icon className={iconCls} aria-hidden="true" />
        {!collapsed && <span className="truncate">{label}</span>}
        {!collapsed && active && (
          <span aria-hidden="true" className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-teal-400" />
        )}
      </Link>
    );
  };

  const renderItem = (item: NavItem) => {
    const Icon = ITEM_ICONS[item.icon] ?? LayoutDashboard;
    if (!item.children) {
      if (item.soon) {
        return (
          <span
            key={item.label}
            title={collapsed ? `${item.label} (Coming soon)` : undefined}
            className={`${linkBase} cursor-not-allowed text-[#64748b]`}
          >
            <Icon className={iconCls} aria-hidden="true" />
            {!collapsed && (
              <>
                <span className="truncate">{item.label}</span>
                <span className="ml-auto shrink-0 rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-300">
                  Soon
                </span>
              </>
            )}
          </span>
        );
      }
      const href = item.label === 'Employee Profile' ? profileHref : item.href ?? '/';
      const active = pathMatches(href, pathname, item.exact);
      return (
        <Link
          key={item.label}
          href={href}
          onClick={onCloseMobile}
          aria-current={active ? 'page' : undefined}
          title={collapsed ? item.label : undefined}
          className={`${linkBase} ${active ? linkActive : linkIdle}`}
        >
          <Icon className={iconCls} aria-hidden="true" />
          {!collapsed && <span className="truncate">{item.label}</span>}
          {!collapsed && active && (
            <span aria-hidden="true" className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-teal-400" />
          )}
        </Link>
      );
    }

    const open = !!openGroups[item.label];
    const activeParent = isItemActive(item, pathname);
    return (
      <div key={item.label}>
        <UiSdkButton variant="unstyled" size="unstyled"
          type="button"
          aria-expanded={open}
          title={collapsed ? item.label : undefined}
          onClick={() => {
            // In collapsed mode the button first expands the sidebar,
            // then opens the group — icon-only groups have no flyout.
            if (collapsed) onToggleCollapse();
            toggleGroup(item.label);
          }}
          className={`${linkBase} ${activeParent ? 'text-teal-300 hover:bg-white/5' : linkIdle}`}
        >
          <Icon className={iconCls} aria-hidden="true" />
          {!collapsed && (
            <>
              <span className="truncate">{item.label}</span>
              <ChevronDown
                aria-hidden="true"
                className={`ml-auto h-4 w-4 shrink-0 transition-transform duration-300 ${open ? 'rotate-180' : ''}`}
              />
            </>
          )}
        </UiSdkButton>
        {/* Smooth expand/collapse via the grid-rows animation trick. */}
        <div
          className={`grid transition-all duration-300 ease-in-out ${
            open && !collapsed ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
          }`}
        >
          <div className="overflow-hidden">
            <div className="mt-1 space-y-0.5">
              {item.children.map((child) => {
                const ChildIcon = CHILD_ICONS[child.href] ?? ListChecks;
                return renderLeaf(child.label, child.href, ChildIcon, true, child.exact);
              })}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Mobile overlay */}
      {mobileOpen && (
        <UiSdkButton variant="unstyled" size="unstyled"
          type="button"
          aria-label="Close navigation menu"
          onClick={onCloseMobile}
          className="no-print fixed inset-0 z-40 bg-slate-900/60 backdrop-blur-[2px] lg:hidden"
        />
      )}
      <aside
        aria-label="Main navigation"
        className={`no-print fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-[#0b1a2e] text-slate-300 shadow-xl transition-all duration-300 ease-in-out lg:z-30 ${
          collapsed ? 'lg:w-16' : 'lg:w-64'
        } ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Brand */}
        <div className="flex h-16 shrink-0 items-center gap-3 border-b border-white/10 px-4">
          <Link
            href="/"
            onClick={onCloseMobile}
            className="flex min-w-0 items-center gap-3"
            aria-label="10 Minute School Employee Portal — home"
          >
            <img src="/10ms-logo.png" alt="10 Minute School" className="h-9 w-9 shrink-0" />
            {!collapsed && (
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-sm font-bold text-white">10 Minute School</span>
                <span className="block truncate text-[11px] text-[#94a3b8]">Digital Team Employee Portal</span>
              </span>
            )}
          </Link>
          <UiSdkButton variant="unstyled" size="unstyled"
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="ml-auto rounded-md p-1.5 text-slate-300 hover:bg-white/10 hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </UiSdkButton>
        </div>

        {/* Nav items */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 [scrollbar-width:thin]">
          <div className="space-y-1">{items.map(renderItem)}</div>
        </nav>

        {/* Collapse toggle (desktop only) */}
        <div className="hidden shrink-0 border-t border-white/10 p-3 lg:block">
          <UiSdkButton variant="unstyled" size="unstyled"
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-white/5 hover:text-white"
          >
            {collapsed ? (
              <ChevronsRight className={iconCls} aria-hidden="true" />
            ) : (
              <>
                <ChevronsLeft className={iconCls} aria-hidden="true" />
                <span className="truncate">Collapse</span>
              </>
            )}
          </UiSdkButton>
        </div>
      </aside>
    </>
  );
}
