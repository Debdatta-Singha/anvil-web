import { ChevronDown, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { Switch } from '@/components/ui/Switch'
import { cn } from '@/lib/utils'

type Control = Schemas['CameraControl']

// How long a slider rests before its value is written to the camera.
const SETTLE_MS = 200

/**
 * A camera's own settings — brightness, exposure, white balance, focus — as its driver lists them, each written to the
 * camera as it is changed and kept in `saved`, the camera's settings in the workcell, which are written every time it
 * opens. A setting another one decides, as auto exposure decides the exposure time, shows grayed.
 */
export function CameraControls({
  device,
  saved,
  onSaved,
}: {
  device: string
  saved: Record<string, number>
  onSaved: (controls: Record<string, number>) => void
}) {
  const [open, setOpen] = useState(false)
  const [controls, setControls] = useState<Control[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const changed = Object.keys(saved).length

  const load = useCallback(() => {
    call(client.GET('/api/v1/cameras/devices/controls', { params: { query: { device } } })).then(
      (read) => {
        setControls(read)
        setError(null)
      },
      (refused: unknown) => {
        setControls([])
        setError(refused)
      }
    )
  }, [device])
  useEffect(() => {
    if (open && device) load()
  }, [open, device, load])

  // Written to the camera now, and `kept` as the camera's settings in the workcell.
  const write = async (control: Control, value: number, kept: Record<string, number>) => {
    try {
      await call(client.PUT('/api/v1/cameras/devices/controls', { body: { device, key: control.key, value } }))
      onSaved(kept)
      // Another setting may decide this one, or stop deciding it, now: auto exposure grays the exposure time.
      load()
    } catch (refused) {
      setError(refused)
    }
  }
  const forget = (control: Control) => {
    const rest = { ...saved }
    delete rest[control.key]
    void write(control, control.default, rest)
  }

  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex cursor-pointer items-center gap-2 self-start text-sm font-semibold"
      >
        <ChevronDown className={cn('size-4 transition-transform', !open && '-rotate-90')} />
        Camera settings
        {changed > 0 && <span className="text-[13px] font-normal text-muted">· {changed} set here</span>}
      </button>
      {open && controls === null && (
        <p className="flex items-center gap-2 text-sm text-muted">
          <Spinner className="size-4" />
          Asking the camera…
        </p>
      )}
      <ErrorNote error={error} />
      {open && controls !== null && controls.length > 0 && (
        <div className="grid grid-cols-1 gap-x-6 gap-y-2.5 md:grid-cols-2">
          {controls.map((control) => (
            <ControlRow
              key={control.key}
              control={control}
              savedValue={saved[control.key]}
              onWrite={(value) => void write(control, value, { ...saved, [control.key]: value })}
              onForget={() => forget(control)}
            />
          ))}
        </div>
      )}
      {open && controls !== null && controls.length === 0 && error === null && (
        <p className="text-sm text-muted">The camera offers no settings.</p>
      )}
    </div>
  )
}

function ControlRow({
  control,
  savedValue,
  onWrite,
  onForget,
}: {
  control: Control
  savedValue: number | undefined
  onWrite: (value: number) => void
  onForget: () => void
}) {
  const shown = savedValue ?? control.value ?? control.default
  // A slider's value while it moves, written once it rests.
  const [moving, setMoving] = useState<number | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    []
  )
  const disabled = control.read_only || control.inactive
  const slide = (value: number) => {
    setMoving(value)
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      setMoving(null)
      onWrite(value)
    }, SETTLE_MS)
  }

  return (
    <div className={cn('flex min-h-11 items-center gap-3', disabled && 'opacity-50')}>
      <span
        className="w-44 shrink-0 truncate text-sm"
        title={control.inactive ? `${control.name}: another setting decides it now` : control.name}
      >
        {control.name}
        {savedValue !== undefined && <span className="text-accent"> ·</span>}
      </span>
      {control.kind === 'boolean' && (
        <Switch checked={shown !== 0} disabled={disabled} onCheckedChange={(on) => onWrite(on ? 1 : 0)} />
      )}
      {control.kind === 'menu' && (
        <select
          className="h-9 min-w-0 flex-1 rounded-sm border border-line-strong bg-card px-2 text-sm"
          value={shown}
          disabled={disabled}
          onChange={(event) => onWrite(Number(event.target.value))}
        >
          {control.menu.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
      )}
      {control.kind === 'integer' && (
        <>
          <input
            type="range"
            aria-label={control.name}
            className="min-w-0 flex-1 accent-ink"
            min={control.min}
            max={control.max}
            step={control.step || 1}
            value={moving ?? shown}
            disabled={disabled}
            onChange={(event) => slide(Number(event.target.value))}
          />
          <span className="w-12 shrink-0 text-right font-mono text-[13px]">{moving ?? shown}</span>
        </>
      )}
      <Button
        variant="ghost"
        size="icon"
        aria-label={`${control.name} back to its default, ${control.default}`}
        title={`Back to its default, ${control.default}, and not saved in the workcell`}
        disabled={disabled || (savedValue === undefined && shown === control.default)}
        onClick={onForget}
      >
        <RotateCcw className="size-4" />
      </Button>
    </div>
  )
}
