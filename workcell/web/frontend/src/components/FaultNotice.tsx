import { TriangleAlert } from 'lucide-react'

import type { RobotStatus } from '@/api/client'
import { faultOf } from '@/api/robot'
import { jointLabel } from '@/pages/control/glance'

/** A fault, said on the page the operator is on with how to recover; the header's indicator links to Robot info. */
export function FaultNotice({ robot }: { robot: RobotStatus | undefined }) {
  const fault = faultOf(robot)
  const faults = robot?.faults ?? []
  if (robot?.phase !== 'estopped' && fault === null && faults.length === 0) return null
  return (
    <div
      role="alert"
      className="flex shrink-0 items-start gap-3 rounded-lg border border-bad-line bg-bad-bg px-5 py-3.5 text-bad-ink"
    >
      <TriangleAlert className="mt-0.5 size-5 shrink-0" />
      <div className="flex flex-col gap-1 text-sm">
        {robot?.phase === 'estopped' ? (
          <>
            <span className="font-semibold">E-stop: the arms are frozen where they were, torque on.</span>
            <span>Release hands the robot back holding there; then Return to home pose or Deactivate as usual.</span>
          </>
        ) : fault !== null ? (
          <>
            <span className="font-semibold">The robot stopped on a fault: the drives hold their last command.</span>
            <span>{fault}</span>
            <span>To recover, Deactivate, then Activate again.</span>
          </>
        ) : (
          <>
            <span className="font-semibold">
              {faults.length === 1 ? 'A drive reports' : `${faults.length} drives report`} a fault:{' '}
              {faults.map((joint) => `${joint.arm} ${jointLabel(joint.joint)} (${joint.status})`).join(', ')}
            </span>
            <span>
              The robot stays active and the other motors carry on; a reply coming back clears it. Otherwise Deactivate
              and check the cable to that joint: activating again names a motor that does not answer.
            </span>
          </>
        )}
      </div>
    </div>
  )
}
