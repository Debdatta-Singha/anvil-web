import { Check, CircleAlert, LoaderCircle } from 'lucide-react'
import { lazy, Suspense } from 'react'
import { Link } from 'react-router'

import { isProblem } from '@/api/findings'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'

import { armsAlive, lifeLine } from './armsAlive'
import type { ModeChoice } from './useModeChoice'

const SilentScene = lazy(() => import('./SilentScene'))

/**
 * Each arm of the chosen mode alive or not, by its hardware check: every motor answered, or which did not, drawn red on
 * the robot, and any other problem the check found. `guideLink` offers the setup guide when something is wrong.
 */
export function ProofOfLife({
  choice,
  robotDown,
  guideLink,
}: {
  choice: ModeChoice
  robotDown: boolean
  guideLink: boolean
}) {
  const { preset, held, checking, result, recheck, sim } = choice
  if (sim) return <p className="text-sm text-muted">Not checked: the sim has no motors.</p>
  if (!robotDown) {
    return (
      <p className="text-sm text-muted">The arms are checked while the robot is down; deactivate it to check them.</p>
    )
  }
  if (held || !preset) return null
  if (checking || result === undefined) {
    return (
      <p className="flex items-center gap-2 text-[15px]">
        <LoaderCircle className="size-4 animate-spin" />
        Asking every motor of each arm…
      </p>
    )
  }
  if ('refused' in result) {
    return (
      <div className="flex flex-col gap-2">
        <ErrorNote error={result.refused} />
        <Button variant="quiet" size="sm" className="self-start" onClick={recheck}>
          Check again
        </Button>
      </div>
    )
  }
  const wire = preset.wire
  const lives = armsAlive(wire, result.report.findings)
  const silent = lives.flatMap((life) => life.silent.map((joint) => ({ arm: life.arm, joint })))
  // A problem the lines above say already, a motor or a whole arm that did not answer, is not said twice.
  const said = (arm: string | null, joint: string | null) =>
    lives.some(
      (life) =>
        life.arm === arm && (joint === null ? life.silent.length === life.motors.length : life.silent.includes(joint))
    )
  const problems = result.report.findings.filter(
    (finding) => isProblem(finding.severity) && !said(finding.arm, finding.joint)
  )
  const wrong = silent.length > 0 || problems.length > 0
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-muted">Arms</h3>
        {wrong && (
          <Button variant="ghost" size="sm" onClick={recheck}>
            Check again
          </Button>
        )}
      </div>
      <div className="flex flex-col divide-y divide-line rounded-md border border-line">
        {lives.map((life) => (
          <Line key={life.arm} ok={life.silent.length === 0} text={lifeLine(wire, life)} />
        ))}
        {problems.map((finding) => (
          <Line
            key={`${finding.subject}:${finding.detail}`}
            ok={false}
            text={`${finding.subject}: ${finding.detail}`}
          />
        ))}
      </div>
      {silent.length > 0 && (
        <Suspense fallback={<div className="h-72 rounded-md border border-line" />}>
          <SilentScene name={preset.name} wire={wire} silent={silent} />
        </Suspense>
      )}
      {wrong && guideLink && (
        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-sm">Follow the setup guide to connect what this mode needs.</span>
          <Button variant="dark" size="sm" asChild>
            <Link to="/setup" className="hover:text-white">
              Open setup guide
            </Link>
          </Button>
        </div>
      )}
    </section>
  )
}

/** One line, green or red. */
function Line({ ok, text }: { ok: boolean; text: string }) {
  return (
    <div className="flex items-start gap-2.5 px-4 py-2.5 text-[15px]">
      <span
        className={cn(
          'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-white',
          ok ? 'bg-ok' : 'bg-bad'
        )}
      >
        {ok ? <Check className="size-3.5" /> : <CircleAlert className="size-3.5" />}
      </span>
      <span>{text}</span>
    </div>
  )
}
