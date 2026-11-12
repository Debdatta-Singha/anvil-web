import { Hand, LoaderCircle, RotateCcw, ZapOff } from 'lucide-react'
import { useState } from 'react'

import { call, client, type RobotStatus } from '@/api/client'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Dialog, DialogClose, DialogContent } from '@/components/ui/Dialog'
import { useAction } from '@/lib/useAction'

function upSince(robot: RobotStatus | undefined): string | null {
  if (!robot?.up_since) return null
  return new Date(robot.up_since).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
}

/**
 * Robot info's controls for the stack: Restart, which brings the robot down the safe way and Activates it again; Hold,
 * which takes the arms from the driver; and the torque off where the arms stand, behind a confirm, which the header's
 * Deactivate never does.
 */
export function RobotActions({
  robot,
  hasWorkcell,
  restarting,
  onRestart,
}: {
  robot: RobotStatus | undefined
  hasWorkcell: boolean
  restarting: boolean
  onRestart: () => void
}) {
  const action = useAction()
  const [confirming, setConfirming] = useState(false)
  const phase = robot?.phase
  const busy = action.pending !== null || restarting
  const stoppable = phase === 'up' || phase === 'estopped' || phase === 'failed'
  const since = upSince(robot)

  const restartHelp =
    phase === 'failed' || phase === 'estopped'
      ? 'Turns the torque off where the arms stand, with no dehome after a fault, then activates and homes again: support the arms first'
      : 'Plays the homing run backwards to rest, turns the torque off, then activates, homes and attaches the driver again'

  return (
    <>
      <span className="px-1 text-[13px] text-muted" data-testid="up-since">
        {restarting
          ? 'Restarting the stack…'
          : since
            ? `Running since ${since}`
            : phase === undefined
              ? 'Not connected to the box'
              : 'Inactive'}
      </span>
      <Button
        variant="quiet"
        size="sm"
        disabled={busy || phase !== 'up'}
        onClick={() => action.run('hold', () => call(client.POST('/api/v1/robot/hold')))}
        title="Detaches the driver and holds the arms where they are, torque on; Return to home pose attaches it again"
      >
        {action.pending === 'hold' ? <LoaderCircle className="size-4 animate-spin" /> : <Hand className="size-4" />}
        Hold
      </Button>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <Button
          variant="quiet"
          size="sm"
          className="text-bad-ink"
          disabled={busy || !stoppable}
          onClick={() => setConfirming(true)}
          title="Turns the torque off where the arms stand, without the dehome"
        >
          <ZapOff className="size-4" />
          Disable
        </Button>
        {confirming && (
          <DialogContent
            title="Disable the drives where the arms stand?"
            description="The torque goes off at once, with no dehome: the arms drop wherever they are. Support them first, or bring them to rest with Deactivate instead."
            className="max-w-120"
          >
            <p className="text-[15px] text-ink-2">
              Any driver is detached and an episode being recorded is finished first. To recover, Activate again.
            </p>
            <div className="flex justify-end gap-2.5">
              <DialogClose asChild>
                <Button variant="quiet">Cancel</Button>
              </DialogClose>
              <Button
                variant="danger"
                onClick={async () => {
                  setConfirming(false)
                  await action.run('disable', () => call(client.DELETE('/api/v1/robot', { body: { dehome: false } })))
                }}
              >
                <ZapOff className="size-4" />
                Disable where it stands
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
      <Button
        variant="dark"
        size="sm"
        disabled={busy || !hasWorkcell || !(stoppable || phase === 'down')}
        onClick={onRestart}
        title={restartHelp}
      >
        {restarting ? <LoaderCircle className="size-4 animate-spin" /> : <RotateCcw className="size-4" />}
        {restarting ? 'Restarting…' : 'Restart stack'}
      </Button>
      {action.error !== null && <ErrorNote error={action.error} className="w-full" />}
    </>
  )
}
