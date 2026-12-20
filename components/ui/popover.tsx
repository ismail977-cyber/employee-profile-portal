'use client';

import * as React from 'react';
import {
  Popover as SdkPopover,
  PopoverClose,
  PopoverContent as SdkPopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from '@ui-sdk/react/popover';
import { cn } from '@/components/ui/utils';

export const Popover = SdkPopover;
export { PopoverClose, PopoverDescription, PopoverTitle, PopoverTrigger };

export function PopoverContent({
  className,
  sideOffset = 4,
  ...props
}: React.ComponentProps<typeof SdkPopoverContent>) {
  return (
    <SdkPopoverContent
      sideOffset={sideOffset}
      className={cn(
        'z-50 rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-lg outline-none data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0',
        className,
      )}
      {...props}
    />
  );
}
