'use client';

import {
  Tabs as SdkTabs,
  TabsList as SdkTabsList,
  TabsPanel as SdkTabsPanel,
  TabsTab as SdkTabsTab,
} from '@ui-sdk/react/tabs';
import { cn } from '@/components/ui/utils';

export const Tabs = SdkTabs;

export function TabsList({ className, ...props }: React.ComponentProps<typeof SdkTabsList>) {
  return (
    <SdkTabsList
      className={cn('flex w-fit items-center gap-1 rounded-lg bg-[var(--surface-2)] p-1', className)}
      {...props}
    />
  );
}

export function TabsTab({ className, ...props }: React.ComponentProps<typeof SdkTabsTab>) {
  return (
    <SdkTabsTab
      className={cn(
        'inline-flex min-h-8 items-center justify-center rounded-md px-3 py-1.5 text-sm font-medium text-[var(--text-3)] transition-colors hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)] data-[selected]:bg-[var(--surface)] data-[selected]:text-[var(--text)] data-[selected]:shadow-sm disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

export const TabsPanel = SdkTabsPanel;
