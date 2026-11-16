import { describe, expect, it } from 'vitest'

import type { RobotStatus, Schemas } from '@/api/client'
import type { StateData } from '@/api/stream'
import { modeOf, type WorkcellWire } from '@/api/workcell'
import { episodeNow, type Glance } from '@/pages/control/glance'

import { categoriesOf, type CategoryId, type HealthInput } from './categories'
import { tilesOf } from './tiles'

const episode = (index: number) => ({
  session: 'cups',
  index,
  size_bytes: 1,
  modified_at: '',
  recorded_at: null,
  duration_s: null,
  can_good_pct: null,
  frames_good_pct: null,
  compressed: false,
  compressing: false,
  finished: true,
  queued: false,
  message_count: null,
  topic_count: null,
  cameras: [],
  outcome: null,
  note: null,
})
const camera = (
  achieved_fps: number | null,
  frames_dropped = 0,
  error: string | null = null
): Schemas['CameraStatus'] => ({
  name: 'chest_cam',
  role: 'scene',
  link: null,
  device: null,
  width_px: 320,
  height_px: 240,
  fps: 30,
  lens: 'standard',
  achieved_fps,
  frames_dropped,
  error,
})

function glance(changes: Partial<Glance>): Glance {
  return {
    robot: undefined,
    state: undefined,
    recording: undefined,
    driver: null,
    cameras: [],
    shares: undefined,
    sessions: {
      sessions: [],
      episodes: [episode(1), episode(2)],
      pinned: { name: 'cups', task: null, operator: null, episodes: 2, modified_at: '', pinned: true },
      error: null,
      reload: () => undefined,
    },
    saved: null,
    motors: [],
    health: new Map(),
    hardware: { report: undefined, error: null, scanning: false, scan: async () => undefined, live: false },
    canCard: undefined,
    sim: undefined,
    mode: changes.saved ? modeOf(changes.saved) : null,
    ...changes,
  }
}

const up = {
  phase: 'up',
  homed: true,
  sim: false,
  rate_hz: 500,
  achieved_hz: 499,
  faults: [],
} as unknown as RobotStatus

function arm(name: string, role: 'follower' | 'leader') {
  return { name, bus: 'follower_l', role, side: null, description: { family: 'openyam', version: 1, joints: [] } }
}

const workcell = (cameras: unknown[], leaders = false): WorkcellWire => ({
  robot: { arms: [arm('arm', 'follower'), ...(leaders ? [arm('leader', 'leader')] : [])] },
  cameras,
})

function judged(changes: Partial<Glance>, input: Partial<HealthInput> = {}) {
  const all = categoriesOf({
    glance: glance(changes),
    canDrops: null,
    canDropsRising: false,
    cameraDropsRising: false,
    disconnected: false,
    ...input,
  })
  return (id: CategoryId) => all.find((category) => category.id === id)
}

describe('the health categories', () => {
  it('never call the episode being recorded saved', () => {
    const recording = {
      recording: true,
      starting: false,
      path: '/data/cups/0002.mcap',
      session: 'cups',
      started_at: '2026-10-02T10:00:00Z',
      elapsed_s: 1,
      error: null,
      can_good_pct: null,
      frames_good_pct: null,
    }
    expect(episodeNow(glance({ recording }))).toEqual({ episode: 2, last: 1 })
  })

  it('turn red on a slow camera or one that stopped, warn of one dropping frames now, and call none open closed', () => {
    const cameraConfig = { name: 'chest_cam', device: '/dev/video0', mode: { width_px: 320, height_px: 240, fps: 30 } }
    const saved = workcell([cameraConfig])
    expect(judged({ robot: up, saved, cameras: [camera(29)] })('cameras')?.tone).toBe('good')
    // Lenient: a quarter under its rate is still not slow.
    expect(judged({ robot: up, saved, cameras: [camera(25)] })('cameras')?.tone).toBe('good')
    expect(judged({ robot: up, saved, cameras: [camera(20)] })('cameras')?.tone).toBe('bad')
    expect(judged({ robot: up, saved, cameras: [camera(29, 4)] }, { cameraDropsRising: true })('cameras')?.tone).toBe(
      'warn'
    )
    expect(judged({ robot: up, saved, cameras: [] })('cameras')?.tone).toBe('neutral')
    const stopped = judged({ robot: up, saved, cameras: [camera(0, 0, 'chest_cam: stopped delivering')] })('cameras')
    expect([stopped?.tone, stopped?.value]).toEqual(['bad', '0/1'])
    // The backend retries one that is out, closing and opening it: still the one problem, not one for each way.
    const waist = { ...cameraConfig, name: 'waist_cam' }
    const closed = judged({ robot: up, saved: workcell([cameraConfig, waist]), cameras: [camera(29)] })('cameras')
    expect(closed?.problems.map((problem) => problem.key)).toEqual(['cameras:waist_cam'])
    expect(stopped?.problems.map((problem) => problem.key)).toEqual(['cameras:chest_cam'])
  })

  it('turn CAN red on a PCIe CAN card off the bus, robot up or down, its details in the backend’s own words', () => {
    const lost =
      'The CAN card at 0000:03:00.0 has dropped off the PCIe bus: its config space reads all ones. Nothing restores CAN but a reboot of the box.'
    const down = judged({ canCard: { address: '0000:03:00.0', lost } })('can')
    expect([down?.tone, down?.value]).toEqual(['bad', 'Card lost'])
    expect(down?.problems.map((problem) => problem.detail)).toEqual([lost])
    const answering = judged({ robot: up, canCard: { address: '0000:03:00.0', lost: null } })('can')
    expect([answering?.tone, answering?.problems]).toEqual(['good', []])
  })

  it('warn on Control of each check the robot started despite with strict start off', () => {
    const despite = { ...up, started_despite: ['left gripper: J8 (slave 0x08) did not answer'] } as RobotStatus
    const control = judged({ robot: despite })('control')
    expect(control?.tone).toBe('warn')
    expect(control?.problems.map((problem) => problem.detail)).toEqual(['left gripper: J8 (slave 0x08) did not answer'])
  })

  it('warn on Control while the robot runs with joint limits off', () => {
    expect(judged({ robot: up })('control')?.tone).toBe('good')
    const unlimited = { ...up, position_limits: false } as RobotStatus
    const control = judged({ robot: unlimited })('control')
    expect(control?.tone).toBe('warn')
    expect(control?.problems.map((problem) => problem.key)).toEqual(['control:joint-limits-off'])
  })

  it('turn motors red on a drive fault and amber on a hot one, naming the joint', () => {
    const state = {
      status_names: ['Enabled', 'Overcurrent'],
      status_faults: [false, true],
      temp_mos_c: [95, 40],
      temp_rotor_c: [40, 40],
    } as unknown as StateData
    const motors = [
      { actuator: 0, arm: 'arm', joint: 'joint_1' },
      { actuator: 1, arm: 'arm', joint: 'joint_2' },
    ]
    const health = new Map([
      [0, 'ok' as const],
      [1, 'fault' as const],
    ])
    const category = judged({ robot: up, saved: workcell([]), state, motors, health })('motors')
    expect(category?.tone).toBe('bad')
    expect(category?.problems.map((problem) => [problem.tone, problem.text])).toEqual([
      ['warn', 'Arm J1 is hot: 95 °C'],
      ['bad', 'Arm J2: Over current'],
    ])
  })

  it('turn a drive with its torque off red while the robot is up, but not as it goes down', () => {
    const state = {
      status_names: ['Disabled'],
      status_faults: [false],
      temp_mos_c: [40],
      temp_rotor_c: [40],
    } as unknown as StateData
    const motors = [{ actuator: 0, arm: 'arm', joint: 'joint_1' }]
    const health = new Map([[0, 'disabled' as const]])
    const inputs = { saved: workcell([]), state, motors, health }
    expect(judged({ robot: up, ...inputs })('motors')?.problems.map((problem) => problem.text)).toEqual([
      'Arm J1: Torque off',
    ])
    const stopping = { ...up, phase: 'stopping' } as RobotStatus
    expect(judged({ robot: stopping, ...inputs })('motors')?.tone).toBe('good')
  })
})

describe('the header tiles', () => {
  const tilesWith = (changes: Partial<Glance>) => {
    const input = { glance: glance(changes), canDrops: null, canDropsRising: false, cameraDropsRising: false }
    const tiles = tilesOf(input.glance, categoriesOf({ ...input, disconnected: false }))
    return (id: string) => tiles.find((tile) => tile.id === id)
  }
  const shares = (window: 'episode' | '10s', can_good_pct: number | null) => ({
    window,
    can_good_pct,
    frames_good_pct: 99.6,
  })

  it('show the rates, red on frames lost past the bar over the window, or on a slow loop', () => {
    expect(tilesWith({ robot: up })('can')).toMatchObject({ value: '499 Hz', tone: 'good' })
    expect(tilesWith({ robot: up, shares: shares('episode', 99.2) })('can')).toMatchObject({ tone: 'good' })
    expect(tilesWith({ robot: up, shares: shares('10s', 93.6) })('can')).toMatchObject({ value: '499 Hz', tone: 'bad' })
    expect(judged({ robot: up, shares: shares('10s', 93.6) })('can')?.problems.map((problem) => problem.text)).toEqual([
      "Only 93.6% of the drives' CAN frames got through over the last 10 s",
    ])
    const slow = { ...up, achieved_hz: 300 } as RobotStatus
    expect(tilesWith({ robot: slow })('can')).toMatchObject({ value: '300 Hz', tone: 'bad' })
  })

  it('read the Quest’s batteries once the driver has them, amber when a battery check warns', () => {
    const quest = (left_pct: number | null, outcome: 'passed' | 'warned') =>
      ({
        kind: 'quest',
        status: {
          batteries: { headset_pct: 81, left_pct, right_pct: 64 },
          headset: [{ name: 'Controller batteries', stage: 'Batteries', outcome, message: '' }],
        },
      }) as unknown as Glance['driver']
    expect(tilesWith({ saved: workcell([]) })('quest')).toMatchObject({ label: 'Quest', tone: 'neutral' })
    expect(tilesWith({ saved: workcell([]), driver: quest(null, 'passed') })('quest')).toMatchObject({
      value: '81 – 64',
    })
    expect(tilesWith({ saved: workcell([]), driver: quest(12, 'warned') })('quest')).toMatchObject({
      value: '81 12 64',
      tone: 'warn',
    })
  })

  it('end on the Quest, the leader arms or the remote program, whichever drives the workcell', () => {
    expect(tilesWith({ saved: workcell([]) })('quest')).toBeDefined()
    expect(tilesWith({ saved: workcell([], true) })('quest')).toBeUndefined()
    expect(tilesWith({ saved: workcell([], true) })('leaders')).toMatchObject({ opens: 'motors' })
    const remote = modeOf(workcell([]), { driver: 'remote', options: { controller: 'joint' } })
    expect(remote).toMatchObject({ control: 'remote', remote: 'joint' })
    expect(tilesWith({ saved: workcell([]), mode: remote })('quest')).toBeUndefined()
    expect(tilesWith({ saved: workcell([]), mode: remote })('remote')).toBeDefined()
  })
})
