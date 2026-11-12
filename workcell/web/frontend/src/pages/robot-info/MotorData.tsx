import { Ellipsis } from 'lucide-react'
import { useState } from 'react'

import type { RobotStatus } from '@/api/client'
import { armsOf, canStateLabel, isLive, statusLabel, type Health, type Motor } from '@/api/motors'
import type { StateData } from '@/api/stream'
import type { WorkcellWire } from '@/api/workcell'
import { Dialog } from '@/components/ui/Dialog'
import { cn } from '@/lib/utils'

import { armLabel, type CanLink, type useHardware } from './data'
import { degrees, fixed } from './format'
import { HealthPill } from './HealthPill'
import { MotorInfo } from './MotorInfo'

const ROW = 'grid grid-cols-[minmax(84px,1fr)_120px_repeat(5,minmax(0,1fr))] items-center gap-2 px-3'

const ROW_TINTS: Record<Health, string> = {
  ok: 'bg-surface',
  disabled: 'bg-surface',
  off: 'bg-surface',
  fault: 'bg-bad-bg',
  unreachable: 'bg-[#fdf6f5]',
}

/** Motor data: one arm's motors as the loop last read them, and the CAN link it is on with its kernel counters. */
export function MotorData({
  robot,
  motors,
  state,
  health,
  saved,
  hardware,
  onShow,
}: {
  robot: RobotStatus | undefined
  motors: Motor[]
  state: StateData | undefined
  health: Map<number, Health>
  saved: WorkcellWire | null | undefined
  hardware: ReturnType<typeof useHardware>
  onShow: (actuator: number) => void
}) {
  const arms = armsOf(motors)
  const [picked, setPicked] = useState<string | null>(null)
  const [detailed, setDetailed] = useState<Motor | null>(null)
  const arm = picked !== null && arms.includes(picked) ? picked : arms[0]
  const rows = motors.filter((motor) => motor.arm === arm)
  const link = hardware.report?.links?.find((candidate) => candidate.arm === arm)
  const reading =
    state === undefined
      ? robot?.phase === 'failed'
        ? 'No reading since the fault: the loop stopped reporting'
        : 'No live reading: the robot is inactive'
      : isLive(robot)
        ? 'Live from the loop, 10 times a second'
        : 'The last reading before the fault'

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-6 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-[22px] font-semibold">Motor data</h2>
          <span className="text-sm text-muted">{reading}</span>
        </div>
        {arms.length > 1 && (
          <div role="group" aria-label="Arm" className="flex gap-1 rounded-md bg-surface p-1">
            {arms.map((candidate) => (
              <button
                key={candidate}
                type="button"
                aria-pressed={candidate === arm}
                onClick={() => setPicked(candidate)}
                className={cn(
                  'h-11 cursor-pointer rounded-[11px] px-4 text-[15px]',
                  candidate === arm ? 'bg-ink font-semibold text-white' : 'font-medium hover:bg-surface-2'
                )}
              >
                {armLabel(saved, candidate)}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="flex gap-1">
        <div className={cn(ROW, 'flex-1 text-[13px] font-semibold text-muted')}>
          <span>Joint</span>
          <span>Status</span>
          <span>Position</span>
          <span>Velocity °/s</span>
          <span>Torque N·m</span>
          <span>MOS temp °C</span>
          <span>Rotor temp °C</span>
        </div>
        <span className="w-9 shrink-0" />
      </div>
      <div className="flex flex-col gap-1">
        {rows.map((motor) => {
          const actuator = motor.actuator
          const motorHealth = health.get(actuator) ?? 'off'
          return (
            <div key={actuator} className="flex gap-1">
              <button
                type="button"
                onClick={() => onShow(actuator)}
                title="Show in the robot view"
                className={cn(
                  ROW,
                  'min-h-9 flex-1 cursor-pointer rounded-[10px] text-left text-[15px] hover:outline-2 hover:outline-line-strong',
                  ROW_TINTS[motorHealth]
                )}
              >
                <span className="truncate font-semibold">{motor.joint}</span>
                <HealthPill health={motorHealth} label={statusLabel(state?.status_names[actuator])} />
                <span className="font-mono">{degrees(state?.q[actuator])}</span>
                <span className="font-mono">{fixed(state?.qd[actuator], 0, 180 / Math.PI)}</span>
                <span className="font-mono">{fixed(state?.tau[actuator], 2)}</span>
                <span className="font-mono">{fixed(state?.temp_mos_c[actuator], 0)}</span>
                <span className="font-mono">{fixed(state?.temp_rotor_c[actuator], 0)}</span>
              </button>
              <button
                type="button"
                onClick={() => setDetailed(motor)}
                aria-label={`${armLabel(saved, motor.arm)} ${motor.joint}: motor details`}
                title="Motor details"
                className="flex w-9 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-muted hover:bg-surface hover:text-ink"
              >
                <Ellipsis className="size-4" />
              </button>
            </div>
          )
        })}
      </div>
      <span className="text-xs text-muted">
        The drives report torque, not current. A gripper's position is its motor's angle.
      </span>
      <LinkCounters link={link} live={hardware.live} />
      <Dialog open={detailed !== null} onOpenChange={(open) => !open && setDetailed(null)}>
        {detailed !== null && (
          <MotorInfo
            arm={detailed.arm}
            joint={detailed.joint}
            title={`${armLabel(saved, detailed.arm)} · ${detailed.joint}`}
          />
        )}
      </Dialog>
    </div>
  )
}

function count(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : value.toLocaleString('en-US')
}

function LinkCounters({ link, live }: { link: CanLink | undefined; live: boolean }) {
  const cell = (value: number | null | undefined) => (
    <span className={cn('font-mono', value ? 'font-semibold text-bad-ink' : 'text-muted')}>{count(value)}</span>
  )
  return (
    <div className="mt-1 flex flex-col gap-1.5">
      <span className="text-base font-semibold">
        CAN link{' '}
        {link && (
          <span className="font-mono text-[13px] font-medium text-muted">
            {link.interface}
            {link.state ? ` · ${canStateLabel(link.state)}` : ''}
          </span>
        )}
      </span>
      {link === undefined ? (
        <span className="text-sm text-muted">
          {live ? 'Reading the link…' : 'The link each arm is on is read once the robot is active.'}
        </span>
      ) : link.rx_packets === null ? (
        <span className="text-sm text-muted">No kernel counters for {link.interface}: the sim has no CAN link.</span>
      ) : (
        <div className="overflow-hidden rounded-[12px] border border-line text-sm">
          <div className="grid grid-cols-[60px_repeat(4,minmax(0,1fr))] bg-surface px-3 py-2 text-[13px] font-semibold text-muted">
            <span />
            <span>Frames</span>
            <span>Errors</span>
            <span>Dropped</span>
            <span>Error counter</span>
          </div>
          {(
            [
              ['TX', link.tx_packets, link.tx_errors, link.tx_dropped, link.tx_error_counter],
              ['RX', link.rx_packets, link.rx_errors, link.rx_dropped, link.rx_error_counter],
            ] as const
          ).map(([label, frames, errors, dropped, counter]) => (
            <div
              key={label}
              className="grid min-h-9 grid-cols-[60px_repeat(4,minmax(0,1fr))] items-center border-t border-line px-3"
            >
              <span className="font-semibold">{label}</span>
              <span className="font-mono">{count(frames)}</span>
              {cell(errors)}
              {cell(dropped)}
              {cell(counter)}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
