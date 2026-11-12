import { RotateCcw, RotateCw } from 'lucide-react'
import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react'

import { keysFor, type KeyboardConfig } from '@/api/keyboard'
import { AXIS_COLORS } from '@/lib/axes'
import { cn } from '@/lib/utils'

import { STILL, type Axes } from './drive'

// The share of a slider's throw a resting finger wanders in without moving the arm.
const DEADZONE = 0.12
// Where along its throw a slider reaches the whole speed; past it, to the end, it holds Fast too, which a mouse could not
// hold while it drags.
const FAST_FROM = 0.8
// The narrowest the controls' box can be with the turns on the left, the sliders on the right and Stop between, px.
const WIDE_PX = 560

const AXES = ['X', 'Y', 'Z'] as const
const TURNS = [
  { name: 'Roll', axis: 0 },
  { name: 'Pitch', axis: 1 },
  { name: 'Yaw', axis: 2 },
] as const

/**
 * The on-screen controls, over a view of the robot: a slider for each of the world's axes the gripper moves along,
 * springing back to the middle when let go, buttons that turn it about each axis while held, and the gripper, speed,
 * arm and stop buttons, each the keyboard's own action sent as the key bound to it, so a rebound key rebinds its button
 * too and an action bound to no key has none. Everything the keys do, a mouse or a finger does here.
 */
export function DriveControls({
  config,
  keys,
  down,
  onAxes,
  onHold,
  onPress,
}: {
  config: KeyboardConfig
  keys: string[]
  down: string[]
  onAxes: (axes: Axes) => void
  onHold: (key: string, held: boolean) => void
  onPress: (key: string) => void
}) {
  const axes = useRef<Axes>(STILL)
  const push = (kind: keyof Axes, axis: number, value: number) => {
    const next: Axes = { move: [...axes.current.move], turn: [...axes.current.turn] }
    next[kind][axis] = value
    axes.current = next
    onAxes(next)
  }
  const pad = { config, keys, down, onHold, onPress }
  const [root, wide] = useWide()
  // The sliders pushed into their fast ends: Fast is held while any is.
  const fastAxes = useRef(new Set<number>())
  const fastKey = keysFor(config, keys, 'fast')[0]
  const slide = (axis: number, value: number, fast: boolean) => {
    push('move', axis, value)
    if (fastKey === undefined) return
    const wasFast = fastAxes.current.size > 0
    if (fast) fastAxes.current.add(axis)
    else fastAxes.current.delete(axis)
    const isFast = fastAxes.current.size > 0
    if (isFast !== wasFast) onHold(fastKey, isFast)
  }

  const speedAndArm = (
    <div className="flex gap-2">
      <Pad {...pad} action="fast" hold>
        Fast
      </Pad>
      <Pad {...pad} action="next_arm">
        Next arm
      </Pad>
    </div>
  )
  const turns = (
    <div className="grid grid-cols-[auto_auto_auto] items-center gap-1.5" aria-label="Turn the gripper">
      {TURNS.map(({ name, axis }) => (
        <TurnRow key={name} name={name} axis={axis} onTurn={(way) => push('turn', axis, way)} />
      ))}
    </div>
  )
  const stop = (
    <Pad {...pad} action="stop" className="bg-bad px-5 text-white">
      Stop
    </Pad>
  )
  const grip = (
    <div className="flex gap-2">
      <Pad {...pad} action="open" hold>
        Open
      </Pad>
      <Pad {...pad} action="toggle_grip" className="bg-accent px-5 text-ink">
        Grip
      </Pad>
      <Pad {...pad} action="close" hold>
        Close
      </Pad>
    </div>
  )
  const sliders = (
    <div className="flex items-stretch gap-2" aria-label="Move the gripper">
      <div className="flex flex-col justify-end gap-2">
        <Slider axis={0} fastEnds={fastKey !== undefined} onSlide={(value, fast) => slide(0, value, fast)} />
        <Slider axis={1} fastEnds={fastKey !== undefined} onSlide={(value, fast) => slide(1, value, fast)} />
      </div>
      <Slider axis={2} vertical fastEnds={fastKey !== undefined} onSlide={(value, fast) => slide(2, value, fast)} />
    </div>
  )

  return (
    <div
      ref={root}
      className="pointer-events-none absolute inset-0 z-30 touch-none select-none"
      data-testid="drive-controls"
    >
      {wide ? (
        <>
          <div className="absolute bottom-3 left-3 flex flex-col items-start gap-2">
            {speedAndArm}
            {turns}
          </div>
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2">{stop}</div>
          <div className="absolute right-3 bottom-3 flex flex-col items-end gap-2">
            {grip}
            {sliders}
          </div>
        </>
      ) : (
        <div className="absolute inset-x-3 bottom-3 flex flex-col gap-2">
          <div className="flex flex-wrap justify-center gap-2">
            {speedAndArm}
            {stop}
            {grip}
          </div>
          <div className="flex items-end justify-between gap-2">
            {turns}
            {sliders}
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * A ref for the controls' box, and whether it is wide enough for the turns and the sliders to ride either side of
 * Stop; narrower, as on a phone held upright or beside the session panel on a tablet, they would overlap.
 */
function useWide(): [RefObject<HTMLDivElement | null>, boolean] {
  const root = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(true)
  useEffect(() => {
    const box = root.current
    if (box === null) return
    const observer = new ResizeObserver(() => setWide(box.clientWidth >= WIDE_PX))
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  return [root, wide]
}

/**
 * A slider along one of the world's axes: pushed by the finger or the mouse that pressed it, wherever it goes, until it
 * lets go, when it springs back to the middle. Past the deadzone the push grows from zero to the whole speed, reached
 * at `FAST_FROM`; with `fastEnds`, the shaded stretch from there to either end goes fast as well. The end marked +
 * moves the gripper toward the axis's positive side.
 */
function Slider({
  axis,
  vertical = false,
  fastEnds,
  onSlide,
}: {
  axis: number
  vertical?: boolean
  fastEnds: boolean
  onSlide: (value: number, fast: boolean) => void
}) {
  const [value, setValue] = useState(0)
  const pointer = useRef<number | null>(null)
  const name = AXES[axis]!
  const color = AXIS_COLORS[axis]

  const slide = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerId !== pointer.current) return
    const box = event.currentTarget.getBoundingClientRect()
    // How far from the middle, as a share of the half the knob can travel.
    const knob = vertical ? box.width : box.height
    const raw = vertical
      ? (box.top + box.height / 2 - event.clientY) / ((box.height - knob) / 2)
      : (event.clientX - box.left - box.width / 2) / ((box.width - knob) / 2)
    const clamped = Math.max(-1, Math.min(1, raw))
    setValue(clamped)
    const past = Math.abs(clamped)
    const speed = past <= DEADZONE ? 0 : Math.min(1, (past - DEADZONE) / (FAST_FROM - DEADZONE))
    onSlide(Math.sign(clamped) * speed, fastEnds && past >= FAST_FROM)
  }
  const release = (event: ReactPointerEvent) => {
    if (event.pointerId !== pointer.current) return
    pointer.current = null
    setValue(0)
    onSlide(0, false)
  }
  const fast = fastEnds && Math.abs(value) >= FAST_FROM
  // The fast stretch at each end, as a share of the track: the knob's travel past FAST_FROM, plus the half knob beyond.
  const band = `calc(${(1 - FAST_FROM) / 2} * (100% - 2.5rem) + 1.25rem)`
  // The knob's center stops half its width short of either end.
  const travel = `calc(${value} * (50% - 1.25rem))`

  return (
    <div
      role="slider"
      aria-label={`Move along ${name}`}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuemin={-100}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      tabIndex={-1}
      onPointerDown={(event) => {
        if (pointer.current !== null) return
        event.currentTarget.setPointerCapture(event.pointerId)
        pointer.current = event.pointerId
        slide(event)
      }}
      onPointerMove={slide}
      onPointerUp={release}
      onPointerCancel={release}
      className={cn(
        'pointer-events-auto relative flex cursor-grab items-center justify-between rounded-full bg-card/90 font-semibold text-muted shadow-sm touch-none active:cursor-grabbing',
        vertical ? 'h-full min-h-26 w-11 flex-col-reverse py-1' : 'h-11 w-44 px-2.5'
      )}
      style={{ boxShadow: `inset 0 0 0 2px ${color}33` }}
    >
      {fastEnds &&
        (['start', 'end'] as const).map((end) => (
          <span
            key={end}
            aria-hidden
            className="pointer-events-none absolute rounded-full"
            style={{
              backgroundColor: `${color}26`,
              ...(vertical
                ? { left: 0, right: 0, height: band, [end === 'end' ? 'top' : 'bottom']: 0 }
                : { top: 0, bottom: 0, width: band, [end === 'end' ? 'right' : 'left']: 0 }),
            }}
          />
        ))}
      <span aria-hidden className="relative">
        −
      </span>
      <span aria-hidden className="relative">
        +
      </span>
      <span
        className={cn(
          'absolute flex size-9 items-center justify-center rounded-full text-sm font-bold text-white shadow-md',
          fast && 'ring-3 ring-accent'
        )}
        style={{
          backgroundColor: color,
          ...(vertical
            ? { left: '50%', top: `calc(50% - ${travel})`, transform: 'translate(-50%, -50%)' }
            : { top: '50%', left: `calc(50% + ${travel})`, transform: 'translate(-50%, -50%)' }),
        }}
      >
        {name}
      </span>
    </div>
  )
}

/** A turn about one of the world's axes: one way while the left button is held, the other way while the right is. */
function TurnRow({ name, axis, onTurn }: { name: string; axis: number; onTurn: (way: number) => void }) {
  const label = AXES[axis]!
  const color = AXIS_COLORS[axis]
  return (
    <>
      <HoldButton label={`${name} about ${label}, counterclockwise`} onHeld={(held) => onTurn(held ? 1 : 0)}>
        <RotateCcw className="size-5" style={{ color }} />
      </HoldButton>
      <span className="flex w-12 flex-col items-center rounded-sm bg-card/85 py-0.5 leading-tight">
        <span className="text-xs font-semibold">{name}</span>
        <span className="text-[11px] font-bold" style={{ color }}>
          {label}
        </span>
      </span>
      <HoldButton label={`${name} about ${label}, clockwise`} onHeld={(held) => onTurn(held ? -1 : 0)}>
        <RotateCw className="size-5" style={{ color }} />
      </HoldButton>
    </>
  )
}

/** A button that does something for as long as a finger or the mouse is on it. */
function HoldButton({
  label,
  onHeld,
  children,
}: {
  label: string
  onHeld: (held: boolean) => void
  children: ReactNode
}) {
  const [held, setHeld] = useState(false)
  const set = (now: boolean) => {
    if (now === held) return
    setHeld(now)
    onHeld(now)
  }
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={held}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        set(true)
      }}
      onPointerUp={() => set(false)}
      onPointerCancel={() => set(false)}
      onContextMenu={(event) => event.preventDefault()}
      className={cn(
        'pointer-events-auto flex size-11 cursor-pointer items-center justify-center rounded-md shadow-sm touch-none',
        held ? 'bg-accent' : 'bg-card/90'
      )}
    >
      {children}
    </button>
  )
}

/** A button standing for the first key bound to `action`: held while a finger is on it, or pressed once as it lands. */
function Pad({
  config,
  keys,
  down,
  onHold,
  onPress,
  action,
  hold = false,
  className,
  children,
}: {
  config: KeyboardConfig
  keys: string[]
  down: string[]
  onHold: (key: string, held: boolean) => void
  onPress: (key: string) => void
  action: string
  hold?: boolean
  className?: string
  children: ReactNode
}) {
  const key = keysFor(config, keys, action)[0]
  if (key === undefined) return null
  const lit = hold && down.includes(key)
  const release = () => hold && onHold(key, false)
  return (
    <button
      type="button"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        if (hold) onHold(key, true)
        else onPress(key)
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onContextMenu={(event) => event.preventDefault()}
      className={cn(
        'pointer-events-auto h-11 min-w-11 cursor-pointer rounded-md px-3 text-sm font-semibold shadow-sm touch-none',
        lit ? 'bg-accent text-ink' : 'bg-card/90 text-ink',
        className
      )}
    >
      {children}
    </button>
  )
}
