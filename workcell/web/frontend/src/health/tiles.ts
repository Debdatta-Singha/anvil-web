import type { CameraConfig } from '@/api/workcell'
import { camerasOf, type Glance } from '@/pages/control/glance'

import type { Category, CategoryId, HealthTone } from './categories'

/** One tile of the header: what it says at a glance, and the category whose details it opens. */
export interface Tile {
  id: string
  label: string
  value: string
  tone: HealthTone
  opens: CategoryId
}

/** Whether a camera the workcell states is open and delivers nothing, or is not open while the others are. */
function cameraOut(glance: Glance): boolean {
  if (glance.cameras.length === 0) return false
  const wanted = (glance.saved?.cameras ?? []) as CameraConfig[]
  return wanted.some((camera) => !glance.cameras.some((open) => open.name === camera.name && open.error === null))
}

/**
 * The Quest's batteries, headset then left and right controller, as the attached Quest driver last read them: red once
 * the headset's battery checks warn of one running low; `null` until it has read one.
 */
function questBatteries(glance: Glance): Pick<Tile, 'value' | 'tone'> | null {
  if (glance.driver?.kind !== 'quest') return null
  const { batteries, headset } = glance.driver.status
  const read = [batteries.headset_pct, batteries.left_pct, batteries.right_pct]
  if (read.every((pct) => pct === null)) return null
  // The tile is narrow: the label names the order, headset, left, right.
  const value = read.map((pct) => pct ?? '–').join(' ')
  const low = headset.some((check) => check.stage === 'Batteries' && check.outcome === 'warned')
  return { value, tone: low ? 'bad' : 'good' }
}

/**
 * The header's tiles, left to right: the motors, the CAN link's health at the loop's rate, the cameras' at the slowest
 * one's rate, each red on a rate too low or on more than its share of frames lost over the window the preferences
 * name, and the Quest with its batteries, or the leader arms, the remote program or the keyboard, whichever drives the
 * workcell.
 */
export function tilesOf(glance: Glance, categories: Category[]): Tile[] {
  const of = (id: CategoryId) => categories.find((category) => category.id === id)
  const { robot } = glance
  const motors = of('motors')
  const can = of('can')
  const cameras = of('cameras')
  const quest = of('quest')
  const bad = [...glance.health.values()].filter((health) => health === 'fault' || health === 'unreachable').length
  const live = robot?.phase === 'up' || robot?.phase === 'homing' || robot?.phase === 'burning_in'
  const worst = camerasOf(glance.cameras)?.worst

  const tiles: Tile[] = [
    {
      id: 'motors',
      label: 'Motors',
      value: motors?.value === '—' ? '—' : `${glance.motors.length - bad}/${glance.motors.length}`,
      tone: motors?.tone ?? 'neutral',
      opens: 'motors',
    },
    {
      id: 'can',
      label: 'CAN health',
      value: live && robot.achieved_hz ? `${Math.round(robot.achieved_hz)} Hz` : '—',
      tone: can?.tone ?? 'neutral',
      opens: 'can',
    },
    {
      id: 'cameras',
      label: 'Camera health',
      // How many deliver while one is out, which the slowest open one's rate would not say.
      value:
        worst === undefined || worst.achieved_fps === null || cameraOut(glance)
          ? (cameras?.value ?? '—')
          : `${Math.round(worst.achieved_fps)} FPS`,
      tone: cameras?.tone ?? 'neutral',
      opens: 'cameras',
    },
  ]
  if (quest) {
    const batteries = questBatteries(glance)
    tiles.push(
      batteries === null
        ? { id: 'quest', label: 'Quest', value: quest.value, tone: quest.tone, opens: 'quest' }
        : {
            id: 'quest',
            label: 'Quest · H L R',
            value: batteries.value,
            tone: batteries.tone === 'bad' ? 'bad' : quest.tone,
            opens: 'quest',
          }
    )
  } else if (glance.mode?.control === 'remote') {
    const remote = glance.driver?.kind === 'remote' ? glance.driver.status : null
    tiles.push({
      id: 'remote',
      label: 'Remote',
      value: remote === null ? (live ? 'Not attached' : '—') : `${remote.commands} cmds`,
      tone: remote !== null && remote.commands > 0 ? 'good' : 'neutral',
      opens: 'control',
    })
  } else if (glance.mode?.control === 'keyboard') {
    const keys = glance.driver?.kind === 'keyboard' ? glance.driver.status : null
    tiles.push({
      id: 'keyboard',
      label: 'Keyboard',
      value: keys === null ? (live ? 'Not attached' : '—') : 'Attached',
      tone: keys === null ? 'neutral' : 'good',
      opens: 'control',
    })
  } else if (glance.mode?.control === 'leader_follower') {
    const following = glance.driver?.kind === 'leader_follower'
    tiles.push({
      id: 'leaders',
      label: 'Leaders',
      value: following ? 'Connected' : live ? 'Not attached' : '—',
      tone: following ? 'good' : 'neutral',
      opens: 'motors',
    })
  }
  return tiles
}
