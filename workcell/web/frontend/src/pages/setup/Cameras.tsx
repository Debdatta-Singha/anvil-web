import { CameraOff, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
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
 * Every camera on the box, live and big enough to wave a hand in front of to tell which it is, each given where it is
 * on the robot, or left unused, and the resolution and rate it streams at; Continue saves them into the workcell.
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
  // In the sim with no camera saved yet, every camera the sim renders starts at its own place on the robot, which is the
  // only place it can be: unpicked, the robot would record no video at all.
  const fresh = inSim && savedCameras.length === 0
  const picks = initial.map((pick) => ({
    ...pick,
    ...(fresh && pick.device === '' ? { included: true } : {}),
    ...changes[pick.key],
  }))
  const locations = cameraLocations(links ?? [])
  const problem = placeProblem(picks, locations)
  const dirty = JSON.stringify(picks) !== JSON.stringify(initial)

  const place = (pick: CameraPick, location: Pick<CameraLocation, 'link' | 'role'> | null) =>
    setChanges((was) => ({
      ...was,
      [pick.key]:
        location === null ? { included: false } : { ...location, included: true, name: location.link ?? 'scene' },
    }))
  const next = () =>
    action.run('save', async () => {
      if (dirty) await saveCameras(saved, picks)
      await onSaved()
    })

  return (
    <StepLayout
      title="Cameras"
      lead="Wave a hand in front of each camera to see which it is, then select where it is on the robot."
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
      <div className="flex justify-end">
        <Button variant="ghost" size="sm" onClick={lookAgain} disabled={devices === null}>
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
        <p className="text-sm text-muted">No camera on this machine: plug one in and look again.</p>
      ) : (
        <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1" data-testid="camera-places">
          {picks.map((pick) => (
            <PlaceCard
              key={pick.key}
              pick={pick}
              streamed={streamOf(pick, initial, inSim)}
              locations={pick.device === '' ? locations.filter((location) => location.link === pick.link) : locations}
              onPlace={(location) => place(pick, location)}
              onMode={(mode) => setChanges((was) => ({ ...was, [pick.key]: { ...was[pick.key], mode } }))}
            />
          ))}
        </div>
      )}
      <ErrorNote error={action.error} />
    </StepLayout>
  )
}

/** One camera: what it sees, live, where it is, and the resolution and rate it streams at. */
function PlaceCard({
  pick,
  streamed,
  locations,
  onPlace,
  onMode,
}: {
  pick: CameraPick
  streamed: string | null
  locations: CameraLocation[]
  onPlace: (location: Pick<CameraLocation, 'link' | 'role'> | null) => void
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
    >
      {streamed === null ? (
        <span className="flex aspect-video items-center justify-center rounded-lg bg-ink text-sm text-faint">
          <CameraOff className="mr-2 size-5" />
          {pick.device === '' ? 'The sim shows it once you continue' : 'Not plugged in'}
        </span>
      ) : (
        <CameraView camera={streamed} label={what} rate={PREVIEW_RATE_HZ} className="aspect-video" />
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <LocationPicker
          label={`Where ${what} is`}
          locations={locations}
          value={pick.included ? locationKeyOf(pick) : null}
          unused
          onChange={onPlace}
        />
        {pick.device !== '' && pick.plugged && <ModePicker device={pick.device} mode={pick.mode} onChange={onMode} />}
      </div>
    </div>
  )
}

/**
 * What a pick is streamed by: a device on this box by its path, which reads through the workcell's camera on it when
 * that is open; one the sim renders by the name the workcell saved it under; `null` for one with neither.
 */
function streamOf(pick: CameraPick, initial: CameraPick[], inSim: boolean): string | null {
  const saved = initial.find((was) => was.key === pick.key && was.included)
  if (inSim && saved !== undefined) return saved.name
  return pick.device !== '' && pick.plugged ? pick.device : null
}

/** Why the cameras cannot be saved as placed: two at one location, or a name used twice; `null` when they can be. */
function placeProblem(picks: CameraPick[], locations: CameraLocation[]): string | null {
  const at = picks.filter((pick) => pick.included).map(locationKeyOf)
  const twice = at.find((key, index) => at.indexOf(key) !== index)
  if (twice !== undefined) {
    const label = locations.find((location) => location.key === twice)?.label ?? twice
    return `Two cameras are at ${label}: each location takes one camera.`
  }
  return namesProblem(picks)
}
