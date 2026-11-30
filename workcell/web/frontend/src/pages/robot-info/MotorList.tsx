import type { ReactNode } from 'react'

import { armsOf, isLive, statusLabel, type Health, type Motor } from '@/api/motors'
import type { StateData } from '@/api/stream'
import type { WorkcellWire } from '@/api/workcell'
import { Dialog } from '@/components/ui/Dialog'
import { cn } from '@/lib/utils'

import { jointLabel, type Glance } from '../control/glance'
import { armLabel, slaveIdOf } from './data'
import { celsius, degrees, fixed, millimeters, newtonMeters } from './format'
import { HealthPill } from './HealthPill'
import { MotorInfo } from './MotorInfo'

const DOTS: Record<Health, string> = {
  ok: 'bg-ok',
  disabled: 'bg-off',
  off: 'bg-off',
  fault: 'bg-bad',
  unreachable: 'bg-bad',
}

/** An actuator's position as an operator reads it: a gripper's jaw opening, any other joint's angle. */
function position(state: StateData | undefined, actuator: number): string {
  const grip_m = state?.grip_m[actuator]
  return grip_m == null ? degrees(state?.q[actuator]) : millimeters(grip_m)
}

/**
 * The motors beside the robot view, by arm: each one's health, position and, on the hardware, its rotor's temperature,
 * as the loop reads them. A tap selects it in the view and opens its details.
 */
export function MotorList({
  glance,
  state,
  health,
  selected,
  onSelect,
  replaying,
}: {
  glance: Glance
  state: StateData | undefined
  health: Map<number, Health>
  replaying: boolean
  selected: number | null
  onSelect: (actuator: number) => void
}) {
  const { motors, saved, robot } = glance
  // The sim's motors have no temperature to read.
  const temps = robot?.sim === false
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 rounded-md border border-line px-3.5 py-3">
      <span className="flex items-baseline justify-between gap-2 text-xs font-semibold text-muted">
        Motors
        <span className="font-normal">
          {state === undefined
            ? 'Read once the robot is active'
            : replaying
              ? 'Replay'
              : isLive(robot)
                ? 'Live'
                : 'Last reading'}
        </span>
      </span>
      <div className="-mx-1.5 flex min-h-0 flex-col gap-2.5 overflow-y-auto">
        {armsOf(motors).map((arm) => (
          <div key={arm} className="flex flex-col">
            <span className="px-1.5 pb-0.5 text-[13px] font-semibold">{armLabel(saved, arm)}</span>
            {motors
              .filter((motor) => motor.arm === arm)
              .map((motor) => (
                <button
                  key={motor.actuator}
                  type="button"
                  onClick={() => onSelect(motor.actuator)}
                  className={cn(
                    'flex h-7 cursor-pointer items-center gap-2 rounded-sm px-1.5 text-left text-[13px] hover:bg-surface',
                    motor.actuator === selected && 'bg-surface'
                  )}
                >
                  <span className={cn('size-2 shrink-0 rounded-full', DOTS[health.get(motor.actuator) ?? 'off'])} />
                  <span className="min-w-0 flex-1 truncate">{jointLabel(motor.joint)}</span>
                  <span className="w-16 text-right font-mono text-xs text-ink-2">
                    {health.get(motor.actuator) === 'unreachable' ? '—' : position(state, motor.actuator)}
                  </span>
                  {temps && (
                    <span className="w-11 text-right font-mono text-xs text-muted">
                      {health.get(motor.actuator) === 'unreachable'
                        ? '—'
                        : celsius(state?.temp_rotor_c[motor.actuator])}
                    </span>
                  )}
                </button>
              ))}
          </div>
        ))}
      </div>
    </div>
  )
}

/** One motor's details, opened from the list or the view: what the loop reads of it now, then what its drive holds. */
export function MotorDialog({
  motor,
  state,
  health,
  saved,
  down,
  sim,
  onClose,
}: {
  motor: Motor | undefined
  state: StateData | undefined
  health: Health
  saved: WorkcellWire | null | undefined
  /** Whether the robot is down, which leaves the CAN interface free to ask the drive on. */
  down: boolean
  sim: boolean
  onClose: () => void
}) {
  return (
    <Dialog open={motor !== undefined} onOpenChange={(open) => !open && onClose()}>
      {motor !== undefined && (
        <MotorInfo
          key={`${motor.arm}/${motor.joint}`}
          arm={motor.arm}
          joint={motor.joint}
          title={`${armLabel(saved, motor.arm)} · ${jointLabel(motor.joint)}`}
          live={<Reading motor={motor} state={state} health={health} saved={saved} sim={sim} />}
          down={down}
          sim={sim}
        />
      )}
    </Dialog>
  )
}

function Reading({
  motor,
  state,
  health,
  saved,
  sim,
}: {
  motor: Motor
  state: StateData | undefined
  health: Health
  saved: WorkcellWire | null | undefined
  sim: boolean
}) {
  const { actuator } = motor
  const slaveId = slaveIdOf(saved, motor.arm, motor.joint)
  const gripper = motor.joint === 'gripper'
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base font-semibold">Now</h3>
        <HealthPill health={health} label={statusLabel(state?.status_names[actuator])} />
      </div>
      <div className="grid grid-cols-3 gap-x-4 gap-y-2 sm:grid-cols-4">
        <Field label="CAN ID">
          {slaveId === undefined ? '—' : `0x${slaveId.toString(16).padStart(2, '0').toUpperCase()}`}
        </Field>
        <Field label={gripper ? 'Opening' : 'Position'}>{position(state, actuator)}</Field>
        {gripper && <Field label="Motor angle">{degrees(state?.q[actuator])}</Field>}
        <Field label="Velocity">
          {state === undefined ? '—' : `${fixed(state.qd[actuator], 0, 180 / Math.PI)} °/s`}
        </Field>
        <Field label="Torque">{newtonMeters(state?.tau[actuator])}</Field>
        {/* The sim's motors have no temperature to read. */}
        <Field label="MOS temp">{sim ? '—' : celsius(state?.temp_mos_c[actuator])}</Field>
        <Field label="Rotor temp">{sim ? '—' : celsius(state?.temp_rotor_c[actuator])}</Field>
      </div>
    </section>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-xs text-muted">{label}</span>
      <span className="truncate font-mono text-[15px]">{children}</span>
    </div>
  )
}
