import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { configOf, keyLabel, keysFor, useKeyboardConfig, keyName, type KeyboardConfig } from '@/api/keyboard'
import { useTopic } from '@/api/stream'
import { driverStatusOf, type KeyboardStatus } from '@/api/teleop'

import type { Glance } from './glance'

// The targets drawn at this rate while the keys drive.
const DRIVER_RATE_HZ = 20
// Held keys are said again this often: well inside the 300 ms the driver holds them for after the last say.
const HELD_EVERY_MS = 50

type Said = Schemas['KeyboardInput']
type Vec3 = [number, number, number]

/** How far the on-screen controls move and turn the gripper, along and about the world's x, y and z, each -1 to 1. */
export interface Axes {
  move: Vec3
  turn: Vec3
}

export const STILL: Axes = { move: [0, 0, 0], turn: [0, 0, 0] }

function moving(axes: Axes): boolean {
  return [...axes.move, ...axes.turn].some((axis) => axis !== 0)
}

/** A world-frame vector in the frame of a view facing `heading_rad` about +z, the one the driver takes sticks in. */
function toView([x, y, z]: Vec3, heading_rad: number): Vec3 {
  const [sin, cos] = [Math.sin(heading_rad), Math.cos(heading_rad)]
  return [cos * x + sin * y, -sin * x + cos * y, z]
}

/** Whether a key went to something the operator is typing into, or to a dialog over the page. */
function elsewhere(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null
  if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]')) return true
  return document.querySelector('[role="dialog"], [role="menu"]') !== null
}

/**
 * The keys held on this page and its on-screen controls pushed, said to the keyboard driver every `HELD_EVERY_MS` while
 * any is held and once more when the last is let go; a press is said at once. Nothing is held once the page is hidden or
 * loses focus, and the driver lets go of keys nobody renews, so a page that stops saying stops the arm. Keys go nowhere
 * while `live` is false. The controls push along the world's axes, which go to the driver in the frame of the view the
 * keys drive in, facing `heading()`.
 */
function useKeys(live: boolean, heading: () => number, bound: Set<string>) {
  const held = useRef(new Set<string>())
  const axes = useRef<Axes>(STILL)
  const [error, setError] = useState<unknown>(null)
  const [down, setDown] = useState<string[]>([])

  // One request at a time, so what the driver hears is in the order it was said: a stale "held" landing after the
  // let-go would move the arm on for another lease. What is said while one is out waits, the newest held keys over
  // older ones, and goes next.
  const inFlight = useRef(false)
  const waiting = useRef<Said | null>(null)
  const send = useCallback(
    (input: Partial<Said>) => {
      const heading_rad = heading()
      const body: Said = {
        held: [...held.current],
        move_view: toView(axes.current.move, heading_rad),
        turn_view: toView(axes.current.turn, heading_rad),
        pressed: [],
        heading_rad,
        ...input,
      }
      if (inFlight.current) {
        const before = waiting.current
        waiting.current = {
          ...body,
          pressed: [...(before?.pressed ?? []), ...body.pressed],
          drive: body.drive ?? before?.drive,
          goal: body.goal ?? before?.goal,
        }
        return
      }
      inFlight.current = true
      const post = (next: Said) =>
        call(client.POST('/api/v1/driver/keyboard', { body: next })).then(
          () => setError(null),
          (refused: unknown) => setError(refused)
        )
      const drain = (next: Said): Promise<void> =>
        post(next).then(() => {
          const after = waiting.current
          waiting.current = null
          return after === null ? undefined : drain(after)
        })
      void drain(body).finally(() => {
        inFlight.current = false
      })
    },
    [heading]
  )

  useEffect(() => {
    if (!live) return
    const changed = () => setDown([...held.current])
    const release = () => {
      if (held.current.size === 0 && !moving(axes.current)) return
      held.current.clear()
      axes.current = STILL
      changed()
      send({})
    }
    const onDown = (event: KeyboardEvent) => {
      // A key bound to nothing is the page's as ever, so Backspace, Enter and the rest still work beside the view.
      const name = keyName(event.code)
      if (name === null || !bound.has(name) || event.ctrlKey || event.metaKey || event.altKey || elsewhere(event)) {
        return
      }
      event.preventDefault()
      if (event.repeat) return
      held.current.add(name)
      changed()
      send({ pressed: [name] })
    }
    const onUp = (event: KeyboardEvent) => {
      const name = keyName(event.code)
      if (name === null || !bound.has(name)) return
      // A space or a tab let go on a focused button would press it.
      if (!elsewhere(event)) event.preventDefault()
      if (!held.current.delete(name)) return
      changed()
      send({})
    }
    const onHidden = () => {
      if (document.visibilityState === 'hidden') release()
    }
    const renew = setInterval(() => {
      if (held.current.size > 0 || moving(axes.current)) send({})
    }, HELD_EVERY_MS)
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    window.addEventListener('blur', release)
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      clearInterval(renew)
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
      window.removeEventListener('blur', release)
      document.removeEventListener('visibilitychange', onHidden)
      release()
    }
  }, [live, send, bound])

  const holdKey = useCallback(
    (name: string, isHeld: boolean) => {
      if (!live) return
      if (isHeld) held.current.add(name)
      else if (!held.current.delete(name)) return
      setDown([...held.current])
      send({})
    },
    [live, send]
  )
  const setAxes = useCallback(
    (next: Axes) => {
      if (!live) return
      const wasMoving = moving(axes.current)
      axes.current = next
      if (wasMoving || moving(next)) send({})
    },
    [live, send]
  )

  return { send, error, down, holdKey, setAxes }
}

/**
 * Everything a view the keyboard driver drives in needs: the driver's status, the key bindings, and the ways in, keys
 * held and pressed, the on-screen controls' axes, an arm picked or a goal clicked. `heading` is the way the view faces,
 * radians about the world's +z from +x, which W drives toward.
 */
export function useDrive(glance: Glance, heading: () => number) {
  const driver = driverStatusOf(useTopic('driver', DRIVER_RATE_HZ)?.data)
  const status: KeyboardStatus | null = driver?.kind === 'keyboard' ? driver.status : null
  const live = status !== null && glance.robot?.phase === 'up'
  const keyboard = useKeyboardConfig()
  const config: KeyboardConfig | null = keyboard.view === null ? null : configOf(keyboard.view)
  const keys = useMemo(() => keyboard.view?.keys ?? [], [keyboard.view])
  const bound = useMemo(() => new Set(Object.keys(config?.bindings ?? {})), [config])
  const { send, error, down, holdKey, setAxes } = useKeys(live, heading, bound)
  const stopKeys = config === null ? [] : keysFor(config, keys, 'stop').map(keyLabel)
  return { status, live, config, keys, send, error, down, holdKey, setAxes, stopKeys }
}

export type Drive = ReturnType<typeof useDrive>
