import { startFloat, stopFloat } from '@/api/float'
import { ErrorNote } from '@/components/ErrorNote'
import { Card, CardLabel } from '@/components/ui/Card'
import { Switch } from '@/components/ui/Switch'
import { useHealth } from '@/health/context'
import { useAction } from '@/lib/useAction'

/**
 * Every arm floating under the hand on gravity compensation alone, no gains, from a robot active or not: switched on,
 * it brings a deactivated robot up and takes the arms from whatever teleop drives them; switched off, the arms hold
 * where they were left, handed back to teleop on a robot homed. An arm whose mount and inertials are right stays where
 * it is let go of.
 */
export function Float() {
  const { glance } = useHealth()
  const action = useAction()
  const phase = glance.robot?.phase
  const floating = glance.driver?.kind === 'float'
  const ready = phase === 'down' || phase === 'up'

  return (
    <Card className="gap-3" data-testid="float">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <CardLabel>Float</CardLabel>
          <span className="text-[15px] leading-5 font-semibold">
            {floating
              ? 'The arms float: move them by hand, and they stay where you leave them'
              : 'Off: the arms hold under their gains'}
          </span>
          <p className="max-w-150 text-sm leading-5 text-muted">
            No gains, only gravity compensation. Switching it on activates the robot if it is off, and takes the arms
            from teleop; switching it off holds them where they are and hands them back to teleop, once the robot is
            homed.
          </p>
        </div>
        <Switch
          checked={floating}
          disabled={action.pending !== null || (!floating && !ready)}
          title={floating || ready ? undefined : `The robot is ${phase ?? 'not set up'}`}
          onCheckedChange={(on) => void action.run(on ? 'start' : 'stop', on ? startFloat : stopFloat)}
          aria-label="Float"
        />
      </div>
      <ErrorNote error={action.error} />
    </Card>
  )
}
