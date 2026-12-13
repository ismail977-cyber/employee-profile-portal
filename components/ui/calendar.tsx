'use client';

import * as React from 'react';
import { DayPicker } from 'react-day-picker';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';
import { cn } from '@/components/ui/utils';

export type CalendarProps = React.ComponentProps<typeof DayPicker>;

export function Calendar({ className, classNames, showOutsideDays = true, ...props }: CalendarProps) {
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn('w-fit p-3', className)}
      classNames={{
        root: 'relative',
        months: 'flex flex-col gap-4 sm:flex-row',
        month: 'flex flex-col gap-4',
        month_caption: 'relative flex h-7 items-center justify-center',
        caption_label: 'text-sm font-medium',
        nav: 'absolute inset-x-1 top-0 flex items-center justify-between',
        button_previous: 'inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:bg-[var(--surface-2)] disabled:opacity-40',
        button_next: 'inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:bg-[var(--surface-2)] disabled:opacity-40',
        month_grid: 'w-full border-collapse',
        weekdays: 'flex',
        weekday: 'w-9 rounded-md text-center text-[0.8rem] font-normal text-[var(--text-3)]',
        week: 'mt-2 flex w-full',
        day: 'relative h-9 w-9 p-0 text-center text-sm',
        day_button: 'inline-flex h-9 w-9 items-center justify-center rounded-md p-0 font-normal text-[var(--text)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)] aria-selected:bg-[var(--accent)] aria-selected:text-white focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)]',
        selected: 'rounded-md bg-[var(--accent)] text-white',
        today: 'rounded-md border border-[var(--accent-border)]',
        outside: 'text-[var(--text-muted)] opacity-50',
        disabled: 'text-[var(--text-muted)] opacity-40',
        hidden: 'invisible',
        dropdowns: 'flex items-center justify-center gap-1',
        dropdown: 'rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 text-sm text-[var(--text)]',
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation = 'down', className: iconClassName, size = 16, ...iconProps }) => {
          const Icon =
            orientation === 'left'
              ? ChevronLeft
              : orientation === 'right'
                ? ChevronRight
                : orientation === 'up'
                  ? ChevronUp
                  : ChevronDown;
          return <Icon className={iconClassName} size={size} {...iconProps} />;
        },
      }}
      {...props}
    />
  );
}
