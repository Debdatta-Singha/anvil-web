import { useCallback } from 'react'

import { ApiError, call, client, type Schemas } from '@/api/client'
import { robotName } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { DialogContent } from '@/components/ui/Dialog'
import { Spinner } from '@/components/ui/Spinner'
import { cn } from '@/lib/utils'

import { useLoaded } from './data'

type Read<T> = { ok: T } | { error: string }
type RegisterReading = { name: string; wire_name: string; writable: boolean; value: Read<number | string | null> }
type Calibration =
  | { outcome: 'matches'; snapshot: number }
  | { outcome: 'drifted'; stored: number; live: number }
  | { outcome: 'unread'; error: string }
type NameRecord = {
  robot_type: 'unknown' | 'openarm' | 'openyam' | 'gripper'
  robot_version: number
  joint: number
  side: 'left' | 'right'
  role: 'leader' | 'follower'
  timestamp_ms: number
}
/** `DamiaoBus.identity()` as the library writes it. */
type Identity =
  | { outcome: 'stock_firmware' }
  | { outcome: 'invalid'; error: string }
  | { outcome: 'unread'; error: string }
  | { outcome: 'named'; record: NameRecord; uuid: string; calibration: Calibration }

const ROBOT_TYPES: Record<NameRecord['robot_type'], string> = {
  unknown: 'Unknown robot',
  openarm: 'OpenARM',
  openyam: 'OpenYAM',
  gripper: 'Standalone gripper',
}
// The joint whose record carries the teleop role; every other record's is a default that means nothing.
const ROLE_BEARING_JOINT = 8
// `CTRL_MODE`, as the codec's `ControlMode` numbers it.
const CONTROL_MODES: Record<number, string> = { 1: 'MIT', 2: 'Position–velocity', 3: 'Velocity', 4: 'Torque–position' }
// The registers worth a line of their own, by readable name, with their unit.
const LIMITS: [string, string, string][] = [
  ['position_limit', 'Position full scale', 'rad'],
  ['velocity_limit', 'Velocity full scale', 'rad/s'],
  ['torque_limit', 'Torque full scale', 'N·m'],
  ['over_current', 'Overcurrent cutoff', 'A'],
  ['over_temperature', 'Overtemperature cutoff', '°C'],
  ['under_voltage', 'Undervoltage cutoff', 'V'],
  ['over_voltage', 'Overvoltage cutoff', 'V'],
  ['gear_ratio', 'Gear ratio', ''],
  ['timeout', 'Command timeout', 'ms'],
]

function shown(value: Read<number | string | null> | undefined): string {
  if (value === undefined || 'error' in value) return '—'
  if (value.ok === null) return '—'
  if (typeof value.ok === 'string') return value.ok
  // Integers are IDs and serial numbers, shown whole; floats come off the wire as f32, noise past six digits.
  return Number.isInteger(value.ok) ? String(value.ok) : String(Number(value.ok.toPrecision(6)))
}

function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
}

function Facts({ title, rows }: { title: string; rows: [string, React.ReactNode][] }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-base font-semibold">{title}</h3>
      <dl className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)] gap-x-4 gap-y-1 text-[15px]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function identityRows(identity: Identity): [string, React.ReactNode][] {
  if (identity.outcome === 'stock_firmware') return [['Record', 'None: stock firmware carries no identity record']]
  if (identity.outcome === 'invalid') return [['Record', `Not one of ours: ${identity.error}`]]
  if (identity.outcome === 'unread') return [['Record', `Could not be read: ${identity.error}`]]
  const { record, calibration } = identity
  const rows: [string, React.ReactNode][] = [
    [
      'Robot',
      record.robot_type === 'openarm' || record.robot_type === 'openyam'
        ? robotName(record.robot_type, record.robot_version)
        : ROBOT_TYPES[record.robot_type],
    ],
    ['Joint', `J${record.joint}`],
    ['Side', record.side === 'left' ? 'Left' : 'Right'],
  ]
  if (record.joint === ROLE_BEARING_JOINT) rows.push(['Role', record.role === 'leader' ? 'Leader' : 'Follower'])
  rows.push(
    ['Configured', new Date(record.timestamp_ms).toLocaleString()],
    ['UUID', <span className="font-mono text-[13px]">{identity.uuid}</span>],
    [
      'Calibration',
      calibration.outcome === 'matches' ? (
        <span className="text-ok-ink">Matches the record</span>
      ) : calibration.outcome === 'drifted' ? (
        <span className="text-warn">Changed since the record was written</span>
      ) : (
        `Could not be checked: ${calibration.error}`
      ),
    ]
  )
  return rows
}

/** One motor's identity record and registers, read only: what support asks for, without a terminal. `live` comes
 * first, what the loop reads of it now. The sim's motors have no drive to read, so there `live` is all. */
export function MotorInfo({
  arm,
  joint,
  title,
  live,
  sim = false,
}: {
  arm: string
  joint: string
  title: string
  live?: React.ReactNode
  sim?: boolean
}) {
  const load = useCallback(
    () => call(client.GET('/api/v1/motors/{arm}/{joint}', { params: { path: { arm, joint } } })),
    [arm, joint]
  )
  const { value: details, error } = useLoaded<Schemas['MotorDetails']>(sim ? null : load)
  const registers = (details?.registers ?? []) as RegisterReading[]
  const byName = new Map(registers.map((register) => [register.name, register.value]))
  const mode = byName.get('control_mode')
  const unavailable = error instanceof ApiError && error.code === 'robot_running'

  return (
    <DialogContent
      title={title}
      description={
        details === undefined
          ? undefined
          : `${details.kept ? `Read at ${clock(details.read_at)}, before the robot came up` : 'Read just now'} · ${details.interface}, slave 0x${details.slave_id.toString(16).padStart(2, '0')}`
      }
      className="max-w-2xl"
    >
      {live}
      {sim ? null : error !== null && error !== undefined ? (
        unavailable ? (
          <p className="text-[15px] text-ink-2">
            The robot is active and holds the CAN interface. Deactivate it to read this motor; what is read is kept
            while the robot runs.
          </p>
        ) : (
          <ErrorNote error={error} />
        )
      ) : details === undefined ? (
        <p className="flex items-center gap-2 text-[15px] text-muted">
          <Spinner className="size-4" />
          Reading the motor…
        </p>
      ) : (
        <>
          <Facts title="Identity" rows={identityRows(details.identity as Identity)} />
          <Facts
            title="Firmware"
            rows={[
              ['Model (SW_VER)', shown(byName.get('software_version'))],
              ['Firmware (SUB_VER)', shown(byName.get('sub_version'))],
              ['Hardware (HW_VER)', shown(byName.get('hardware_version'))],
              ['Serial number', shown(byName.get('serial_number'))],
              [
                'Control mode',
                mode !== undefined && 'ok' in mode && typeof mode.ok === 'number'
                  ? (CONTROL_MODES[mode.ok] ?? `Unknown (${mode.ok})`)
                  : '—',
              ],
            ]}
          />
          <Facts
            title="Limits"
            rows={LIMITS.map(([name, label, unit]) => {
              const text = shown(byName.get(name))
              // A zero timeout holds the last command for as long as the motor is powered, which is what we ship.
              if (name === 'timeout' && text === '0') return [label, 'None: holds its last command']
              return [label, text === '—' || unit === '' ? text : `${text} ${unit}`]
            })}
          />
          <details className="flex flex-col gap-1.5">
            <summary className="cursor-pointer text-base font-semibold">Every register</summary>
            <div className="mt-1.5 overflow-hidden rounded-[12px] border border-line text-sm">
              {registers.map((register, index) => (
                <div
                  key={register.name}
                  className={cn(
                    'grid grid-cols-[6.5rem_minmax(0,1fr)_minmax(0,9rem)] items-center gap-2 px-3 py-1.5',
                    index > 0 && 'border-t border-line'
                  )}
                >
                  <span className="font-mono font-semibold">{register.wire_name}</span>
                  <span className="truncate text-muted">{register.name.replaceAll('_', ' ')}</span>
                  <span
                    className={cn('truncate text-right font-mono', 'error' in register.value && 'text-bad-ink')}
                    title={'error' in register.value ? register.value.error : undefined}
                  >
                    {'error' in register.value ? 'unread' : shown(register.value)}
                  </span>
                </div>
              ))}
            </div>
          </details>
        </>
      )}
    </DialogContent>
  )
}
