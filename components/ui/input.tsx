'use client';

import * as React from 'react';
import { Input as SdkInput, type InputOptions } from '@ui-sdk/react/input';
import { cn } from '@/components/ui/utils';

type InputChangeEvent = React.ChangeEvent<HTMLInputElement>;

export type InputProps = Omit<React.ComponentPropsWithoutRef<'input'>, 'onChange' | 'value' | 'defaultValue'> & {
  value?: string;
  defaultValue?: string;
  onChange?: React.ChangeEventHandler<HTMLInputElement>;
  onValueChange?: InputOptions['onValueChange'];
};

function changeEvent(value: string) {
  return {
    target: { value },
    currentTarget: { value },
  } as InputChangeEvent;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, onChange, onValueChange, ...props }, ref) => (
    <SdkInput
      ref={ref}
      className={cn(
        'flex h-9 w-full rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1 text-sm text-[var(--text)] shadow-sm placeholder:text-[var(--text-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)] disabled:cursor-not-allowed disabled:opacity-50',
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

Input.displayName = 'Input';
