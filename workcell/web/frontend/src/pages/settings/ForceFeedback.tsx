import { useEffect, useRef, useState } from 'react'

import type { RobotStatus } from '@/api/client'
import { useForceFeedback, type Feedback } from '@/api/forceFeedback'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { Switch } from '@/components/ui/Switch'
import { cn } from '@/lib/utils'

// A slider's value is sent once it has rested this long, so a drag is one retune rather than dozens.
const SETTLE_MS = 200
// The strengths offered with a tap, as percent of the follower's stiffness.
const PRESETS = [
  { label: 'Light', percent: 10 },
  { label: 'Medium', percent: 20 },
  { label: 'Firm', percent: 40 },
] as const
// The controller's `MAX_STIFFNESS_SHARE`, which refuses any stronger.
const MAX_PERCENT = 40

const percentOf = (feedback: Feedback) => Math.round(feedback.stiffness_share * 100)

/** Whether each leader pushes back on the hand, and how hard: at any time, taken live while a robot with leaders is up. */
export function ForceFeedback({ robot }: { robot: RobotStatus | undefined }) {
  const { feedback, refused, error, write } = useForceFeedback(robot)
  const live = robot?.controllers.includes('leader_follower') === true
  // The slider's value while it moves, sent once it rests.
  const [moving, setMoving] = useState<number | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    []
  )
  if (refused !== null) return <ErrorNote error={refused} />
  if (feedback === undefined) return null
  const percent = moving ?? percentOf(feedback)
  const slide = (next: number) => {
    setMoving(next)
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      void write({ stiffness_share: next / 100 }).finally(() => setMoving(null))
    }, SETTLE_MS)
  }

  return (
    <Card className="gap-3" data-testid="force-feedback">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <CardLabel>Force feedback</CardLabel>
          <span className="text-[15px] leading-5 font-semibold">
            {feedback.enabled
              ? `Each leader pushes back at ${percent}% of its follower's stiffness`
              : 'Off: the leaders float under your hand'}
          </span>
        </div>
        <Switch
          checked={feedback.enabled}
          onCheckedChange={(enabled) => void write({ enabled })}
          aria-label="Force feedback"
        />
      </div>
      <div className={cn('flex flex-col gap-2', !feedback.enabled && 'opacity-50')}>
        <div className="flex items-center gap-3">
          <input
            type="range"
            aria-label="Force feedback strength"
            className="min-w-0 flex-1 accent-ink"
            min={0}
            max={MAX_PERCENT}
            step={5}
            value={percent}
            disabled={!feedback.enabled}
            onChange={(event) => slide(Number(event.target.value))}
          />
          <span className="w-11 shrink-0 text-right font-mono text-[13px]">{percent}%</span>
        </div>
        <div className="flex gap-2">
          {PRESETS.map((preset) => (
            <Button
              key={preset.label}
              size="sm"
              variant={percent === preset.percent ? 'dark' : 'quiet'}
              className="flex-1"
              disabled={!feedback.enabled}
              onClick={() => void write({ stiffness_share: preset.percent / 100 })}
            >
              {preset.label}
            </Button>
          ))}
        </div>
      </div>
      <p className="text-[13px] leading-[18px] text-muted">
        You feel what holds a follower back.{' '}
        {live
          ? 'Changes ease in over a second and are kept for the next Activate.'
          : 'Kept for the next time you Activate with leader arms.'}
      </p>
      <ErrorNote error={error} />
    </Card>
  )
}
