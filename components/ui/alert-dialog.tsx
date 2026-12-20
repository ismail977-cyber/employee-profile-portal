'use client';

import {
  AlertDialog as SdkAlertDialog,
  AlertDialogBackdrop as SdkAlertDialogBackdrop,
  AlertDialogClose as SdkAlertDialogClose,
  AlertDialogContent as SdkAlertDialogContent,
  AlertDialogDescription as SdkAlertDialogDescription,
  AlertDialogTitle as SdkAlertDialogTitle,
} from '@ui-sdk/react/alert-dialog';
import { cn } from '@/components/ui/utils';

export const AlertDialog = SdkAlertDialog;

export function AlertDialogBackdrop({ className, ...props }: React.ComponentProps<typeof SdkAlertDialogBackdrop>) {
  return <SdkAlertDialogBackdrop className={cn('fixed inset-0 z-40 bg-slate-950/45', className)} {...props} />;
}

export function AlertDialogContent({ className, ...props }: React.ComponentProps<typeof SdkAlertDialogContent>) {
  return (
    <SdkAlertDialogContent
      className={cn(
        'fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[min(96vw,32rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-[var(--text)] shadow-2xl outline-none',
        className,
      )}
      {...props}
    />
  );
}

export function AlertDialogTitle({ className, ...props }: React.ComponentProps<typeof SdkAlertDialogTitle>) {
  return <SdkAlertDialogTitle className={cn('text-base font-semibold text-[var(--text)]', className)} {...props} />;
}

export function AlertDialogDescription({ className, ...props }: React.ComponentProps<typeof SdkAlertDialogDescription>) {
  return <SdkAlertDialogDescription className={cn('text-sm text-[var(--text-3)]', className)} {...props} />;
}

export function AlertDialogClose({ className, ...props }: React.ComponentProps<typeof SdkAlertDialogClose>) {
  return (
    <SdkAlertDialogClose
      className={cn(
        'inline-flex items-center justify-center rounded-md px-3 py-2 text-sm font-medium text-[var(--text-2)] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)] disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}
