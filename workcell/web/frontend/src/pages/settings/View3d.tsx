import { Camera } from 'lucide-react'
import { useCallback, type ReactNode } from 'react'

import { call, client } from '@/api/client'
import { ErrorNote } from '@/components/ErrorNote'
import { Card, CardLabel } from '@/components/ui/Card'
import { Switch } from '@/components/ui/Switch'
import { useHealth } from '@/health/context'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

import { useLoaded } from '../robot-info/data'
import { FramePicker } from '../robot-info/FramePicker'
import { frustumCameras, OVERLAYS, type Overlay } from '../robot-info/layers'
import { TINT_LABELS, tintsOffered, type Tint } from '../robot-info/tint'

const loadPreferences = () => call(client.GET('/api/v1/preferences'))

const TINT_SUMMARIES: Record<Tint, string> = {
  off: 'Off: every link keeps its own color',
  torque: 'Torque: links redden as their motor pushes harder',
  temperature: 'Temperature: links redden as their motor heats up',
  limits: 'Joint limits: links redden near the end of their travel',
}

const TINT_HELP: Record<Tint, string> = {
  off: 'Turn on a tint to see, at a glance, which motor is nearest its limit.',
  torque: 'Its own color at rest, fully red at the torque its motor’s model is rated to.',
  temperature:
    'Its own color at room temperature, fully red at the winding cutoff its drive faults at, read off the drive when the robot is activated. The sim reports no temperatures.',
  limits: 'Its own color through most of the travel, reddening over the last 15% toward either end.',
}

// What each overlay shows, at more length than the 3D view's own panel has room for.
const OVERLAY_HELP: Record<Overlay, string> = {
  view_target_ghost:
    'A translucent copy of the arms where the active controller tells them to go. Where it parts from the robot, the arms lag their command.',
  view_clamp_flash: 'A joint glows orange while a limit holds it back: why an arm sticks.',
  view_gripper_trails: 'A fading line behind each gripper, through where it has been over the last 3 seconds.',
  view_reach_envelope: 'Dots on the edge of where each gripper can reach, minus any keep-out box.',
}

/** What the page's 3D views draw: over the robot on Robot info, and an episode's recorded pose in Inspect. */
export function View3d() {
  const preferences = useLoaded(loadPreferences)
  const action = useAction()
  const tint = preferences.value?.view_tint ?? 'off'
  const frustums = preferences.value?.view_frustums ?? {}
  const { glance } = useHealth()
  const cameras = frustumCameras(glance.saved)
  const replay = preferences.value?.view_episode_replay_3d ?? true
  const { reload } = preferences
  const set = useCallback(
    (preference: Overlay | 'view_episode_replay_3d', next: boolean) =>
      action.run(preference, async () => {
        await call(client.PATCH('/api/v1/preferences', { body: { [preference]: next } }))
        reload()
      }),
    [action, reload]
  )
  const setTint = (next: Tint) =>
    action.run('view_tint', async () => {
      await call(client.PATCH('/api/v1/preferences', { body: { view_tint: next } }))
      reload()
    })
  const setFrustum = (camera: string, next: boolean) =>
    action.run(`frustum:${camera}`, async () => {
      await call(client.PATCH('/api/v1/preferences', { body: { view_frustums: { [camera]: next } } }))
      reload()
    })
  const disabled = preferences.value === undefined || action.pending !== null

  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-4">
        <div className="flex flex-col gap-1">
          <CardLabel>Tint links by</CardLabel>
          <span className="text-[17px] font-semibold">{TINT_SUMMARIES[tint]}</span>
          <p className="max-w-150 text-sm leading-5 text-muted">{TINT_HELP[tint]}</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tint links by">
            {tintsOffered(glance.robot?.sim === true, tint).map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={option === tint}
                disabled={disabled}
                onClick={() => void setTint(option)}
                className={cn(
                  'flex h-11 cursor-pointer items-center rounded-sm px-3.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40',
                  option === tint ? 'bg-ink text-white' : 'bg-surface text-ink hover:bg-surface-2'
                )}
              >
                {TINT_LABELS[option]}
              </button>
            ))}
          </div>
          {tint !== 'off' && (
            <div className="flex items-center gap-2 text-xs text-muted" aria-hidden>
              <span>Own color</span>
              <span className="h-2 w-24 rounded-full bg-linear-to-r from-[#7f7f7b] to-[#e02424]" />
              <span>At the limit</span>
            </div>
          )}
        </div>
      </Card>
      <Card className="gap-0 p-0">
        <CardLabel className="px-5 pt-5 pb-1">Drawn over the robot</CardLabel>
        {OVERLAYS.map(({ key, label, icon: Icon, swatch }, index) => (
          <div key={key} className={cn('flex items-start gap-4 p-5', index > 0 && 'border-t border-line')}>
            <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-md', swatch)}>
              <Icon className="size-4.5" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="font-semibold">{label}</span>
              <p className="max-w-150 text-sm leading-5 text-muted">{OVERLAY_HELP[key]}</p>
            </div>
            <Switch
              checked={preferences.value?.[key] ?? false}
              disabled={disabled}
              onCheckedChange={(next) => void set(key, next)}
              aria-label={label}
            />
          </div>
        ))}
      </Card>
      <Card className="gap-3">
        <CardLabel>Coordinate frames</CardLabel>
        <FramePicker />
      </Card>
      <Card className="gap-0 p-0">
        <div className="flex flex-col gap-1 px-5 pt-5 pb-3">
          <CardLabel>Camera views</CardLabel>
          <p className="max-w-150 text-sm leading-5 text-muted">
            What each camera on the robot sees, drawn as a pyramid with its live image at the end.
          </p>
        </div>
        {cameras.length === 0 && (
          <span className="border-t border-line p-5 text-sm text-muted">
            No camera of the workcell rides on a robot link.
          </span>
        )}
        {cameras.map((camera) => (
          <div key={camera} className="flex items-center gap-4 border-t border-line px-5 py-4">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-[#2f6fb0]/12 text-[#2f6fb0]">
              <Camera className="size-4.5" />
            </span>
            <span className="flex-1 font-semibold">{camera}</span>
            <Switch
              checked={frustums[camera] !== false}
              disabled={disabled}
              onCheckedChange={(next) => void setFrustum(camera, next)}
              aria-label={`${camera} view`}
            />
          </div>
        ))}
      </Card>
      <ViewSwitch
        label="Episode replay"
        summary={replay ? 'On: Inspect draws the arms as they were recorded' : 'Off: Inspect shows the cameras alone'}
        checked={replay}
        disabled={disabled}
        onChange={(next) => void set('view_episode_replay_3d', next)}
      >
        Inspect poses the robot in 3D from the episode&rsquo;s measured joints at the time on the scrubber, beside its
        camera. Nothing moves on the robot.
      </ViewSwitch>
      <ErrorNote error={preferences.error ?? action.error} />
    </div>
  )
}

function ViewSwitch({
  label,
  summary,
  checked,
  disabled,
  onChange,
  children,
}: {
  label: string
  summary: string
  checked: boolean
  disabled: boolean
  onChange: (next: boolean) => void
  children: ReactNode
}) {
  return (
    <Card className="gap-3">
      <div className="flex items-start justify-between gap-6">
        <div className="flex flex-col gap-1">
          <CardLabel>{label}</CardLabel>
          <span className="text-[17px] font-semibold">{summary}</span>
          <p className="max-w-150 text-sm leading-5 text-muted">{children}</p>
        </div>
        <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} aria-label={label} />
      </div>
    </Card>
  )
}
