import { Boxes, Database, FlaskConical, Grab, PersonStanding, type LucideIcon } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Link } from 'react-router'

import { setExperimental, useExperimental, type ExperimentalFeature } from '@/api/experimental'
import { ErrorNote } from '@/components/ErrorNote'
import { ExperimentalBadge } from '@/components/ui/ExperimentalBadge'
import { Card } from '@/components/ui/Card'
import { Switch } from '@/components/ui/Switch'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

/** Each feature, where it shows and, for one with settings of its own, the section that holds them. */
const FEATURES: {
  key: ExperimentalFeature
  label: string
  icon: LucideIcon
  where: string
  settings?: { tab: string; label: string }
  help: string
}[] = [
  {
    key: 'operator_avatar',
    label: 'Quest operator in the 3D view',
    icon: PersonStanding,
    where: 'Robot, while the Quest drives',
    help: 'Draws whoever holds the Quest’s controllers, standing across from the robot, while the headset is worn or hung round the neck, from a streamer of 1.3.0 or newer. It shows the operator’s own motion, not where the arms are told to go.',
  },
  {
    key: 'collision_avoidance',
    label: 'Collision avoidance',
    icon: Boxes,
    where: 'Robot tab',
    settings: { tab: 'collisions', label: 'Collisions' },
    help: 'Holds the arms short of themselves and of keep-out boxes, or warns, as each rule under Collisions says. Off, nothing is checked: the arms are never held for a collision, and homing never stops short.',
  },
  {
    key: 'lerobot_export',
    label: 'Export to LeRobot',
    icon: Database,
    where: 'Data tab · Export to LeRobot',
    settings: { tab: 'folders', label: 'Folders' },
    help: 'Turns picked episodes into a LeRobot dataset on the machine, to download and open with LeRobot. Encoding the video takes minutes of CPU, so it runs only while the robot is idle and stops, keeping nothing, the moment you record, drive or move it.',
  },
  {
    key: 'udcap_gloves',
    label: 'RealHand from UDCap gloves',
    icon: Grab,
    where: 'Control tab',
    settings: { tab: 'gloves', label: 'Gloves' },
    help: 'Drives a RealHand L6 bolted to each arm from a UDCap glove, beside the robot rather than through it: pair and calibrate the gloves and find the hands on the CAN links; each hand then starts off, and its glove’s B button, or the Control tab, switches it to follow the fingers or to grasp. A glove’s A button switches its side’s Quest controller, for teleop with the controller strapped to the glove. Needs the gloves’ USB receiver on the machine.',
  },
]

/**
 * The experimental features: one switch that lets them in, then each on its own switch, with where it shows and a link
 * to its settings where it has any. Turned off, every one goes off with it.
 */
export function Experimental() {
  const preferences = useExperimental()
  const action = useAction()
  const anyOn = FEATURES.some(({ key }) => preferences[key])
  // Shown while any feature is on, or once the switch is turned on with none on yet.
  const [opened, setOpened] = useState(false)
  const shown = anyOn || opened
  const set = useCallback(
    (next: Partial<Record<ExperimentalFeature, boolean>>) => action.run('set', () => setExperimental(next)),
    [action]
  )

  async function turn(on: boolean) {
    setOpened(on)
    if (on || !anyOn) return
    await set(Object.fromEntries(FEATURES.map(({ key }) => [key, false])))
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex-row items-start gap-4 p-5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-warn-bg text-warn">
          <FlaskConical className="size-4.5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="font-semibold">Experimental features</span>
          <p className="max-w-150 text-sm leading-5 text-muted">
            Features we are still testing. They may not work every time, and may change or go away in an update.
            Wherever one shows, the beaker <ExperimentalBadge className="mx-0.5 inline-flex align-[-4px]" /> marks it.
          </p>
        </div>
        <Switch
          checked={shown}
          disabled={action.pending !== null}
          onCheckedChange={(next) => void turn(next)}
          aria-label="Experimental features"
        />
      </Card>
      {shown && (
        <Card className="gap-0 p-0">
          {FEATURES.map(({ key, label, icon: Icon, where, settings, help }, index) => (
            <div key={key} className={cn('flex items-start gap-4 p-5', index > 0 && 'border-t border-line')}>
              <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-surface text-ink-2">
                <Icon className="size-4.5" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="font-semibold">{label}</span>
                <span className="flex flex-wrap items-center gap-x-2 text-xs font-medium text-muted">
                  {where}
                  {settings && preferences[key] && (
                    <Link to={`/settings?tab=${settings.tab}`} className="underline hover:text-ink">
                      Its settings: {settings.label}
                    </Link>
                  )}
                </span>
                <p className="max-w-150 text-sm leading-5 text-muted">{help}</p>
              </div>
              <Switch
                checked={preferences[key]}
                disabled={action.pending !== null}
                onCheckedChange={(next) => void set({ [key]: next })}
                aria-label={label}
              />
            </div>
          ))}
        </Card>
      )}
      <ErrorNote error={action.error} />
    </div>
  )
}
