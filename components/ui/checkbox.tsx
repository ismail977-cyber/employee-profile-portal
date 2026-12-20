'use client';

import * as React from 'react';
import {
  Checkbox as SdkCheckbox,
  CheckboxIndicator,
  type CheckboxOptions,
} from '@ui-sdk/react/checkbox';
import { Check } from 'lucide-react';
import { cn } from '@/components/ui/utils';

type CheckboxChangeEvent = React.ChangeEvent<HTMLInputElement>;

export type CheckboxProps = Omit<React.ComponentPropsWithoutRef<typeof SdkCheckbox>, 'className' | 'onCheckedChange'> & {
  className?: string;
  checked?: CheckboxOptions['checked'];
  defaultChecked?: CheckboxOptions['defaultChecked'];
  value?: string;
  onChange?: React.ChangeEventHandler<HTMLInputElement>;
  onCheckedChange?: CheckboxOptions['onCheckedChange'];
};

function changeEvent(checked: boolean) {
  return {
    target: { checked },
    currentTarget: { checked },
  } as CheckboxChangeEvent;
}

export function Checkbox({ className, onChange, onCheckedChange, ...props }: CheckboxProps) {
  return (
    <SdkCheckbox
      className={cn(
        'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-[var(--border-strong)] bg-[var(--surface)] text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)] data-[checked]:border-[var(--accent)] data-[checked]:bg-[var(--accent)] data-[indeterminate]:border-[var(--accent)] data-[indeterminate]:bg-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      onCheckedChange={(checked, details) => {
        onCheckedChange?.(checked, details);
        onChange?.(changeEvent(checked === true));
      }}
      {...props}
    >
      <CheckboxIndicator aria-hidden="true" className="inline-flex items-center justify-center">
        <Check className="h-3 w-3" strokeWidth={3} />
      </CheckboxIndicator>
    </SdkCheckbox>
  );
}
