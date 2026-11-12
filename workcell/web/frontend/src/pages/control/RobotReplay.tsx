import { LoaderCircle, Play, Square, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'

import { ApiError, call, client, type Schemas } from '@/api/client'
import { useRobot } from '@/api/robot'
import { useTopic } from '@/api/stream'
import { driverStatusOf, episodeLabel, type EpisodeReplayStatus } from '@/api/teleop'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Dialog, DialogContent } from '@/components/ui/Dialog'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

import { clockText } from './time'

type Mode = Schemas['ReplayMode']
type Overrides = Schemas['ReplayOverrides']

// How often the replay's progress is read while the dialog shows it.
const DRIVER_RATE_HZ = 5

const MODES: { id: Mode; label: string; description: string }[] = [
  {
    id: 'joint_angles',
    label: 'Joint angles',
    description: 'Where every joint was, tracked as recorded: what the arms did, a hand pushing one included',
  },
  {
    id: 'commands',
    label: 'Commands',
    description: 'What the arms were asked, resent to the same controller under today’s gains and IK',
  },
  {
    id: 'drive_commands',
    label: 'Drive commands',
    description: 'What the motors were told, gains and torques included, with today’s limits still on',
  },
]
const SPEEDS = [0.25, 0.5, 1]
const OVERRIDES: { id: Overrides; label: string }[] = [
  { id: 'apply', label: 'As recorded' },
  { id: 'ignore', label: 'Today’s settings' },
]

/** A row of choices, one pressed. */
function Choices<T extends string | number>({
  label,
  choices,
  value,
  onChange,
}: {
  label: string
  choices: { id: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className="flex flex-col gap-1.5" role="group" aria-label={label}>
      <span className="text-sm font-semibold">{label}</span>
      <div className="flex gap-1.5">
        {choices.map((choice) => (
          <Button
            key={choice.id}
            size="sm"
            variant={choice.id === value ? 'dark' : 'quiet'}
            aria-pressed={choice.id === value}
            className="flex-1"
            onClick={() => onChange(choice.id)}
          >
            {choice.label}
          </Button>
        ))}
      </div>
    </div>
  )
}

/**
 * The episode played on the robot again: the mode, the speed and, for commands, whose settings; then a check of what
 * will happen, a different physical robot among it, before anything moves; then the replay, its progress and Stop.
 * The e-stop stops it as it stops any driver, and the record button records it as anything else.
 */
export function RobotReplay({ episode }: { episode: Schemas['Episode'] }) {
  const robot = useRobot()
  const driver = driverStatusOf(useTopic('driver', DRIVER_RATE_HZ)?.data)
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<Mode>('joint_angles')
  const [speed, setSpeed] = useState(0.5)
  const [overrides, setOverrides] = useState<Overrides>('apply')
  const [checked, setChecked] = useState<Schemas['ReplayCheck'] | null>(null)
  const action = useAction()
  const options = { session: episode.session, index: episode.index, mode, speed, overrides }
  const replay =
    driver?.kind === 'episode_replay' &&
    driver.status.session === episode.session &&
    driver.status.index === episode.index
      ? driver.status
      : null
  const busy = action.pending !== null
  const up = robot?.phase === 'up'
  // A replay that played to its end is done: detached, which holds the arms where they are as the replay did, and its
  // dialog closed, so nobody has to stop it.
  const ended = replay?.phase === 'holding' && replay.error === null
  useEffect(() => {
    if (!ended) return
    void call(client.DELETE('/api/v1/driver'))
      .catch(() => undefined)
      .finally(() => setOpen(false))
  }, [ended])

  // A choice changed is checked again before anything moves.
  const choose =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value)
      setChecked(null)
    }
  const check = () =>
    action.run('check', async () =>
      setChecked(await call(client.POST('/api/v1/driver/replay-check', { body: options })))
    )
  const start = () =>
    action.run('start', async () => {
      // Checked again first, so a replay refused since leaves the driver driving now attached.
      const again = await call(client.POST('/api/v1/driver/replay-check', { body: options }))
      if (again.refusals.length > 0) {
        setChecked(again)
        return
      }
      // The check's plan said so: the driver driving now is detached, and Activate attaches it again after Stop.
      await call(client.DELETE('/api/v1/driver')).catch((error: unknown) => {
        if (!(error instanceof ApiError && error.code === 'no_driver')) throw error
      })
      await call(client.PUT('/api/v1/driver', { body: { name: 'episode_replay', options } }))
      setChecked(null)
    })
  const stop = () => action.run('stop', () => call(client.DELETE('/api/v1/driver')))

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant="quiet" disabled={!up && replay === null} onClick={() => setOpen(true)}>
        <Play className="size-4" />
        Replay on robot
      </Button>
      {open && (
        <DialogContent
          title={`Replay episode ${episodeLabel(episode.index)} on the robot`}
          description="The arms ease to where it began, play it, and hold where it ended."
          className="max-w-140"
        >
          {replay !== null ? (
            <Progress replay={replay} />
          ) : (
            <>
              <div className="flex flex-col gap-1.5" role="group" aria-label="What to replay">
                <span className="text-sm font-semibold">What to replay</span>
                {MODES.map((one) => (
                  <button
                    key={one.id}
                    type="button"
                    aria-pressed={one.id === mode}
                    onClick={() => choose(setMode)(one.id)}
                    className={cn(
                      'flex cursor-pointer flex-col items-start rounded-md border px-3 py-2 text-left',
                      one.id === mode ? 'border-ink bg-surface' : 'border-line-strong bg-card hover:bg-surface'
                    )}
                  >
                    <span className="text-[15px] font-semibold">{one.label}</span>
                    <span className="text-sm text-muted">{one.description}</span>
                  </button>
                ))}
              </div>
              <Choices
                label="Speed"
                choices={SPEEDS.map((one) => ({ id: one, label: `${one}x` }))}
                value={speed}
                onChange={choose(setSpeed)}
              />
              {mode === 'commands' && (
                <Choices
                  label="Gains and IK the commands carried"
                  choices={OVERRIDES}
                  value={overrides}
                  onChange={choose(setOverrides)}
                />
              )}
              {checked !== null && <Checked checked={checked} />}
            </>
          )}
          <ErrorNote error={action.error} />
          <div className="flex justify-end gap-2.5">
            {replay !== null ? (
              <Button variant="dark" disabled={busy} onClick={() => void stop()}>
                {action.pending === 'stop' ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <Square className="fill-current" />
                )}
                Stop the replay
              </Button>
            ) : checked === null ? (
              <Button variant="dark" disabled={busy || !up} onClick={() => void check()}>
                {action.pending === 'check' && <LoaderCircle className="animate-spin" />}
                Check
              </Button>
            ) : (
              <Button variant="primary" disabled={busy || checked.refusals.length > 0} onClick={() => void start()}>
                {action.pending === 'start' ? <LoaderCircle className="animate-spin" /> : <Play />}
                Replay on robot
              </Button>
            )}
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}

/** What the check found: the plan, then what is worth a look, then what holds it up. */
function Checked({ checked }: { checked: Schemas['ReplayCheck'] }) {
  return (
    <div className="flex flex-col gap-2 rounded-md bg-surface p-3 text-[15px]" data-testid="replay-check">
      {checked.plan && <p>{checked.plan}</p>}
      {checked.warnings.map((warning) => (
        <p key={warning} className="flex items-start gap-2 text-warn">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          {warning}
        </p>
      ))}
      {checked.refusals.map((refusal) => (
        <p key={refusal} className="font-semibold text-bad-ink">
          {refusal}
        </p>
      ))}
    </div>
  )
}

/** The replay under way: where along it is, as a bar over the episode's own time. */
function Progress({ replay }: { replay: EpisodeReplayStatus }) {
  const share = replay.episode_s === null ? 0 : Math.min(1, replay.episode_s / (replay.duration_s || 1))
  const said = {
    approaching: 'Easing the arms to where the episode began',
    playing: `Playing at ${replay.speed}x`,
    holding: 'Played: holding where it ended',
    interrupted: 'The arms were moved under it: holding there',
  }[replay.phase ?? 'approaching']
  return (
    <div className="flex flex-col gap-2" data-testid="replay-progress">
      <div className="flex items-baseline justify-between text-[15px]">
        <span className="font-semibold">{replay.error ?? said}</span>
        <span className="font-mono">
          {clockText(replay.episode_s ?? 0)} / {clockText(replay.duration_s)}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface">
        <div className="h-full bg-accent" style={{ width: `${share * 100}%` }} />
      </div>
    </div>
  )
}
