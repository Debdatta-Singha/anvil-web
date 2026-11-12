import { History, LoaderCircle, ScanSearch, Square } from 'lucide-react'
import { Suspense, lazy, useMemo, type ReactNode } from 'react'

import { useAlphaPreferences } from '@/api/alpha'
import { call, client, type RobotStatus, type Schemas } from '@/api/client'
import { useCollisions } from '@/api/collisions'
import { severityLabel } from '@/api/findings'
import { canStateLabel, healthOf, isLive, statusLabel, type Health, type Motor, type UrdfJoint } from '@/api/motors'
import { faultOf } from '@/api/robot'
import type { StateData } from '@/api/stream'
import { modeOf, type CameraConfig, type WorkcellWire } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { AlphaBadge } from '@/components/ui/AlphaBadge'
import { Button } from '@/components/ui/Button'
import { useHealth } from '@/health/context'
import { cn } from '@/lib/utils'

import { camerasOf, problemsOf, type Glance } from '../control/glance'
import type { FrustumCamera } from './cameraFrustums'
import { CollisionsCard } from './Collisions'
import { armLabel, slaveIdOf, useArmLabels, useHardware, useLoaded } from './data'
import { celsius, degrees, newtonMeters } from './format'
import { HealthPill } from './HealthPill'
import { KeepOutCard } from './KeepOut'
import { TINT_LABELS } from './tint'
import { clipLengthS, useFaultReplay } from './useFaultReplay'
import { useKeepOut } from './useKeepOut'
import { frustumCameras } from './layers'
import { ViewLayers } from './ViewLayers'

// three.js and the URDF loader are most of the page's weight; only this view needs them.
const RobotScene = lazy(() => import('./RobotScene'))

const loadTcpLinks = () => call(client.GET('/api/v1/workcell/urdf/tcp_links'))

/** The robot view: the URDF posed live, a tapped joint's details, how the robot is doing, and what is plugged in. */
export function RobotView({
  glance,
  joints,
  selected,
  onSelect,
}: {
  glance: Glance
  joints: UrdfJoint[] | undefined
  selected: number | null
  onSelect: (actuator: number | null) => void
}) {
  const { robot, motors, saved, hardware } = glance
  const { urdf, preferences } = useHealth()
  const labels = useArmLabels(saved, motors)
  const { collisions } = useCollisions({ follow: true, read: saved !== null && saved !== undefined })
  const keepOut = useKeepOut(collisions?.boxes, robot)
  // A fault selects its joint until the operator picks another.
  const faulted = motors.find((motor) => {
    const motorHealth = glance.health.get(motor.actuator)
    return motorHealth === 'fault' || motorHealth === 'unreachable'
  })
  // While the latest fault is replayed, the view draws the robot as the loop read it then, health and all.
  const replay = useFaultReplay(`${faulted?.actuator ?? ''} ${robot?.phase ?? ''}`)
  const replayed = replay.frame?.state
  const state = replayed ?? glance.state
  const health = useMemo(
    () =>
      replayed ? new Map(motors.map((motor) => [motor.actuator, healthOf(replayed, motor.actuator)])) : glance.health,
    [replayed, motors, glance.health]
  )
  const shown = selected ?? faulted?.actuator ?? null
  const motor = motors.find((candidate) => candidate.actuator === shown)
  const variant = saved?.robot.arms[0]?.description
  const alpha = useAlphaPreferences()
  const reach = preferences?.view_reach_envelope ?? false
  const operator = alpha.operator_avatar && glance.mode?.control === 'quest'
  // Each off until the preferences are read.
  const tint = preferences?.view_tint ?? 'off'
  const clampFlash = preferences?.view_clamp_flash === true
  const targetGhost = preferences?.view_target_ghost === true
  const gripperTrails = preferences?.view_gripper_trails === true
  const overlays = useMemo(
    () => ({ tint, clampFlash, targetGhost, gripperTrails }),
    [tint, clampFlash, targetGhost, gripperTrails]
  )
  const tcpLinks = useLoaded(saved ? loadTcpLinks : null).value
  const frustums = useFrustums(saved, preferences?.view_frustums)

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 p-4 md:flex-row">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
        <div className="relative min-h-60 flex-1 overflow-hidden rounded-md bg-[#f7f7f5]">
          <span className="absolute top-3 left-3 z-10 font-mono text-[11px] tracking-[0.06em] text-muted">
            {variant ? `${variant.family.toUpperCase()} V${variant.version} · ` : ''}
            {replay.frame
              ? `REPLAY · ${replay.frame.beforeS.toFixed(1)} S BEFORE THE FAULT`
              : state === undefined
                ? 'ZERO POSE · NO READING'
                : isLive(robot)
                  ? robot?.phase === 'estopped'
                    ? 'LIVE POSE · FROZEN BY THE E-STOP'
                    : 'LIVE POSE'
                  : 'LAST POSE BEFORE THE FAULT'}
          </span>
          <div className="absolute top-2.5 right-2.5 z-10 flex flex-col items-end gap-2">
            <ViewLayers preferences={preferences} cameras={frustumCameras(saved)} />
            <div className="flex gap-3 rounded-sm bg-card/85 px-2 py-1 text-xs text-muted">
              <Legend className="bg-[#7f7f7b]">OK</Legend>
              <Legend className="bg-[#e0141e]">Fault or no reply</Legend>
              {reach && <Legend className="bg-[#7a5af8]/30">Reach</Legend>}
              {tint !== 'off' && (
                <Legend className="bg-linear-to-r from-[#7f7f7b] to-[#e02424]">{TINT_LABELS[tint]}</Legend>
              )}
              {clampFlash && <Legend className="bg-[#ff8a00]">Clamped</Legend>}
              {targetGhost && <Legend className="bg-[#4f7cac]/40">Target</Legend>}
              {gripperTrails && <Legend className="h-0.5 rounded-none bg-[#2f6fdf]">Trail</Legend>}
            </div>
            {operator && (
              <span className="flex items-center gap-1.5 rounded-sm bg-card/85 px-2 py-1 text-xs text-muted">
                Operator, drawn while the headset is worn <AlphaBadge />
              </span>
            )}
          </div>
          {replay.clip && (
            <Button
              size="sm"
              className="absolute right-2.5 bottom-2.5 z-10 bg-card/85"
              onClick={replay.frame ? replay.stop : replay.play}
              title={`The ${clipLengthS(replay.clip).toFixed(1)} s before ${replay.clip.why}, at ${new Date(replay.clip.at).toLocaleTimeString()}`}
            >
              {replay.frame ? <Square className="size-4" /> : <History className="size-4" />}
              {replay.frame ? 'Stop the replay' : 'Replay the fault'}
            </Button>
          )}
          {replay.clip && replay.frame && (
            <span className="absolute right-2.5 bottom-14 left-2.5 z-10 rounded-sm bg-card/85 px-2 py-1 text-xs text-ink">
              {replay.frame.beforeS.toFixed(1)} s before {replay.clip.why}, at{' '}
              {new Date(replay.clip.at).toLocaleTimeString()}
            </span>
          )}
          {urdf.error !== null && <ErrorNote error={urdf.error} className="m-10" />}
          {urdf.value !== undefined && joints !== undefined && (
            <Suspense fallback={<Centered>Loading the 3D view…</Centered>}>
              <RobotScene
                urdf={urdf.value}
                joints={joints}
                labels={labels}
                state={state}
                overlays={overlays}
                tcpLinks={tcpLinks}
                health={health}
                selected={shown}
                onSelect={onSelect}
                keepOut={keepOut.keepOut}
                operator={operator}
                reach={reach}
                cameras={frustums}
                collisions={replay.frame ? undefined : robot?.collisions}
              />
            </Suspense>
          )}
        </div>
        <div className="flex min-h-19 shrink-0 flex-col gap-1.5 rounded-md bg-surface px-4 py-2">
          {motor === undefined ? (
            <>
              <span className="font-semibold">Tap a joint for details</span>
              <span className="text-[13px] leading-[18px] text-muted">
                The model follows the robot's live pose while it is active. A joint turns red, with a red ball on it,
                when its motor reports a fault or stops replying: check that joint's cable first. Replay the fault plays
                back the seconds before the latest one. Drag to turn the view, or tap an axis at its bottom left to look
                along it. Layers, at its top right, turns each thing it draws over the robot on or off, the coordinate
                frames among them.
              </span>
            </>
          ) : (
            <JointDetails motor={motor} state={state} health={health.get(motor.actuator) ?? 'off'} saved={saved} />
          )}
        </div>
      </div>
      <div className="flex w-full shrink-0 flex-col gap-3 md:w-72">
        <HealthCard glance={glance} />
        <Connections robot={robot} hardware={hardware} saved={saved} cameras={glance.cameras} />
        {saved && alpha.collision_avoidance && (
          <CollisionsCard
            collisions={robot?.collisions ?? []}
            live={isLive(robot)}
            urdf={urdf.value}
            joints={joints}
            saved={saved}
          />
        )}
        {saved && collisions && alpha.collision_avoidance && (
          <KeepOutCard
            boxes={collisions.boxes}
            tones={keepOut.keepOut.tones}
            gaps={keepOut.gaps}
            live={isLive(robot)}
          />
        )}
      </div>
    </div>
  )
}

/** How the robot is doing, in one line: the e-stop or the fault it stopped on, the motors that need attention, or all well. */
function HealthCard({ glance }: { glance: Glance }) {
  const { robot, motors, health, saved } = glance
  const bad = [...health.values()].filter((value) => value === 'fault' || value === 'unreachable').length
  const fault = faultOf(robot)
  const problems = problemsOf(glance)
  const mode = saved ? modeOf(saved) : null

  let tone: 'ok' | 'bad' | 'off' = 'off'
  let title = 'Not connected'
  let line = 'The page reconnects to the box by itself.'
  if (robot !== undefined) {
    if (robot.phase === 'estopped') {
      tone = 'bad'
      title = 'E-stopped'
      line = 'The arms are frozen where they were, torque on. Release to go on from there.'
    } else if (fault !== null) {
      tone = 'bad'
      title = 'Stopped on a fault'
      line = 'The drives hold their last command. Errors says how to recover.'
    } else if (bad > 0) {
      tone = 'bad'
      title = `${bad} ${bad === 1 ? 'motor needs' : 'motors need'} attention`
      line = robot.faults.map((joint) => `${armLabel(saved, joint.arm)} ${joint.joint}: ${joint.status}`).join(', ')
    } else if (problems > 0) {
      tone = 'bad'
      title = `${problems} ${problems === 1 ? 'problem needs' : 'problems need'} attention`
      line = 'Errors says what and what to do.'
    } else if (isLive(robot)) {
      tone = 'ok'
      title = 'All systems OK'
      line = `${motors.length} motors · ${robot.sim ? 'sim · ' : ''}${Math.round(robot.achieved_hz ?? 0)} Hz loop`
    } else {
      title = robot.phase === 'starting' ? 'Activating…' : 'Robot inactive'
      line = mode ? `${mode.robotLabel} · ${motors.length} motors, read live once it is active` : 'No workcell chosen'
    }
  }

  return (
    <div
      data-testid="health"
      className={cn(
        'flex items-center gap-3 rounded-md p-3.5',
        tone === 'bad' ? 'bg-bad-bg' : tone === 'ok' ? 'bg-ok-bg' : 'bg-surface'
      )}
    >
      <span
        className={cn(
          'size-3.5 shrink-0 rounded-full',
          tone === 'bad' ? 'animate-pulse bg-bad' : tone === 'ok' ? 'bg-ok' : 'bg-off'
        )}
      />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-semibold">{title}</span>
        <span className="truncate text-[13px] text-ink-2" title={line}>
          {line}
        </span>
      </span>
    </div>
  )
}

function Legend({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={cn('size-3 rounded-full', className)} />
      {children}
    </span>
  )
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex size-full items-center justify-center text-sm text-muted">{children}</div>
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-xs text-muted">{label}</span>
      <span className="truncate font-mono text-[15px]">{children}</span>
    </div>
  )
}

function JointDetails({
  motor,
  state,
  health,
  saved,
}: {
  motor: Motor
  state: StateData | undefined
  health: Health
  saved: WorkcellWire | null | undefined
}) {
  const actuator = motor.actuator
  const status = state?.status_names[actuator]
  const slaveId = slaveIdOf(saved, motor.arm, motor.joint)
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className="truncate text-[15px] font-semibold">
          {armLabel(saved, motor.arm)} · {motor.joint}
        </span>
        <HealthPill health={health} label={statusLabel(status)} />
      </div>
      <div className="grid grid-cols-3 gap-x-3 gap-y-1 sm:grid-cols-6">
        <Field label="CAN ID">
          {slaveId === undefined ? '—' : `0x${slaveId.toString(16).padStart(2, '0').toUpperCase()}`}
        </Field>
        <Field label="Actuator">{actuator}</Field>
        <Field label="Position">{degrees(state?.q[actuator])}</Field>
        <Field label="Torque">{newtonMeters(state?.tau[actuator])}</Field>
        <Field label="MOS temp">{celsius(state?.temp_mos_c[actuator])}</Field>
        <Field label="Rotor temp">{celsius(state?.temp_rotor_c[actuator])}</Field>
      </div>
    </>
  )
}

type CameraStatus = Schemas['CameraStatus']

function Dot({ tone }: { tone: 'ok' | 'bad' | 'none' | 'off' }) {
  return (
    <span
      className={cn(
        'size-2 shrink-0 rounded-full',
        tone === 'ok' && 'bg-ok',
        tone === 'bad' && 'bg-bad',
        tone === 'off' && 'bg-off',
        tone === 'none' && 'border-[1.5px] border-off'
      )}
    />
  )
}

function Row({ tone, port, children }: { tone: 'ok' | 'bad' | 'none' | 'off'; port: string; children: ReactNode }) {
  return (
    <div className="flex min-h-5 items-center gap-2 text-[13px]">
      <Dot tone={tone} />
      <span className="w-20 shrink-0 truncate font-mono text-[11px] text-muted" title={port}>
        {port}
      </span>
      <span className="min-w-0 truncate">{children}</span>
    </div>
  )
}

// CAN controller states in which the link still carries frames.
const LINK_OK = new Set(['ERROR-ACTIVE', 'ERROR-WARNING'])

/** What is plugged in: each arm's link while the robot is up, the cameras, and the probe of every bus while down. */
function Connections({
  robot,
  hardware,
  saved,
  cameras,
}: {
  robot: RobotStatus | undefined
  hardware: ReturnType<typeof useHardware>
  saved: WorkcellWire | null | undefined
  cameras: CameraStatus[]
}) {
  const report = hardware.report
  const faultsByArm = new Map<string, number>()
  for (const joint of robot?.faults ?? []) faultsByArm.set(joint.arm, (faultsByArm.get(joint.arm) ?? 0) + 1)
  const open = new Map<string, CameraStatus>(cameras.map((camera) => [camera.name, camera]))
  const configured = (saved?.cameras ?? []) as { name: string; role?: string }[]

  return (
    <div className="flex w-full shrink-0 flex-col gap-1 rounded-md border border-line px-3.5 py-3">
      <span className="mb-0.5 flex items-center justify-between text-xs font-semibold text-muted">
        Connections
        {!hardware.live && (
          <Button
            variant="ghost"
            size="sm"
            className="-my-2 -mr-2 h-8 px-2 text-xs"
            disabled={hardware.scanning || robot?.phase !== 'down'}
            onClick={() => void hardware.scan()}
            title="Probes every CAN interface for motors and runs the saved workcell's readiness check; holds the robot down meanwhile"
          >
            {hardware.scanning ? (
              <LoaderCircle className="size-3.5 animate-spin" />
            ) : (
              <ScanSearch className="size-3.5" />
            )}
            Scan buses
          </Button>
        )}
      </span>
      {report?.links?.map((link) => {
        const faults = faultsByArm.get(link.arm ?? '') ?? 0
        const linkBad = link.state !== null && !LINK_OK.has(link.state)
        return (
          <Row key={link.interface} tone={faults > 0 || linkBad ? 'bad' : 'ok'} port={link.interface}>
            <span className={cn(faults > 0 ? 'font-semibold text-bad-ink' : 'font-medium')}>
              {link.arm ? armLabel(saved, link.arm) : 'No arm'}
              {faults > 0 && ` · ${faults} ${faults === 1 ? 'fault' : 'faults'}`}
              {link.state !== null && <span className="text-muted"> · {canStateLabel(link.state)}</span>}
            </span>
          </Row>
        )
      })}
      {report?.interfaces?.map((probed) => (
        <Row
          key={probed.interface}
          tone={probed.error ? 'bad' : probed.motors.length > 0 ? 'ok' : 'none'}
          port={probed.interface}
        >
          <span className={probed.motors.length > 0 ? 'font-medium' : 'text-muted'} title={probed.error ?? undefined}>
            {probed.error
              ? 'Did not open'
              : probed.motors.length === 0
                ? 'No device'
                : `${probed.motors.length} motors${
                    probed.identified?.family
                      ? ` · ${probed.identified.family}${probed.identified.side ? ` ${probed.identified.side}` : ''}${probed.identified.role ? ` ${probed.identified.role}` : ''}`
                      : ''
                  }`}
          </span>
        </Row>
      ))}
      {report === undefined && !hardware.live && (
        <span className="text-[13px] leading-[18px] text-muted">
          The robot is inactive. Scan buses to see what answers on each CAN port.
        </span>
      )}
      {report?.report && !report.report.ok && (
        <span
          className="text-[13px] leading-[18px] text-bad-ink"
          title={report.report.findings
            .map((finding) => `${severityLabel(finding.severity)} · ${finding.subject}: ${finding.detail}`)
            .join('\n')}
        >
          {report.report.summary}
        </span>
      )}
      {configured.map((camera) => {
        const status = open.get(camera.name)
        // Red for what the header's camera tile is red for: stopped or slow, not a frame lost some time ago.
        const bad = status !== undefined && (status.error !== null || camerasOf([status])?.slow === true)
        return (
          <Row
            key={camera.name}
            tone={status === undefined ? 'off' : bad ? 'bad' : 'ok'}
            port={camera.role ?? 'camera'}
          >
            <span className={status === undefined ? 'text-muted' : bad ? 'font-semibold text-bad-ink' : 'font-medium'}>
              {camera.name}
              {status === undefined
                ? ' · not open'
                : status.achieved_fps === null
                  ? ''
                  : ` · ${Math.round(status.achieved_fps)}/${status.fps} fps`}
            </span>
          </Row>
        )
      })}
      <ErrorNote error={hardware.error} className="mt-1 px-2.5 py-1.5 text-xs" />
    </div>
  )
}

const loadLenses = () => call(client.GET('/api/v1/workcell/lenses'))

/**
 * Each of the workcell's cameras on a robot link at its lens's field of view, but those `shown` turns off, by their text
 * so a reload of the same workcell leaves the frustums and their feeds standing; none until the preferences are read, so
 * the view opens no camera it is not to draw.
 */
function useFrustums(
  saved: WorkcellWire | null | undefined,
  shown: Record<string, boolean> | undefined
): FrustumCamera[] {
  const lenses = useLoaded(loadLenses).value
  const key = JSON.stringify(
    shown !== undefined && lenses !== undefined
      ? ((saved?.cameras ?? []) as CameraConfig[]).flatMap(({ name, link, lens }) => {
          const fov = lenses.find((option) => option.lens === lens)
          return link === null || fov === undefined || shown[name] === false
            ? []
            : [{ name, link, fov_h_deg: fov.fov_h_deg, fov_v_deg: fov.fov_v_deg }]
        })
      : []
  )
  return useMemo(() => JSON.parse(key) as FrustumCamera[], [key])
}
