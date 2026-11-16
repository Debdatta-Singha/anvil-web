import { CameraOff, Check, ChevronDown, Maximize2, Plus, RefreshCw, Save, Undo2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { defaultMode, type CameraConfig, type WorkcellWire } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/Dialog'
import { Spinner } from '@/components/ui/Spinner'
import { useHealth } from '@/health/context'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

import { CameraFocus } from '../setup/CameraFocus'
import { CameraControls } from './CameraControls'
import {
  cameraLocations,
  initialPicks,
  locationKeyOf,
  namesProblem,
  saveCameras,
  type CameraLocation,
  type CameraPick,
} from './cameraPicks'
import { Empty } from './Tuning'

type Mode = Schemas['Mode']

const modeKey = (mode: Mode) => `${mode.width_px}x${mode.height_px}@${mode.fps}`
const modeLabel = (mode: Mode) => `${mode.width_px} × ${mode.height_px} · ${mode.fps} fps`

/** Settings › Cameras: which cameras and their focus, once a workcell is saved. */
export function Cameras({ saved, onSaved }: { saved: WorkcellWire | null | undefined; onSaved: () => unknown }) {
  if (saved === null) {
    return <Empty title="No workcell chosen yet" line="Pick the robot and how you drive it under Arms." />
  }
  if (saved === undefined) return <p className="px-1 text-muted">Reading the saved workcell…</p>
  return <CameraSetup saved={saved} onSaved={onSaved} />
}

/**
 * Every part of the workcell's cameras in one place: which of the box's they are, then each one's lens focused. Focus
 * starts again whenever the saved cameras change, so it shows what was just saved.
 */
export function CameraSetup({ saved, onSaved }: { saved: WorkcellWire; onSaved: () => unknown }) {
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-muted">Cameras in the workcell</h3>
        <CameraEditor saved={saved} onSaved={onSaved} />
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-muted">Focus</h3>
        <CameraFocus key={JSON.stringify(saved.cameras)} />
      </section>
    </div>
  )
}

/**
 * Which of this box's cameras are the workcell's and how each is set up: the workcell's first, each with a frame of
 * what it sees, its name and where it is, its mode and own settings under More, and its X; below them every other camera on
 * the box, with Add bringing one up. Saved into the workcell together, which the cameras open follow at once.
 */
export function CameraEditor({ saved, onSaved }: { saved: WorkcellWire; onSaved: () => unknown }) {
  const savedCameras = useMemo(() => saved.cameras as CameraConfig[], [saved])
  const [devices, setDevices] = useState<Schemas['VideoDevice'][] | null>(null)
  // The robot's camera links, which a camera rides on; in the sim each is a camera on its own, on no device.
  const [links, setLinks] = useState<string[]>([])
  const [lenses, setLenses] = useState<Schemas['LensFov'][]>([])
  const inSim = useHealth().glance.sim === true
  // Someone's changes to each device, over the workcell's cameras they were made over: saving it, they give way once it
  // is read back. Kept by device, so looking again shows a camera plugged in since on top of them.
  const [edits, setEdits] = useState<{ over: CameraConfig[]; changes: Record<string, Partial<CameraPick>> } | null>(
    null
  )
  const [savedNote, setSavedNote] = useState(false)
  const action = useAction()

  const readDevices = useCallback(() => {
    call(client.GET('/api/v1/cameras/devices')).then(setDevices, () => setDevices([]))
    call(client.GET('/api/v1/workcell/camera-links')).then(setLinks, () => setLinks([]))
    call(client.GET('/api/v1/workcell/lenses')).then(setLenses, () => setLenses([]))
  }, [])
  const lookForDevices = () => {
    setDevices(null)
    readDevices()
  }
  useEffect(readDevices, [readDevices])

  const initial = useMemo(
    () => (devices === null ? [] : initialPicks(devices, savedCameras, inSim ? links : [])),
    [devices, savedCameras, inSim, links]
  )
  const changes = edits?.over === savedCameras ? edits.changes : {}
  const picks = initial.map((pick) => ({ ...pick, ...changes[pick.key] }))
  const dirty = JSON.stringify(picks) !== JSON.stringify(initial)
  const inWorkcell = picks.filter((pick) => pick.included)
  const detected = picks.filter((pick) => !pick.included)
  const problem = namesProblem(picks)
  const change = (key: string, pick: Partial<CameraPick>) => {
    setSavedNote(false)
    setEdits({ over: savedCameras, changes: { ...changes, [key]: { ...changes[key], ...pick } } })
  }

  const save = () =>
    action.run('save', async () => {
      await saveCameras(saved, picks)
      setEdits(null)
      await onSaved()
      setSavedNote(true)
    })

  return (
    <section className="flex flex-col gap-3" data-testid="camera-editor">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-160 text-[13px] leading-[18px] text-muted">
          The workcell&apos;s cameras, then every other camera on this machine: Add brings one into the workcell, X
          takes it out. Name each; the scene camera is the big one on Teleop, wrist cameras the small ones. A change
          applies at once where the cameras are open.
        </p>
        <Button variant="ghost" size="sm" onClick={lookForDevices} disabled={devices === null}>
          <RefreshCw className="size-4" />
          Look again
        </Button>
      </div>
      {devices === null ? (
        <p className="flex items-center gap-2 text-sm text-muted">
          <Spinner className="size-4" />
          Looking for cameras…
        </p>
      ) : (
        <>
          <h4 className="text-[13px] font-semibold text-muted">In the workcell</h4>
          {inWorkcell.length === 0 ? (
            <p className="text-sm text-muted">No camera in the workcell yet: add one from those below.</p>
          ) : (
            <div className="flex flex-col divide-y divide-line rounded-md border border-line bg-card">
              {inWorkcell.map((pick) => (
                <PickRow
                  key={pick.key}
                  pick={pick}
                  links={links}
                  lenses={lenses}
                  onChange={(next) => change(pick.key, next)}
                />
              ))}
            </div>
          )}
          <h4 className="mt-2 text-[13px] font-semibold text-muted">Other cameras on this machine</h4>
          {detected.length === 0 ? (
            <p className="text-sm text-muted">
              {picks.length === 0
                ? 'No camera on this machine: plug one in and look again.'
                : 'None: every camera is in.'}
            </p>
          ) : (
            <div className="flex flex-col divide-y divide-line rounded-md border border-line bg-card">
              {detected.map((pick) => (
                <DetectedRow key={pick.key} pick={pick} onAdd={() => change(pick.key, { included: true })} />
              ))}
            </div>
          )}
        </>
      )}
      <div className="flex flex-wrap items-center justify-end gap-3">
        {problem && dirty && <span className="mr-auto text-sm text-bad-ink">{problem}</span>}
        {savedNote && !dirty && (
          <span className="mr-auto flex items-center gap-1.5 text-sm font-medium text-ok-ink">
            <Check className="size-4" />
            Saved to the workcell.
          </span>
        )}
        <Button variant="quiet" size="sm" disabled={!dirty || action.pending !== null} onClick={() => setEdits(null)}>
          <Undo2 className="size-4" />
          Discard
        </Button>
        <Button
          variant="dark"
          size="sm"
          disabled={!dirty || problem !== null || action.pending !== null}
          onClick={save}
        >
          {action.pending === 'save' ? <Spinner className="size-4" /> : <Save className="size-4" />}
          Save cameras to the workcell
        </Button>
      </div>
      <ErrorNote error={action.error} />
    </section>
  )
}

/** A camera on the box that is not the workcell's: what it sees, what it is, and Add. */
function DetectedRow({ pick, onAdd }: { pick: CameraPick; onAdd: () => void }) {
  const label =
    pick.device === '' ? `${pick.link}, rendered by the sim` : (pick.deviceName?.replace(/:$/, '') ?? pick.device)
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
      <Preview device={pick.device} name={pick.name} plugged={pick.plugged} />
      <span className="min-w-0 flex-1 truncate text-sm" title={pick.device}>
        {label}
      </span>
      <Button variant="quiet" size="sm" aria-label={`Add ${label}`} onClick={onAdd}>
        <Plus className="size-4" />
        Add
      </Button>
    </div>
  )
}

/**
 * One of the workcell's cameras: what it sees, its name, where it is on the robot and its lens, its mode and settings
 * under More, and its X.
 */
function PickRow({
  pick,
  links,
  lenses,
  onChange,
}: {
  pick: CameraPick
  links: string[]
  lenses: Schemas['LensFov'][]
  onChange: (pick: Partial<CameraPick>) => void
}) {
  const [more, setMore] = useState(false)
  return (
    <div className="flex flex-col gap-2 px-3 py-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Preview device={pick.device} name={pick.name} plugged={pick.plugged} />
        <input
          aria-label={`Name of the camera on ${pick.device !== '' ? pick.device : `${pick.link ?? 'no link'} in the sim`}`}
          className="h-9 w-44 rounded-sm border border-line-strong bg-card px-2 font-mono text-sm"
          value={pick.name}
          onChange={(event) => onChange({ name: event.target.value })}
        />
        <LocationPicker
          label={`Where ${pick.name} is`}
          locations={cameraLocations(links)}
          value={locationKeyOf(pick)}
          onChange={(location) => onChange(location === null ? { included: false } : location)}
        />
        <select
          aria-label={`Lens of ${pick.name}`}
          className="h-9 rounded-sm border border-line-strong bg-card px-2 text-sm"
          value={pick.lens}
          onChange={(event) => onChange({ lens: event.target.value as CameraPick['lens'] })}
        >
          {lenses.map(({ lens, fov_h_deg, fov_v_deg }) => (
            <option key={lens} value={lens}>
              {lensLabel(lens)} lens · {fov_h_deg}° × {fov_v_deg}°
            </option>
          ))}
        </select>
        <span className="min-w-0 flex-1 truncate text-[13px] text-muted" title={pick.device}>
          {pick.device === '' ? 'Rendered by the sim' : (pick.deviceName?.replace(/:$/, '') ?? 'Not plugged in')}
        </span>
        {pick.plugged && (
          <Button variant="ghost" size="sm" aria-expanded={more} onClick={() => setMore(!more)}>
            <ChevronDown className={cn('size-4 transition-transform', !more && '-rotate-90')} />
            More
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Take ${pick.name} out of the workcell`}
          onClick={() => onChange({ included: false })}
        >
          <X className="size-4" />
        </Button>
      </div>
      {more && (
        <div className="flex flex-col gap-2 pl-51">
          <ModePicker device={pick.device} mode={pick.mode} onChange={(mode) => onChange({ mode })} />
          <CameraControls
            device={pick.device}
            saved={pick.controls ?? {}}
            onSaved={(controls) => onChange({ controls })}
          />
        </div>
      )}
    </div>
  )
}

/**
 * Where a camera is on the robot, from the places it can carry one; `onChange` takes `null` for Not used, offered only
 * with `unused`. A location saved before that the robot no longer offers stays listed, so it shows as it is.
 */
export function LocationPicker({
  label,
  locations,
  value,
  unused = false,
  onChange,
}: {
  label: string
  locations: CameraLocation[]
  value: string | null
  unused?: boolean
  onChange: (location: Pick<CameraLocation, 'link' | 'role'> | null) => void
}) {
  const listed = value === null || locations.some((location) => location.key === value)
  return (
    <select
      aria-label={label}
      className="h-9 cursor-pointer rounded-sm border border-line-strong bg-card px-2 text-sm"
      value={value ?? ''}
      onChange={(event) => {
        const picked = locations.find((location) => location.key === event.target.value)
        onChange(picked === undefined ? null : { link: picked.link, role: picked.role })
      }}
    >
      {value === null && !unused && (
        <option value="" disabled>
          Select location
        </option>
      )}
      {unused && <option value="">{value === null ? 'Select location' : 'Not used'}</option>}
      {!listed && <option value={value}>{value}</option>}
      {locations.map((location) => (
        <option key={location.key} value={location.key}>
          {location.label}
        </option>
      ))}
    </select>
  )
}

/** The modes `device` offers, asked when shown; a camera nobody picked a mode for streams its default. */
export function ModePicker({
  device,
  mode,
  onChange,
}: {
  device: string
  mode: Mode | null
  onChange: (mode: Mode) => void
}) {
  const [offered, setOffered] = useState<Mode[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    call(client.GET('/api/v1/cameras/devices/modes', { params: { query: { device } } })).then(setOffered, setError)
  }, [device])
  const shown = mode ?? (offered === null ? null : defaultMode(offered))
  const current = shown === null ? '' : modeKey(shown)
  const listed = offered?.some((candidate) => modeKey(candidate) === current) ?? false
  return (
    <label className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-semibold text-muted">Mode</span>
      <select
        className="h-9 cursor-pointer rounded-sm border border-line-strong bg-card px-2 text-sm"
        value={current}
        disabled={offered === null}
        onChange={(event) => {
          const picked = offered?.find((candidate) => modeKey(candidate) === event.target.value)
          if (picked) onChange(picked)
        }}
      >
        {shown !== null && !listed && <option value={current}>{modeLabel(shown)}</option>}
        {offered?.map((candidate) => (
          <option key={modeKey(candidate)} value={modeKey(candidate)}>
            {modeLabel(candidate)}
          </option>
        ))}
      </select>
      <span className="text-[13px] text-subtle">
        {error !== null
          ? 'The device did not answer, so its modes are unknown'
          : offered === null
            ? 'Asking the device…'
            : shown !== null && !listed
              ? 'The saved mode is not one the device offers'
              : 'Modes the device offers'}
      </span>
    </label>
  )
}

/** One frame of what a device sees, how one camera is told from another before naming it; tapped, shown big. */
function Preview({ device, name, plugged }: { device: string; name: string; plugged: boolean }) {
  const [taken, setTaken] = useState(0)
  const [state, setState] = useState<'loading' | 'shown' | 'failed'>('loading')
  // Why there was no frame, in the backend's words, asked again once the image would not load.
  const [why, setWhy] = useState<string | null>(null)
  const frame = `/api/v1/cameras/devices/frame?device=${encodeURIComponent(device)}&taken=${taken}`
  const box = 'relative flex h-36 w-48 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-ink'
  const takeAnother = () => {
    setState('loading')
    setTaken((count) => count + 1)
  }
  if (!plugged) {
    return (
      <span className={cn(box, 'text-faint')}>
        <CameraOff className="size-5" />
      </span>
    )
  }
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button type="button" aria-label={`Show ${device} bigger`} className={cn(box, 'group cursor-zoom-in')}>
          <img
            src={frame}
            alt=""
            className={cn('size-full object-cover', state !== 'shown' && 'invisible')}
            onLoad={() => setState('shown')}
            onError={() => {
              setState('failed')
              setWhy(null)
              fetch(frame).then(
                async (response) => setWhy(((await response.json()) as { message?: string }).message ?? null),
                () => setWhy('the machine did not answer')
              )
            }}
          />
          {state === 'loading' && <Spinner className="absolute size-5 text-faint" />}
          {state === 'failed' && (
            <span className="absolute px-2 text-center text-[11px] leading-tight text-faint" title={why ?? undefined}>
              No frame{why !== null && ': tap for why'}
            </span>
          )}
          {state === 'shown' && (
            <span className="absolute right-1 bottom-1 rounded-[6px] bg-ink/60 p-1 text-white opacity-0 group-hover:opacity-100">
              <Maximize2 className="size-3.5" />
            </span>
          )}
        </button>
      </DialogTrigger>
      <DialogContent title={name} description={device} className="max-w-5xl">
        <div className="relative flex min-h-60 items-center justify-center overflow-hidden rounded-md bg-ink">
          <img
            src={frame}
            alt={`What ${device} sees`}
            className={cn('max-h-[70dvh] w-full object-contain', state !== 'shown' && 'invisible')}
          />
          {state === 'loading' && <Spinner className="absolute size-6 text-faint" />}
          {state === 'failed' && (
            <span className="absolute px-4 text-center text-sm text-faint">
              No frame from {device}
              {why !== null && `: ${why}`}
            </span>
          )}
        </div>
        <Button variant="quiet" size="md" className="self-end" disabled={state === 'loading'} onClick={takeAnother}>
          <RefreshCw className="size-4" />
          Take another
        </Button>
      </DialogContent>
    </Dialog>
  )
}

/** A lens's name as a person reads it: `pseudo_fisheye` is Pseudo-fisheye. */
function lensLabel(lens: Schemas['Lens']): string {
  const words = lens.replaceAll('_', '-')
  return words.charAt(0).toUpperCase() + words.slice(1)
}
