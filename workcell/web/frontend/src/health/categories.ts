import type { Schemas } from '@/api/client'
import { statusLabel } from '@/api/motors'
import { PHASE_LABELS } from '@/api/phases'
import { episodeLabel } from '@/api/teleop'
import type { CameraConfig } from '@/api/workcell'
import { camerasOf, episodeNow, jointShort, loopSlow, questProblemOf, type Glance } from '@/pages/control/glance'
import { armLabel } from '@/pages/robot-info/data'
import { sentence } from '@/lib/utils'

export type CategoryId = 'control' | 'can' | 'motors' | 'quest' | 'cameras' | 'episode'
/** What a details dialog opens on: a category, or the leader arms, which the motors' category covers. */
export type DetailsId = CategoryId | 'leaders'
export type HealthTone = 'good' | 'warn' | 'bad' | 'neutral'

/**
 * One thing off-nominal, as long as it lasts. `key` names its subject, never its wording, so a camera retried or a
 * check reworded is the same problem still; `text` says it in a line, and `detail`, where there is one, in the
 * backend's own words, which only its details show.
 */
export interface Problem {
  key: string
  /** `bad` where the robot stopped, or its hardware is at risk; `warn` for the rest, which leaves the robot working. */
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
  /** The share of frames lost over the window past which the CAN and the cameras are called lossy, percent, as the
   * `health_lost_pct` preference has it; `undefined` until that is read, and nothing is called lossy. */
  lostPct: number | undefined
}

// A drive reporting a temperature fault is red whatever these say.
const HOT_C = 90
// Link states the kernel reports for a CAN controller: warning is still sending; the rest have stopped or will.
const LINK_WARN = new Set(['ERROR-WARNING'])
const LINK_BAD = new Set(['ERROR-PASSIVE', 'BUS-OFF', 'STOPPED'])

// Up to this many subjects of one problem are named in its detail; past it, the rest are counted.
const NAMED = 6

/** Every one of `count` `things`: both of two. */
function every(count: number, things: string): string {
  return count === 2 ? `Both ${things}` : `All ${count} ${things}`
}

/** `subjects` named, the first `NAMED` of them, the rest counted. */
function named(subjects: string[]): string {
  const rest = subjects.length - NAMED
  return subjects.slice(0, NAMED).join(', ') + (rest > 0 ? ` and ${rest} more` : '')
}

/** One problem said of several alike, as `one` says it of a single subject and `many` of a count of them. */
function together(
  problem: Omit<Problem, 'text' | 'detail'>,
  subjects: string[],
  one: (subject: string) => string,
  many: (count: number) => string,
  detail?: string
): Problem {
  return subjects.length === 1
    ? { ...problem, text: one(subjects[0]!), detail }
    : { ...problem, text: many(subjects.length), detail: detail ?? named(subjects) }
}

/** Each run of `items` alike under `kindOf`, in the order each kind first appears. */
function grouped<T>(items: T[], kindOf: (item: T) => string): [string, T[]][] {
  const kinds = new Map<string, T[]>()
  for (const item of items) kinds.set(kindOf(item), [...(kinds.get(kindOf(item)) ?? []), item])
  return [...kinds]
}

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
      text: 'Lost the connection to the robot’s computer',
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
  const unwatched = robot?.protection?.unwatched ?? []
  if (unwatched.length > 0) {
    problems.push({
      key: 'control:protection-unwatched',
      tone: 'bad',
      text:
        unwatched.length === 1
          ? 'Motor protection is not watching a motor'
          : `Motor protection is not watching ${unwatched.length} motors`,
      detail: robot?.protection?.unwatched_why ?? undefined,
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
  const despite = robot?.started_despite ?? []
  if (despite.length > 0) {
    problems.push({
      key: 'control:despite',
      tone: 'warn',
      text: despite.length === 1 ? 'Started despite a failed check' : `Started despite ${despite.length} failed checks`,
      detail: despite.join(' · '),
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

/** More than `lostPct` of frames lost over the window the shares are counted over, as the `key` names it. */
function lossy(
  { glance, lostPct }: HealthInput,
  key: string,
  tone: Problem['tone'],
  pct: number | null | undefined,
  what: string
): Problem[] {
  const { shares } = glance
  if (shares === undefined || lostPct === undefined || pct === null || pct === undefined) return []
  if (pct >= 100 - lostPct) return []
  return [{ key, tone, text: `Only ${pct.toFixed(1)}% of ${what} got through ${WINDOW_TEXT[shares.window]}` }]
}

function can(input: HealthInput): Category {
  const { glance, canDrops, canDropsRising } = input
  // The sim has no CAN: no interfaces, and what a busy host does to the sim's answers is no robot's to show.
  const sim = glance.robot?.sim === true
  const links = sim ? [] : (glance.hardware.report?.links ?? [])
  // In the backend's words, which say the card, the sign and the reboot that brings it back.
  const cardLost: Problem[] = glance.canCard?.lost
    ? [{ key: 'can:card', tone: 'bad', text: 'The CAN card is off the bus', detail: glance.canCard.lost, urgent: true }]
    : []
  const lost = [
    ...cardLost,
    ...(sim ? [] : lossy(input, 'can:lossy', 'bad', glance.shares?.can_good_pct, "the drives' CAN frames")),
  ]
  if (!live(glance)) {
    const value = cardLost.length > 0 ? 'Card lost' : '—'
    return { id: 'can', label: 'CAN', value, tone: worst(lost, 'neutral'), problems: lost }
  }
  const problems: Problem[] = [...lost]
  const off = links.flatMap((link) => {
    const kind =
      link.present === false
        ? 'unplugged'
        : link.replugged === true
          ? 'replugged'
          : link.state !== null && (LINK_BAD.has(link.state) || LINK_WARN.has(link.state))
            ? link.state
            : null
    if (kind === null) return []
    return [{ kind, where: `${link.arm ? armLabel(glance.saved, link.arm) : 'An arm'} (${link.interface})` }]
  })
  for (const [kind, alike] of grouped(off, (link) => link.kind)) {
    const where = alike.map((link) => link.where)
    const interfaces = (count: number) =>
      count === links.length ? every(count, 'CAN interfaces') : `${count} CAN interfaces`
    const key = `can:${kind}`
    if (kind === 'unplugged') {
      const plug = 'Plug it back in, then Deactivate and Activate.'
      problems.push(
        together(
          { key, tone: 'bad', urgent: true },
          where,
          (one) => `${one}: CAN interface unplugged`,
          (count) => `${interfaces(count)} unplugged`,
          where.length === 1 ? plug : `${named(where)}. ${plug.replace('it', 'them')}`
        )
      )
    } else if (kind === 'replugged') {
      problems.push(
        together(
          { key, tone: 'bad', urgent: true },
          where,
          (one) => `${one}: CAN interface replugged`,
          (count) => `${interfaces(count)} replugged`,
          `${where.length === 1 ? '' : `${named(where)}. `}Unplugged and plugged back in; Deactivate and Activate to drive again.`
        )
      )
    } else if (LINK_BAD.has(kind)) {
      problems.push(
        together(
          { key, tone: 'bad', urgent: true },
          where,
          (one) => `${one}: CAN interface ${kind}`,
          (count) => `${count} CAN interfaces ${kind}`
        )
      )
    } else {
      problems.push(
        together(
          { key, tone: 'warn' },
          where,
          (one) => `${one}: CAN interface erroring`,
          (count) => `${count} CAN interfaces erroring`
        )
      )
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
  // An arm whose CAN adapter or link is gone: its motors' silence is that, which the CAN tile says once.
  const cut = new Set(
    glance.robot?.sim === true
      ? []
      : (glance.hardware.report?.links ?? [])
          .filter((link) => link.present === false || link.replugged === true || LINK_BAD.has(link.state ?? ''))
          .map((link) => link.arm)
  )
  const faulted: { arm: string; name: string; status: string }[] = []
  const hot: { arm: string; name: string; temp_c: number }[] = []
  for (const motor of glance.motors) {
    const name = `${armLabel(saved, motor.arm)} ${jointShort(motor.joint)}`
    const health = glance.health.get(motor.actuator)
    const status = state.status_names[motor.actuator]
    // Up, every drive is enabled; one with its torque off lost power, or never enabled, under an arm that should hold.
    const torqueOff = health === 'disabled' && glance.robot?.phase !== 'stopping'
    if (health === 'unreachable' && cut.has(motor.arm)) continue
    if (health === 'fault' || health === 'unreachable' || torqueOff) {
      faulted.push({ arm: motor.arm, name, status: statusLabel(status) })
      continue
    }
    const temp_c = Math.max(state.temp_mos_c[motor.actuator] ?? 0, state.temp_rotor_c[motor.actuator] ?? 0)
    if (temp_c >= HOT_C) hot.push({ arm: motor.arm, name, temp_c })
  }
  const total = glance.motors.length
  const perArm = (arm: string) => glance.motors.filter((motor) => motor.arm === arm).length
  /** Who `alike` are, in the fewest words: every motor, every one of an arm's, or a count. */
  const whom = (alike: { arm: string }[]) => {
    const arms = new Set(alike.map((motor) => motor.arm))
    if (alike.length === total && total > 1) return every(total, 'motors')
    if (arms.size === 1 && alike.length === perArm(alike[0]!.arm) && alike.length > 1) {
      return `${armLabel(saved, alike[0]!.arm)}, ${every(alike.length, 'motors').toLowerCase()}`
    }
    return `${alike.length} motors`
  }
  const problems: Problem[] = grouped(faulted, (motor) => motor.status).map(([status, alike]) =>
    together(
      { key: `motors:${status}`, tone: 'bad', urgent: true },
      alike.map((motor) => motor.name),
      (one) => `${one}: ${status}`,
      () => `${whom(alike)}: ${status}`
    )
  )
  if (hot.length > 0) {
    const hottest_c = Math.round(Math.max(...hot.map((motor) => motor.temp_c)))
    problems.push(
      together(
        { key: 'motors:hot', tone: 'bad' },
        hot.map((motor) => motor.name),
        (one) => `${one} is hot: ${hottest_c} °C`,
        () => `${whom(hot)} are hot, up to ${hottest_c} °C`
      )
    )
  }
  const value =
    faulted.length > 0
      ? `${faulted.length} ${faulted.length === 1 ? 'fault' : 'faults'}`
      : hot.length > 0
        ? `${hot.length} hot`
        : `${total}/${total}`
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
  // Waiting on the headset is nothing wrong with the robot: said calmly, and in full where teleop waits on it. A driver
  // that stopped has let go of the arms under the operator, and is a fault.
  const problem = questProblemOf(driver)
  const problems: Problem[] =
    problem === null
      ? []
      : problem.stopped
        ? [{ key: 'quest:stopped', tone: 'bad', text: 'Quest teleop stopped', detail: problem.text, urgent: true }]
        : [{ key: 'quest:not-ready', tone: 'warn', text: 'Quest not ready', detail: problem.text }]
  if (driver?.kind !== 'quest') {
    return { id: 'quest', label: 'Quest', value: live(glance) ? 'Not attached' : '—', tone: 'neutral', problems }
  }
  const status = driver.status
  const warned = status.headset.filter((check) => check.outcome === 'warned')
  if (warned.length > 0) {
    problems.push(
      together(
        { key: 'quest:checks', tone: 'warn' },
        warned.map((check) => check.name),
        (one) => `Quest: ${one}`,
        (count) => `Quest: ${count} checks to look at`,
        warned.map((check) => check.message).join(' · ')
      )
    )
  }
  const installing = status.headset.some((check) => check.outcome === 'in_progress')
  const value =
    problem !== null
      ? problem.stopped
        ? 'Stopped'
        : 'Not ready'
      : status.connected
        ? 'Tracking'
        : status.ready
          ? 'No poses'
          : installing
            ? 'Updating'
            : 'Checking…'
  return { id: 'quest', label: 'Quest', value, tone: worst(problems, status.connected ? 'good' : 'neutral'), problems }
}

function cameras(input: HealthInput): Category {
  const { glance, cameraDropsRising } = input
  const wanted = (glance.saved?.cameras ?? []) as CameraConfig[]
  if (wanted.length === 0) return { id: 'cameras', label: 'Cameras', value: '—', tone: 'neutral', problems: [] }
  // The cameras open with the robot down as well as up, whenever a page shows them, so they are judged either way.
  const open = glance.cameras
  // Closed while no page watches them and no episode records them, which is nothing wrong: watching one opens them.
  if (open.length === 0) return { id: 'cameras', label: 'Cameras', value: 'Closed', tone: 'neutral', problems: [] }
  // A camera out or slow leaves the robot working: said in amber. The backend retries one that is out, which closes and
  // opens it, so it is one problem whichever way it is out.
  const out: { name: string; error: string }[] = []
  const slow: { name: string; text: string }[] = []
  for (const camera of wanted) {
    const status = open.find((candidate) => candidate.name === camera.name)
    if (status === undefined || status.error !== null) {
      out.push({ name: camera.name, error: status?.error ?? 'Not open' })
    } else if (camerasOf([status])?.slow) {
      slow.push({ name: camera.name, text: `${Math.round(status.achieved_fps ?? 0)} of ${status.fps} fps` })
    }
  }
  const cameraCount = (count: number) => (count === wanted.length ? every(count, 'cameras') : `${count} cameras`)
  const problems: Problem[] = []
  if (out.length > 0) {
    problems.push(
      together(
        { key: 'cameras:out', tone: 'warn' },
        out.map((camera) => camera.name),
        (one) => `${one}: no video`,
        (count) => `${cameraCount(count)}: no video`,
        out.length === 1 ? out[0]!.error : named(out.map((camera) => camera.name))
      )
    )
  }
  if (slow.length > 0) {
    problems.push(
      together(
        { key: 'cameras:slow', tone: 'warn' },
        slow.map((camera) => camera.name),
        (one) => `${one}: ${slow[0]!.text}`,
        (count) => `${cameraCount(count)} running slow`,
        slow.map((camera) => `${camera.name} ${camera.text}`).join(' · ')
      )
    )
  }
  if (cameraDropsRising) {
    problems.push({ key: 'cameras:drops', tone: 'warn', text: 'A camera is dropping frames' })
  }
  problems.push(...lossy(input, 'cameras:lossy', 'warn', glance.shares?.frames_good_pct, "a camera's frames"))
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
