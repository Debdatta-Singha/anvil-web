import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { Check, ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/** One choice of a `Select`, its words and, where they help, a line on what it is. */
export interface SelectOption<Value extends string> {
  value: Value
  label: string
  description?: string
}

/**
 * A choice of a few, as the Session menu makes one: a field showing the chosen option, `prefix` before it where the
 * field has no label of its own, and a menu of every option, the chosen one checked. `sm` fits inside a card.
 */
export function Select<Value extends string>({
  value,
  options,
  onChange,
  label,
  prefix,
  disabled = false,
  size = 'md',
  className,
}: {
  value: Value
  options: SelectOption<Value>[]
  onChange: (value: Value) => void
  /** What the field chooses, for a screen reader. */
  label: string
  prefix?: ReactNode
  disabled?: boolean
  size?: 'sm' | 'md'
  className?: string
}) {
  const chosen = options.find((option) => option.value === value)
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild disabled={disabled}>
        <button
          type="button"
          aria-label={`${label}: ${chosen?.label ?? value}`}
          className={cn(
            'flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-sm border border-line-strong bg-card hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40 data-[state=open]:border-ink',
            size === 'md' ? 'h-11 pr-3 pl-3.5 text-[15px]' : 'h-9 pr-2.5 pl-3 text-sm',
            className
          )}
        >
          {prefix !== undefined && <span className="shrink-0 text-muted">{prefix}</span>}
          <b className="min-w-0 flex-1 truncate text-left font-semibold">{chosen?.label ?? value}</b>
          <ChevronDown className="size-4 shrink-0" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={6}
          className="z-50 flex max-h-[min(420px,var(--radix-dropdown-menu-content-available-height))] min-w-[var(--radix-dropdown-menu-trigger-width)] flex-col overflow-y-auto rounded-lg border border-line bg-card p-1.5 shadow-xl"
        >
          <DropdownMenu.RadioGroup value={value} onValueChange={(next) => onChange(next as Value)}>
            {options.map((option) => (
              <DropdownMenu.RadioItem
                key={option.value}
                value={option.value}
                className="flex cursor-pointer items-center gap-3 rounded-sm px-3 py-2 outline-none data-highlighted:bg-surface data-[state=checked]:bg-surface"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-sm font-semibold">{option.label}</span>
                  {option.description !== undefined && (
                    <span className="max-w-72 text-[13px] text-muted">{option.description}</span>
                  )}
                </span>
                <DropdownMenu.ItemIndicator>
                  <Check className="size-4" />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
