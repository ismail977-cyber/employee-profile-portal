'use client';

import * as React from 'react';
import * as SelectPrimitive from '@radix-ui/react-select';
import { Check, ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '@/components/ui/utils';

const EMPTY_OPTION = '__shadcn_empty_option__';

type OptionElement = React.ReactElement<{
  value?: string | number;
  disabled?: boolean;
  children?: React.ReactNode;
}>;

export type SelectProps = Omit<React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>, 'value' | 'defaultValue' | 'onChange'> & {
  value?: string | number;
  defaultValue?: string | number;
  onChange?: (event: React.ChangeEvent<HTMLSelectElement>) => void;
  placeholder?: string;
  name?: string;
  required?: boolean;
  form?: string;
};

function optionValue(option: OptionElement) {
  const raw = option.props.value ?? option.props.children ?? '';
  return String(raw);
}

function encodeValue(value: string) {
  return value === '' ? EMPTY_OPTION : value;
}

function decodeValue(value: string) {
  return value === EMPTY_OPTION ? '' : value;
}

export const Select = React.forwardRef<HTMLButtonElement, SelectProps>(
  (
    {
      children,
      value,
      defaultValue,
      onChange,
      className,
      disabled,
      name,
      required,
      placeholder,
      id,
      title,
      form,
      ...triggerProps
    },
    ref,
  ) => {
    const options = React.Children.toArray(children).filter(
      (child): child is OptionElement => React.isValidElement(child) && child.type === 'option',
    );
    const implicitValue = options.length ? optionValue(options[0]) : '';
    const controlled = value !== undefined;
    const [uncontrolledValue, setUncontrolledValue] = React.useState(
      String(defaultValue ?? implicitValue),
    );
    const selectedValue = controlled ? String(value) : uncontrolledValue;

    React.useEffect(() => {
      if (!controlled && defaultValue !== undefined) setUncontrolledValue(String(defaultValue));
    }, [controlled, defaultValue]);

    const handleValueChange = (encoded: string) => {
      const next = decodeValue(encoded);
      if (!controlled) setUncontrolledValue(next);
      onChange?.({
        target: { value: next },
        currentTarget: { value: next },
      } as React.ChangeEvent<HTMLSelectElement>);
    };

    return (
      <>
        {name && <input type="hidden" name={name} value={selectedValue} form={form} />}
        <SelectPrimitive.Root
          value={encodeValue(selectedValue)}
          onValueChange={handleValueChange}
          disabled={disabled}
          required={required}
        >
          <SelectPrimitive.Trigger
            ref={ref}
            id={id}
            title={title}
            aria-required={required}
            className={cn(
              'flex h-9 w-full items-center justify-between gap-2 rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1 text-sm text-[var(--text)] shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--accent-border)] disabled:cursor-not-allowed disabled:opacity-50 [&>span]:line-clamp-1',
              className,
            )}
            {...triggerProps}
          >
            <SelectPrimitive.Value placeholder={placeholder} />
            <SelectPrimitive.Icon asChild>
              <ChevronDown className="h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
            </SelectPrimitive.Icon>
          </SelectPrimitive.Trigger>
          <SelectPrimitive.Portal>
            <SelectPrimitive.Content
              position="popper"
              sideOffset={4}
              className="z-50 max-h-96 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-lg"
            >
              <SelectPrimitive.ScrollUpButton className="flex cursor-default items-center justify-center py-1 text-[var(--text-3)]">
                <ChevronUp className="h-4 w-4" />
              </SelectPrimitive.ScrollUpButton>
              <SelectPrimitive.Viewport className="p-1">
                {options.map((option, index) => {
                  const actualValue = optionValue(option);
                  return (
                    <SelectPrimitive.Item
                      key={option.key ?? `${actualValue}-${index}`}
                      value={encodeValue(actualValue)}
                      disabled={option.props.disabled}
                      className="relative flex w-full cursor-default select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none focus:bg-[var(--accent-soft)] focus:text-[var(--accent-text)] data-[disabled]:pointer-events-none data-[disabled]:opacity-50"
                    >
                      <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
                        <SelectPrimitive.ItemIndicator>
                          <Check className="h-4 w-4" />
                        </SelectPrimitive.ItemIndicator>
                      </span>
                      <SelectPrimitive.ItemText>{option.props.children}</SelectPrimitive.ItemText>
                    </SelectPrimitive.Item>
                  );
                })}
              </SelectPrimitive.Viewport>
              <SelectPrimitive.ScrollDownButton className="flex cursor-default items-center justify-center py-1 text-[var(--text-3)]">
                <ChevronDown className="h-4 w-4" />
              </SelectPrimitive.ScrollDownButton>
            </SelectPrimitive.Content>
          </SelectPrimitive.Portal>
        </SelectPrimitive.Root>
      </>
    );
  },
);
Select.displayName = 'Select';
