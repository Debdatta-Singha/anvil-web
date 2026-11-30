export type Outcome = Record<string, unknown> & { joint?: string }

/**
 * Whether one joint's zeroing worked, and if not why. Zeroing in place reports `outcome` as a word; the automatic run's
 * commit nests it, `outcome: {outcome}`, and a sweep's under `zeroed: {outcome}`.
 */
export function outcomeOf(report: Outcome): { ok: boolean; why: string } {
  const said = [report, report.outcome, report.zeroed].find(
    (candidate): candidate is Outcome =>
      typeof candidate === 'object' && candidate !== null && typeof (candidate as Outcome).outcome === 'string'
  )
  const word = String(said?.outcome ?? 'unread')
  const detail = said?.error ?? said?.reason ?? said?.warning
  return {
    ok: word === 'zeroed',
    why: [word.replaceAll('_', ' '), detail].filter(Boolean).map(String).join(': '),
  }
}

/**
 * Several arms zeroed one after the other, which is the page's to run: the backend zeroes one arm at a time. `way` is
 * how each is zeroed, the automatic run, the hand sweep, or in place to the `working` zero or back to the factory one;
 * `arms` the order; `saved` each arm whose zero was saved, with what its joints reported and why its gripper was left
 * out of an automatic run; `started` whether the operator confirmed the automatic run, so the arms after the first
 * start by themselves; `stopped` the arm it stopped at short of the last, and why.
 */
export interface Sequence {
  way: 'auto' | 'sweep' | 'working' | 'restore'
  arms: string[]
  saved: { arm: string; outcomes: Outcome[]; note: string | null }[]
  started: boolean
  stopped: { arm: string; why: string } | null
}

/** The arm `sequence` is on: `null` once it stopped, or saved its last. */
export function turnOf(sequence: Sequence): string | null {
  return sequence.stopped === null ? (sequence.arms[sequence.saved.length] ?? null) : null
}

/** The arms `sequence` has not got to, which is every arm after the one it is on, or stopped at. */
export function waitingIn(sequence: Sequence): string[] {
  const at = sequence.stopped === null ? sequence.saved.length : sequence.arms.indexOf(sequence.stopped.arm)
  return sequence.arms.slice(at + 1)
}

/**
 * `sequence` once the arm it is on saved its zero, its joints reporting `outcomes`. An automatic run stops there where
 * any joint was not zeroed: nobody is watching it, so someone looks at that arm before another moves.
 */
export function afterSaved(sequence: Sequence, outcomes: Outcome[], note: string | null): Sequence {
  const arm = turnOf(sequence)
  if (arm === null) return sequence
  const saved = [...sequence.saved, { arm, outcomes, note }]
  const missed = outcomes.filter((outcome) => !outcomeOf(outcome).ok).length
  const why = outcomes.length === 0 ? 'no joint was zeroed' : `${missed} of ${outcomes.length} joints were not zeroed`
  const short = sequence.way === 'auto' && saved.length < sequence.arms.length && (missed > 0 || outcomes.length === 0)
  return { ...sequence, saved, stopped: short ? { arm, why } : null }
}

/** `sequence` stopped at the arm it is on, for `why`; as it was where it had stopped or finished already. */
export function stoppedFor(sequence: Sequence, why: string): Sequence {
  const arm = turnOf(sequence)
  return arm === null ? sequence : { ...sequence, stopped: { arm, why } }
}
