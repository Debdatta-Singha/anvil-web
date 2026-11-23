import { useCallback, useEffect, useRef, useState } from 'react'

import { call, client, type Schemas } from './client'
import { useEvents, type StreamEvent } from './stream'

/** What happens as the arms close on themselves and on each keep-out box, as `GET /collisions` gives it. */
export type Collisions = Schemas['Collisions']
export type CollisionBox = Schemas['CollisionBox']
export type CollisionRule = Schemas['CollisionRule']
export type CollisionAction = Schemas['CollisionAction']

/** Each action as the page offers it, in the order it lists them, from the firmest to none. */
export const ACTIONS: { value: CollisionAction; label: string; help: string }[] = [
  {
    value: 'hold',
    label: 'Collision hold',
    help: 'Holds the arms short; control stays on, and driving back out is let through at once.',
  },
  {
    value: 'warn',
    label: 'Warn',
    help: 'Holds nothing: says so on the page, and buzzes the Quest’s controllers where Quest › Haptics turns that on.',
  },
  { value: 'off', label: 'Off', help: 'Nothing watches it.' },
]

/** `rule` doing `action` instead, its margin moved to that action's default where it stood at its old action's. */
export function withAction(rule: CollisionRule, action: CollisionAction, defaults: Collisions['default_margins_m']) {
  const atDefault = rule.margin_m === defaults[rule.action]
  return { ...rule, action, margin_m: atDefault ? (defaults[action] ?? rule.margin_m) : rule.margin_m }
}

export function actionLabel(action: CollisionAction): string {
  return ACTIONS.find((offered) => offered.value === action)?.label ?? action
}

/** The colors a new box takes in turn, so boxes added one after another tell apart at a glance. */
export const BOX_COLORS = ['#4f7cac', '#7a5cad', '#2e9c8a', '#c2702a', '#b04a6f', '#6b8e23']

// A color or a name typed out is saved this long after the last change, so a drag across the picker saves once.
const SAVE_AFTER_MS = 400

/**
 * The collision settings as the page edits them: what was read, or the edit not yet saved; each change is saved a
 * moment after the last. An error leaves the edit standing to try again. With `follow`, a page that only shows them
 * reads them again whenever the settings change, from this page or another. Nothing is read while `read` is false.
 */
export function useCollisions({ follow, read = true }: { follow: boolean; read?: boolean }) {
  const [collisions, setCollisions] = useState<Collisions | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The edit waiting on `pending`, sent at once rather than dropped when the page goes before its timer fires.
  const queued = useRef<Collisions | null>(null)

  const reload = useCallback(() => {
    if (!read) return
    call(client.GET('/api/v1/collisions')).then(
      (read) => {
        // The reply states each box's sides as a list; they are always three.
        setCollisions(read as Collisions)
        setError(null)
      },
      (refused: unknown) => setError(refused)
    )
  }, [read])
  useEffect(reload, [reload])
  useEvents(
    useCallback(
      (event: StreamEvent) => {
        if (follow && event.kind === 'settings') reload()
      },
      [follow, reload]
    )
  )
  useEffect(
    () => () => {
      if (pending.current === null || queued.current === null) return
      clearTimeout(pending.current)
      void call(client.PUT('/api/v1/collisions', { body: queued.current })).catch(() => undefined)
    },
    []
  )

  const edit = useCallback((next: Collisions) => {
    setCollisions(next)
    queued.current = next
    if (pending.current !== null) clearTimeout(pending.current)
    pending.current = setTimeout(() => {
      pending.current = null
      queued.current = null
      call(client.PUT('/api/v1/collisions', { body: next })).then(
        () => setError(null),
        (refused: unknown) => setError(refused)
      )
    }, SAVE_AFTER_MS)
  }, [])

  return { collisions, edit, error, reload }
}

/** `collisions` with the box named `name` changed by `change`. */
export function withBox(collisions: Collisions, name: string, change: (box: CollisionBox) => CollisionBox): Collisions {
  return { ...collisions, boxes: collisions.boxes.map((box) => (box.name === name ? change(box) : box)) }
}

/** The boxes by group, the groups in the order their first box comes, the boxes in no group last. */
export function groupsOf(boxes: CollisionBox[]): { group: string; boxes: CollisionBox[] }[] {
  const groups = new Map<string, CollisionBox[]>()
  for (const box of boxes) groups.set(box.rule.group, [...(groups.get(box.rule.group) ?? []), box])
  const named = [...groups].filter(([group]) => group !== '')
  const loose = groups.get('')
  return [...named, ...(loose ? [['', loose] as const] : [])].map(([group, grouped]) => ({ group, boxes: grouped }))
}

/** One thing a collision rule acts on now, as the robot's status reports it. */
export type NearCollision = Schemas['NearCollision']

/** What each state says on the page: held, warned of, or a hold the homing run passes by. */
export const STATE_LABELS: Record<NearCollision['state'], string> = {
  holding: 'Collision hold',
  warning: 'Warn',
  exempt: 'Homing exempt',
}

/** What the collision stop holds the arms for, `null` while it holds nothing. */
export function holdOf(near: NearCollision[] | undefined): NearCollision | null {
  return near?.find((one) => one.state === 'holding') ?? null
}

/** What closes on what: `link_2 ↔ right_finger`, or the link and the keep-out box. */
export function pairLabel(near: NearCollision): string {
  if (near.link === null) return 'the arms'
  return `${near.link} ↔ ${near.keep_out === null ? near.other_link : `box ${near.keep_out}`}`
}

/** The gap in millimeters, `touching` at none, or a dash where it was not measured. */
export function gapLabel(distance_m: number | null): string {
  if (distance_m === null) return '—'
  if (distance_m <= 0) return 'touching'
  return `${(distance_m * 1000).toFixed(0)} mm`
}
