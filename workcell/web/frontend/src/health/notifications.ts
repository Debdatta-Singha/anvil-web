import { useSyncExternalStore } from 'react'

import type { CategoryId, Problem } from './categories'

/**
 * Something off-nominal, as the stack keeps it: a condition, one per problem for as long as it lasts, or an event,
 * said once. A repeat is counted on it rather than stacked.
 */
export interface Notice {
  key: string
  /** The health category it opens; `null` for one that is not about the robot's health, which `to` leads to instead. */
  category: CategoryId | null
  /** The page it leads to, in place of its category's details. */
  to?: string
  tone: Problem['tone']
  text: string
  detail?: string
  /** A problem that lasts until it clears, where an event, a refused click, is over as it is said. */
  condition: boolean
  /** How many times it came up while it stayed in the stack. */
  count: number
  at: Date
  read: boolean
  /** Whether it shows as a toast now. */
  toasting: boolean
  /** When the condition went away, while the notice stays as history; `null` while it is still up. */
  clearedAt: Date | null
  /** Left off the status strip by the operator, until it comes up again or worsens. */
  hidden: boolean
}

/** A problem as its category judged it. */
export interface Raised {
  category: CategoryId
  problem: Problem
}

// The stack keeps the newest this many; older ones fall off.
const KEPT = 100
// A toast fades after this long: what lasts stays on the status strip, and every notice in the bell.
export const TOAST_MS = 8000
// A condition is called cleared only once it has been gone this long: the backend retries a camera that is out every
// few seconds, which closes and opens it, and that is the same camera out, not a new one each time.
export const CLEAR_HOLD_MS = 10_000

let notices: Notice[] = []
const listeners = new Set<() => void>()
// Conditions gone from the last reading, each with the timer that calls it cleared unless it comes back first.
const clearing = new Map<string, ReturnType<typeof setTimeout>>()
// Conditions the operator cleared while they were up: not raised again until they have cleared.
const dismissed = new Set<string>()

function changed(next: Notice[]): void {
  notices = next.slice(0, KEPT)
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function live(notice: Notice): boolean {
  return notice.condition && notice.clearedAt === null
}

/** A notice coming up, new or a repeat of one in the stack, which comes back to the top. */
function raised(
  kept: Notice | undefined,
  category: CategoryId | null,
  problem: Problem,
  condition: boolean,
  to?: string
): Notice {
  return {
    key: problem.key,
    category,
    to,
    tone: problem.tone,
    text: problem.text,
    detail: problem.detail,
    condition,
    count: (kept?.count ?? 0) + 1,
    at: new Date(),
    read: false,
    // An event is a click that did not go through, said where the operator is looking.
    toasting: !condition || problem.urgent === true,
    clearedAt: null,
    hidden: false,
  }
}

/**
 * The problems up now, as the health categories last judged them: a new one comes up, one still up takes its newest
 * words, and one gone is cleared `CLEAR_HOLD_MS` later unless it is back by then. Only one that is `urgent`, or that
 * worsened to it, pops up as a toast.
 */
export function sync(current: Raised[]): void {
  let next = notices
  const now = new Set<string>()
  for (const { category, problem } of current) {
    now.add(problem.key)
    const pending = clearing.get(problem.key)
    if (pending !== undefined) {
      clearTimeout(pending)
      clearing.delete(problem.key)
    }
    if (dismissed.has(problem.key)) continue
    const kept = next.find((notice) => notice.key === problem.key)
    if (kept === undefined || !live(kept)) {
      next = [raised(kept, category, problem, true), ...next.filter((notice) => notice !== kept)]
      continue
    }
    const worsened = kept.tone === 'warn' && problem.tone === 'bad'
    if (!worsened && kept.text === problem.text && kept.detail === problem.detail) continue
    const updated: Notice = worsened
      ? { ...raised(kept, category, problem, true), count: kept.count }
      : { ...kept, tone: problem.tone, text: problem.text, detail: problem.detail }
    next = next.map((notice) => (notice === kept ? updated : notice))
  }
  for (const notice of next) {
    if (!live(notice) || now.has(notice.key) || clearing.has(notice.key)) continue
    const goneAt = new Date()
    clearing.set(
      notice.key,
      setTimeout(() => {
        clearing.delete(notice.key)
        changed(
          notices.map((other) =>
            other.key === notice.key && live(other) ? { ...other, toasting: false, clearedAt: goneAt } : other
          )
        )
      }, CLEAR_HOLD_MS)
    )
  }
  for (const key of dismissed) {
    if (!now.has(key)) dismissed.delete(key)
  }
  if (next !== notices) changed(next)
}

/** Something that happened, a click that did not go through: said once, as a toast and in the bell. */
export function notify(category: CategoryId | null, problem: Problem, to?: string): void {
  const kept = notices.find((notice) => notice.key === problem.key)
  changed([raised(kept, category, problem, false, to), ...notices.filter((notice) => notice !== kept)])
}

export function dismissToast(key: string): void {
  changed(notices.map((notice) => (notice.key === key ? { ...notice, toasting: false } : notice)))
}

/** Out of the bell, and off the strip: one still up is not raised again until it has cleared. */
export function clearNotice(key: string): void {
  if (notices.some((notice) => notice.key === key && live(notice))) dismissed.add(key)
  changed(notices.filter((notice) => notice.key !== key))
}

export function clearAll(): void {
  for (const notice of notices) if (live(notice)) dismissed.add(notice.key)
  changed([])
}

export function markAllRead(): void {
  changed(notices.map((notice) => ({ ...notice, read: true, toasting: false })))
}

/** Every condition up now off the status strip, until one comes up again or worsens. */
export function hideStrip(): void {
  changed(notices.map((notice) => (live(notice) ? { ...notice, hidden: true, toasting: false } : notice)))
}

/** Every notice, newest first. */
export function useNotices(): Notice[] {
  return useSyncExternalStore(subscribe, () => notices)
}
