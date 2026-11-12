import type { KeyboardEvent, ReactNode } from 'react'

import { type AxisLock, type LockAxis, LOCK_AXES, type LockFrame } from '@/api/teleop'
import { cn } from '@/lib/utils'

type Point = [number, number]

// The arrowheads' length, in the drawing's units.
const HEAD = 7
// How wide a mark is to the pointer, past the line it draws.
const HIT_WIDTH = 16

/** Where each axis is drawn, and what an operator calls it, in one frame's drawing. */
interface Mark {
  label: string
  /** A translation's two ends, or a rotation's ellipse: its center, radii and tilt in degrees. */
  shape: { from: Point; to: Point } | { center: Point; radii: Point; tilt: number }
  /** Where the label sits, and which way it runs from there. */
  text: Point
  anchor: 'start' | 'middle' | 'end'
}

// The gripper's own axes about its tip, between the fingers: z the approach, along the fingers; y the line the jaws
// open along; x the third, out of the jaws' plane, drawn coming out of the page.
const GRIPPER_MARKS: Record<LockAxis, Mark> = {
  z: { label: 'In / out', shape: { from: [146, 64], to: [146, 196] }, text: [152, 204], anchor: 'start' },
  y: { label: 'Jaw to jaw', shape: { from: [60, 120], to: [232, 120] }, text: [60, 112], anchor: 'start' },
  x: { label: 'Front / back', shape: { from: [110, 156], to: [182, 84] }, text: [106, 170], anchor: 'end' },
  rz: { label: 'Twist', shape: { center: [146, 178], radii: [24, 7], tilt: 0 }, text: [176, 182], anchor: 'start' },
  rx: {
    label: 'Rock jaw to jaw',
    shape: { center: [198, 70], radii: [18, 6], tilt: 45 },
    text: [212, 54],
    anchor: 'start',
  },
  ry: {
    label: 'Rock front / back',
    shape: { center: [250, 120], radii: [6, 18], tilt: 0 },
    text: [296, 154],
    anchor: 'end',
  },
}

// The robot's world axes about the gripper: z up, x forward, the way the arm faces, and y to its left, into the page.
const WORLD_MARKS: Record<LockAxis, Mark> = {
  z: { label: 'Up / down', shape: { from: [200, 196], to: [200, 36] }, text: [206, 36], anchor: 'start' },
  x: { label: 'Forward / back', shape: { from: [120, 130], to: [258, 130] }, text: [110, 122], anchor: 'start' },
  y: { label: 'Left / right', shape: { from: [164, 166], to: [236, 94] }, text: [160, 182], anchor: 'middle' },
  rz: { label: 'Turn', shape: { center: [200, 56], radii: [22, 6], tilt: 0 }, text: [226, 60], anchor: 'start' },
  rx: { label: 'Roll', shape: { center: [274, 130], radii: [6, 16], tilt: 0 }, text: [296, 158], anchor: 'end' },
  ry: { label: 'Nod', shape: { center: [248, 82], radii: [16, 5], tilt: 45 }, text: [266, 78], anchor: 'start' },
}

const LOCK_FRAMES: { id: LockFrame; label: string; help: string }[] = [
  {
    id: 'gripper',
    label: 'Gripper',
    help: 'The axes turn with the gripper: In / out is along its fingers and Jaw to jaw the way they open, whichever way they point.',
  },
  {
    id: 'world',
    label: 'World',
    help: 'The axes stay with the robot: Up is up and Forward the way the arms face, whatever the gripper does.',
  },
]

/** What an axis lock lets through, as an operator reads it: the labels of its axes, in the drawing's words. */
export function LockSummary({ lock }: { lock: AxisLock }) {
  const marks = lock.frame === 'gripper' ? GRIPPER_MARKS : WORLD_MARKS
  const frame = LOCK_FRAMES.find((known) => known.id === lock.frame)?.label ?? lock.frame
  const axes = LOCK_AXES.filter((axis) => lock.axes.includes(axis)).map((axis) => marks[axis].label)
  return `${frame}: ${axes.join(', ')}`
}

/**
 * An axis lock to pick by clicking: the gripper or the robot drawn with every axis it can move along or turn about,
 * each one a toggle. The axes lit are the ones the arm keeps; the last one cannot be turned off, since a lock that
 * lets nothing through pins the arm.
 */
export function AxisLockPicker({
  lock,
  disabled,
  onChange,
}: {
  lock: AxisLock
  disabled: boolean
  onChange: (lock: AxisLock) => void
}) {
  const marks = lock.frame === 'gripper' ? GRIPPER_MARKS : WORLD_MARKS
  const toggle = (axis: LockAxis) => {
    const axes = lock.axes.includes(axis) ? lock.axes.filter((kept) => kept !== axis) : [...lock.axes, axis]
    if (axes.length > 0) onChange({ ...lock, axes })
  }
  return (
    <div className="flex flex-col gap-3 rounded-sm bg-surface p-3">
      <svg viewBox="0 0 300 210" className="w-full max-w-96 shrink-0 self-center" aria-label="Axes the arm keeps">
        {lock.frame === 'gripper' ? <GripperDrawing /> : <RobotDrawing />}
        {LOCK_AXES.map((axis) => (
          <AxisMark
            key={axis}
            mark={marks[axis]}
            on={lock.axes.includes(axis)}
            disabled={disabled}
            onToggle={() => toggle(axis)}
          />
        ))}
      </svg>
      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Axis lock frame">
          {LOCK_FRAMES.map((frame) => (
            <button
              key={frame.id}
              type="button"
              role="radio"
              aria-checked={lock.frame === frame.id}
              disabled={disabled}
              onClick={() => lock.frame !== frame.id && onChange({ ...lock, frame: frame.id })}
              className={cn(
                'h-9 cursor-pointer rounded-sm text-sm font-semibold disabled:cursor-not-allowed',
                lock.frame === frame.id ? 'bg-ink text-white' : 'bg-card hover:bg-surface-2'
              )}
            >
              {frame.label}
            </button>
          ))}
        </div>
        <span className="text-[13px] leading-[18px] text-muted">
          {LOCK_FRAMES.find((frame) => frame.id === lock.frame)?.help} Click an arrow to keep or drop it: while the lock
          is on, the arm moves only along the lit ones.
        </span>
        <span className="text-sm">
          Keeps <LockSummary lock={lock} />
        </span>
      </div>
    </div>
  )
}

function AxisMark({
  mark,
  on,
  disabled,
  onToggle,
}: {
  mark: Mark
  on: boolean
  disabled: boolean
  onToggle: () => void
}) {
  const press = (event: KeyboardEvent) => {
    if (event.key !== ' ' && event.key !== 'Enter') return
    event.preventDefault()
    onToggle()
  }
  const shape = mark.shape
  const drawn = 'from' in shape ? straight(shape.from, shape.to) : turn(shape.center, shape.radii, shape.tilt)
  return (
    <g
      role="checkbox"
      aria-checked={on}
      aria-label={mark.label}
      aria-disabled={disabled}
      tabIndex={disabled ? -1 : 0}
      onClick={disabled ? undefined : onToggle}
      onKeyDown={disabled ? undefined : press}
      className={cn(
        'outline-none [&:focus-visible_text]:underline',
        disabled ? 'cursor-not-allowed' : 'cursor-pointer',
        on ? 'text-accent' : 'text-faint hover:text-subtle'
      )}
    >
      <path d={drawn.line} fill="none" stroke="transparent" strokeWidth={HIT_WIDTH} />
      <path d={drawn.line} fill="none" stroke="currentColor" strokeWidth={on ? 3 : 2} strokeLinecap="round" />
      {drawn.heads.map((points) => (
        <polygon key={points} points={points} fill="currentColor" />
      ))}
      <text
        x={mark.text[0]}
        y={mark.text[1]}
        textAnchor={mark.anchor}
        className={cn('text-[10px] font-semibold', on ? 'fill-ink' : 'fill-muted')}
      >
        {mark.label}
      </text>
    </g>
  )
}

/** A double-headed arrow: a translation either way along its axis. */
function straight(from: Point, to: Point): { line: string; heads: string[] } {
  return { line: `M${from[0]},${from[1]}L${to[0]},${to[1]}`, heads: [head(to, from), head(from, to)] }
}

/** Most of an ellipse with a head at its end: a turn about the axis through its center. */
function turn(center: Point, radii: Point, tilt: number): { line: string; heads: string[] } {
  const [cos, sin] = [Math.cos((tilt * Math.PI) / 180), Math.sin((tilt * Math.PI) / 180)]
  const points: Point[] = Array.from({ length: 25 }, (_, step) => {
    const angle = Math.PI * (0.65 + (1.6 * step) / 24)
    const [x, y] = [radii[0] * Math.cos(angle), radii[1] * Math.sin(angle)]
    return [center[0] + x * cos - y * sin, center[1] + x * sin + y * cos]
  })
  const [last, beforeLast] = [points.at(-1) as Point, points.at(-2) as Point]
  return { line: `M${points.map((point) => point.join(',')).join('L')}`, heads: [head(last, beforeLast)] }
}

/** An arrowhead at `tip`, pointing away from `from`. */
function head(tip: Point, from: Point): string {
  const length = Math.hypot(tip[0] - from[0], tip[1] - from[1])
  const [ux, uy] = [(tip[0] - from[0]) / length, (tip[1] - from[1]) / length]
  const [bx, by] = [tip[0] - ux * HEAD, tip[1] - uy * HEAD]
  return [tip, [bx - (uy * HEAD) / 2, by + (ux * HEAD) / 2], [bx + (uy * HEAD) / 2, by - (ux * HEAD) / 2]]
    .map((point) => point.join(','))
    .join(' ')
}

function Body({ children }: { children: ReactNode }) {
  return <g className="fill-card stroke-subtle [stroke-linejoin:round] [stroke-width:1.5]">{children}</g>
}

/** The gripper face on: the wrist, the palm, and two fingers pointing down, the jaws opening left and right. */
function GripperDrawing() {
  return (
    <Body>
      <rect x={128} y={8} width={36} height={26} rx={4} />
      <rect x={104} y={34} width={84} height={16} rx={3} />
      <rect x={112} y={50} width={14} height={54} rx={3} />
      <rect x={166} y={50} width={14} height={54} rx={3} />
    </Body>
  )
}

/** The arm from its side, facing right: a base, three links, and the gripper pointing down at the work. */
function RobotDrawing() {
  return (
    <Body>
      <rect x={12} y={186} width={60} height={14} rx={3} />
      <path d="M34,186 L50,186 L50,104 L34,104 Z" />
      <path d="M38,96 L138,64 L144,80 L44,112 Z" />
      <path d="M136,66 L194,98 L186,110 L128,80 Z" />
      <rect x={190} y={100} width={20} height={12} rx={2} />
      <rect x={190} y={112} width={6} height={14} rx={1} />
      <rect x={204} y={112} width={6} height={14} rx={1} />
      <circle cx={42} cy={104} r={10} />
      <circle cx={138} cy={72} r={9} />
    </Body>
  )
}
