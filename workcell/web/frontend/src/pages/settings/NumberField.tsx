import { useRef, useState } from 'react'

import { cn } from '@/lib/utils'

/**
 * A number typed in, taken on Enter or on leaving the field; text that is not a number goes back to the value. While
 * the field has focus it keeps what is typed, so a value read again from the backend does not overwrite it.
 */
export function NumberField({
  value,
  onCommit,
  label,
  placeholder,
  disabled,
  changed,
  className,
}: {
  value: number | undefined
  onCommit: (value: number) => void
  label: string
  /** Shown while there is no value, which leaves the field open to one. */
  placeholder?: string
  disabled?: boolean
  changed?: boolean
  className?: string
}) {
  const [typed, setTyped] = useState<string | null>(null)
  // Escape leaves the field without taking what was typed.
  const canceled = useRef(false)
  const shown = typed ?? (value === undefined ? '' : String(value))

  const commit = () => {
    if (typed === null) return
    if (canceled.current) {
      canceled.current = false
      setTyped(null)
      return
    }
    const parsed = Number(typed.trim())
    setTyped(null)
    if (typed.trim() !== '' && Number.isFinite(parsed) && parsed !== value) onCommit(parsed)
  }

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={label}
      title={label}
      placeholder={placeholder}
      disabled={disabled || (value === undefined && placeholder === undefined)}
      value={shown}
      onFocus={() => setTyped(shown)}
      onChange={(event) => setTyped(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') {
          canceled.current = true
          event.currentTarget.blur()
        }
      }}
      className={cn(
        'h-11 w-full min-w-0 rounded-sm border bg-card px-2.5 text-right font-mono text-sm tabular-nums outline-none focus-visible:border-ink placeholder:font-sans placeholder:text-xs placeholder:text-muted disabled:cursor-not-allowed disabled:bg-surface disabled:text-muted',
        changed ? 'border-accent bg-[#fff4ee]' : 'border-line-strong',
        className
      )}
    />
  )
}
