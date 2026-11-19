import { ArrowDown, ArrowUp, Info, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { call, client, type Schemas } from '@/api/client'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'
import { useLoaded } from '@/pages/robot-info/data'

export type AnnotationPreset = Schemas['AnnotationPreset']
/** A preset as `PUT /annotation-presets` takes it: a new one has no number yet. */
export type AnnotationEdit = Schemas['AnnotationPresetEdit']

const loadPresets = () => call(client.GET('/api/v1/annotation-presets'))

const inputClass =
  'h-11 min-w-0 rounded-sm border border-line-strong bg-card px-2.5 text-sm outline-none focus-visible:border-ink disabled:opacity-40'

/**
 * The annotations an operator pins into the episode being recorded, each a key and a value, defined here and pinned
 * from the Control tab or a Quest button set to Pin annotation, listed in both in the order they are here.
 */
export function Annotations() {
  const presets = useLoaded(loadPresets)
  const action = useAction()
  const disabled = action.pending !== null || presets.value === undefined
  const list = presets.value ?? []
  const save = (edited: AnnotationEdit[]) =>
    action.run('annotations', async () => {
      await call(client.PUT('/api/v1/annotation-presets', { body: edited }))
      presets.reload()
    })
  const change = (index: number, changed: Partial<AnnotationEdit> | null) =>
    void save(
      list.flatMap((preset, at) => (at !== index ? [preset] : changed === null ? [] : [{ ...preset, ...changed }]))
    )
  // The preset at `index` swapped with the one before it.
  const raise = (index: number) =>
    void save([
      ...list.slice(0, index - 1),
      ...list.slice(index, index + 1),
      ...list.slice(index - 1, index),
      ...list.slice(index + 1),
    ])

  return (
    <Card className="gap-3">
      <CardLabel>Annotations</CardLabel>
      <p className="max-w-150 text-sm leading-5 text-muted">
        Labels to pin to a moment of an episode as it records, such as contact: cup, or slipped with no value.
      </p>
      <p className="flex max-w-150 items-start gap-2 rounded-md bg-surface px-3 py-2 text-sm">
        <Info className="mt-0.5 size-4 shrink-0 text-muted" />
        <span>
          Set a Quest button to <span className="font-semibold">Pin annotation</span> under{' '}
          <Link to="/settings?tab=quest" className="font-medium underline">
            Quest
          </Link>{' '}
          to pin one from the headset, or pin one from the Control tab while recording.
        </span>
      </p>
      {list.length === 0 && <p className="text-sm text-muted">No annotations defined yet.</p>}
      {list.map((preset, index) => (
        <div key={preset.id} className="flex flex-wrap items-center gap-2" data-testid="annotation-preset">
          <TextField
            label={`Annotation ${index + 1} key`}
            placeholder="key, e.g. contact"
            value={preset.key}
            disabled={disabled}
            onCommit={(key) => key !== '' && change(index, { key })}
          />
          <span className="text-muted">:</span>
          <TextField
            label={`Annotation ${index + 1} value`}
            placeholder="no value"
            value={preset.value}
            disabled={disabled}
            onCommit={(value) => change(index, { value })}
          />
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Move annotation ${index + 1} up`}
            disabled={disabled || index === 0}
            onClick={() => raise(index)}
          >
            <ArrowUp className="size-4" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Move annotation ${index + 1} down`}
            disabled={disabled || index === list.length - 1}
            onClick={() => raise(index + 1)}
          >
            <ArrowDown className="size-4" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Delete annotation ${index + 1}`}
            disabled={disabled}
            onClick={() => change(index, null)}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ))}
      <AddAnnotation disabled={disabled} onAdd={(added) => save([...list, added])} />
      <ErrorNote error={presets.error ?? action.error} />
    </Card>
  )
}

/** A key and a value typed for a new annotation, added once it has a key and kept as typed if it is refused. */
function AddAnnotation({ disabled, onAdd }: { disabled: boolean; onAdd: (added: AnnotationEdit) => Promise<boolean> }) {
  const [key, setKey] = useState('')
  const [value, setValue] = useState('')
  const add = async () => {
    if (key.trim() === '' || !(await onAdd({ key: key.trim(), value: value.trim() }))) return
    setKey('')
    setValue('')
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2 border-t border-line pt-3"
      onSubmit={(event) => {
        event.preventDefault()
        void add()
      }}
    >
      <input
        aria-label="New annotation key"
        placeholder="key, e.g. contact"
        className={cn(inputClass, 'w-40')}
        value={key}
        disabled={disabled}
        onChange={(event) => setKey(event.target.value)}
      />
      <span className="text-muted">:</span>
      <input
        aria-label="New annotation value"
        placeholder="value, e.g. cup"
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
