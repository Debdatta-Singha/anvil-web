import { useEffect, useMemo, useState } from 'react'

import { call, client, errorText, type RobotStatus, type Schemas } from '@/api/client'
import type { Mode, WorkcellWire } from '@/api/workcell'
import { useHeadset } from '@/quest/headset'

import { canRows, headsetRow, type CheckRow, type Chip } from './checks'

interface CameraWire {
  name: string
  role?: string
}

/**
 * The automatic checks, run again on each `run`: the CAN probe and the saved workcell's readiness check, the cameras
 * opened and closed again, and the headset's own checks for a workcell it drives, with the headset's status as watched.
 */
export function useChecks(
  run: number,
  robot: RobotStatus | undefined,
  saved: WorkcellWire | null,
  mode: Mode | null
): { rows: CheckRow[]; headset: Schemas['HeadsetStatus'] | undefined } {
  const hardware = useHardwareRows(run, robot, saved)
  const cameras = useCameraRow(run, saved)
  const quest = mode?.control === 'quest'
  const watched = useHeadset(quest, true)
  const headset = quest ? headsetRow(watched.status, watched.error) : null
  const rows = useMemo(() => [...hardware, cameras, ...(headset ? [headset] : [])], [hardware, cameras, headset])
  return { rows, headset: watched.status }
}

const RUNNING_CAN: CheckRow = {
  id: 'can',
  kind: 'can',
  label: 'CAN interfaces',
  call: 'POST /hardware/probe',
  state: 'running',
  result: 'Checking…',
  lines: [],
}

/** The CAN probe with the saved workcell's readiness check, run again on each `run`, while the robot is down on the
 * hardware: the sim chosen has no buses to check. */
function useHardwareRows(run: number, robot: RobotStatus | undefined, saved: WorkcellWire | null): CheckRow[] {
  // The rows of the run they answer, so a re-run shows its own progress rather than the last run's answer.
  const [answered, setAnswered] = useState<{ run: number; rows: CheckRow[] } | null>(null)
  const down = robot?.phase === 'down'
  const sim = robot?.sim === true
  useEffect(() => {
    if (!down || sim) return
    let stale = false
    const answer = (rows: CheckRow[]) => {
      if (!stale) setAnswered({ run, rows })
    }
    call(client.POST('/api/v1/hardware/probe')).then(
      (report) => answer(canRows(report, saved)),
      (refused: unknown) =>
        answer([{ ...RUNNING_CAN, state: 'warn', result: 'Not checked', lines: [errorText(refused)] }])
    )
    return () => {
      stale = true
    }
  }, [run, down, sim, saved])
  if (sim) {
    const result = 'Not checked: the sim is chosen, which has no CAN interfaces'
    const help = 'Choose Hardware in Robot & control to check the arms.'
    return [{ ...RUNNING_CAN, state: 'skipped', result, help }]
  }
  if (robot !== undefined && !down) {
    const result = 'The robot is active and holds the CAN interfaces'
    const help = 'Deactivate it on the Command Center, then re-run the checks.'
    return [{ ...RUNNING_CAN, state: 'skipped', result, help }]
  }
  return answered?.run === run ? answered.rows : [RUNNING_CAN]
}

const CAMERAS_ROW = { id: 'cameras', kind: 'cameras' as const, label: 'Cameras', call: 'POST /cameras' }

/** The workcell's cameras: those open already, else opened for the check and closed again. */
function useCameraRow(run: number, saved: WorkcellWire | null): CheckRow {
  const [answered, setAnswered] = useState<{ run: number; row: CheckRow } | null>(null)
  useEffect(() => {
    let stale = false
    const show = (next: CheckRow) => {
      if (!stale) setAnswered({ run, row: next })
    }
    if (saved === null) {
      show({ ...CAMERAS_ROW, state: 'skipped', result: 'Not checked: no workcell saved', lines: [] })
      return
    }
    const wanted = (saved.cameras ?? []) as CameraWire[]
    void (async () => {
      const devices = await call(client.GET('/api/v1/cameras/devices')).catch(() => [])
      const devicesLine = `Video devices on the robot’s computer: ${devices.map((device) => device.name || device.device).join(', ') || 'none'}`
      if (wanted.length === 0) {
        const help = 'The workcell names no camera, so teleop shows and records none.'
        show({ ...CAMERAS_ROW, state: 'pass', result: 'None in the workcell', lines: [devicesLine], help })
        return
      }
      // Asked to open whatever is not open, a camera plugged back in included; with nothing watching, they close again.
      let open: Schemas['CameraStatus'][]
      try {
        open = await call(client.POST('/api/v1/cameras'))
      } catch (refused) {
        const help = 'Check each camera’s cable, then re-run the checks.'
        show({
          ...CAMERAS_ROW,
          state: 'warn',
          result: 'Did not open',
          lines: [errorText(refused), devicesLine],
          help,
        })
        return
      }
      const chips = wanted.map((camera): Chip => {
        const status = open.find((candidate) => candidate.name === camera.name)
        if (status === undefined) return { label: camera.name, detail: 'not open', state: 'warn' }
        if (status.error !== null) return { label: camera.name, detail: status.error, state: 'warn' }
        return {
          label: camera.name,
          detail: `${status.role} · ${status.width_px}×${status.height_px} @ ${status.fps} fps`,
          state: 'pass',
        }
      })
      const openCount = chips.filter((chip) => chip.state === 'pass').length
      const state = openCount === wanted.length ? 'pass' : 'warn'
      show({ ...CAMERAS_ROW, state, result: `${openCount} of ${wanted.length} open`, chips, lines: [] })
    })().catch((refused: unknown) =>
      show({ ...CAMERAS_ROW, state: 'warn', result: 'Not checked', lines: [errorText(refused)] })
    )
    return () => {
      stale = true
    }
  }, [run, saved])
  return answered?.run === run ? answered.row : { ...CAMERAS_ROW, state: 'running', result: 'Checking…', lines: [] }
}
