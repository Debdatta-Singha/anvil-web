import type { Schemas } from '@/api/client'
import { statusLabel } from '@/api/motors'
import { PHASE_LABELS } from '@/api/phases'
import { episodeLabel } from '@/api/teleop'
import type { CameraConfig } from '@/api/workcell'
import { camerasOf, episodeNow, jointShort, loopSlow, questProblemOf, type Glance } from '@/pages/control/glance'
import { armLabel } from '@/pages/robot-info/data'
import { sentence } from '@/lib/utils'

export type CategoryId = 'control' | 'can' | 'motors' | 'quest' | 'cameras' | 'episode'
export type HealthTone = 'good' | 'warn' | 'bad' | 'neutral'

/**
 * One thing off-nominal, as long as it lasts. `key` names its subject, never its wording, so a camera retried or a
 * check reworded is the same problem still; `text` says it in a line, and `detail`, where there is one, in the
 * backend's own words, which only its details show.
 */
export interface Problem {
  key: string
  tone: 'warn' | 'bad'
  text: string
  detail?: string
  /** It stops the robot, or the arms under it: a notification pops up as it comes, where the rest wait to be looked at. */
  urgent?: boolean
}

/** One tile of system health: what it says at a glance, and every problem behind its color. */
export interface Category {
  id: CategoryId
  label: string
  value: string
  tone: HealthTone
  problems: Problem[]
}

/** What the categories are judged from: the page's glance, and what only a run of readings shows. */
export interface HealthInput {
  glance: Glance
  /** Frames the arms' CAN links dropped since the robot came up; `null` without kernel counters, as in the sim. */
  canDrops: number | null
  /** Whether the CAN links, or the cameras, dropped frames in the last few seconds. */
  canDropsRising: boolean
  cameraDropsRising: boolean
  /** Whether the page lost the box it was connected to. */
  disconnected: boolean
}

// A drive reporting a temperature fault is red whatever these say.
const HOT_C = 90
/** Below this share of an episode's link or camera frames getting through, the episode is called lossy. */
export const GOOD_PCT_MIN = 95
// Link states the kernel reports for a CAN controller: warning is still sending; the rest have stopped or will.
const LINK_WARN = new Set(['ERROR-WARNING'])
const LINK_BAD = new Set(['ERROR-PASSIVE', 'BUS-OFF', 'STOPPED'])

function worst(problems: Problem[], otherwise: HealthTone): HealthTone {
  if (problems.some((problem) => problem.tone === 'bad')) return 'bad'
  if (problems.length > 0) return 'warn'
  return otherwise
}

function live(glance: Glance): boolean {
  const phase = glance.robot?.phase
  return phase === 'up' || phase === 'homing' || phase === 'burning_in'
}

function control({ glance, disconnected }: HealthInput): Category {
  const { robot } = glance
  const problems: Problem[] = []
  if (disconnected) {
    problems.push({
      key: 'control:disconnected',
      tone: 'bad',
      text: 'Lost the connection to the machine',
      urgent: true,
    })
  }
  if (robot?.phase === 'failed' || robot?.phase === 'estopped') {
    problems.push({
      key: 'control:fault',
      tone: 'bad',
      text: robot.phase === 'estopped' ? 'E-stopped' : 'The robot stopped on a fault',
      detail: robot.error ?? undefined,
      urgent: true,
    })
  }
  if (robot?.position_limits === false) {
    problems.push({
      key: 'control:joint-limits-off',
      tone: 'warn',
      text: 'Joint limits are off',
      detail: 'Nothing stops a command driving a joint past its travel.',
    })
  }
  for (const failed of robot?.started_despite ?? []) {
    problems.push({
      key: `control:despite:${failed}`,
      tone: 'warn',
      text: 'Started despite a failed check',
      detail: failed,
    })
  }
  const value = robot === undefined ? '—' : PHASE_LABELS[robot.phase]
  return {
    id: 'control',
    label: 'Control',
    value: disconnected ? 'No connection' : value,
    tone: worst(problems, robot?.phase === 'up' ? 'good' : 'neutral'),
    problems,
  }
}

/** What each window the shares are counted over is called in a sentence. */
export const WINDOW_TEXT: Record<Schemas['HealthWindow'], string> = {
  episode: 'in this episode',
  '10s': 'over the last 10 s',
  '60s': 'over the last 60 s',
}

/** More than its share of frames lost over the window the shares are counted over, as the `key` names it. */
function lossy(glance: Glance, key: string, pct: number | null | undefined, what: string): Problem[] {
  const { shares } = glance
  if (shares === undefined || pct === null || pct === undefined || pct >= GOOD_PCT_MIN) return []
  return [{ key, tone: 'bad', text: `Only ${pct.toFixed(1)}% of ${what} got through ${WINDOW_TEXT[shares.window]}` }]
}

function can({ glance, canDrops, canDropsRising }: HealthInput): Category {
  // The sim has no CAN: no interfaces, and what a busy host does to the sim's answers is no robot's to show.
  const sim = glance.robot?.sim === true
  const links = sim ? [] : (glance.hardware.report?.links ?? [])
  // In the backend's words, which say the card, the sign and the reboot that brings it back.
  const cardLost: Problem[] = glance.canCard?.lost
    ? [{ key: 'can:card', tone: 'bad', text: 'The CAN card is off the bus', detail: glance.canCard.lost, urgent: true }]
    : []
  const lost = [
    ...cardLost,
    ...(sim ? [] : lossy(glance, 'can:lossy', glance.shares?.can_good_pct, "the drives' CAN frames")),
  ]
  if (!live(glance)) {
    const value = cardLost.length > 0 ? 'Card lost' : '—'
    return { id: 'can', label: 'CAN', value, tone: worst(lost, 'neutral'), problems: lost }
  }
  const problems: Problem[] = [...lost]
  for (const link of links) {
    const where = `${link.arm ? armLabel(glance.saved, link.arm) : 'An arm'} (${link.interface})`
    const key = `can:${link.interface}`
    if (link.present === false) {
      problems.push({
        key,
        tone: 'bad',
        text: `${where}: CAN adapter unplugged`,
        detail: 'Plug it back in, then Deactivate and Activate.',
        urgent: true,
      })
    } else if (link.replugged === true) {
      problems.push({
        key,
        tone: 'bad',
        text: `${where}: CAN adapter replugged`,
        detail: 'It was unplugged and plugged back in; Deactivate and Activate to drive this arm again.',
        urgent: true,
      })
    } else if (link.state !== null && LINK_BAD.has(link.state)) {
      problems.push({ key, tone: 'bad', text: `${where}: CAN link ${link.state}`, urgent: true })
    } else if (link.state !== null && LINK_WARN.has(link.state)) {
      problems.push({ key, tone: 'warn', text: `${where}: CAN link erroring` })
    }
  }
  const { robot } = glance
  if (robot && !sim && loopSlow(robot)) {
    problems.push({
      key: 'can:slow',
      tone: 'bad',
      text: `The control loop runs at ${Math.round(robot.achieved_hz ?? 0)} Hz of its ${robot.rate_hz} Hz`,
    })
  }
  if (canDropsRising && !sim) {
    problems.push({
      key: 'can:drops',
      tone: 'warn',
      text: `CAN frames are being dropped: ${canDrops ?? 0} since Activate`,
    })
  }
  // The worst link's state where one is off, else the drops since Activate.
  const offLink = links.find((link) => link.state !== null && (LINK_BAD.has(link.state) || LINK_WARN.has(link.state)))
  const lostLink = links.some((link) => link.present === false || link.replugged === true)
  return {
    id: 'can',
    label: 'CAN',
    value:
      cardLost.length > 0
        ? 'Card lost'
        : lostLink
          ? 'Adapter lost'
          : (offLink?.state ?? (canDrops ? `${canDrops} drops` : 'OK')),
    tone: worst(problems, 'good'),
    problems,
  }
}

function motors({ glance }: HealthInput): Category {
  const { state, saved } = glance
  if (state === undefined || glance.motors.length === 0) {
    return { id: 'motors', label: 'Motors', value: '—', tone: 'neutral', problems: [] }
  }
  const problems: Problem[] = []
  for (const motor of glance.motors) {
    const name = `${armLabel(saved, motor.arm)} ${jointShort(motor.joint)}`
    const health = glance.health.get(motor.actuator)
    const status = state.status_names[motor.actuator]
    // Up, every drive is enabled; one with its torque off lost power, or never enabled, under an arm that should hold.
    const torqueOff = health === 'disabled' && glance.robot?.phase !== 'stopping'
    if (health === 'fault' || health === 'unreachable' || torqueOff) {
      problems.push({
        key: `motors:${motor.actuator}`,
        tone: 'bad',
        text: `${name}: ${statusLabel(status)}`,
        urgent: true,
      })
      continue
    }
    const hottest = Math.max(state.temp_mos_c[motor.actuator] ?? 0, state.temp_rotor_c[motor.actuator] ?? 0)
    if (hottest >= HOT_C) {
      problems.push({
        key: `motors:${motor.actuator}:hot`,
        tone: 'warn',
        text: `${name} is hot: ${Math.round(hottest)} °C`,
      })
    }
  }
  const faults = problems.filter((problem) => problem.tone === 'bad').length
  const value =
    faults > 0
      ? `${faults} ${faults === 1 ? 'fault' : 'faults'}`
      : problems.length > 0
        ? `${problems.length} hot`
        : `${glance.motors.length}/${glance.motors.length}`
  return { id: 'motors', label: 'Motors', value, tone: worst(problems, 'good'), problems }
}

/** The Quest's tile, for a workcell the headset drives; `null` for one leader arms, a remote program or the keyboard
 * drive. */
function quest({ glance }: HealthInput): Category | null {
  const { driver, mode } = glance
  // With nothing attached, or a replay or float in the driver's place for now, the mode says whether the headset
  // drives.
  const standIn = driver === null || driver.kind === 'episode_replay' || driver.kind === 'float'
  const headsetDrives = standIn ? mode?.control === 'quest' : driver.kind === 'quest'
  if (!headsetDrives) return null
  // Waiting on the headset is nothing wrong with the robot: said calmly, and in full where teleop waits on it.
  const problem = questProblemOf(driver)
  const problems: Problem[] =
    problem === null ? [] : [{ key: 'quest:not-ready', tone: 'warn', text: 'Quest not ready', detail: problem }]
  if (driver?.kind !== 'quest') {
    return { id: 'quest', label: 'Quest', value: live(glance) ? 'Not attached' : '—', tone: 'neutral', problems }
  }
  const status = driver.status
  for (const check of status.headset.filter((warned) => warned.outcome === 'warned')) {
    problems.push({ key: `quest:${check.name}`, tone: 'warn', text: `Quest: ${check.name}`, detail: check.message })
  }
  const installing = status.headset.some((check) => check.outcome === 'in_progress')
  const value =
    problem !== null
      ? 'Not ready'
      : status.connected
        ? 'Tracking'
        : status.ready
          ? 'No poses'
          : installing
            ? 'Updating'
            : 'Checking…'
  return { id: 'quest', label: 'Quest', value, tone: worst(problems, status.connected ? 'good' : 'neutral'), problems }
}

function cameras({ glance, cameraDropsRising }: HealthInput): Category {
  const wanted = (glance.saved?.cameras ?? []) as CameraConfig[]
  if (wanted.length === 0) return { id: 'cameras', label: 'Cameras', value: 'None', tone: 'neutral', problems: [] }
  // The cameras open with the robot down as well as up, whenever a page shows them, so they are judged either way.
  const open = glance.cameras
  // Closed while no page watches them and no episode records them, which is nothing wrong: watching one opens them.
  if (open.length === 0) return { id: 'cameras', label: 'Cameras', value: 'Closed', tone: 'neutral', problems: [] }
  const problems: Problem[] = []
  // One problem per camera, whichever way it is out: the backend retries one that is, which closes and opens it.
  for (const camera of wanted) {
    const status = open.find((candidate) => candidate.name === camera.name)
    const key = `cameras:${camera.name}`
    if (status === undefined || status.error !== null) {
      problems.push({ key, tone: 'bad', text: `${camera.name}: no video`, detail: status?.error ?? 'Not open' })
    } else if (camerasOf([status])?.slow) {
      problems.push({
        key,
        tone: 'bad',
        text: `${camera.name}: ${Math.round(status.achieved_fps ?? 0)} of ${status.fps} fps`,
      })
    }
  }
  if (cameraDropsRising) {
    problems.push({ key: 'cameras:drops', tone: 'warn', text: 'A camera is dropping frames' })
  }
  problems.push(...lossy(glance, 'cameras:lossy', glance.shares?.frames_good_pct, "a camera's frames"))
  return {
    id: 'cameras',
    label: 'Cameras',
    value: `${wanted.filter((camera) => open.some((status) => status.name === camera.name && status.error === null)).length}/${wanted.length}`,
    tone: worst(problems, 'good'),
    problems,
  }
}

function episode({ glance }: HealthInput): Category {
  const { episode: now } = episodeNow(glance)
  const failed = glance.recording?.error
  const problems: Problem[] = failed
    ? [{ key: 'episode:failed', tone: 'bad', text: 'The episode did not record', detail: sentence(failed) }]
    : []
  return {
    id: 'episode',
    label: 'Episode',
    value: now === null ? '—' : episodeLabel(now),
    tone: worst(problems, 'neutral'),
    problems,
  }
}

/** The health tiles, left to right; the Quest's only for a workcell the headset drives. */
export function categoriesOf(input: HealthInput): Category[] {
  const questTile = quest(input)
  return [control(input), can(input), motors(input), ...(questTile ? [questTile] : []), cameras(input), episode(input)]
}
