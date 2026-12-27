'use client';

import * as React from 'react';
import { Button as SdkButton, type ButtonActionDetails } from '@ui-sdk/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/components/ui/utils';

export const buttonVariants = cva(
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)] disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors bg-[var(--accent)] text-white shadow-sm hover:opacity-90',
        outline: 'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)] shadow-sm hover:bg-[var(--surface-2)]',
        ghost: 'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors text-[var(--text-2)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]',
        destructive: 'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors bg-red-600 text-white shadow-sm hover:bg-red-700',
        success: 'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors bg-green-600 text-white shadow-sm hover:bg-green-700',
        unstyled: '',
      },
      size: {
        default: 'h-9 px-4 py-2',
        sm: 'h-8 rounded-md px-3',
        icon: 'h-9 w-9',
        unstyled: '',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export type ButtonProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> &
  VariantProps<typeof buttonVariants> & {
    onClick?:
      | React.MouseEventHandler<HTMLButtonElement>
      | ((event: React.MouseEvent<HTMLButtonElement>, details: ButtonActionDetails) => unknown);
  };

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, onClick, ...props }, ref) => (
    <SdkButton
      ref={ref}
      className={cn(buttonVariants({ variant, size }), className)}
      onClick={onClick ? (event, details) => (onClick as (event: React.MouseEvent<HTMLButtonElement>, details: ButtonActionDetails) => unknown)(event as React.MouseEvent<HTMLButtonElement>, details) : undefined}
      {...props}
    />
  ),
);

Button.displayName = 'Button';
