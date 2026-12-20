'use client';

import * as React from 'react';
import { Textarea as SdkTextarea, type TextareaOptions } from '@ui-sdk/react/textarea';
import { cn } from '@/components/ui/utils';

type TextareaChangeEvent = React.ChangeEvent<HTMLTextAreaElement>;

export type TextareaProps = Omit<React.ComponentPropsWithoutRef<'textarea'>, 'onChange' | 'value' | 'defaultValue' | 'onSubmit'> & {
  value?: string;
  defaultValue?: string;
  onChange?: React.ChangeEventHandler<HTMLTextAreaElement>;
  onValueChange?: TextareaOptions['onValueChange'];
  onSubmit?: TextareaOptions['onSubmit'];
};

function changeEvent(value: string) {
  return {
    target: { value },
    currentTarget: { value },
  } as TextareaChangeEvent;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, onChange, onValueChange, ...props }, ref) => (
    <SdkTextarea
      ref={ref}
      className={cn(
        'flex min-h-20 w-full rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] shadow-sm placeholder:text-[var(--text-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)] disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      onValueChange={(value, details) => {
        onValueChange?.(value, details);
        onChange?.(changeEvent(value));
      }}
      {...props}
    />
  ),
);

Textarea.displayName = 'Textarea';
