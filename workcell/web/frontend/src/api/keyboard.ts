import { useCallback, useEffect, useState } from 'react'

import { call, client, type Schemas } from './client'
import { useEvents, type StreamEvent } from './stream'

export type KeyboardConfigView = Schemas['KeyboardConfigView']

/** The configuration's fields the page reads; the rest passes through `PATCH /keyboard/config` untouched. */
export interface KeyboardConfig {
  speed_mps: number
  turn_radps: number
  fast_scale: number
  accel_mps2: number
  turn_accel_radps2: number
  goal_speed_mps: number
  grip_mps: number
  grip_creep_mps: number
  lead_m: number
  lead_rad: number
  /** Key name to action name; a key bound to nothing is left out. */
  bindings: Record<string, string>
}

export function configOf(view: KeyboardConfigView): KeyboardConfig {
  return view.config as unknown as KeyboardConfig
}

// The keys whose `KeyboardEvent.code` is not simply a letter or a digit, by the name the app takes them by.
const NAMED_CODES: Record<string, string> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ShiftLeft: 'shift',
  ShiftRight: 'shift',
  Space: 'space',
  Tab: 'tab',
  Escape: 'escape',
  Enter: 'enter',
  Backspace: 'backspace',
  BracketLeft: '[',
  BracketRight: ']',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
  Backslash: '\\',
}

/** The name the keyboard app takes a key by, from the browser's `KeyboardEvent.code`: the key where it sits, so a
 * binding is the same key on any layout. `null` for a key no binding can name. */
export function keyName(code: string): string | null {
  const letter = /^Key([A-Z])$/.exec(code)
  if (letter) return letter[1]!.toLowerCase()
  const digit = /^Digit([0-9])$/.exec(code)
  if (digit) return digit[1]!
  return NAMED_CODES[code] ?? null
}

const KEY_LABELS: Record<string, string> = {
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
  shift: 'Shift',
  space: 'Space',
  tab: 'Tab',
  escape: 'Esc',
  enter: 'Enter',
  backspace: '⌫',
}

/** A key as a keycap shows it. */
export function keyLabel(name: string): string {
  return KEY_LABELS[name] ?? name.toUpperCase()
}

/** What each action is called, by the name a binding table gives it. */
export const ACTION_TITLES: Record<string, string> = {
  move_forward: 'Forward, the way you look',
  move_back: 'Back',
  move_left: 'Left',
  move_right: 'Right',
  move_up: 'Up',
  move_down: 'Down',
  tip_away: 'Tip away',
  tip_toward: 'Tip toward',
  roll_left: 'Roll left',
  roll_right: 'Roll right',
  twist_left: 'Twist left',
  twist_right: 'Twist right',
  open: 'Open a little',
  close: 'Close a little',
  fast: 'Hold to go fast',
  toggle_grip: 'Open or close the gripper',
  next_arm: 'Next arm',
  arm_1: 'Arm 1',
  arm_2: 'Arm 2',
  arm_3: 'Arm 3',
  arm_4: 'Arm 4',
  stop: 'Stop, and drop the goal',
}

/** Every key bound to `action`, in the order the keys are listed. */
export function keysFor(config: KeyboardConfig, keys: string[], action: string): string[] {
  return keys.filter((key) => config.bindings[key] === action)
}

/**
 * The keyboard's configuration, the attached driver's or the next attach's, read again when a driver comes or goes or
 * a setting changes; `patch` sends a merge-patch and takes the reply.
 */
export function useKeyboardConfig() {
  const [view, setView] = useState<KeyboardConfigView | null>(null)
  const [error, setError] = useState<unknown>(null)
  const reload = useCallback(() => {
    call(client.GET('/api/v1/keyboard/config')).then(
      (read) => {
        setView(read)
        setError(null)
      },
      (refused: unknown) => setError(refused)
    )
  }, [])
  useEffect(reload, [reload])
  useEvents(
    useCallback(
      (event: StreamEvent) => {
        if (event.kind === 'driver' || event.kind === 'settings') reload()
      },
      [reload]
    )
  )
  const patch = useCallback(
    async (body: Record<string, unknown>) => setView(await call(client.PATCH('/api/v1/keyboard/config', { body }))),
    []
  )
  return { view, error, patch }
}
