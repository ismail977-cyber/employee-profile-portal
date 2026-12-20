'use client';

import * as React from 'react';
import type { ChangeDetails } from '@ui-sdk/core';
import {
  Select as SdkSelect,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
  type SelectValueChangeReason,
} from '@ui-sdk/react/select';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/components/ui/utils';

const EMPTY_OPTION = '__ui_sdk_empty_option__';

type OptionProps = React.OptionHTMLAttributes<HTMLOptionElement>;
type OptionElement = React.ReactElement<OptionProps>;
type NativeChangeEvent = React.ChangeEvent<HTMLSelectElement>;

type SelectChangeDetails = ChangeDetails<SelectValueChangeReason>;
type SdkSingleSelectProps = {
  value?: string | null;
  defaultValue?: string | null;
  onValueChange?: (value: string | null, details: SelectChangeDetails) => void;
  name?: string;
  form?: string;
  required?: boolean;
  disabled?: boolean;
  autoComplete?: string;
  placeholder?: string;
  children?: React.ReactNode;
};
const SdkSingleSelect = SdkSelect as unknown as React.ComponentType<SdkSingleSelectProps>;

export type SelectProps = Omit<React.ComponentPropsWithoutRef<'button'>, 'value' | 'defaultValue' | 'onChange' | 'children' | 'name' | 'form' | 'disabled' | 'type'> & {
  value?: string | number;
  defaultValue?: string | number;
  name?: string;
  form?: string;
  required?: boolean;
  disabled?: boolean;
  autoComplete?: string;
  onChange?: React.ChangeEventHandler<HTMLSelectElement>;
  onValueChange?: (value: string, details: SelectChangeDetails) => unknown;
  placeholder?: string;
  children?: React.ReactNode;
};

function optionValue(option: OptionElement) {
  return String(option.props.value ?? option.props.children ?? '');
}

function encodedValue(value: string) {
  return value === '' ? EMPTY_OPTION : value;
}

function changeEvent(value: string) {
  return {
    target: { value },
    currentTarget: { value },
  } as NativeChangeEvent;
}

export function Select({
  children,
  value,
  defaultValue,
  onChange,
  onValueChange,
  className,
  disabled,
  name,
  required,
  placeholder,
  id,
  title,
  form,
  autoComplete,
  ...triggerProps
}: SelectProps) {
  const options = React.Children.toArray(children).filter(
    (child): child is OptionElement => React.isValidElement(child) && child.type === 'option',
  );
  const emptyOption = options.find((option) => optionValue(option) === '');
  const firstOption = options[0];
  const initialValue = String(defaultValue ?? (firstOption ? optionValue(firstOption) : ''));
  const controlled = value !== undefined;
  const selectedValue = controlled ? String(value) : initialValue;
  const label = placeholder ?? (emptyOption ? String(emptyOption.props.children ?? '') : 'Select an option');

  const handleValueChange = (next: string | null, details: SelectChangeDetails) => {
    const value = next === EMPTY_OPTION || next == null ? '' : String(next);
    onValueChange?.(value, details);
    onChange?.(changeEvent(value));
  };

  return (
    <SdkSingleSelect
      value={controlled ? (selectedValue === '' ? null : encodedValue(selectedValue)) : undefined}
      defaultValue={controlled ? undefined : selectedValue === '' ? null : encodedValue(selectedValue)}
      onValueChange={handleValueChange}
      name={name}
      form={form}
      required={required}
      disabled={disabled}
      autoComplete={autoComplete}
      placeholder={label}
    >
      <SelectTrigger
        id={id}
        title={title}
        aria-required={required}
        className={cn(
          'inline-flex h-9 w-auto max-w-full items-center justify-between gap-2 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1 text-left text-sm text-[var(--text)] shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-border)] disabled:cursor-not-allowed disabled:opacity-50',
          className,
        )}
        {...triggerProps}
      >
        <SelectValue placeholder={label} className="max-w-full truncate" />
        <ChevronDown className="h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
      </SelectTrigger>
      <SelectContent
        sideOffset={4}
        className="z-50 max-h-[var(--available-height)] min-w-[var(--anchor-width)] overflow-y-auto rounded-md border border-[var(--border)] bg-[var(--surface)] p-1 text-[var(--text)] shadow-lg outline-none"
      >
        {options.map((option) => {
          const optionValueString = optionValue(option);
          return (
            <SelectItem
              key={option.key ?? optionValueString}
              value={encodedValue(optionValueString)}
              disabled={option.props.disabled}
              className="relative flex w-full cursor-default select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none data-[highlighted]:bg-[var(--accent-soft)] data-[highlighted]:text-[var(--accent-text)] data-[disabled]:pointer-events-none data-[disabled]:opacity-50"
            >
              {option.props.children}
              <SelectItemIndicator className="absolute left-2 inline-flex items-center justify-center">
                <Check className="h-4 w-4" aria-hidden="true" />
              </SelectItemIndicator>
            </SelectItem>
          );
        })}
      </SelectContent>
    </SdkSingleSelect>
  );
}
