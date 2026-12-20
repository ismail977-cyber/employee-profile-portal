'use client';

import {
  Drawer as SdkDrawer,
  DrawerBackdrop as SdkDrawerBackdrop,
  DrawerClose as SdkDrawerClose,
  DrawerContent as SdkDrawerContent,
  DrawerDescription as SdkDrawerDescription,
  DrawerHandle,
  DrawerTitle as SdkDrawerTitle,
  DrawerTrigger,
} from '@ui-sdk/react/drawer';
import { cn } from '@/components/ui/utils';

export const Drawer = SdkDrawer;
export { DrawerHandle, DrawerTrigger };

export function DrawerBackdrop({ className, ...props }: React.ComponentProps<typeof SdkDrawerBackdrop>) {
  return (
    <SdkDrawerBackdrop
      className={cn(
        'fixed inset-0 z-40 bg-slate-950/45 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0',
        className,
      )}
      {...props}
    />
  );
}

export function DrawerContent({ className, ...props }: React.ComponentProps<typeof SdkDrawerContent>) {
  return (
    <SdkDrawerContent
      className={cn(
        'max-h-[100dvh] max-w-full overflow-y-auto border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-2xl outline-none',
        className,
      )}
      {...props}
    />
  );
}

export function DrawerTitle({ className, ...props }: React.ComponentProps<typeof SdkDrawerTitle>) {
  return <SdkDrawerTitle className={cn('text-lg font-semibold text-[var(--text)]', className)} {...props} />;
}

export function DrawerDescription({ className, ...props }: React.ComponentProps<typeof SdkDrawerDescription>) {
  return <SdkDrawerDescription className={cn('text-sm text-[var(--text-3)]', className)} {...props} />;
}

export function DrawerClose({ className, ...props }: React.ComponentProps<typeof SdkDrawerClose>) {
  return (
    <SdkDrawerClose
      className={cn(
        'inline-flex items-center justify-center rounded-md px-3 py-2 text-sm font-medium text-[var(--text-2)] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)] disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}
