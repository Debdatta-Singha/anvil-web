import { call, client } from '@/api/client'
import { CONTROLS, type Control } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { Card, CardLabel } from '@/components/ui/Card'
import { Switch } from '@/components/ui/Switch'
import { useHealth } from '@/health/context'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

/**
 * DAgger, as Change mode sets it under Deploy a policy: on or off, and the teleop a person steps in with. Set whatever
 * drives now: while teleop does, it is kept for when a policy is deployed, which intervenes with that teleop. While a
 * policy drives, Leader–Follower needs the leader arms, so it is the one offered where the workcell has them, and the
 * others where it has not; switching between the two changes the arms, which is Setup's. A change takes at the next
 * Activate.
 */
export function Dagger() {
  const { glance, preferences, reloadWorkcell } = useHealth()
  const { mode, saved, robot } = glance
  const action = useAction()

  if (saved === null) {
    return (
      <Card className="items-center gap-2 py-10 text-center">
        <span className="text-xl font-semibold">No workcell chosen yet</span>
        <span className="max-w-110 text-[15px] text-muted">Pick the robot and how you control it under Setup.</span>
      </Card>
    )
  }
  if (saved === undefined || mode === null || mode === undefined) return <p className="px-1 text-muted">Reading…</p>

  const leaders = saved.robot.arms.some((arm) => arm.role === 'leader')
  const teleops = CONTROLS.filter((option) => (option.id === 'leader_follower') === leaders)
  const down = robot === undefined || robot.phase === 'down' || robot.phase === 'failed'
  const on = mode.policy ? mode.control !== null : preferences?.dagger === true
  const patch = (name: string, body: Record<string, unknown>) =>
    action.run(name, async () => {
      await call(client.PATCH('/api/v1/preferences', { body }))
      reloadWorkcell()
    })

  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-3">
        <CardLabel>DAgger</CardLabel>
        {mode.policy ? (
          <DaggerOptions
            on={on}
            disabled={action.pending !== null}
            onSwitch={(next) =>
              void patch(
                'dagger',
                next
                  ? { drives: 'both', dagger: true, driver: (mode.control ?? teleops[0]!.id) as Control, options: null }
                  : { drives: 'policy', dagger: false }
              )
            }
            teleops={teleops}
            control={mode.control}
            onControl={(control) => void patch('intervene', { driver: control, options: null })}
          />
        ) : (
          <DaggerOptions
            on={on}
            disabled={action.pending !== null}
            onSwitch={(next) => void patch('dagger', { dagger: next })}
            teleops={CONTROLS.filter((option) => option.id === mode.control)}
            control={mode.control}
            onControl={() => undefined}
          />
        )}
        {!mode.policy && (
          <p className="text-[13px] text-muted">
            Used whenever you deploy a policy, stepping in with the teleop you use now.
          </p>
        )}
        {!down && <p className="text-[13px] text-muted">A change takes effect at the next Activate.</p>}
        {mode.policy && (
          <p className="text-[13px] text-muted">
            {leaders
              ? 'Leader–Follower intervenes, since this workcell has leader arms.'
              : 'Leader–Follower needs leader arms, chosen under Setup.'}
          </p>
        )}
        <ErrorNote error={action.error} />
      </Card>
    </div>
  )
}

/**
 * DAgger, under a deployed policy: off, the policy alone drives; on, a person watches and steps in with teleop to
 * correct it whenever it goes wrong, then hands back, each intervention marked in the episode.
 */
function DaggerOptions({
  on,
  onSwitch,
  teleops,
  control,
  onControl,
  disabled = false,
}: {
  on: boolean
  onSwitch: (on: boolean) => void
  /** The teleop controls this robot can be stepped in on. */
  teleops: { id: Control; label: string; description: string }[]
  control: Control | null
  onControl: (control: Control) => void
  disabled?: boolean
}) {
  return (
    <div className="flex flex-col gap-3 rounded-md border border-line bg-card px-4 py-3">
      <label className="flex cursor-pointer items-center gap-3">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-[15px] font-semibold">DAgger</span>
          <span className="text-[13px] text-muted">
            Step in to correct the policy whenever it goes wrong, then hand back. Each intervention is marked in the
            episode, for training on.
          </span>
        </span>
        <Switch checked={on} disabled={disabled} onCheckedChange={onSwitch} aria-label="DAgger" />
      </label>
      {on && (
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <span className="text-sm font-medium text-muted">Intervene with</span>
          <span role="group" aria-label="Intervene with" className="inline-flex gap-0.5 rounded-[9px] bg-surface p-0.5">
            {teleops.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={option.id === control}
                disabled={disabled}
                title={option.description}
                onClick={() => onControl(option.id)}
                className={cn(
                  'h-8 cursor-pointer rounded-[7px] px-3 text-[13px] whitespace-nowrap disabled:cursor-not-allowed',
                  option.id === control
                    ? 'bg-card font-semibold text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08),0_0_0_0.5px_rgb(0_0_0/0.05)]'
                    : 'font-medium text-muted hover:text-ink'
                )}
              >
                {option.label}
              </button>
            ))}
          </span>
        </div>
      )}
    </div>
  )
}
