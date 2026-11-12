import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'

import type { Schemas } from '@/api/client'
import { buttonLabel, parseBinding } from '@/api/teleop'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { cn } from '@/lib/utils'

export type AnnotationPreset = Schemas['AnnotationPreset']
/** A preset as `PUT /annotation-presets` takes it: a new one has no number yet. */
export type AnnotationEdit = Schemas['AnnotationPresetEdit']

/** A button's press or its hold, as a binding table holds it. */
type Table = 'bindings' | 'holds'

const inputClass =
  'h-11 min-w-0 rounded-sm border border-line-strong bg-card px-2.5 text-sm outline-none focus-visible:border-ink disabled:opacity-40'

/** `<table>:<button>`, one slot an annotation may sit on. */
function slotOf(table: Table, button: string): string {
  return `${table}:${button}`
}

/** The change to the binding tables that frees each of `slots`. */
function freeing(slots: string[]): Record<Table, Record<string, string | null>> {
  const change: Record<Table, Record<string, string | null>> = { bindings: {}, holds: {} }
  for (const slot of slots) {
    const [table, button] = slot.split(':') as [Table, string]
    change[table][button] = null
  }
  return change
}

/**
 * The annotations a Quest button pins into the episode being recorded, each a key and a value, and the button it sits
 * on. Only a button doing nothing is offered, so binding one never takes a button from what it did: free one in the
 * table above first.
 */
export function QuestAnnotations({
  presets,
  buttons,
  bindings,
  holds,
  titles,
  disabled,
  onSave,
  onBind,
}: {
  presets: AnnotationPreset[]
  buttons: string[]
  bindings: Record<string, string>
  holds: Record<string, string>
  titles: Record<string, string>
  disabled: boolean
  onSave: (presets: AnnotationEdit[]) => void
  onBind: (change: Record<Table, Record<string, string | null>>) => void
}) {
  const tables: Record<Table, Record<string, string>> = { bindings, holds }
  const slotsOf = (id: number) =>
    (['bindings', 'holds'] as const).flatMap((table) =>
      buttons.filter((button) => tables[table][button] === `annotate:${id}`).map((button) => slotOf(table, button))
    )
  const save = (index: number, change: Partial<AnnotationEdit> | null) =>
    onSave(
      presets.flatMap((preset, at) => (at !== index ? [preset] : change === null ? [] : [{ ...preset, ...change }]))
    )

  return (
    <Card className="gap-3 lg:col-span-2">
      <CardLabel>Annotations</CardLabel>
      <p className="text-[13px] leading-[18px] text-muted">
        Defined before recording, such as a task phase, phase = grasp, and each put on a button: pressed while an
        episode records, it pins the annotation at that moment, shown on Inspect's scrubber. Pressed with nothing
        recording, it is refused and the Teleop page says so. Only a button doing nothing is offered; set one to Nothing
        above to free it, or use a hold.
      </p>
      {presets.length === 0 && <p className="text-sm text-muted">No annotations defined yet.</p>}
      {presets.map((preset, index) => {
        const taken = slotsOf(preset.id)
        return (
          <div key={preset.id} className="flex flex-wrap items-center gap-2" data-testid="annotation-preset">
            <TextField
              label={`Annotation ${index + 1} key`}
              placeholder="key, e.g. phase"
              value={preset.key}
              disabled={disabled}
              onCommit={(key) => key !== '' && save(index, { key })}
            />
            <span className="text-muted">=</span>
            <TextField
              label={`Annotation ${index + 1} value`}
              placeholder="value, e.g. grasp"
              value={preset.value}
              disabled={disabled}
              onCommit={(value) => save(index, { value })}
            />
            <select
              aria-label={`Annotation ${index + 1} button`}
              className={cn(inputClass, 'min-w-52 flex-1 cursor-pointer')}
              value={taken[0] ?? ''}
              disabled={disabled}
              onChange={(event) => {
                const change = freeing(taken)
                if (event.target.value !== '') {
                  const [table, button] = event.target.value.split(':') as [Table, string]
                  change[table][button] = `annotate:${preset.id}`
                }
                onBind(change)
              }}
            >
              <option value="">No button</option>
              {(['bindings', 'holds'] as const).flatMap((table) =>
                buttons.map((button) => {
                  const bound = tables[table][button]
                  const ours = bound === `annotate:${preset.id}`
                  const what = bound === undefined || ours ? '' : ` — ${titles[parseBinding(bound).verb] ?? bound}`
                  return (
                    <option
                      key={slotOf(table, button)}
                      value={slotOf(table, button)}
                      disabled={bound !== undefined && !ours}
                    >
                      {buttonLabel(button)} {table === 'holds' ? 'held' : 'pressed'}
                      {what}
                    </option>
                  )
                })
              )}
            </select>
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Delete annotation ${index + 1}`}
              disabled={disabled}
              onClick={() => {
                if (taken.length > 0) onBind(freeing(taken))
                save(index, null)
              }}
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        )
      })}
      <AddAnnotation disabled={disabled} onAdd={(added) => onSave([...presets, added])} />
    </Card>
  )
}

/** A key and a value typed for a new annotation, added once it has a key. */
function AddAnnotation({ disabled, onAdd }: { disabled: boolean; onAdd: (added: AnnotationEdit) => void }) {
  const [key, setKey] = useState('')
  const [value, setValue] = useState('')
  const add = () => {
    if (key.trim() === '') return
    onAdd({ key: key.trim(), value: value.trim() })
    setKey('')
    setValue('')
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2 border-t border-line pt-3"
      onSubmit={(event) => {
        event.preventDefault()
        add()
      }}
    >
      <input
        aria-label="New annotation key"
        placeholder="key, e.g. phase"
        className={cn(inputClass, 'w-40')}
        value={key}
        disabled={disabled}
        onChange={(event) => setKey(event.target.value)}
      />
      <span className="text-muted">=</span>
      <input
        aria-label="New annotation value"
        placeholder="value, e.g. grasp"
        className={cn(inputClass, 'w-40')}
        value={value}
        disabled={disabled}
        onChange={(event) => setValue(event.target.value)}
      />
      <Button type="submit" size="sm" disabled={disabled || key.trim() === ''}>
        <Plus />
        Add annotation
      </Button>
    </form>
  )
}

/** A text box that commits what was typed when it loses focus or Enter is pressed, and shows `value` until edited. */
function TextField({
  label,
  placeholder,
  value,
  disabled,
  onCommit,
}: {
  label: string
  placeholder: string
  value: string
  disabled: boolean
  onCommit: (value: string) => void
}) {
  const [typed, setTyped] = useState<string | null>(null)
  const commit = () => {
    if (typed !== null && typed.trim() !== value) onCommit(typed.trim())
    setTyped(null)
  }
  return (
    <input
      aria-label={label}
      placeholder={placeholder}
      className={cn(inputClass, 'w-40')}
      value={typed ?? value}
      disabled={disabled}
      onChange={(event) => setTyped(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => event.key === 'Enter' && commit()}
    />
  )
}
