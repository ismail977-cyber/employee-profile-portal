'use client';

import * as React from 'react';
import {
  DatePicker as SdkDatePicker,
  DatePickerContent,
  DatePickerInput,
  DatePickerTrigger,
} from '@ui-sdk/react/date-picker';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/components/ui/utils';

type ValueChangeEvent = React.ChangeEvent<HTMLInputElement>;

function changeEvent(value: string) {
  return { target: { value }, currentTarget: { value } } as ValueChangeEvent;
}

function formatIsoMonth(year: number, month: number) {
  return `${year}-${String(month + 1).padStart(2, '0')}`;
}

export interface DatePickerProps {
  value?: string;
  onChange?: (event: ValueChangeEvent) => void;
  min?: string;
  max?: string;
  name?: string;
  form?: string;
  id?: string;
  title?: string;
  'aria-label'?: string;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
}

export function DatePicker({
  value = '',
  onChange,
  min,
  max,
  name,
  form,
  id,
  title,
  'aria-label': ariaLabel,
  className,
  placeholder = 'MM/DD/YYYY',
  disabled,
  required,
}: DatePickerProps) {
  const label = ariaLabel ?? 'Date';

  return (
    <SdkDatePicker
      mode="single"
      value={value || null}
      onValueChange={(next) => onChange?.(changeEvent(typeof next === 'string' ? next : ''))}
      min={min}
      max={max}
      name={name}
      form={form}
      required={required}
      disabled={disabled}
      className="w-full"
    >
      <div className="relative w-full">
        <DatePickerInput
          id={id}
          title={title}
          aria-label={label}
          placeholder={placeholder}
          className={cn(
            'flex h-9 w-full rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1 pr-10 text-sm text-[var(--text)] shadow-sm placeholder:text-[var(--text-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)] disabled:cursor-not-allowed disabled:opacity-50',
            className,
          )}
        />
        <DatePickerTrigger
          type="button"
          title={title ?? `Open ${label.toLowerCase()} calendar`}
          aria-label={`Open ${label.toLowerCase()} calendar`}
          className="absolute right-1 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-[var(--text-3)] hover:bg-[var(--surface-2)] hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <CalendarDays className="h-4 w-4" aria-hidden="true" />
        </DatePickerTrigger>
      </div>
      <DatePickerContent
        align="start"
        sideOffset={4}
        className="z-50 w-max rounded-md border border-[var(--border)] bg-[var(--surface)] p-2 text-[var(--text)] shadow-lg outline-none data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0"
      />
    </SdkDatePicker>
  );
}

export interface MonthPickerProps {
  value?: string;
  onChange?: (event: ValueChangeEvent) => void;
  id?: string;
  'aria-label'?: string;
  className?: string;
  disabled?: boolean;
}

const MONTHS = Array.from({ length: 12 }, (_, month) =>
  new Intl.DateTimeFormat(undefined, { month: 'long' }).format(new Date(2020, month, 1)),
);

export function MonthPicker({ value = '', onChange, id, 'aria-label': ariaLabel, className, disabled }: MonthPickerProps) {
  const [rawYear, rawMonth] = value.split('-').map(Number);
  const chosenYear = rawYear || new Date().getFullYear();
  const chosenMonth = rawMonth ? rawMonth - 1 : new Date().getMonth();
  const [viewYear, setViewYear] = React.useState(chosenYear);

  React.useEffect(() => setViewYear(chosenYear), [chosenYear]);

  const chooseMonth = (month: number) => {
    onChange?.(changeEvent(formatIsoMonth(viewYear, month)));
  };

  return (
    <Popover>
      <PopoverTrigger
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        className={cn(
          'inline-flex h-9 w-full items-center justify-start gap-2 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-left text-sm font-normal text-[var(--text)] shadow-sm hover:bg-[var(--surface-2)] disabled:cursor-not-allowed disabled:opacity-50',
          className,
        )}
      >
        <CalendarDays className="h-4 w-4 shrink-0 opacity-70" aria-hidden="true" />
        {MONTHS[chosenMonth]} {chosenYear}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-3">
        <div className="mb-3 flex items-center justify-between">
          <Button type="button" variant="ghost" size="icon" aria-label="Previous year" onClick={() => setViewYear((year) => year - 1)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="text-sm font-medium">{viewYear}</span>
          <Button type="button" variant="ghost" size="icon" aria-label="Next year" onClick={() => setViewYear((year) => year + 1)}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {MONTHS.map((month, index) => (
            <Button
              key={month}
              type="button"
              variant={viewYear === chosenYear && index === chosenMonth ? 'default' : 'ghost'}
              size="sm"
              className="px-2"
              onClick={() => chooseMonth(index)}
            >
              {month.slice(0, 3)}
            </Button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export interface DateTimePickerProps {
  value?: string;
  onChange?: (event: ValueChangeEvent) => void;
  min?: string;
  max?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}

export function DateTimePicker({ value = '', onChange, min, max, ariaLabel, className, disabled }: DateTimePickerProps) {
  const [datePart, timePart = ''] = value.split('T');
  const [timeDraft, setTimeDraft] = React.useState(timePart);

  React.useEffect(() => setTimeDraft(timePart), [timePart]);

  const emit = (date: string, time: string) => {
    onChange?.(changeEvent(date ? `${date}T${time || '00:00'}` : ''));
  };

  return (
    <div className={cn('flex w-full items-center gap-2', className)} role="group" aria-label={ariaLabel}>
      <DatePicker
        value={datePart}
        min={min?.slice(0, 10)}
        max={max?.slice(0, 10)}
        disabled={disabled}
        aria-label={ariaLabel ? `${ariaLabel} date` : 'Select date'}
        className="min-w-0 flex-1"
        onChange={(event) => emit(event.target.value, timeDraft)}
      />
      <Input
        type="time"
        value={timeDraft}
        disabled={disabled}
        aria-label={ariaLabel ? `${ariaLabel} time` : 'Select time'}
        className="w-32 shrink-0 px-2"
        onChange={(event) => {
          setTimeDraft(event.target.value);
          if (datePart) emit(datePart, event.target.value);
        }}
      />
    </div>
  );
}
