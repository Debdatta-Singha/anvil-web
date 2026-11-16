import { TriangleAlert } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Link } from 'react-router'

import { useExperimental } from '@/api/experimental'
import { call, client, type RobotStatus } from '@/api/client'
import { useEvents, type StreamEvent } from '@/api/stream'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { Dialog, DialogClose, DialogContent } from '@/components/ui/Dialog'
import { Switch } from '@/components/ui/Switch'
import { useAction } from '@/lib/useAction'
import { ExperimentalBadge } from '@/components/ui/ExperimentalBadge'

import { useLoaded } from '../robot-info/data'
import { NumberField } from './NumberField'

const loadPreferences = () => call(client.GET('/api/v1/preferences'))

const OFF_WARNING =
  'Nothing stops a command at the end of a joint’s travel: a Quest pose, a trajectory or a leader arm past a limit ' +
  'drives the joint into its hardstop, which can break the arm, its cabling or whatever it hits.'

/**
 * The limits every controller holds the arms to: their travel, turning it off asking first; where collisions are set;
 * then how long their gains take to reach a retune. How fast each controller moves them is its tuning's.
 */
export function Safety({ robot }: { robot: RobotStatus | undefined }) {
  const preferences = useLoaded(loadPreferences)
  const experimental = useExperimental()
  const action = useAction()
  const [confirming, setConfirming] = useState(false)
  const { reload } = preferences
  // Changed from another page or tab, the preference read here is read again.
  useEvents(
    useCallback(
      (event: StreamEvent) => {
        if (event.kind === 'settings') reload()
      },
      [reload]
    )
  )
  const set = useCallback(
    (next: boolean) =>
      action.run('position_limits', async () => {
        await call(client.PATCH('/api/v1/preferences', { body: { position_limits: next } }))
        setConfirming(false)
        reload()
      }),
    [action, reload]
  )
  const setSlew = (gain_slew_s: number) =>
    action.run('gain_slew', async () => {
      await call(client.PATCH('/api/v1/preferences', { body: { gain_slew_s } }))
      reload()
    })
  const live = typeof robot?.position_limits === 'boolean'
  const whenApplied = live ? 'Applies to the running robot from its next tick.' : 'Takes effect at the next Activate.'
  // What the running robot holds to while one is up, else what the next Activate will; unknown until either is read.
  const on: boolean | undefined = live ? robot.position_limits === true : preferences.value?.position_limits

  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-3">
        <div className="flex items-start justify-between gap-6">
          <div className="flex flex-col gap-1">
            <CardLabel>Joint limits</CardLabel>
            <span className="text-[17px] font-semibold">
              {on === undefined
                ? 'Not known: the setting has not been read'
                : on
                  ? 'On: every joint is held inside its travel'
                  : 'Off: commands can drive a joint past its travel'}
            </span>
            <p className="max-w-150 text-sm leading-5 text-muted">
              On, every controller clamps each joint&rsquo;s target to the travel its arm&rsquo;s description states, so
              a command past a limit stops the joint at the limit. Turn this off only to reach a pose outside that
              travel on purpose, with someone at the e-stop, and turn it back on when done.
            </p>
          </div>
          <Switch
            checked={on === true}
            disabled={preferences.value === undefined || action.pending !== null}
            onCheckedChange={(next) => (next ? void set(true) : setConfirming(true))}
            aria-label="Joint limits"
          />
        </div>
        {on === false && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-lg border border-bad-line bg-bad-bg px-4 py-3 text-bad-ink"
          >
            <TriangleAlert className="mt-0.5 size-5 shrink-0" />
            <div className="flex flex-col gap-1 text-sm">
              <span className="font-semibold">Joint limits are off.</span>
              <span>{OFF_WARNING}</span>
            </div>
          </div>
        )}
        <p className="text-[13px] text-muted">
          {whenApplied} How fast each joint and the tool frame move is set per controller under Tuning.
        </p>
      </Card>
      {experimental.collision_avoidance && (
        <Card className="gap-1">
          <CardLabel className="flex items-center gap-1.5">
            Collisions <ExperimentalBadge />
          </CardLabel>
          <p className="max-w-150 text-sm leading-5 text-muted">
            What happens as the arms close on themselves, or on a keep-out box, is set for each under{' '}
            <Link to="/settings?tab=collisions" className="font-medium text-ink underline">
              Collisions
            </Link>
            .
          </p>
        </Card>
      )}
      <Card className="gap-3">
        <div className="flex items-start justify-between gap-6">
          <div className="flex flex-col gap-1">
            <CardLabel>Gain ramp</CardLabel>
            <span className="text-[17px] font-semibold">
              {preferences.value === undefined
                ? 'Gains ease to a new tuning'
                : `Gains take ${preferences.value.gain_slew_s} s to reach a new tuning`}
            </span>
            <p className="max-w-150 text-sm leading-5 text-muted">
              A retune never steps the gains: Apply on Tuning, a profile switch, a controller switch and Activate all
              ease every controller&rsquo;s gains to the new tuning over this, so nothing jumps. A bar at the top of the
              page shows the ramp as it runs. Between 0.1 and 10 seconds.
            </p>
          </div>
          <label className="flex shrink-0 items-center gap-2 text-sm text-muted">
            <NumberField
              label="Gain ramp seconds"
              className="w-24"
              value={preferences.value?.gain_slew_s}
              disabled={action.pending !== null}
              onCommit={(value) => void setSlew(value)}
            />
            s
          </label>
        </div>
        <p className="text-[13px] text-muted">{whenApplied}</p>
      </Card>
      <ErrorNote error={preferences.error ?? action.error} />
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent title="Turn joint limits off?" className="max-w-130">
          <p className="text-[15px] leading-6">{OFF_WARNING}</p>
          <p className="text-[15px] leading-6">
            It stays off, for every controller and across restarts, until it is turned back on here.
          </p>
          <div className="flex justify-end gap-3">
            <DialogClose asChild>
              <Button>Keep them on</Button>
            </DialogClose>
            <Button variant="danger" disabled={action.pending !== null} onClick={() => void set(false)}>
              Turn off joint limits
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
