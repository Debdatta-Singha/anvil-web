import { Check, ChevronRight, CircleDashed, TriangleAlert } from 'lucide-react'
import { Fragment } from 'react'

import type { Schemas } from '@/api/client'
import { ErrorNote } from '@/components/ErrorNote'
import { SetUp } from '@/components/SetUp'
import { Spinner } from '@/components/ui/Spinner'
import { cn } from '@/lib/utils'

import { stagesOf, useHeadsetView, type Hands, type HeadsetView, type StageState } from './headset'

// What the SDK refuses a button bound to a lost controller with, in the page's words.
const UNTRACKED = 'A controller is not tracked: hold it where the headset can see it.'

const TILES: Record<StageState, string> = {
  pass: 'border-ok-line bg-ok-bg',
  warn: 'border-warn bg-warn-bg',
  working: 'border-accent bg-card',
  waiting: 'border-line bg-surface',
}
const MARKS: Record<StageState, string> = {
  pass: 'text-ok',
  warn: 'text-warn',
  working: 'text-accent',
  waiting: 'text-subtle',
}

function Mark({ state, className }: { state: StageState; className?: string }) {
  if (state === 'working') return <Spinner className={cn('size-4', MARKS[state], className)} />
  const Icon = { pass: Check, warn: TriangleAlert, waiting: CircleDashed }[state]
  return <Icon className={cn('size-4 shrink-0', MARKS[state], className)} aria-label={state} />
}

/**
 * The headset coming up, a stage at a time left to right, each waiting on the one before: what each check found, then
 * the batteries and whether the controllers are tracked. The failing check's own words go under the stages.
 */
export function QuestHealth({
  checks,
  batteries,
  hands,
}: {
  checks: Schemas['QuestCheckStatus'][]
  batteries: Schemas['QuestBatteries'] | null
  hands: Hands | null
}) {
  const stages = stagesOf(checks)
  const failed = checks.find((check) => check.outcome === 'failed')
  const working = checks.find((check) => check.outcome === 'in_progress')
  const handState: StageState =
    hands === null || hands.left === null || hands.right === null
      ? 'waiting'
      : hands.left && hands.right
        ? 'pass'
        : 'warn'

  if (checks.length === 0) return <p className="text-sm text-muted">Starting the headset&apos;s checks…</p>
  return (
    <div className="flex flex-col gap-3" data-testid="quest-health">
      <p className="text-[13px] text-muted">Left to right: each stage waits on the one before it.</p>
      <ol className="flex flex-wrap items-stretch gap-1.5">
        {stages.map((stage) => (
          <Fragment key={stage.name}>
            <li
              className={cn('flex min-w-32 flex-1 flex-col gap-1.5 rounded-md border px-3 py-2.5', TILES[stage.state])}
              data-state={stage.state}
            >
              <span className="flex items-center gap-1.5 text-sm font-semibold">
                <Mark state={stage.state} />
                {stage.name}
              </span>
              {stage.name === 'Batteries' ? (
                <Batteries batteries={batteries} />
              ) : (
                <ul className="flex flex-col gap-0.5 text-[13px] text-ink-2">
                  {stage.checks.map((check) => (
                    <li key={check.name} className="flex items-center gap-1.5">
                      <Mark state={OUTCOME_STATES[check.outcome]} className="size-3.5" />
                      {check.name}
                    </li>
                  ))}
                </ul>
              )}
            </li>
            <ChevronRight className="size-4 shrink-0 self-center text-faint" aria-hidden />
          </Fragment>
        ))}
        <li
          className={cn('flex min-w-32 flex-1 flex-col gap-1.5 rounded-md border px-3 py-2.5', TILES[handState])}
          data-state={handState}
        >
          <span className="flex items-center gap-1.5 text-sm font-semibold">
            <Mark state={handState} />
            Tracking
          </span>
          {hands === null ? (
            <span className="text-[13px] text-muted">Seen once the Quest drives</span>
          ) : (
            <ul className="flex flex-col gap-0.5 text-[13px] text-ink-2">
              {(['left', 'right'] as const).map((hand) => (
                <li key={hand} className="flex items-center gap-1.5">
                  <Mark state={hands[hand] === null ? 'waiting' : hands[hand] ? 'pass' : 'warn'} className="size-3.5" />
                  {hand === 'left' ? 'Left' : 'Right'}{' '}
                  {hands[hand] === null ? 'not seen yet' : hands[hand] ? 'tracked' : 'lost'}
                </li>
              ))}
            </ul>
          )}
        </li>
      </ol>
      {working && (
        <p className="flex items-center gap-2 rounded-md border border-accent px-3 py-2 text-sm" role="status">
          <Spinner className="size-4 shrink-0 text-accent" />
          <span>
            <b>{working.name}:</b> {working.message}
          </span>
        </p>
      )}
      {failed && (
        <p className="rounded-md bg-warn-bg px-3 py-2 text-sm text-warn">
          <b>
            {failed.stage} › {failed.name}:
          </b>{' '}
          {failed.message}
        </p>
      )}
      {checks
        .filter((check) => check.outcome === 'warned')
        .map((check) => (
          <p key={check.name} className="rounded-md bg-warn-bg px-3 py-2 text-sm text-warn">
            <b>{check.name}:</b> {check.message}
          </p>
        ))}
      {handState === 'warn' && <p className="rounded-md bg-warn-bg px-3 py-2 text-sm text-warn">{UNTRACKED}</p>}
    </div>
  )
}

const OUTCOME_STATES: Record<Schemas['QuestCheckOutcome'], StageState> = {
  passed: 'pass',
  warned: 'warn',
  failed: 'warn',
  untested: 'waiting',
  in_progress: 'working',
}

/** Each battery's charge, a dash for one not read; which is low the stage's warning says, in the device's words. */
function Batteries({ batteries }: { batteries: Schemas['QuestBatteries'] | null }) {
  const rows: [string, number | null][] = [
    ['Headset', batteries?.headset_pct ?? null],
    ['Left', batteries?.left_pct ?? null],
    ['Right', batteries?.right_pct ?? null],
  ]
  return (
    <ul className="flex flex-col gap-0.5 text-[13px] text-ink-2">
      {rows.map(([name, pct]) => (
        <li key={name} className="flex items-center justify-between gap-3">
          <span>{name}</span>
          <span className="font-mono tabular-nums">{pct === null ? '—' : `${pct}%`}</span>
        </li>
      ))}
    </ul>
  )
}

/** The headset's health wherever a page shows it outside the guide. */
export function HeadsetHealth() {
  return <HeadsetChecks view={useHeadsetView(false)} />
}

/** The headset's health as `view` has it, for a page showing more of the headset off one watch, after the button that
 * sets this computer up for a headset while it is not. */
export function HeadsetChecks({ view }: { view: HeadsetView }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <SetUp what="quest" />
      {view.error !== null ? (
        <ErrorNote error={view.error} />
      ) : (
        <QuestHealth checks={view.checks} batteries={view.batteries} hands={view.hands} />
      )}
    </div>
  )
}

/** Which headset this is and what it runs, for a support ticket or a recording's provenance. */
export function HeadsetAbout({ view }: { view: HeadsetView }) {
  const { about, protocol } = view
  const rows: [string, string | null][] = [
    ['Model', about?.model ?? null],
    ['Serial', about?.serial ?? null],
    ['OS build', about?.os_build ?? null],
    ['Streamer app', about?.app_version ?? null],
    ['Protocol', protocol === null ? null : String(protocol)],
  ]
  return (
    <div className="flex flex-col gap-2">
      <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 text-sm">
        {rows.map(([name, value]) => (
          <Fragment key={name}>
            <dt className="text-muted">{name}</dt>
            <dd className="min-w-0 truncate font-mono">{value ?? '—'}</dd>
          </Fragment>
        ))}
      </dl>
      {protocol === 1 && (
        <p className="rounded-md bg-warn-bg px-3 py-2 text-sm text-warn">
          This streamer is older than 1.3.0: it takes no haptic settings and sends no head pose. Install the newer one
          to use them.
        </p>
      )}
    </div>
  )
}
