import { Keyboard } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'

import { keyLabel, keysFor } from '@/api/keyboard'
import { ErrorNote } from '@/components/ErrorNote'
import { FullscreenToggle } from '@/components/Fullscreen'
import { useSteady } from '@/lib/useSteady'
import { cn } from '@/lib/utils'
import { useRobotRun } from '@/components/robotRunContext'
import { armLabel } from '@/pages/robot-info/data'

import type { Drive } from './drive'
import { DriveControls } from './DriveControls'
import type { Glance } from './glance'

// How long a line about what to do stays before the next replaces it: long enough to read.
const STEADY_MS = 1500
// Where the browser keeps whether the key legend is open, for the next visit.
const LEGEND_KEY = 'anvil.drive.keys'

// The legend's lines: what a group of actions does, and the actions whose keys it shows, in the order it shows them.
const LEGEND: { does: string; actions: string[] }[] = [
  { does: 'move, the way you look', actions: ['move_forward', 'move_left', 'move_back', 'move_right'] },
  { does: 'up, down', actions: ['move_up', 'move_down'] },
  { does: 'twist', actions: ['twist_left', 'twist_right'] },
  { does: 'tip away, toward', actions: ['tip_away', 'tip_toward'] },
  { does: 'roll left, right', actions: ['roll_left', 'roll_right'] },
  { does: 'hold to go fast', actions: ['fast'] },
  { does: 'open or close the gripper', actions: ['toggle_grip'] },
  { does: 'open, close a little', actions: ['open', 'close'] },
  { does: 'next arm, that arm', actions: ['next_arm', 'arm_1', 'arm_2', 'arm_3', 'arm_4'] },
  { does: 'stop, and drop the goal', actions: ['stop'] },
]

/** The arm an `arm_<n>` action drives, counting from 1; 0 for any other action. */
function armNumber(action: string): number {
  return Number(/^arm_(\d+)$/.exec(action)?.[1] ?? 0)
}

function readLegend(): boolean {
  try {
    return localStorage.getItem(LEGEND_KEY) === 'open'
  } catch {
    return false
  }
}

function keepLegend(open: boolean): void {
  try {
    localStorage.setItem(LEGEND_KEY, open ? 'open' : 'closed')
  } catch {
    // A browser that keeps nothing starts with the legend closed.
  }
}

/**
 * What rides over a view the keyboard driver drives in: the arms to pick from, what the driven one is doing, the
 * on-screen controls, and the keys that do the same, in a legend that opens on asking, `hint` under its keys. `beside`
 * rides after the Keys button, `corner` top right beside the way in and out of full screen, and `gizmo`, the world's
 * axes, bottom left as in every view, above the controls there while they show. In full screen, the top is left to the robot's controls.
 */
export function DriveOverlay({
  glance,
  drive,
  fullscreen,
  corner,
  gizmo,
  beside,
  hint,
}: {
  glance: Glance
  drive: Drive
  fullscreen: boolean
  corner?: ReactNode
  gizmo?: ReactNode
  beside?: ReactNode
  hint?: string
}) {
  const { robot, saved } = glance
  const { status, config, keys, down, send, stopKeys } = drive
  const { run } = useRobotRun()
  const phase = robot?.phase
  // What to do before the controls are on, in the operator's words, held long enough to read.
  const waiting = useSteady(
    (run !== null && run.failed === null) || phase === 'starting' || phase === 'homing'
      ? 'Getting the robot ready…'
      : phase !== 'up'
        ? 'Activate the robot to drive it from here'
        : robot?.homed === false
          ? 'Home the robot to drive it from here'
          : 'Return to home pose to drive from here',
    STEADY_MS
  )
  const [legend, setLegend] = useState(readLegend)
  const arms = status?.arms ?? []
  const driven = arms.find((arm) => arm.name === status?.driven)

  return (
    <>
      <div
        className={cn(
          'pointer-events-none absolute right-3 left-3 z-20 flex flex-wrap items-start justify-between gap-2',
          fullscreen ? 'top-16' : 'top-3'
        )}
      >
        <div className="flex flex-col items-start gap-2">
          {status === null ? (
            <span className="rounded-sm bg-card/90 px-2.5 py-1.5 text-sm text-muted">{waiting}</span>
          ) : (
            <div className="pointer-events-auto flex flex-wrap gap-1.5">
              {arms.map((arm, index) => (
                <button
                  key={arm.name}
                  type="button"
                  onClick={() => send({ drive: arm.name })}
                  className={cn(
                    'flex h-9 cursor-pointer items-center gap-2 rounded-sm px-3 text-sm font-semibold',
                    arm.name === status.driven ? 'bg-accent text-ink' : 'bg-card/90 text-muted hover:bg-card'
                  )}
                >
                  <kbd className="font-mono text-xs opacity-70">{index + 1}</kbd>
                  {armLabel(saved, arm.name)}
                </button>
              ))}
              {config !== null && (
                <button
                  type="button"
                  aria-expanded={legend}
                  onClick={() => {
                    setLegend(!legend)
                    keepLegend(!legend)
                  }}
                  className={cn(
                    'flex h-9 cursor-pointer items-center gap-1.5 rounded-sm px-3 text-sm font-semibold',
                    legend ? 'bg-ink text-white' : 'bg-card/90 text-muted hover:bg-card'
                  )}
                >
                  <Keyboard className="size-4" />
                  Keys
                </button>
              )}
              {beside}
            </div>
          )}
          {status !== null && config !== null && legend && (
            <div className="grid grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 rounded-md bg-card/90 px-2.5 py-2 text-xs">
              {LEGEND.map(({ does, actions }) => {
                const lineKeys = actions
                  .filter((name) => armNumber(name) <= arms.length)
                  .flatMap((name) => keysFor(config, keys, name))
                return lineKeys.length === 0 ? null : <KeyRow key={does} keys={lineKeys} does={does} down={down} />
              })}
              {hint !== undefined && <span className="col-span-2 pt-1 text-muted">{hint}</span>}
              <Link
                to="/settings?tab=keyboard"
                className="pointer-events-auto col-span-2 pt-1 text-muted underline hover:text-ink"
              >
                Rebind keys
              </Link>
            </div>
          )}
        </div>

        <div className="ml-auto flex flex-col items-end gap-1.5 font-mono text-xs">
          <span className="flex items-center gap-1.5 font-sans">
            {corner}
            <FullscreenToggle />
          </span>
          {driven !== undefined && (
            <span className="rounded-sm bg-card/90 px-2.5 py-1">
              {(driven.speed_mps * 100).toFixed(1)} cm/s · grip {((driven.grip_m ?? 0) * 1000).toFixed(0)} mm
            </span>
          )}
          {driven?.blocked && (
            <span className="rounded-sm bg-bad px-2.5 py-1 font-sans text-sm font-semibold text-white">
              Can't reach further that way
            </span>
          )}
          {driven !== undefined && driven.goal_m !== null && (
            <span className="rounded-sm bg-accent px-2.5 py-1 font-sans text-sm font-semibold text-ink">
              On its way{stopKeys.length > 0 && ` · ${stopKeys.join(' or ')} to stop`}
            </span>
          )}
        </div>
      </div>

      {status !== null && config !== null && (
        <DriveControls
          config={config}
          keys={keys}
          down={down}
          onAxes={drive.setAxes}
          onHold={drive.holdKey}
          onPress={(key) => send({ pressed: [key] })}
          gizmo={gizmo}
        />
      )}
      {(status === null || config === null) && <div className="absolute bottom-3 left-3 z-20">{gizmo}</div>}
      {drive.error !== null && (
        <div className="absolute inset-x-3 bottom-3 z-40">
          <ErrorNote error={drive.error} />
        </div>
      )}
    </>
  )
}

/** One line of the legend, its keys lit while one of them is held. */
function KeyRow({ keys, does, down }: { keys: string[]; does: string; down: string[] }) {
  const lit = keys.some((name) => down.includes(name))
  return (
    <>
      <span className="flex gap-1">
        {keys.map((key) => (
          <kbd
            key={key}
            className={cn(
              'min-w-5 rounded-[4px] border px-1 text-center font-mono text-[11px] leading-[18px]',
              lit ? 'border-accent bg-accent text-ink' : 'border-line-strong bg-surface'
            )}
          >
            {keyLabel(key)}
          </kbd>
        ))}
      </span>
      <span className="text-muted">{does}</span>
    </>
  )
}
