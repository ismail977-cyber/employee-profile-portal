'use client';

import * as React from 'react';
import {
  CalendarDay,
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
  DatePicker as SdkDatePicker,
  DatePickerContent,
  DatePickerInput,
  DatePickerPreset,
  DatePickerTrigger,
  type DatePickerValue,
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

export interface DateRange {
  from: string;
  to: string;
}

export interface DateRangePickerProps {
  from: string;
  to: string;
  onChange: (range: DateRange) => void;
  fromLabel?: string;
  toLabel?: string;
  min?: string;
  max?: string;
  allTimeStart?: string;
  timeZone?: string;
  showPresets?: boolean;
  showAllTime?: boolean;
  className?: string;
  disabled?: boolean;
}

function todayInTimeZone(timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function addDays(iso: string, days: number) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function DateRangePicker({
  from,
  to,
  onChange,
  fromLabel = 'Start date',
  toLabel = 'End date',
  min,
  max,
  allTimeStart,
  timeZone = 'Asia/Dhaka',
  showPresets = true,
  showAllTime = true,
  className,
  disabled,
}: DateRangePickerProps) {
  const [field, setField] = React.useState<HTMLDivElement | null>(null);
  const today = max ?? todayInTimeZone(timeZone);
  const startFor = (days: number) => {
    const start = addDays(today, -(days - 1));
    return min && start < min ? min : start;
  };
  const allStart = allTimeStart ?? min;
  const selectedValue: DatePickerValue = from && to ? [from, to] : null;
  const presetClass =
    'rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm text-[var(--text-2)] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)] data-[selected]:border-[var(--accent-border)] data-[selected]:bg-[var(--accent-soft)] data-[selected]:text-[var(--accent-text)]';

  return (
    <SdkDatePicker
      mode="range"
      months={2}
      monthFormat="short"
      pageBy="page"
      presentation="popover"
      value={selectedValue}
      onValueChange={(next) => {
        if (Array.isArray(next)) onChange({ from: next[0], to: next[1] });
        else if (next === null) onChange({ from: '', to: '' });
      }}
      min={min}
      max={max}
      timeZone={timeZone}
      disabled={disabled}
    >
      <div ref={setField} className={cn('flex w-fit max-w-full flex-wrap items-center gap-2', className)}>
        <DatePickerInput
          aria-label={fromLabel}
          placeholder={fromLabel}
          className="h-9 w-36 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-sm text-[var(--text)] shadow-sm placeholder:text-[var(--text-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)] disabled:opacity-50"
        />
        <span aria-hidden="true" className="text-sm text-[var(--text-3)]">–</span>
        <DatePickerInput
          end
          aria-label={toLabel}
          placeholder={toLabel}
          className="h-9 w-36 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-sm text-[var(--text)] shadow-sm placeholder:text-[var(--text-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)] disabled:opacity-50"
        />
        <DatePickerTrigger
          type="button"
          aria-label="Open date range calendar"
          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)] disabled:opacity-50"
        >
          <CalendarDays className="h-4 w-4" aria-hidden="true" />
        </DatePickerTrigger>
      </div>
      <DatePickerContent
        anchor={field}
        align="center"
        sideOffset={4}
        className="z-50 w-[22rem] max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-[var(--text)] shadow-xl outline-none data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0 sm:w-[40rem]"
      >
        <div className="flex items-center justify-center gap-3">
          <CalendarPrevious className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--text-2)] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)]">
            <ChevronLeft aria-hidden="true" className="h-4 w-4" />
          </CalendarPrevious>
          <CalendarHeading className="min-w-48 text-center text-sm font-semibold text-[var(--text)]" />
          <CalendarNext className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--text-2)] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)]">
            <ChevronRight aria-hidden="true" className="h-4 w-4" />
          </CalendarNext>
        </div>
        <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[0, 1].map((offset) => (
            <CalendarGrid key={offset} offset={offset}>
              <CalendarWeekdays>
                {(index) => <CalendarWeekday index={index} />}
              </CalendarWeekdays>
              <CalendarWeeks>
                {(cell) => <CalendarDay value={cell.date} />}
              </CalendarWeeks>
            </CalendarGrid>
          ))}
        </div>
        {showPresets && (
          <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--border)] pt-3">
            <DatePickerPreset value={[startFor(7), today]} className={presetClass}>Last 7 Days</DatePickerPreset>
            <DatePickerPreset value={[startFor(30), today]} className={presetClass}>Last 30 Days</DatePickerPreset>
            {showAllTime && (
              <DatePickerPreset value={allStart ? [allStart, today] : null} className={presetClass}>
                All Time
              </DatePickerPreset>
            )}
          </div>
        )}
      </DatePickerContent>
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
