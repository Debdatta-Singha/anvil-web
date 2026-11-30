import { CameraOff, Check, Plus, RefreshCw, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { useHostLimits } from '@/api/robot'
import type { CameraConfig, WorkcellWire } from '@/api/workcell'
import { CameraView } from '@/components/CameraView'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { useHealth } from '@/health/context'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'
import {
  cameraLocations,
  initialPicks,
  locationKeyOf,
  namesProblem,
  saveCameras,
  streamOf,
  type CameraLocation,
  type CameraPick,
} from '@/pages/settings/cameraPicks'
import { LocationPicker, ModePicker } from '@/pages/settings/Cameras'

import { CameraFocus } from './CameraFocus'
import { NextButton, StepLayout } from './StepLayout'

// Frames a second each camera is shown at while they are told apart: enough to follow a hand waved in front of one.
const PREVIEW_RATE_HZ = 15

/**
 * Step 4: which of the box's cameras are the workcell's, by where each is on the robot, saved on Continue; then each
 * one's lens turned until it is sharp. Moves nothing.
 */
export function Cameras({
  saved,
  onBack,
  onNext,
  onSaved,
}: {
  saved: WorkcellWire | null
  onBack: () => void
  onNext: () => void
  onSaved: () => Promise<unknown>
}) {
  const [focusing, setFocusing] = useState(false)
  const inSim = useHealth().glance.sim === true
  if (saved === null) {
    return (
      <StepLayout title="Cameras" onBack={onBack} actions={<NextButton onClick={onNext} />}>
        <p className="text-sm text-muted">Save your system first: the cameras are part of the workcell.</p>
      </StepLayout>
    )
  }
  if (focusing) {
    return (
      <StepLayout
        title="Focus the cameras"
        lead={
          inSim
            ? 'Each camera live, as the workcell now has it. Sim cameras are always in focus, so there is nothing to turn.'
            : 'Each camera live, as the workcell now has it.'
        }
        onBack={() => setFocusing(false)}
        actions={<NextButton onClick={onNext} />}
      >
        <CameraFocus key={JSON.stringify(saved.cameras)} />
      </StepLayout>
    )
  }
  return (
    <PlaceCameras
      saved={saved}
      onBack={onBack}
      onSaved={async () => {
        await onSaved()
        setFocusing(true)
      }}
    />
  )
}

/**
 * Every camera on the box, live and big enough to wave a hand in front of to tell which it is, each in the workcell or
 * taken out of it, where it is on the robot, and the resolution and rate it streams at; Continue saves them into the
 * workcell. A workcell with no camera yet starts with every one found in it, one nobody places among them: a camera
 * the robot has no place for records all the same.
 */
function PlaceCameras({
  saved,
  onBack,
  onSaved,
}: {
  saved: WorkcellWire
  onBack: () => void
  onSaved: () => Promise<unknown>
}) {
  const savedCameras = useMemo(() => saved.cameras as CameraConfig[], [saved])
  const [devices, setDevices] = useState<Schemas['VideoDevice'][] | null>(null)
  const [links, setLinks] = useState<string[] | null>(null)
  const inSim = useHealth().glance.sim === true
  const noCameras = useHostLimits().cameras
  const [changes, setChanges] = useState<Record<string, Partial<CameraPick>>>({})
  const action = useAction()

  const readDevices = useCallback(() => {
    call(client.GET('/api/v1/cameras/devices')).then(setDevices, () => setDevices([]))
    call(client.GET('/api/v1/workcell/camera-links')).then(setLinks, () => setLinks([]))
  }, [])
  useEffect(readDevices, [readDevices])
  const lookAgain = () => {
    setDevices(null)
    readDevices()
  }

  const initial = useMemo(
    () => (devices === null || links === null ? [] : initialPicks(devices, savedCameras, inSim ? links : [])),
    [devices, links, savedCameras, inSim]
  )
  // With no camera saved yet, every camera found starts in the workcell, an extra one of the operator's own among them:
  // in the sim those are the cameras it renders, each at its own place on the robot, and on the hardware the devices.
  const fresh = savedCameras.length === 0
  const picks = initial.map((pick) => ({
    ...pick,
    ...(fresh && (pick.device === '') === inSim ? { included: true } : {}),
    ...changes[pick.key],
  }))
  const locations = cameraLocations(links ?? [])
  // Where each camera was put: its link, or the place on no link where the robot offers one and someone chose it or
  // saved it; `null` for one nobody has placed, which is in the workcell on no link all the same.
  const placedAt = (pick: CameraPick): string | null => {
    if (pick.link !== null) return pick.link
    const chosen = changes[pick.key]?.link !== undefined || savedCameras.some((camera) => camera.name === pick.name)
    return chosen && locations.some((location) => location.link === null) ? locationKeyOf(pick) : null
  }
  const problem = placeProblem(picks, locations)
  const dirty = JSON.stringify(picks) !== JSON.stringify(initial)
  const inWorkcell = picks.filter((pick) => pick.included).length

  const change = (pick: CameraPick, changed: Partial<CameraPick>) =>
    setChanges((was) => ({ ...was, [pick.key]: { ...was[pick.key], ...changed } }))
  const next = () =>
    action.run('save', async () => {
      if (dirty) await saveCameras(picks)
      await onSaved()
    })

  return (
    <StepLayout
      title="Cameras"
      lead="Wave a hand in front of each camera to see which it is, then select where it is on the robot. Remove any that should not record."
      onBack={onBack}
      actions={
        <>
          {problem !== null && <span className="mr-auto text-sm font-medium text-bad-ink">{problem}</span>}
          <NextButton
            label={action.pending === 'save' ? 'Saving…' : 'Continue'}
            disabled={devices === null || problem !== null || action.pending !== null}
            onClick={next}
          />
        </>
      }
    >
      <div className="flex items-center justify-end gap-3">
        {noCameras !== null ? (
          <span className="mr-auto text-sm text-warn">{noCameras}</span>
        ) : (
          picks.length > 0 && (
            <span className="mr-auto text-sm text-muted" data-testid="camera-count">
              {picks.length} found · {inWorkcell} in the workcell
            </span>
          )
        )}
        <Button variant="ghost" size="sm" onClick={lookAgain} disabled={devices === null || noCameras !== null}>
          <RefreshCw className="size-4" />
          Look again
        </Button>
      </div>
      {devices === null ? (
        <p className="flex items-center gap-2 text-sm text-muted">
          <Spinner className="size-4" />
          Looking for cameras…
        </p>
      ) : picks.length === 0 ? (
        noCameras === null && (
          <p className="text-sm text-muted">No camera on the robot&apos;s computer: plug one in and look again.</p>
        )
      ) : (
        <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1" data-testid="camera-places">
          {picks.map((pick) => (
            <PlaceCard
              key={pick.key}
              pick={pick}
              streamed={streamOf(pick, initial)}
              locations={pick.device === '' ? locations.filter((location) => location.link === pick.link) : locations}
              placedAt={placedAt(pick)}
              onInclude={(included) => change(pick, { included })}
              onPlace={(location) => change(pick, { ...location, name: location.link ?? 'scene' })}
              onMode={(mode) => change(pick, { mode })}
            />
          ))}
        </div>
      )}
      <ErrorNote error={action.error} />
    </StepLayout>
  )
}

/**
 * One camera: what it sees, live, whether it is in the workcell, with the way to take it out or put it back, where it
 * is, and the resolution and rate it streams at.
 */
function PlaceCard({
  pick,
  streamed,
  locations,
  placedAt,
  onInclude,
  onPlace,
  onMode,
}: {
  pick: CameraPick
  streamed: string | null
  locations: CameraLocation[]
  placedAt: string | null
  onInclude: (included: boolean) => void
  onPlace: (location: Pick<CameraLocation, 'link' | 'role'>) => void
  onMode: (mode: Schemas['Mode']) => void
}) {
  const what =
    pick.device === '' ? `${pick.link}, rendered by the sim` : (pick.deviceName?.replace(/:$/, '') ?? 'Not plugged in')
  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-md border-2 bg-card p-3',
        pick.included ? 'border-ink' : 'border-line'
      )}
      data-included={pick.included}
    >
      <div className="flex h-9 items-center justify-between gap-3">
        {pick.included ? (
          <span className="flex items-center gap-1.5 text-sm font-semibold text-ok-ink">
            <Check className="size-4" />
            In the workcell
          </span>
        ) : (
          <span className="text-sm font-semibold text-muted">Not in the workcell</span>
        )}
        <Button
          variant={pick.included ? 'ghost' : 'quiet'}
          size="sm"
          className="h-9"
          aria-label={pick.included ? `Remove ${what} from the workcell` : `Add ${what} to the workcell`}
          onClick={() => onInclude(!pick.included)}
        >
          {pick.included ? <X className="size-4" /> : <Plus className="size-4" />}
          {pick.included ? 'Remove' : 'Add'}
        </Button>
      </div>
      {streamed === null ? (
        <span className="flex aspect-video items-center justify-center rounded-lg bg-ink text-sm text-faint">
          <CameraOff className="mr-2 size-5" />
          {pick.device === '' ? 'The sim shows it once you continue' : 'Not plugged in'}
        </span>
      ) : (
        <CameraView camera={streamed} label={what} rate={PREVIEW_RATE_HZ} className="aspect-video" />
      )}
      {/* Kept in its place for a camera taken out, so the cards stay the size they were. */}
      <div className={cn('flex flex-col gap-1.5', !pick.included && 'invisible')}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <LocationPicker label={`Where ${what} is`} locations={locations} value={placedAt} onChange={onPlace} />
          {pick.device !== '' && pick.plugged && <ModePicker device={pick.device} mode={pick.mode} onChange={onMode} />}
        </div>
        <span className="text-[13px] leading-[18px] text-muted">
          {placedAt === null
            ? `No location yet: it records as ${pick.name}, an extra camera on no part of the robot.`
            : `Records as ${pick.name}.`}
        </span>
      </div>
    </div>
  )
}

/**
 * Why the cameras cannot be saved as placed: two at one location on the robot, or a name used twice; `null` when they
 * can be. Cameras on no part of the robot may be several.
 */
function placeProblem(picks: CameraPick[], locations: CameraLocation[]): string | null {
  const at = picks.filter((pick) => pick.included && pick.link !== null).map((pick) => pick.link)
  const twice = at.find((link, index) => at.indexOf(link) !== index)
  if (twice !== undefined) {
    const label = locations.find((location) => location.key === twice)?.label ?? twice
    return `Two cameras are at ${label}: each location takes one camera.`
  }
  return namesProblem(picks)
}
