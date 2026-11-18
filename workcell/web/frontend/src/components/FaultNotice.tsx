import { TriangleAlert } from 'lucide-react'

import type { RobotStatus } from '@/api/client'
import { statusLabel } from '@/api/motors'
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
            <span className="font-semibold">{driveFaults(faults)}</span>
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

/** The drives reporting a fault in a line however many there are: one by name, the rest counted by what they report. */
function driveFaults(faults: RobotStatus['faults']): string {
  if (faults.length === 1) {
    const [fault] = faults
    return `${fault!.arm} ${jointLabel(fault!.joint)} reports ${statusLabel(fault!.status).toLowerCase()}`
  }
  const statuses = new Map<string, number>()
  for (const fault of faults) statuses.set(fault.status, (statuses.get(fault.status) ?? 0) + 1)
  const arms = [...new Set(faults.map((fault) => fault.arm))]
  const reported = [...statuses]
    .map(([status, count]) => statusLabel(status).toLowerCase() + (statuses.size > 1 ? ` (${count})` : ''))
    .join(', ')
  return `${faults.length} drives on the ${arms.join(' and ')} ${arms.length === 1 ? 'arm' : 'arms'} report ${reported}`
}
