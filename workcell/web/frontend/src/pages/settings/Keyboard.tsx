import { LoaderCircle, Plus, X } from 'lucide-react'
import { useEffect, useState } from 'react'

import {
  ACTION_TITLES,
  configOf,
  keyLabel,
  keyName,
  keysFor,
  useKeyboardConfig,
  type KeyboardConfig,
} from '@/api/keyboard'
import { ErrorNote } from '@/components/ErrorNote'
import { Card, CardLabel } from '@/components/ui/Card'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

import { NumberField } from './NumberField'

/** The actions in the groups the editor shows them in; one the backend lists that none names goes last. */
const ACTION_GROUPS: { label: string; actions: string[] }[] = [
  { label: 'Move', actions: ['move_forward', 'move_back', 'move_left', 'move_right', 'move_up', 'move_down'] },
  { label: 'Turn', actions: ['tip_away', 'tip_toward', 'roll_left', 'roll_right', 'twist_left', 'twist_right'] },
  { label: 'Gripper', actions: ['toggle_grip', 'open', 'close'] },
  { label: 'Speed and arms', actions: ['fast', 'next_arm', 'arm_1', 'arm_2', 'arm_3', 'arm_4', 'stop'] },
]

/** Each speed, rate and lead the editor offers, by its field, with what it is and its unit. */
const SPEEDS: { field: keyof Omit<KeyboardConfig, 'bindings'>; title: string; unit: string }[] = [
  { field: 'speed_mps', title: 'Move speed', unit: 'm/s' },
  { field: 'turn_radps', title: 'Turn speed', unit: 'rad/s' },
  { field: 'fast_scale', title: 'Fast multiplies by', unit: '×' },
  { field: 'accel_mps2', title: 'Acceleration', unit: 'm/s²' },
  { field: 'turn_accel_radps2', title: 'Turn acceleration', unit: 'rad/s²' },
  { field: 'goal_speed_mps', title: 'Speed to a clicked spot', unit: 'm/s' },
  { field: 'grip_mps', title: 'Gripper speed', unit: 'm/s' },
  { field: 'grip_creep_mps', title: 'Gripper creep', unit: 'm/s' },
  { field: 'lead_m', title: 'Farthest the target leads the arm', unit: 'm' },
  { field: 'lead_rad', title: 'Farthest it turns ahead of the arm', unit: 'rad' },
]

/**
 * The keyboard and mouse driver's settings: every speed and lead, and which keys do what, through
 * `PATCH /keyboard/config`: taken at once by an attached keyboard driver, else kept for its next attach.
 */
export function Keyboard() {
  const { view, error, patch } = useKeyboardConfig()
  const action = useAction()
  // The action waiting for a key to be pressed, and what binding that key took it from.
  const [listening, setListening] = useState<string | null>(null)
  const [moved, setMoved] = useState<string | null>(null)
  const config = view === null ? null : configOf(view)

  useEffect(() => {
    if (listening === null || config === null) return
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()
      const name = keyName(event.code)
      setListening(null)
      // Esc is how a wait for a key is let go of; only stop, what Esc does as it ships, may take it.
      if (name === 'escape' && listening !== 'stop') return
      if (name === null) {
        setMoved(`${event.code} cannot be bound; pick a letter, a digit, an arrow or a key beside them`)
        return
      }
      const was = config.bindings[name]
      setMoved(
        was !== undefined && was !== listening
          ? `${keyLabel(name)} was ${ACTION_TITLES[was] ?? was}; it is ${ACTION_TITLES[listening] ?? listening} now`
          : null
      )
      void action.run(`bind ${name}`, () => patch({ bindings: { [name]: listening } }))
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  }, [listening, config, action, patch])

  if (view === null || config === null) {
    return error === null ? (
      <p className="px-1 text-muted">Reading the keyboard's settings…</p>
    ) : (
      <ErrorNote error={error} />
    )
  }
  const busy = action.pending !== null
  const grouped = new Set(ACTION_GROUPS.flatMap((group) => group.actions))
  const groups = [
    ...ACTION_GROUPS,
    { label: 'Other', actions: view.actions.filter((name) => !grouped.has(name)) },
  ].filter((group) => group.actions.length > 0)

  return (
    <div className="flex flex-col gap-4">
      <p className="px-1 text-sm leading-5 text-muted">
        {view.attached
          ? 'The keyboard driver is attached: a change here takes effect at once, and is kept for the next time it attaches.'
          : 'Kept for the next time the keyboard driver attaches; Activate attaches it.'}
      </p>
      <ErrorNote error={action.error ?? error} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1.4fr]">
        <Card className="gap-3">
          <CardLabel>Speeds</CardLabel>
          {SPEEDS.map(({ field, title, unit }) => (
            <label key={field} className="flex items-center justify-between gap-4">
              <span className="font-semibold">{title}</span>
              <span className="flex items-center gap-1.5 text-sm text-muted">
                <NumberField
                  label={title}
                  className="w-24"
                  value={config[field]}
                  disabled={busy}
                  onCommit={(value) => action.run(field, () => patch({ [field]: value }))}
                />
                <span className="w-12">{unit}</span>
              </span>
            </label>
          ))}
          <p className="text-[13px] leading-[18px] text-muted">
            The target never leads the arm farther than these, so a key held into the edge of the reach winds nothing
            up. Keys held stop counting 300 ms after the page last says so, whatever is set here.
          </p>
        </Card>
        <Card className="gap-3">
          <div className="flex items-center justify-between">
            <CardLabel>Keys</CardLabel>
            {busy && <LoaderCircle className="size-4 animate-spin text-muted" />}
          </div>
          {moved !== null && <p className="text-[13px] leading-[18px] text-warn">{moved}</p>}
          {groups.map((group) => (
            <div key={group.label} className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold text-muted">{group.label}</span>
              {group.actions.map((name) => (
                <div key={name} className="flex min-h-10 items-center justify-between gap-3">
                  <span className="text-[15px]">{ACTION_TITLES[name] ?? name}</span>
                  <span className="flex flex-wrap items-center justify-end gap-1.5">
                    {keysFor(config, view.keys, name).map((key) => (
                      <button
                        key={key}
                        type="button"
                        title={`Unbind ${keyLabel(key)}`}
                        disabled={busy}
                        onClick={() => action.run(`unbind ${key}`, () => patch({ bindings: { [key]: null } }))}
                        className="flex h-8 cursor-pointer items-center gap-1 rounded-[6px] border border-line-strong bg-surface pr-1.5 pl-2 font-mono text-sm font-semibold hover:bg-surface-2 disabled:cursor-not-allowed"
                      >
                        {keyLabel(key)}
                        <X className="size-3.5 text-muted" />
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setMoved(null)
                        setListening(listening === name ? null : name)
                      }}
                      className={cn(
                        'flex h-8 cursor-pointer items-center gap-1 rounded-[6px] px-2 text-sm font-medium disabled:cursor-not-allowed',
                        listening === name ? 'bg-accent text-ink' : 'text-muted hover:bg-surface'
                      )}
                    >
                      {listening === name ? (
                        listening === 'stop' ? (
                          'Press a key…'
                        ) : (
                          'Press a key, Esc to cancel'
                        )
                      ) : (
                        <>
                          <Plus className="size-3.5" />
                          Key
                        </>
                      )}
                    </button>
                  </span>
                </div>
              ))}
            </div>
          ))}
          <p className="text-[13px] leading-[18px] text-muted">
            A key does one thing: binding it here takes it from whatever it did. A key is where it sits on the keyboard,
            so on another layout it is the key in the same place.
          </p>
        </Card>
      </div>
    </div>
  )
}
