import { CircleHelp } from 'lucide-react'

import type { Schemas } from '@/api/client'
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

/** The shape of each controller's command whose positions are deltas from a state the stream sent. */
const DELTA_SHAPES: Record<RemoteController, string> = {
  ee_pose: `{"controller": "ee_pose",
 "arms": [{"position_m": [dx, dy, dz], "rotation_rad": [rx, ry, rz], "grip_m": 0.02}],
 "relative_to_t_ns": t_ns,
 "frame": "world"}`,
  joint: `{"controller": "joint",
 "q_rad": [dq1, dq2, …],
 "grips": [{"opening_m": 0.02}],
 "relative_to_t_ns": t_ns}`,
  joint_trajectory: `{"controller": "joint_trajectory",
 "points": [{"time_from_start_ns": 2000000000, "q_rad": [dq1, dq2, …]}],
 "relative_to_t_ns": t_ns}`,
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
  return `import json, time, urllib.error, urllib.request

URL = "${url}"

while True:  # 10 Hz or faster: a command older than 100 ms holds the arms
    command = my_policy()  # a dict shaped as above
    request = urllib.request.Request(URL, data=json.dumps(command).encode(),
                                     headers={"Content-Type": "application/json"})
    try:
        urllib.request.urlopen(request).close()
    except urllib.error.HTTPError as refused:
        if refused.code != 409:  # 409: teleop has taken over for now
            raise
    time.sleep(0.02)`
}

/** How a policy sends its commands to the box, and how many have arrived. */
export function RemoteHelp({ status }: { status: Schemas['PolicyState'] | null }) {
  const controller = (status?.controller ?? 'ee_pose') as RemoteController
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
        <span className="text-[14px] text-muted">
          Each command names its controller; send another&apos;s to switch.
        </span>
      </DialogContent>
    </Dialog>
  )
}

/** What a policy is, said wherever how to send its commands is. */
export const SENDING =
  'Your program, a policy say, sends commands to the web app over HTTP, from this machine or another.'

/** Where `controller`'s commands go, their shape, and a Python program that sends them. */
export function RemoteInstructions({ controller }: { controller: RemoteController }) {
  const url = `${window.location.origin}/api/v1/policy/command`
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
          : 'Stop sending and the arms hold where they are.'}{' '}
        While teleop has taken over, each command is refused with 409 <code>teleop_driving</code>.
      </span>
      <AbsoluteOrDelta controller={controller} />
    </div>
  )
}

/** Which positions to send, absolute or deltas, by what the policy outputs. */
function AbsoluteOrDelta({ controller }: { controller: RemoteController }) {
  const pose = controller === 'ee_pose'
  return (
    <section className="flex flex-col gap-2" data-testid="absolute-or-delta">
      <h3 className="text-sm font-semibold text-muted">Absolute or delta</h3>
      {pose ? (
        <span>
          <strong>Absolute</strong>, the default: each arm&apos;s <code>position_m</code> and <code>orientation</code>{' '}
          are where its gripper goes, in the world frame. Pick it when your policy outputs gripper poses.
        </span>
      ) : (
        <span>
          <strong>Absolute</strong>, the default: <code>q_rad</code> is where each joint goes. Pick it when your policy
          outputs joint positions, as one trained on this app&apos;s LeRobot export does: its <code>action</code> is the
          positions commanded.
        </span>
      )}
      <span>
        <strong>Delta</strong>: add <code>relative_to_t_ns</code>, the <code>t_ns</code> of a <code>state</code> message
        from <code>WS /api/v1/stream</code>, and the command moves the arms from where that state measured them. Pick it
        when your policy outputs actions relative to its observation, trained on <code>action − observation.state</code>
        .{' '}
        {controller === 'joint_trajectory'
          ? 'Every waypoint moves that far from the state it observed.'
          : 'Name the state it observed, the same one for every step of a chunk: sending a step again moves the arms no further.'}
      </span>
      {pose ? (
        <span>
          In a delta, <code>position_m</code> is how far each gripper moves, in meters, and <code>rotation_rad</code>{' '}
          how it turns: a rotation vector, about its direction by its length in radians. Leave out{' '}
          <code>orientation</code>. Both are along <code>frame</code>: <code>world</code> moves along and turns about
          the world&apos;s axes, the workcell&apos;s rather than an arm base&apos;s; <code>gripper</code> along and
          about the gripper&apos;s own, as the state had them.
        </span>
      ) : (
        <span>
          In a delta, <code>q_rad</code> is how far each joint moves, in radians.
        </span>
      )}
      <pre className="overflow-x-auto rounded-md bg-surface p-3 font-mono text-[12px]">{DELTA_SHAPES[controller]}</pre>
      <span className="text-muted">
        A state is kept a few seconds, and an older one is refused. Grips
        {controller === 'joint' ? ' and velocities' : ''} stay absolute.
      </span>
    </section>
  )
}
