import { RefreshCw } from 'lucide-react'

import { call, client, type RobotStatus } from '@/api/client'
import { POSE_TEXT, useGloves, type GloveSide, type GlovesStatus } from '@/api/gloves'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { Dot } from '@/components/ui/Dot'
import { useAction } from '@/lib/useAction'
import { sentence } from '@/lib/utils'

// Read often enough that a pairing's or a calibration's countdown ticks by the second.
const POLL_MS = 500

/** The UDCap gloves and the RealHands they drive: pairing each glove to the receiver, calibrating them, and finding
 *  the hands on the CAN links, with each hand's arm set up as carrying it. */
export function Gloves({ robot }: { robot: RobotStatus | undefined }) {
  const gloves = useGloves(POLL_MS)
  const action = useAction()
  const status = gloves.status
  const run = (name: string, post: () => Promise<GlovesStatus>) =>
    void action.run(name, async () => gloves.set(await post()))

  return (
    <div className="flex max-w-180 flex-col gap-4">
      {status === null ? (
        <ErrorNote error={gloves.error} />
      ) : (
        <>
          <Receiver status={status} pending={action.pending !== null} run={run} />
          <Calibration status={status} pending={action.pending !== null} run={run} />
          <Hands status={status} robot={robot} pending={action.pending !== null} run={run} />
          <ErrorNote error={action.error ?? gloves.error} />
        </>
      )}
    </div>
  )
}

type Run = (name: string, post: () => Promise<GlovesStatus>) => void
interface CardProps {
  status: GlovesStatus
  pending: boolean
  run: Run
}

function busy(status: GlovesStatus): boolean {
  return status.job !== null && status.job !== undefined && !status.job.done
}

function seconds(left: number | null | undefined): string {
  return left === null || left === undefined ? '' : `${Math.ceil(left)} s`
}

function Receiver({ status, pending, run }: CardProps) {
  const job = status.job
  const pairing = job?.kind === 'pairing' && !job.done ? job : null
  const pair = (side: GloveSide) =>
    run(`pair-${side}`, () => call(client.POST('/api/v1/gloves/pair', { body: { side } })))
  return (
    <Card className="gap-3">
      <CardLabel>Gloves</CardLabel>
      {status.receiver_error ? (
        <p className="text-sm text-bad-ink">{sentence(status.receiver_error)}</p>
      ) : pairing ? (
        <div className="flex flex-col gap-1" data-testid="glove-pairing">
          <span className="text-[17px] font-semibold">Pairing the {pairing.side} glove</span>
          <p className="text-sm leading-5 text-muted">
            Turn the {pairing.side} glove on, then hold its power button about 3 seconds, until its lights flash green.
            Waiting {seconds(pairing.seconds_left)} more.
          </p>
        </div>
      ) : (
        <>
          {status.slots.map((slot) => (
            <div key={slot.side} className="flex items-center gap-3">
              <Dot tone={slot.glove === null ? 'off' : slot.streaming ? 'ok' : 'busy'} />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="font-semibold capitalize">{slot.side}</span>
                <span className="text-sm text-muted">
                  {slot.glove === null
                    ? 'No glove paired'
                    : `${slot.glove}, ${slot.streaming ? 'streaming' : 'not streaming: is it on?'}`}
                </span>
              </div>
              {slot.glove === null && (
                <Button size="sm" disabled={pending || busy(status)} onClick={() => pair(slot.side)}>
                  Pair
                </Button>
              )}
            </div>
          ))}
          <div className="flex items-start justify-between gap-6 border-t border-line pt-3">
            <p className="max-w-120 text-sm leading-5 text-muted">
              To pair a glove into an empty slot, press Pair, turn the glove on and hold its power button until its
              lights flash green. Unpairing clears both slots at once: the receiver cannot clear just one.
            </p>
            <Button
              size="sm"
              disabled={pending || busy(status) || status.slots.every((slot) => slot.glove === null)}
              onClick={() => run('unpair', () => call(client.POST('/api/v1/gloves/unpair')))}
            >
              Unpair both
            </Button>
          </div>
        </>
      )}
      {job?.kind === 'pairing' && job.done && job.error && <ErrorNote error={new Error(sentence(job.error))} />}
    </Card>
  )
}

function Calibration({ status, pending, run }: CardProps) {
  const job = status.job
  const calibrating = job?.kind === 'calibrating' && !job.done ? job : null
  const paired = status.slots.filter((slot) => slot.glove !== null)
  return (
    <Card className="gap-3">
      <CardLabel>Calibration</CardLabel>
      {calibrating ? (
        <div className="flex flex-col gap-1" data-testid="glove-calibrating">
          <span className="text-[17px] font-semibold">
            {calibrating.pose ? POSE_TEXT[calibrating.pose] : 'Starting'}
          </span>
          <span className="text-sm text-muted">Hold it: {seconds(calibrating.seconds_left)}</span>
        </div>
      ) : (
        <div className="flex items-start justify-between gap-6">
          <div className="flex flex-col gap-1">
            <span className="text-[17px] font-semibold">
              {paired.length === 0
                ? 'Pair a glove first'
                : paired
                    .map((slot) => `${slot.side}: ${slot.calibrated ? 'calibrated' : 'not calibrated'}`)
                    .join(' · ')}
            </span>
            <p className="max-w-120 text-sm leading-5 text-muted">
              Wear the gloves, press Calibrate, then hold each pose for {status.procedure.hold_s} seconds as it is
              shown: {status.procedure.poses.map((pose) => POSE_TEXT[pose].toLowerCase()).join(', then ')}. Each glove
              keeps its calibration until it is calibrated again.
            </p>
          </div>
          <Button
            size="sm"
            disabled={pending || busy(status) || paired.length === 0}
            onClick={() => run('calibrate', () => call(client.POST('/api/v1/gloves/calibrate')))}
          >
            Calibrate
          </Button>
        </div>
      )}
      {job?.kind === 'calibrating' && job.done && job.error && <ErrorNote error={new Error(sentence(job.error))} />}
    </Card>
  )
}

function Hands({ status, robot, pending, run }: CardProps & { robot: RobotStatus | undefined }) {
  const up = robot !== undefined && robot.phase !== 'down' && robot.phase !== 'failed'
  const differing = status.hands.filter((hand) => hand.mount === 'differs')
  return (
    <Card className="gap-3">
      <div className="flex items-center justify-between gap-3">
        <CardLabel>RealHands</CardLabel>
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => run('scan', () => call(client.POST('/api/v1/gloves/scan')))}
        >
          <RefreshCw />
          {status.scanned ? 'Rescan' : 'Scan'}
        </Button>
      </div>
      {!status.scanned ? (
        <p className="text-sm text-muted">Scan the CAN links for the hands; it asks them without moving them.</p>
      ) : status.hands.length === 0 ? (
        <p className="text-sm text-muted">No RealHand answered on any CAN link. Is each one powered?</p>
      ) : (
        status.hands.map((hand) => (
          <div key={`${hand.side}-${hand.link}`} className="flex items-center gap-3">
            <Dot tone={hand.mount === 'ok' ? 'ok' : hand.mount === 'differs' ? 'bad' : 'off'} />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="font-semibold">
                <span className="capitalize">{hand.side}</span> hand on {hand.link}
              </span>
              <span className="text-sm text-muted">
                {hand.mount === 'ok'
                  ? 'Its arm is set up as carrying it'
                  : hand.mount === 'differs'
                    ? `Its arm is not set up as carrying it: ${hand.differs.join(', ')}`
                    : hand.mount === 'unsupported'
                      ? `No RealHand mass is described for the ${hand.arm} arm; set its gripper by hand`
                      : `No ${hand.side} arm in the workcell`}
              </span>
              {hand.error !== null && <span className="text-sm text-bad-ink">Not answering: {hand.error}</span>}
            </div>
          </div>
        ))
      )}
      {differing.length > 0 && (
        <div className="flex items-start justify-between gap-6 border-t border-line pt-3">
          <p className="max-w-120 text-sm leading-5 text-muted">
            An arm carrying a RealHand states it as its external gripper, with the hand&rsquo;s mass for gravity
            compensation and its CAN ID, which the arm&rsquo;s motors must not use.{' '}
            {up ? 'Stop the robot to change its arms.' : ''}
          </p>
          <Button
            size="sm"
            variant="primary"
            disabled={pending || up}
            onClick={() => run('mount', () => call(client.POST('/api/v1/gloves/mount')))}
          >
            Set up the arms
          </Button>
        </div>
      )}
    </Card>
  )
}
