import { ChevronRight, Play } from 'lucide-react'
import { type ReactNode, useState } from 'react'

import { type Collisions, useCollisions } from '@/api/collisions'
import { useExperimental } from '@/api/experimental'
import { Card, CardLabel } from '@/components/ui/Card'
import { cn } from '@/lib/utils'

import { NumberField } from './NumberField'

// The wire carries times in nanoseconds and distances in meters; the page shows milliseconds and millimeters.
const NS_PER_MS = 1_000_000
const MM_PER_M = 1000
// What a repeat switched on starts at, until the field says otherwise.
const DEFAULT_REPEAT_NS = 1000 * NS_PER_MS
// How much of a cue the timeline draws, the same for every row so their lengths compare.
const TIMELINE_NS = 1000 * NS_PER_MS
const TIMELINE_W = 120
const TIMELINE_H = 22

export type Hand = 'left' | 'right'
const HANDS: Hand[] = ['left', 'right']

/** One controller's haptic for one cue, as `GET /quest/config` carries it; only a cue that lasts has a repeat. */
interface HapticWire {
  enabled: boolean
  amplitude: number
  duration_ns: number
  count: number
  gap_ns: number
  repeat_ns?: number | null
}

type HapticField = 'enabled' | 'amplitude' | 'duration_ns' | 'count' | 'gap_ns' | 'repeat_ns'

const CUES = [
  {
    name: 'tracking_lost',
    title: 'Controller lost',
    help: 'The headset loses sight of it, which stops its arm.',
    held: true,
  },
  {
    name: 'limit',
    title: 'Out of reach',
    help: 'The arm stops following: a joint limit, or the edge of its reach.',
    held: true,
  },
  {
    name: 'contact',
    title: 'Contact',
    help: 'Something holds the arm off its path. Grows with how far, up to this strength.',
    held: true,
  },
  { name: 'recording_start', title: 'Recording starts', help: 'From the page or a button.', held: false },
  { name: 'recording_stop', title: 'Recording stops', help: 'From the page or a button.', held: false },
  {
    name: 'collision_warning',
    title: 'Collision warning',
    help: "Within a collision rule's warning margin.",
    held: false,
  },
  { name: 'collision_stop', title: 'Collision hold', help: 'A collision rule holds the arms.', held: false },
] as const

export type CueName = (typeof CUES)[number]['name']

/** What the controllers feel, each cue for each hand, and how far from its path an arm's contact is felt. */
export type HapticsWire = Record<CueName, Record<Hand, HapticWire>> & {
  contact_range: { deadband_m: number; full_m: number }
}

/** One cue on one hand: what a row of the table sets. */
interface Slot {
  cue: CueName
  hand: Hand
}

/** A value every slot of a row shares, or `mixed` where they differ. */
type Shared<T> = { mixed: false; value: T } | { mixed: true }

function shared<T>(values: T[]): Shared<T> {
  const [first, ...rest] = values
  return rest.every((value) => value === first) ? { mixed: false, value: first as T } : { mixed: true }
}

const isHeld = (cue: CueName) => CUES.find((each) => each.name === cue)?.held ?? false

/** What each collision cue still needs before it can fire, by cue; none for one that can, or before the rules are read. */
function collisionNeeds(avoidance: boolean, collisions: Collisions | undefined): Partial<Record<CueName, string>> {
  if (!avoidance) {
    const needs = 'Needs Collision avoidance, under Experimental.'
    return { collision_warning: needs, collision_stop: needs }
  }
  if (collisions === undefined) return {}
  const rules = [collisions.self_collision, collisions.within_arm_collision, ...collisions.boxes.map((box) => box.rule)]
  const set = (action: string) => rules.some((rule) => rule.action === action)
  return {
    ...(!set('warn') && { collision_warning: 'Needs a collision rule set to Warn.' }),
    ...(!set('hold') && { collision_stop: 'Needs a collision rule set to Hold.' }),
  }
}

/**
 * What the controllers are made to feel, one row per cue and, opened, one per hand, under a row for all of them: a
 * field where the rows below it differ reads Mixed, and a value set on it is set on all of them.
 */
export function QuestHaptics({
  haptics,
  attached,
  busy,
  onPatch,
  onFeel,
}: {
  haptics: HapticsWire
  attached: boolean
  busy: boolean
  onPatch: (name: string, change: Record<string, unknown>) => void
  onFeel: (cue: CueName, hand: Hand) => void
}) {
  // A cue whose hands differ opens on its own, so a difference is never hidden behind a Mixed.
  const [opened, setOpened] = useState<Set<CueName>>(
    () =>
      new Set(
        CUES.filter(({ name }) => JSON.stringify(haptics[name].left) !== JSON.stringify(haptics[name].right)).map(
          ({ name }) => name
        )
      )
  )
  const toggle = (cue: CueName) =>
    setOpened((was) => {
      const next = new Set(was)
      if (!next.delete(cue)) next.add(cue)
      return next
    })

  const set = (slots: Slot[], field: HapticField, value: number | boolean | null) => {
    const change: Record<string, Record<string, Record<string, unknown>>> = {}
    for (const { cue, hand } of slots) {
      if (field === 'repeat_ns' && !isHeld(cue)) continue
      change[cue] = { ...change[cue], [hand]: { [field]: value } }
    }
    onPatch(`haptic ${field}`, change)
  }
  const every = CUES.flatMap(({ name }) => HANDS.map((hand) => ({ cue: name, hand })))
  const avoidance = useExperimental().collision_avoidance
  const needs = collisionNeeds(avoidance, useCollisions({ follow: true, read: avoidance }).collisions)
  const range = haptics.contact_range

  return (
    <Card className="gap-4 lg:col-span-2">
      <div className="flex flex-col gap-1">
        <CardLabel>Haptics</CardLabel>
        <p className="text-[13px] leading-[18px] text-muted">
          What the controllers feel, and when. Needs streamer 1.3.0 or newer.
        </p>
      </div>
      <div
        role="table"
        aria-label="Haptics"
        className="flex flex-col gap-2 lg:grid lg:grid-cols-[minmax(9rem,1fr)_3.5rem_minmax(7rem,1fr)_4.5rem_3.5rem_4.5rem_8.5rem_5rem] lg:gap-x-2.5 lg:gap-y-0 xl:grid-cols-[minmax(12rem,1.4fr)_3.5rem_minmax(8rem,1fr)_5rem_4rem_5rem_9.5rem_7.5rem_5rem] xl:gap-x-3"
      >
        <div
          role="row"
          className="hidden text-xs font-semibold text-muted lg:col-span-full lg:grid lg:grid-cols-subgrid lg:pb-2"
        >
          <span role="columnheader">Cue</span>
          <span role="columnheader">On</span>
          <span role="columnheader">Strength</span>
          <span role="columnheader">Pulse, ms</span>
          <span role="columnheader">Count</span>
          <span role="columnheader">Gap, ms</span>
          <span role="columnheader">Repeat while it lasts</span>
          <span role="columnheader" className="hidden xl:block">
            First second
          </span>
          <span role="columnheader" className="text-right">
            Feel it
          </span>
        </div>
        <Row
          level="all"
          title="All cues"
          help="Sets every cue on both controllers; the repeat, every cue that lasts."
          slots={every}
          haptics={haptics}
          busy={busy}
          onSet={set}
        />
        {CUES.map((cue) => {
          const open = opened.has(cue.name)
          return (
            <div key={cue.name} role="rowgroup" className="contents">
              <Row
                level="cue"
                title={cue.title}
                help={cue.help}
                needs={needs[cue.name]}
                slots={HANDS.map((hand) => ({ cue: cue.name, hand }))}
                haptics={haptics}
                busy={busy}
                onSet={set}
                open={open}
                onToggle={() => toggle(cue.name)}
                feel={attached ? (hand) => onFeel(cue.name, hand) : undefined}
              />
              {cue.name === 'contact' && (
                <ContactRange
                  deadbandMm={range.deadband_m * MM_PER_M}
                  fullMm={range.full_m * MM_PER_M}
                  disabled={busy}
                  onCommit={(change) => onPatch('contact range', { contact_range: change })}
                />
              )}
              {open &&
                HANDS.map((hand) => (
                  <Row
                    key={hand}
                    level="hand"
                    title={hand === 'left' ? 'Left controller' : 'Right controller'}
                    name={`${cue.title}, ${hand} controller`}
                    needs={needs[cue.name]}
                    slots={[{ cue: cue.name, hand }]}
                    haptics={haptics}
                    busy={busy}
                    onSet={set}
                    feel={attached ? () => onFeel(cue.name, hand) : undefined}
                  />
                ))}
            </div>
          )
        })}
      </div>
      {!attached && (
        <p className="text-[13px] leading-[18px] text-muted">
          Turn on Quest teleop, with Activate, to feel a cue from here.
        </p>
      )}
    </Card>
  )
}

/** One row: all cues, one cue on both hands, or one cue on one hand. */
function Row({
  level,
  title,
  name = title,
  help,
  needs,
  slots,
  haptics,
  busy: changing,
  onSet,
  open,
  onToggle,
  feel,
}: {
  level: 'all' | 'cue' | 'hand'
  title: string
  /** What its controls are called to a screen reader, where the title alone does not say. */
  name?: string
  help?: string
  /** What the cue needs before it can fire, which greys the row out until it has it. */
  needs?: string
  slots: Slot[]
  haptics: HapticsWire
  busy: boolean
  onSet: (slots: Slot[], field: HapticField, value: number | boolean | null) => void
  open?: boolean
  onToggle?: () => void
  feel?: (hand: Hand) => void
}) {
  const values = slots.map(({ cue, hand }) => haptics[cue][hand])
  const held = slots.filter(({ cue }) => isHeld(cue)).map(({ cue, hand }) => haptics[cue][hand])
  const of = <K extends HapticField>(field: K, from = values) => shared(from.map((haptic) => haptic[field]))
  const enabled = of('enabled')
  const count = of('count')
  const repeat = of('repeat_ns', held)
  const one = shared(values.map((haptic) => JSON.stringify(haptic)))
  const off = (!enabled.mixed && !enabled.value) || needs !== undefined
  const busy = changing || needs !== undefined
  const field = (name: HapticField) => (value: number | boolean | null) => onSet(slots, name, value)

  return (
    <div
      role="row"
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-sm px-3 py-2.5 lg:col-span-full lg:grid lg:grid-cols-subgrid lg:rounded-none lg:px-0',
        level === 'all' && 'bg-surface lg:-mx-3 lg:rounded-sm lg:px-3',
        level === 'cue' && 'border-t border-line',
        level === 'hand' && 'bg-surface/60 lg:-mx-3 lg:px-3 lg:py-2'
      )}
    >
      <div role="cell" className={cn('flex w-full min-w-0 items-start gap-2 lg:w-auto', level === 'hand' && 'pl-8')}>
        {level === 'cue' && (
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-label={`${open ? 'Set both controllers together' : 'Set each controller'}: ${title}`}
            title={open ? 'Set both controllers together' : 'Set each controller apart'}
            className="-ml-1 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted hover:bg-surface hover:text-ink"
          >
            <ChevronRight className={cn('size-4 transition-transform', open && 'rotate-90')} />
          </button>
        )}
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className={cn('font-semibold', level === 'hand' && 'text-sm text-muted', off && 'text-muted')}>
            {title}
          </span>
          {help && <span className="text-[13px] leading-[18px] text-muted">{help}</span>}
          {needs && level === 'cue' && <span className="text-[13px] leading-[18px] text-ink-2">{needs}</span>}
        </span>
      </div>
      <Cell label="On">
        <TriSwitch label={`${name} on`} state={enabled} disabled={busy} onChange={field('enabled')} />
      </Cell>
      <Cell label="Strength" className="min-w-40 flex-1 lg:min-w-0">
        <Strength label={`${name} strength`} state={of('amplitude')} disabled={busy} onCommit={field('amplitude')} />
      </Cell>
      <Cell label="Pulse, ms" className="w-24 lg:w-auto">
        <Field
          label={`${name} pulse length in milliseconds`}
          state={of('duration_ns')}
          scale={NS_PER_MS}
          disabled={busy}
          onCommit={field('duration_ns')}
        />
      </Cell>
      <Cell label="Count" className="w-20 lg:w-auto">
        <Field
          label={`${name} pulses in a burst`}
          state={count}
          scale={1}
          disabled={busy}
          onCommit={(value) => field('count')(Math.max(1, value))}
        />
      </Cell>
      <Cell label="Gap, ms" className="w-24 lg:w-auto">
        <Field
          label={`${name} gap between pulses in milliseconds`}
          state={of('gap_ns')}
          scale={NS_PER_MS}
          disabled={busy || (!count.mixed && count.value === 1)}
          onCommit={field('gap_ns')}
        />
      </Cell>
      <Cell label="Repeat while it lasts" className="w-44 lg:w-auto">
        {held.length === 0 ? (
          <span className="text-sm text-subtle">Once</span>
        ) : (
          <Repeat label={`${name} repeat`} state={repeat} disabled={busy} onChange={field('repeat_ns')} />
        )}
      </Cell>
      <div role="cell" className="hidden xl:block">
        {one.mixed || values[0] === undefined ? (
          <span className="text-xs text-subtle">{level === 'all' ? '' : 'Controllers differ'}</span>
        ) : (
          <Timeline haptic={values[0]} held={held.length > 0} />
        )}
      </div>
      <div role="cell" className="ml-auto flex justify-end gap-1">
        {feel &&
          (level === 'hand' ? [slots[0]?.hand ?? 'left'] : HANDS).map((hand) => (
            <button
              key={hand}
              type="button"
              disabled={busy || !slots.some((slot, index) => slot.hand === hand && values[index]?.enabled)}
              onClick={() => feel(hand)}
              aria-label={`Feel ${name} on the ${hand} controller`}
              title={`Feel it on the ${hand} controller`}
              className="flex h-9 cursor-pointer items-center gap-1 rounded-sm border border-line-strong bg-card px-1.5 font-mono text-xs font-semibold hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Play className="size-3" />
              {hand === 'left' ? 'L' : 'R'}
            </button>
          ))}
      </div>
    </div>
  )
}

/** A field's cell, with its column's name above it where the table has no header row. */
function Cell({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div role="cell" className={cn('flex flex-col gap-1', className)}>
      <span className="text-xs text-muted lg:hidden">{label}</span>
      {children}
    </div>
  )
}

/** On, off, or Mixed: a switch whose thumb sits in the middle while the rows under it differ. */
function TriSwitch({
  label,
  state,
  disabled,
  onChange,
}: {
  label: string
  state: Shared<boolean>
  disabled: boolean
  onChange: (on: boolean) => void
}) {
  const on = !state.mixed && state.value
  return (
    <button
      type="button"
      role="switch"
      aria-checked={state.mixed ? 'mixed' : on}
      aria-label={label}
      title={state.mixed ? 'Mixed: on for some, off for others' : undefined}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cn(
        'inline-flex h-8 w-14 shrink-0 cursor-pointer items-center rounded-full p-1 transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-40',
        on ? 'bg-ink' : state.mixed ? 'bg-subtle' : 'bg-line-strong'
      )}
    >
      <span
        className={cn(
          'block size-6 rounded-full bg-white shadow transition-transform',
          on ? 'translate-x-6' : state.mixed && 'translate-x-3'
        )}
      />
    </button>
  )
}

/** The amplitude as a slider and its percent, taken when let go; Mixed sits at the middle until it is moved. */
function Strength({
  label,
  state,
  disabled,
  onCommit,
}: {
  label: string
  state: Shared<number>
  disabled: boolean
  onCommit: (amplitude: number) => void
}) {
  const [dragged, setDragged] = useState<number | null>(null)
  const shown = dragged ?? (state.mixed ? 0.5 : state.value)
  const commit = () => {
    if (dragged !== null && (state.mixed || dragged !== state.value)) onCommit(dragged)
    setDragged(null)
  }
  return (
    <span className="flex min-w-0 items-center gap-2">
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={shown}
        disabled={disabled}
        aria-label={label}
        onChange={(event) => setDragged(Number(event.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        className={cn(
          'h-8 w-full min-w-0 accent-ink disabled:opacity-40',
          state.mixed && dragged === null && 'opacity-40'
        )}
      />
      <span className="w-10 shrink-0 text-right font-mono text-sm tabular-nums">
        {state.mixed && dragged === null ? (
          <span className="text-xs text-muted">Mixed</span>
        ) : (
          `${Math.round(shown * 100)}%`
        )}
      </span>
    </span>
  )
}

/** A number in the page's units, `scale` of the wire's to one of them, that reads Mixed while the rows differ. */
function Field({
  label,
  state,
  scale,
  disabled,
  onCommit,
}: {
  label: string
  state: Shared<number>
  scale: number
  disabled: boolean
  onCommit: (wire: number) => void
}) {
  return (
    <NumberField
      label={label}
      value={state.mixed ? undefined : state.value / scale}
      placeholder={state.mixed ? 'Mixed' : undefined}
      disabled={disabled}
      onCommit={(value) => onCommit(Math.max(0, Math.round(value * scale)))}
    />
  )
}

/** Whether a cue that lasts plays again, and how long from one burst's start to the next. */
function Repeat({
  label,
  state,
  disabled,
  onChange,
}: {
  label: string
  state: Shared<number | null | undefined>
  disabled: boolean
  onChange: (repeat_ns: number | null) => void
}) {
  const on: Shared<boolean> = state.mixed ? state : { mixed: false, value: state.value != null }
  const every: Shared<number> =
    state.mixed || state.value == null ? { mixed: true } : { mixed: false, value: state.value }
  return (
    <span className="flex items-center gap-2">
      <TriSwitch
        label={`${label} on`}
        state={on}
        disabled={disabled}
        onChange={(checked) => onChange(checked ? DEFAULT_REPEAT_NS : null)}
      />
      {state.mixed || state.value != null ? (
        <Field
          label={`${label}, milliseconds from one burst's start to the next`}
          state={every}
          scale={NS_PER_MS}
          disabled={disabled}
          onCommit={onChange}
        />
      ) : (
        <span className="text-sm text-subtle">Once</span>
      )}
    </span>
  )
}

/** The cue's first second as it is felt: each pulse a bar as tall as it is strong, its repeats fainter. */
function Timeline({ haptic, held }: { haptic: HapticWire; held: boolean }) {
  const x = (ns: number) => (ns / TIMELINE_NS) * TIMELINE_W
  const period = haptic.duration_ns + haptic.gap_ns
  const repeat = held ? (haptic.repeat_ns ?? null) : null
  const bursts: number[] = [0]
  if (repeat !== null && repeat > 0) {
    for (let start = repeat; start < TIMELINE_NS && bursts.length < 200; start += repeat) bursts.push(start)
  }
  const height = Math.max(2, haptic.amplitude * TIMELINE_H)
  return (
    <svg
      width={TIMELINE_W}
      height={TIMELINE_H}
      viewBox={`0 0 ${TIMELINE_W} ${TIMELINE_H}`}
      role="img"
      aria-label="The cue's first second"
      className={cn(!haptic.enabled && 'opacity-30')}
    >
      <line x1={0} x2={TIMELINE_W} y1={TIMELINE_H - 0.5} y2={TIMELINE_H - 0.5} className="stroke-line-strong" />
      {bursts.map((start, burst) =>
        Array.from({ length: Math.min(haptic.count, 50) }, (_, pulse) => {
          const at = start + pulse * period
          if (at >= TIMELINE_NS) return null
          return (
            <rect
              key={`${burst}-${pulse}`}
              x={x(at)}
              y={TIMELINE_H - height}
              width={Math.max(1.5, Math.min(x(haptic.duration_ns), TIMELINE_W - x(at)))}
              height={height}
              rx={1}
              className={burst === 0 ? 'fill-ink' : 'fill-subtle'}
            />
          )
        })
      )}
    </svg>
  )
}

/** How far from its path an arm's contact is first felt, and felt in full. */
function ContactRange({
  deadbandMm,
  fullMm,
  disabled,
  onCommit,
}: {
  deadbandMm: number
  fullMm: number
  disabled: boolean
  onCommit: (change: { deadband_m?: number; full_m?: number }) => void
}) {
  const tenth = (mm: number) => Math.round(mm * 10) / 10
  return (
    <div role="row" className="flex flex-wrap items-center gap-2 pb-2.5 pl-11 text-[13px] text-muted lg:col-span-full">
      <span className="font-semibold text-ink-2">Range</span>
      Felt once the arm is held
      <NumberField
        label="Contact is felt from, millimeters"
        className="h-8 w-14"
        value={tenth(deadbandMm)}
        disabled={disabled}
        onCommit={(mm) => onCommit({ deadband_m: mm / MM_PER_M })}
      />
      mm off its path, in full at
      <NumberField
        label="Contact is felt in full at, millimeters"
        className="h-8 w-14"
        value={tenth(fullMm)}
        disabled={disabled}
        onCommit={(mm) => onCommit({ full_m: mm / MM_PER_M })}
      />
      mm
    </div>
  )
}
