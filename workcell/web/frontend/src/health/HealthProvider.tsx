import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router'

import { healthOf, isLive, motorsOf, urdfJoints, type Health } from '@/api/motors'
import { useRobot } from '@/api/robot'
import { useSessions } from '@/api/sessions'
import { useConnected, useEvents, useOnReconnect, useTopic, type StreamEvent } from '@/api/stream'
import { attachedPreference, driverStatusOf } from '@/api/teleop'
import { modeOf, savedWorkcell } from '@/api/workcell'
import { call, client, type Schemas } from '@/api/client'
import { shownCameras, type Glance } from '@/pages/control/glance'
import { usePoll } from '@/lib/usePoll'
import { fetchUrdf, useHardware, useLoaded, type CanLink } from '@/pages/robot-info/data'

import { categoriesOf, type DetailsId } from './categories'
import { HealthContext } from './context'
import { sync } from './notifications'

// The rates the health tiles need, and the loop's latest at the rate Robot info draws the robot and its motors.
const STATE_RATE_HZ = 2
const INFO_STATE_RATE_HZ = 10
const RECORDING_RATE_HZ = 10
const DRIVER_RATE_HZ = 5
const CAMERAS_RATE_HZ = 1
const SHARES_RATE_HZ = 1
// The box's PCIe CAN card is read this often, robot up or down: one knocked off the bus is said within it.
const CAN_CARD_PERIOD_MS = 2000

const loadJoints = () => urdfJoints().catch(() => [])
const loadPreferences = () => call(client.GET('/api/v1/preferences'))

/** The frames the arms' CAN links dropped since the robot came up, `null` without kernel counters (the sim). */
function useCanDrops(links: CanLink[] | undefined, upSince: string | null | undefined): number | null {
  const [baseline, setBaseline] = useState<{ upSince: string; dropped: number } | null>(null)
  const counted = (links ?? []).filter((link) => link.rx_dropped !== null || link.tx_dropped !== null)
  if (!upSince || counted.length === 0) return null
  const dropped = counted.reduce((sum, link) => sum + (link.rx_dropped ?? 0) + (link.tx_dropped ?? 0), 0)
  // The kernel counts from the link's own start; the first reading after the robot came up is where its count starts.
  if (baseline?.upSince !== upSince) {
    setBaseline({ upSince, dropped })
    return 0
  }
  // A link whose counters went with its adapter counts nothing, not a negative drop.
  return Math.max(0, dropped - baseline.dropped)
}

/** `GET /system` as it last said, the box's PCIe CAN card among it; `undefined` before the first read. */
function useSystem(): Schemas['SystemInfo'] | undefined {
  const [system, setSystem] = useState<Schemas['SystemInfo'] | undefined>(undefined)
  const poll = useCallback(() => {
    call(client.GET('/api/v1/system')).then(
      (read) => setSystem((last) => (JSON.stringify(last) === JSON.stringify(read) ? last : read)),
      () => undefined
    )
  }, [])
  usePoll(poll, CAN_CARD_PERIOD_MS)
  return system
}

/** Whether `count` went up between the reading before `reading` and `reading` itself: dropping now, not ever. */
function useRising(reading: unknown, count: number | null): boolean {
  const [seen, setSeen] = useState<{ reading: unknown; count: number | null; before: number | null }>({
    reading,
    count,
    before: null,
  })
  if (seen.reading !== reading) {
    setSeen({ reading, count, before: seen.count })
    return seen.count !== null && count !== null && count > seen.count
  }
  return seen.before !== null && seen.count !== null && seen.count > seen.before
}

/**
 * Reads the robot once for every page — its status, the loop's latest, the driver, the cameras, the recording, the
 * hardware report and the box's CAN card — judges it into the health categories, and keeps the notices to what is up.
 */
export function HealthProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const robot = useRobot()
  const connected = useConnected()
  const state = useTopic('state', pathname.startsWith('/info') ? INFO_STATE_RATE_HZ : STATE_RATE_HZ)?.data
  const recording = useTopic('recording', RECORDING_RATE_HZ)?.data
  const driverData = useTopic('driver', DRIVER_RATE_HZ)?.data
  const driver = useMemo(() => driverStatusOf(driverData), [driverData])
  const camerasRead = useTopic('cameras', CAMERAS_RATE_HZ)?.data
  const cameras = useMemo(() => (camerasRead === undefined ? undefined : shownCameras(camerasRead)), [camerasRead])
  const sharesRead = useTopic('shares', SHARES_RATE_HZ)?.data
  // The share of the cameras' frames that got through is the sim's renders' too, shown whole as their rate is.
  const shares = useMemo(
    () =>
      robot?.sim === true && sharesRead !== undefined && sharesRead.frames_good_pct !== null
        ? { ...sharesRead, frames_good_pct: 100 }
        : sharesRead,
    [robot?.sim, sharesRead]
  )
  const sessions = useSessions()
  const saved = useLoaded(savedWorkcell)
  // Asked only of a saved workcell: a box with none has no robot to draw, and asking would only be refused.
  const hasWorkcell = saved.value !== undefined && saved.value !== null
  const joints = useLoaded(hasWorkcell ? loadJoints : null)
  const urdf = useLoaded(hasWorkcell ? fetchUrdf : null)
  const preferences = useLoaded(loadPreferences)
  const hardware = useHardware(robot)
  const system = useSystem()
  const [opened, open] = useState<DetailsId | null>(null)

  // Settings and the setup guide change the workcell; each page shows it as it is saved now.
  const { reload: reloadSaved } = saved
  const { reload: reloadJoints } = joints
  const { reload: reloadUrdf } = urdf
  const { reload: reloadPreferences } = preferences
  const reloadWorkcell = useMemo(
    () => () => {
      reloadSaved()
      reloadJoints()
      reloadUrdf()
      reloadPreferences()
    },
    [reloadSaved, reloadJoints, reloadUrdf, reloadPreferences]
  )
  useEffect(reloadWorkcell, [pathname, reloadWorkcell])
  useOnReconnect(reloadWorkcell)
  // Saved from another page, or another tab: each page shows what is saved now.
  useEvents(
    useCallback(
      (event: StreamEvent) => {
        if (event.kind === 'settings') reloadWorkcell()
      },
      [reloadWorkcell]
    )
  )

  // After a fault the loop stops reporting, so its last reading is what the drives last said before it.
  const live = isLive(robot) || robot?.phase === 'failed' ? state : undefined
  const motors = useMemo(() => motorsOf(joints.value ?? []), [joints.value])
  const motorHealth = useMemo(() => {
    const byActuator = new Map<number, Health>()
    for (const motor of motors) byActuator.set(motor.actuator, healthOf(live, motor.actuator))
    return byActuator
  }, [motors, live])

  const links = hardware.report?.links ?? undefined
  const canDrops = useCanDrops(links, robot?.up_since)
  const canDropsRising = useRising(hardware.report, canDrops)
  const cameraDrops = cameras === undefined ? null : cameras.reduce((sum, camera) => sum + camera.frames_dropped, 0)
  const cameraDropsRising = useRising(cameras, cameraDrops)
  const [everConnected, setEverConnected] = useState(false)
  if (connected && !everConnected) setEverConnected(true)

  const disconnected = everConnected && !connected
  // The attached driver's, over the one chosen for the next attach: the API attaches whichever it is asked for.
  const attached = JSON.stringify(attachedPreference(driver))
  const mode = useMemo(
    () => (saved.value ? modeOf(saved.value, { ...preferences.value, ...JSON.parse(attached) }) : null),
    [saved.value, preferences.value, attached]
  )
  // The loop's timing is all most robot messages change, and the page under the provider renders again with each new
  // glance: that timing is shown as of the last change to anything else, which the loop's state brings while it runs.
  const robotFacts = JSON.stringify({ ...robot, achieved_hz: null, late_us: null, total_us: null, most_late_us: null })
  const glance: Glance = useMemo(
    () => ({
      robot,
      state: live,
      recording,
      driver,
      cameras: cameras ?? [],
      shares,
      sessions,
      saved: saved.value,
      mode,
      motors,
      health: motorHealth,
      hardware,
      canCard: system?.can_card,
      sim: robot?.sim,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the newest robot, taken when its facts change
    [
      robotFacts,
      live,
      recording,
      driver,
      cameras,
      shares,
      sessions,
      saved.value,
      mode,
      motors,
      motorHealth,
      hardware,
      system,
    ]
  )
  const lostPct = preferences.value?.health_lost_pct
  const categories = useMemo(
    () => categoriesOf({ glance, canDrops, canDropsRising, cameraDropsRising, disconnected, lostPct }),
    [glance, canDrops, canDropsRising, cameraDropsRising, disconnected, lostPct]
  )

  // The notices hold each problem for as long as it lasts, and say when it comes and when it goes.
  useEffect(() => {
    sync(categories.flatMap((category) => category.problems.map((problem) => ({ category: category.id, problem }))))
  }, [categories])

  const urdfRead = useMemo(() => ({ value: urdf.value, error: urdf.error }), [urdf.value, urdf.error])
  const health = useMemo(
    () => ({
      glance,
      categories,
      canDrops,
      joints: joints.value,
      urdf: urdfRead,
      preferences: preferences.value,
      reloadWorkcell,
      opened,
      open,
    }),
    [glance, categories, canDrops, joints.value, urdfRead, preferences.value, reloadWorkcell, opened]
  )

  return <HealthContext.Provider value={health}>{children}</HealthContext.Provider>
}
