import { LoaderCircle, Square } from 'lucide-react'
import { useCallback, type ReactNode } from 'react'

import { call, client } from '@/api/client'
import { faultOf } from '@/api/robot'
import { statusAdvice, statusLabel } from '@/api/motors'
import { useEvents } from '@/api/stream'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { useAction } from '@/lib/useAction'
import { usePoll } from '@/lib/usePoll'
import { cn } from '@/lib/utils'

import { camerasOf, loopSlow, problemsOf, questProblemOf, type Glance } from '../control/glance'
import { armLabel, useLoaded } from './data'

// The backend's log changes without an event, so it is read again this often while the view is open.
const LOG_PERIOD_MS = 3000

const fetchEvents = () => call(client.GET('/api/v1/events'))
const fetchLogs = () => call(client.GET('/api/v1/logs'))

function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
}

/** Errors: the fault the robot is in with what to do, every stop explained, and the backend's events and log. */
export function Errors({ glance, onShow }: { glance: Glance; onShow: (actuator: number) => void }) {
  const { robot, motors, saved } = glance
  const events = useLoaded(fetchEvents)
  const logs = useLoaded(fetchLogs)
  const reloadEvents = events.reload
  useEvents(useCallback(() => reloadEvents(), [reloadEvents]))
  usePoll(logs.reload, LOG_PERIOD_MS)

  const fault = faultOf(robot)
  const drives = robot?.faults ?? []
  const problems = problemsOf(glance)
  const camera = camerasOf(glance.cameras)
  const quest = questProblemOf(glance.driver)

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-6 py-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-[22px] font-semibold">Errors &amp; warnings</h2>
        <span className="text-sm text-muted">
          {problems === 0 ? 'Nothing wrong right now' : `${problems} ${problems === 1 ? 'problem' : 'problems'} now`}
          {robot === undefined && ' · not connected to the box'}
        </span>
      </div>
      {fault !== null && <HwFault fault={fault} />}
      {glance.canCard?.lost && (
        <Problem title="The CAN card has dropped off the PCIe bus" badge="reboot">
          <span>{glance.canCard.lost}</span>
          <Steps steps={['Deactivate', 'Reboot the box', 'Activate again']} />
        </Problem>
      )}
      {drives.map((joint) => {
        const actuator = motors.find((motor) => motor.actuator === joint.actuator)?.actuator
        return (
          <Problem
            key={joint.actuator}
            title={`${armLabel(saved, joint.arm)} ${joint.joint}: ${statusLabel(joint.status)}`}
            badge={joint.status}
          >
            <span>
              {statusAdvice(joint.status, joint.status === 'CommunicationLoss' ? 'unreachable' : 'fault')} The robot
              stays active and the other motors carry on meanwhile.
            </span>
            {actuator !== undefined && (
              <Button variant="quiet" size="sm" className="self-start" onClick={() => onShow(actuator)}>
                Show in robot view
              </Button>
            )}
          </Problem>
        )
      })}
      {loopSlow(robot) && (
        <Problem
          title="The control loop is running slow"
          badge={`${Math.round(robot?.achieved_hz ?? 0)} of ${robot?.rate_hz ?? '—'} Hz`}
        >
          <span>
            The loop, and so every CAN bus it drives, is ticking below its rate. Data recorded now is sampled less often
            than it should be, and the arms track their commands less tightly.
          </span>
          <Steps
            steps={[
              'Stop recording',
              'Check the CAN cable to each arm, at both ends',
              'Keep the cables away from the power supply',
              'Restart stack',
            ]}
          />
        </Problem>
      )}
      {camera?.slow === true && (
        <Problem
          title={`${camera.worst.name} is dropping frames`}
          badge={`${Math.round(camera.worst.achieved_fps ?? 0)} of ${camera.worst.fps} fps · ${camera.dropped.toLocaleString('en-US')} dropped`}
        >
          <span>
            Frames are being lost between the camera and the box. Episodes recorded now have gaps in their video.
          </span>
          <Steps
            steps={[
              'Stop recording',
              'Tighten the screw-lock camera cable',
              'Use a USB 3 port on the box',
              'Restart stack',
            ]}
          />
        </Problem>
      )}
      {quest !== null && (
        <Problem title="The Quest headset is not driving the arms" badge="quest">
          <span className="rounded-sm bg-card px-3 py-2 font-mono text-xs leading-[18px] text-bad-ink">{quest}</span>
          <span>
            Check that the headset is on and plugged in over USB, and that USB debugging is allowed on it. Its checks
            retry by themselves every few seconds.
          </span>
        </Problem>
      )}
      <Section title="Events">
        <ErrorNote error={events.error} />
        <ul className="flex max-h-64 flex-col overflow-y-auto rounded-[12px] border border-line text-sm">
          {[...(events.value ?? [])].reverse().map((event) => (
            <li
              key={`${event.t_ns}-${event.kind}`}
              className={cn(
                'flex gap-3 border-t border-line px-3 py-1.5 first:border-t-0',
                event.kind === 'fault' && 'bg-bad-bg text-bad-ink',
                event.kind === 'refused' && 'bg-warn-bg'
              )}
            >
              <span className="shrink-0 font-mono text-xs leading-5 text-muted">{clock(event.at)}</span>
              <span className="w-16 shrink-0 font-mono text-xs leading-5 text-muted">{event.kind}</span>
              <span className="min-w-0">{event.message}</span>
            </li>
          ))}
          {events.value?.length === 0 && <li className="px-3 py-2 text-muted">No events since the backend started.</li>}
        </ul>
      </Section>
      <Stops />
      <Section title="Backend log">
        <ErrorNote error={logs.error} />
        <pre className="max-h-80 overflow-auto rounded-[12px] bg-ink px-3.5 py-3 font-mono text-xs leading-[19px] whitespace-pre-wrap text-[#d6d6d2]">
          {(logs.value ?? []).map((line) => (
            <span
              key={`${line.at}-${line.message}`}
              className={cn(
                'block',
                line.level === 'ERROR' || line.level === 'CRITICAL'
                  ? 'text-[#ff8a80]'
                  : line.level === 'WARNING' && 'text-[#ffd27a]'
              )}
            >
              {clock(line.at)} {line.level.padEnd(7)} {line.message}
            </span>
          ))}
        </pre>
      </Section>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-semibold text-muted">{title}</span>
      {children}
    </div>
  )
}

function Problem({ title, badge, children }: { title: string; badge: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2.5 rounded-lg border border-bad-line bg-bad-bg px-5 py-4 text-sm leading-5 text-ink-2">
      <div className="flex items-center gap-3">
        <span className="size-3.5 shrink-0 animate-pulse rounded-full bg-bad" />
        <span className="flex-1 text-lg font-semibold text-ink">{title}</span>
        <span className="font-mono text-xs text-muted">{badge}</span>
      </div>
      {children}
    </div>
  )
}

function Steps({ steps }: { steps: string[] }) {
  return (
    <ol className="grid grid-cols-1 gap-2 sm:grid-cols-4">
      {steps.map((step, index) => (
        <li key={step} className="flex flex-col gap-1 rounded-[12px] bg-card px-3 py-2.5 text-[13px] leading-[18px]">
          <b>{index + 1}</b>
          {step}
        </li>
      ))}
    </ol>
  )
}

/** The robot stopped on a fault: what it means and the steps back, with the one button the first step needs. */
function HwFault({ fault }: { fault: string }) {
  const action = useAction()
  const steps = [
    'Support the arms: bringing the robot down after a fault turns the torque off where they stand, with no dehome.',
    'Deactivate.',
    'Fix what the message names: a cable, a CAN adapter, the power to the motors.',
    'Activate again: the readiness check names what still does not answer.',
  ]
  return (
    <Problem title="The robot stopped on a hardware fault" badge="failed">
      <span>
        The loop lost the hardware, so the driver stopped sending and the drives hold their last command. Nothing moves
        until you bring it down.
      </span>
      <span className="rounded-sm bg-card px-3 py-2 font-mono text-xs leading-[18px] text-bad-ink">{fault}</span>
      <Steps steps={steps} />
      <Button
        variant="dark"
        size="sm"
        className="self-start"
        disabled={action.pending !== null}
        onClick={() => action.run('deactivate', () => call(client.DELETE('/api/v1/robot', { body: { dehome: true } })))}
      >
        {action.pending ? <LoaderCircle className="size-4 animate-spin" /> : <Square className="size-4 fill-current" />}
        Deactivate
      </Button>
      <ErrorNote error={action.error} />
    </Problem>
  )
}

const STOPS: { name: string; where: string; does: string; recover: string }[] = [
  {
    name: 'Hold',
    where: 'Robot info',
    does: 'Detaches the driver and holds the arms where they are, torque on. A recording carries on.',
    recover:
      'Nothing to recover: the robot stays active. Activate takes it back to the home pose and attaches the driver again.',
  },
  {
    name: 'Deactivate',
    where: 'the header',
    does: 'Detaches the driver, finishes the episode being recorded, plays the homing run backwards to rest when the robot is homed, then turns the torque off.',
    recover: 'Activate: it homes and attaches the driver again.',
  },
  {
    name: 'Restart stack',
    where: 'Robot info',
    does: 'Deactivate, then Activate: back to rest and the torque off, then up again, homed and driven.',
    recover: 'Nothing to recover once it finishes; a step that fails says why.',
  },
  {
    name: 'Disable',
    where: 'Robot info',
    does: 'The same as Deactivate without the dehome: the torque goes off where the arms stand, so they drop.',
    recover: 'Support the arms first, then Activate.',
  },
  {
    name: 'A hardware fault',
    where: 'the robot itself',
    does: 'The loop lost the hardware: the driver stops sending and the drives hold their last command. The header turns red.',
    recover: 'Support the arms, Deactivate (no dehome after a fault), fix the cause, Activate.',
  },
  {
    name: 'A motor fault',
    where: 'one drive',
    does: 'One drive reports a fault or stops replying. The robot stays active and the other motors carry on.',
    recover: 'A reply coming back clears it. Otherwise Deactivate, check that joint, and Activate again.',
  },
]

function Stops() {
  return (
    <Section title="What each stop does">
      <div className="overflow-hidden rounded-[12px] border border-line text-[13px] leading-[18px]">
        {STOPS.map((stop) => (
          <div
            key={stop.name}
            className="grid grid-cols-1 gap-x-4 gap-y-1 border-t border-line px-3.5 py-2.5 first:border-t-0 sm:grid-cols-[150px_1fr_1fr]"
          >
            <span className="flex flex-col">
              <b className="text-sm">{stop.name}</b>
              <span className="text-muted">{stop.where}</span>
            </span>
            <span>{stop.does}</span>
            <span className="text-ink-2">
              <b className="font-semibold">To recover:</b> {stop.recover}
            </span>
          </div>
        ))}
      </div>
    </Section>
  )
}
