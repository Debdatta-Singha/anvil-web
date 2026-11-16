import { CircleHelp } from 'lucide-react'

import type { RemoteStatus } from '@/api/teleop'
import { REMOTE_CONTROLLERS, type RemoteController } from '@/api/workcell'
import { Button } from '@/components/ui/Button'
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/Dialog'

/** The command's shape for each controller, one entry per arm (and per joint) in the workcell's order. */
const SHAPES: Record<RemoteController, string> = {
  ee_pose: `{"controller": "ee_pose",
 "arms": [{"position_m": [x, y, z], "orientation": [qx, qy, qz, qw], "grip_m": 0.02}]}`,
  joint: `{"controller": "joint",
 "q_rad": [q1, q2, …],
 "grips": [{"opening_m": 0.02}]}`,
  joint_trajectory: `{"controller": "joint_trajectory",
 "points": [{"time_from_start_ns": 2000000000, "q_rad": [q1, q2, …]}]}`,
}

function snippet(url: string, controller: RemoteController): string {
  if (controller === 'joint_trajectory') {
    return `import json, urllib.request

URL = "${url}"

command = my_plan()  # a dict shaped as above, sent once
request = urllib.request.Request(URL, data=json.dumps(command).encode(),
                                 headers={"Content-Type": "application/json"})
urllib.request.urlopen(request).close()`
  }
  return `import json, time, urllib.request

URL = "${url}"

while True:  # 10 Hz or faster: a command older than 100 ms holds the arms
    command = my_policy()  # a dict shaped as above
    request = urllib.request.Request(URL, data=json.dumps(command).encode(),
                                     headers={"Content-Type": "application/json"})
    urllib.request.urlopen(request).close()
    time.sleep(0.02)`
}

/** How a remote program sends the chosen controller's commands to the box, and how many have arrived. */
export function RemoteHelp({ controller, status }: { controller: RemoteController; status: RemoteStatus | null }) {
  const label = REMOTE_CONTROLLERS.find((one) => one.id === controller)?.label ?? controller
  return (
    <Dialog>
      <div className="flex items-center justify-between gap-2 px-1 text-[13px] text-muted">
        <span>
          Policy · {label} ·{' '}
          {status === null
            ? 'activate to take commands'
            : `${status.commands} command${status.commands === 1 ? '' : 's'} received`}
        </span>
        <DialogTrigger asChild>
          <Button variant="quiet" size="sm">
            <CircleHelp className="size-4" />
            How to send
          </Button>
        </DialogTrigger>
      </div>
      <DialogContent title="Sending commands" description={SENDING} className="max-w-150">
        <RemoteInstructions controller={controller} />
        <span className="text-[14px] text-muted">Change mode picks another controller.</span>
      </DialogContent>
    </Dialog>
  )
}

/** What a policy is, said wherever how to send its commands is. */
export const SENDING =
  'Your program, a policy say, sends commands to the web app over HTTP, from this machine or another.'

/** Where `controller`'s commands go, their shape, and a Python program that sends them. */
export function RemoteInstructions({ controller }: { controller: RemoteController }) {
  const url = `${window.location.origin}/api/v1/driver/command`
  return (
    <div className="flex flex-col gap-2 text-[14px]" data-testid="remote-instructions">
      <span>
        <code>POST {url}</code> with one command per message:
      </span>
      <pre className="overflow-x-auto rounded-md bg-surface p-3 font-mono text-[12px]">{SHAPES[controller]}</pre>
      <span>For example, from Python with nothing to install:</span>
      <pre className="overflow-x-auto rounded-md bg-surface p-3 font-mono text-[12px]">{snippet(url, controller)}</pre>
      <span className="text-muted">
        One entry per arm, and per joint, in the workcell&apos;s order.{' '}
        {controller === 'joint_trajectory'
          ? 'The arms hold the last waypoint.'
          : 'Stop sending and the arms hold where they are.'}
      </span>
    </div>
  )
}
