import { LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { switchDriver } from '@/api/teleop'
import { CONTROLS, type Control } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

import type { Glance } from './glance'

// What each control is called on the switch, short enough for three side by side.
const SHORT_LABELS: Record<Control, string> = {
  quest: 'Quest',
  leader_follower: 'Leader',
  remote: 'Remote',
  keyboard: 'Keyboard',
}

/** Every driver as `GET /drivers` judges it now, read again as the robot's phase, its home or the attached driver
 * changes, since each decides what fits, what waits and what a driver was last attached with. */
function useDrivers(glance: Glance): Schemas['DriverInfo'][] {
  const [drivers, setDrivers] = useState<Schemas['DriverInfo'][]>([])
  const phase = glance.robot?.phase
  const homed = glance.robot?.homed
  const attached = glance.driver?.kind
  useEffect(() => {
    call(client.GET('/api/v1/drivers')).then(setDrivers, () => setDrivers([]))
  }, [phase, homed, attached])
  return drivers
}

/**
 * Which driver feeds the arms, switched in one click while the robot is up, as when an operator takes over from a
 * remote policy and hands it back: the arms hold between the two, and a recording carries on through it, saying so.
 * Offers the drivers a mode drives with that fit the robot up; leaves the saved mode as it is. Shown while the robot is
 * down too, disabled, with a line under it at every state, so what is under it never moves.
 */
export function DriverSwitch({ glance }: { glance: Glance }) {
  const action = useAction()
  const drivers = useDrivers(glance)
  const { robot, driver } = glance
  const up = robot?.phase === 'up'
  const offered = CONTROLS.flatMap((control) => {
    const info = drivers.find((one) => one.name === control.id)
    return info?.fits ? [{ ...control, info }] : []
  })
  // A replay or the float driver is no mode's, and has its own way to stop.
  const other = driver !== null && !offered.some((control) => control.id === driver.kind)
  let note: string
  if (!up) note = 'Switches what drives the arms once the robot is up'
  else if (other) note = 'Another driver is attached: stop it first'
  else if (driver === null) {
    note = `No driver is attached: the arms hold where they are.${robot?.homed ? '' : ' Return to home pose to attach one.'}`
  } else note = 'A switch holds the arms between the two, and a recording carries on'
  return (
    <div className="flex shrink-0 flex-col gap-2">
      <div role="group" aria-label="Driver" className="flex h-11 gap-1 rounded-md bg-surface p-1">
        {offered.map(({ id, label, description, info }) => {
          const current = driver?.kind === id
          const waiting = info.preconditions.join('; ')
          return (
            <button
              key={id}
              type="button"
              aria-pressed={current}
              aria-label={label}
              title={
                waiting || (current ? `${label}, driving now` : `Switch to ${label}: ${description.toLowerCase()}`)
              }
              disabled={!up || other || current || waiting !== '' || action.pending !== null}
              onClick={() => action.run(id, () => switchDriver(info, driver !== null))}
              className={cn(
                'flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[11px] px-2 text-sm whitespace-nowrap [&_svg]:size-4',
                current
                  ? 'bg-ink font-semibold text-white'
                  : 'font-medium enabled:cursor-pointer enabled:hover:bg-surface-2',
                !current && 'disabled:opacity-40'
              )}
            >
              {action.pending === id && <LoaderCircle className="animate-spin" />}
              <span className="truncate">{SHORT_LABELS[id]}</span>
            </button>
          )
        })}
      </div>
      <span className="px-1 text-center text-[13px] text-muted">{note}</span>
      <ErrorNote error={action.error} />
    </div>
  )
}
