'use client';

import {
  Dialog as SdkDialog,
  DialogBackdrop as SdkDialogBackdrop,
  DialogClose as SdkDialogClose,
  DialogContent as SdkDialogContent,
  DialogDescription as SdkDialogDescription,
  DialogTitle as SdkDialogTitle,
  DialogTrigger,
  DialogViewport,
} from '@ui-sdk/react/dialog';
import { cn } from '@/components/ui/utils';

export const Dialog = SdkDialog;
export { DialogTrigger, DialogViewport };

export function DialogBackdrop({ className, ...props }: React.ComponentProps<typeof SdkDialogBackdrop>) {
  return (
    <SdkDialogBackdrop
      className={cn(
        'fixed inset-0 z-40 bg-slate-950/45 transition-opacity data-[starting-style]:opacity-0 data-[ending-style]:opacity-0',
        className,
      )}
      {...props}
    />
  );
}

export function DialogContent({ className, ...props }: React.ComponentProps<typeof SdkDialogContent>) {
  return (
    <SdkDialogContent
      className={cn(
        'fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[min(96vw,48rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-[var(--text)] shadow-2xl outline-none data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0',
        className,
      )}
      {...props}
    />
  );
}

export function DialogTitle({ className, ...props }: React.ComponentProps<typeof SdkDialogTitle>) {
  return <SdkDialogTitle className={cn('text-lg font-semibold text-[var(--text)]', className)} {...props} />;
}

export function DialogDescription({ className, ...props }: React.ComponentProps<typeof SdkDialogDescription>) {
  return <SdkDialogDescription className={cn('text-sm text-[var(--text-3)]', className)} {...props} />;
}

export function DialogClose({ className, ...props }: React.ComponentProps<typeof SdkDialogClose>) {
  return (
    <SdkDialogClose
      className={cn(
        'inline-flex items-center justify-center rounded-md px-3 py-2 text-sm font-medium text-[var(--text-2)] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)] disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}
