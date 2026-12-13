'use client';

import * as React from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/components/ui/utils';

type ValueChangeEvent = React.ChangeEvent<HTMLInputElement>;

function changeEvent(value: string) {
  return { target: { value }, currentTarget: { value } } as ValueChangeEvent;
}

function parseDate(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day, 12);
}

function formatDate(date?: Date) {
  if (!date || Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export interface DatePickerProps {
  value?: string;
  onChange?: (event: ValueChangeEvent) => void;
  min?: string;
  max?: string;
  name?: string;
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
  id,
  title,
  'aria-label': ariaLabel,
  className,
  placeholder = 'Pick a date',
  disabled,
  required,
}: DatePickerProps) {
  const selected = parseDate(value);
  const minDate = parseDate(min);
  const maxDate = parseDate(max);
  const isDisabled = (date: Date) => {
    const iso = formatDate(date);
    return Boolean((min && iso < min) || (max && iso > max));
  };

  const setDate = (date?: Date) => onChange?.(changeEvent(formatDate(date)));

  return (
    <>
      {name && <input type="hidden" name={name} value={value} />}
      <Popover>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            disabled={disabled}
            title={title}
            aria-label={ariaLabel}
            aria-required={required}
            className={cn('w-full justify-start gap-2 px-3 text-left font-normal', !value && 'text-[var(--text-muted)]', className)}
          >
            <CalendarDays className="h-4 w-4 shrink-0 opacity-70" aria-hidden="true" />
            <span className="truncate">
              {selected
                ? new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' }).format(selected)
                : placeholder}
            </span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-0">
          <Calendar
            mode="single"
            selected={selected}
            onSelect={setDate}
            disabled={isDisabled}
            startMonth={minDate}
            endMonth={maxDate}
            autoFocus
          />
          {value && (
            <div className="border-t border-[var(--border)] p-2">
              <Button type="button" variant="ghost" size="sm" className="w-full" onClick={() => setDate(undefined)}>
                <X className="h-4 w-4" aria-hidden="true" /> Clear date
              </Button>
            </div>
          )}
        </PopoverContent>
      </Popover>
    </>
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
    onChange?.(changeEvent(`${viewYear}-${String(month + 1).padStart(2, '0')}`));
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          disabled={disabled}
          aria-label={ariaLabel}
          className={cn('w-full justify-start gap-2 px-3 text-left font-normal', className)}
        >
          <CalendarDays className="h-4 w-4 shrink-0 opacity-70" aria-hidden="true" />
          {MONTHS[chosenMonth]} {chosenYear}
        </Button>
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
    <div className={cn('flex w-full items-center gap-2', className)} aria-label={ariaLabel}>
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
