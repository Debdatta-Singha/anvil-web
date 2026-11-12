import { Check, Circle, Gamepad2, LoaderCircle, Video, X } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'

import { call, client, type RobotStatus, type Schemas } from '@/api/client'
import { useEvents, type StreamEvent } from '@/api/stream'
import { parseBinding, buttonLabel, episodeLabel, type EpisodeReplayStatus } from '@/api/teleop'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { useAction } from '@/lib/useAction'
import { cn, sentence } from '@/lib/utils'

import { SessionMenu } from '../TeleopSessions'
import { CameraStage } from './CameraStage'
import { DriverSwitch } from './DriverSwitch'
import { Episodes } from './Episodes'
import { Engage } from './Engage'
import { GlovesPanel } from './GlovesPanel'
import type { Glance } from './glance'
import { KeyboardDrive } from './KeyboardDrive'
import { QuestControllers } from './QuestControllers'
import { RemoteHelp } from './RemoteHelp'
import { SwapArms } from './SwapArms'
import { clockText } from './time'

/** The robot is up for teleop: a recording or a home may start. */
function isUp(robot: RobotStatus | undefined): boolean {
  return robot?.phase === 'up' || robot?.phase === 'homing'
}

/** The views Teleop has under the keyboard on the hardware: the robot it drives, or the cameras. */
const STAGES = [
  { id: 'drive', label: 'Drive', Icon: Gamepad2 },
  { id: 'cameras', label: 'Cameras', Icon: Video },
] as const

/** Teleop: the cameras, or under the keyboard on the hardware the robot it drives as a view of its own beside them, and
 *  the session, the record button and its episodes beside. In the sim the robot is driven on the Sim tab, so Teleop is
 *  the cameras alone. In full screen, the view chosen alone. */
export function TeleopTab({
  glance,
  onRestart,
  fullscreen,
  idle,
}: {
  glance: Glance
  onRestart: () => void
  fullscreen: boolean
  idle: boolean
}) {
  const [stage, setStage] = useState<(typeof STAGES)[number]['id']>('drive')
  const keyboard = glance.mode?.control === 'keyboard' && glance.robot?.sim !== true
  if (fullscreen) {
    return keyboard && stage === 'drive' ? (
      <KeyboardDrive glance={glance} fullscreen />
    ) : (
      <CameraStage glance={glance} fullscreen idle={idle} />
    )
  }
  return (
    // Side by side, each column fits the height left and scrolls its own; stacked, on a phone, each keeps its own
    // height and the page scrolls, or the view would shrink to nothing under the session panel.
    <div className="flex shrink-0 flex-col gap-3 md:min-h-0 md:flex-1 md:shrink md:flex-row">
      <div className="flex min-w-0 flex-col gap-2.5 md:min-h-0 md:flex-1">
        {keyboard && (
          <div role="tablist" aria-label="View" className="flex shrink-0 gap-1 self-start rounded-md bg-surface p-1">
            {STAGES.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={id === stage}
                onClick={() => setStage(id)}
                className={cn(
                  'flex h-9 cursor-pointer items-center gap-2 rounded-[11px] px-3.5 text-sm whitespace-nowrap [&_svg]:size-4',
                  id === stage ? 'bg-ink font-semibold text-white' : 'font-medium hover:bg-surface-2'
                )}
              >
                <Icon />
                {label}
              </button>
            ))}
          </div>
        )}
        {keyboard && stage === 'drive' ? <KeyboardDrive glance={glance} /> : <CameraStage glance={glance} />}
      </div>
      <TeleopAside glance={glance} onRestart={onRestart} />
    </div>
  )
}

/** Beside a view of the robot: the session, the record button and its episodes, and what drives the robot; `children`
 *  right under the record button. */
export function TeleopAside({
  glance,
  onRestart,
  children,
}: {
  glance: Glance
  onRestart: () => void
  children?: ReactNode
}) {
  const action = useAction()
  const isRecording = glance.recording?.recording === true
  return (
    <aside className="flex min-h-0 w-full shrink-0 flex-col gap-2.5 md:w-80">
      <SessionMenu sessions={glance.sessions} recording={isRecording} action={action} />
      <RecordButton glance={glance} action={action} />
      {children}
      <DriverSwitch glance={glance} />
      <Hint glance={glance} />
      {glance.driver?.kind === 'leader_follower' && <Engage />}
      {glance.mode?.control === 'quest' && <QuestControllers />}
      <GlovesPanel />
      <ErrorNote error={action.error ?? glance.sessions.error} />
      {glance.recording?.error && <ErrorNote error={new Error(sentence(glance.recording.error))} />}
      <Episodes glance={glance} />
      <SwapArms glance={glance} onRestart={onRestart} />
    </aside>
  )
}

/** How the operator says an episode went as they stop it, and how each button shows it. */
const OUTCOMES = [
  { outcome: 'success', label: 'Success', title: 'Stop recording: the task was done', Icon: Check },
  { outcome: 'failure', label: 'Failure', title: 'Stop recording: the task was not done', Icon: X },
] as const

/** Start recording, one big button; while recording, two in its place that stop it and say how it went, so every
 *  episode stopped here is labeled and a failed one is kept rather than discarded. Its state is the backend's, never
 *  this page's. */
function RecordButton({ glance, action }: { glance: Glance; action: ReturnType<typeof useAction> }) {
  const isRecording = glance.recording?.recording === true
  const busy = action.pending !== null
  if (isRecording) {
    return (
      <div className="flex shrink-0 gap-2.5">
        {OUTCOMES.map(({ outcome, label, title, Icon }) => (
          <Button
            key={outcome}
            variant="dark"
            title={title}
            className="h-21 flex-1 rounded-lg text-[21px] [&_svg]:size-6"
            disabled={busy}
            onClick={() =>
              action.run(outcome, () => call(client.DELETE('/api/v1/recording', { body: { discard: false, outcome } })))
            }
          >
            {action.pending === outcome ? <LoaderCircle className="animate-spin" /> : <Icon />}
            {label}
          </Button>
        ))}
      </div>
    )
  }
  // A start answers before the episode is open; until it is, the backend says it is starting.
  const starting = action.pending === 'start' || glance.recording?.starting === true
  return (
    <Button
      variant="primary"
      className="h-21 shrink-0 rounded-lg text-[21px] [&_svg]:size-6"
      disabled={busy || starting || !isUp(glance.robot)}
      onClick={() => action.run('start', () => call(client.POST('/api/v1/recording', { body: {} })))}
    >
      {starting ? <LoaderCircle className="animate-spin" /> : <Circle className="fill-ink" />}
      Start recording
    </Button>
  )
}

/** The Quest's configuration, the attached driver's or the next attach's, read again when a driver comes or goes;
 * `null` while `read` is false. */
function useQuestConfig(read: boolean): Schemas['QuestConfigView'] | null {
  const [view, setView] = useState<Schemas['QuestConfigView'] | null>(null)
  const reload = useCallback(() => {
    if (!read) return
    call(client.GET('/api/v1/quest/config')).then(setView, () => setView(null))
  }, [read])
  useEffect(reload, [reload])
  useEvents(
    useCallback(
      (event: StreamEvent) => {
        if (event.kind === 'driver' || event.kind === 'settings') reload()
      },
      [reload]
    )
  )
  return read ? view : null
}

// What the hint calls the bindings that drive a recording, in the order it says them.
const HINTED: [string, string][] = [
  ['record_start', 'start'],
  ['record_stop', 'stop'],
  ['mark_success', 'success'],
  ['mark_failure', 'failure'],
  ['rehome', 'home pose'],
]

// How long what a headset button did to an episode stays said in place of the hint.
const SAID_MS = 6000

/** What the last headset button did to an episode, or why a headset button was refused, for a few seconds. */
function useHeadsetSaid(): StreamEvent | null {
  const [said, setSaid] = useState<StreamEvent | null>(null)
  useEvents(
    useCallback((event: StreamEvent) => {
      if (event.kind === 'headset' || event.kind === 'refused') setSaid(event)
    }, [])
  )
  useEffect(() => {
    if (said === null) return
    const timer = setTimeout(() => setSaid(null), SAID_MS)
    return () => clearTimeout(timer)
  }, [said])
  return said
}

/** Under the button: what a headset button just did, else what else starts and stops an episode, as the Quest's
 *  bindings have it, or why it cannot yet. */
function Hint({ glance }: { glance: Glance }) {
  const questConfig = useQuestConfig(glance.mode?.control === 'quest')
  const said = useHeadsetSaid()
  if (said !== null) {
    return (
      <span
        role="status"
        className={cn(
          'rounded-sm px-2 py-1 text-center text-[13px] font-semibold',
          said.kind === 'refused' ? 'bg-warn-bg text-warn' : 'bg-ok-bg text-ok-ink'
        )}
      >
        Quest: {sentence(said.message)}
      </span>
    )
  }
  // Before Activate too: the program can be written while the robot is down.
  if (glance.mode?.control === 'remote' && glance.driver?.kind !== 'episode_replay') {
    return (
      <RemoteHelp
        controller={glance.mode.remote ?? 'ee_pose'}
        status={glance.driver?.kind === 'remote' ? glance.driver.status : null}
      />
    )
  }
  let text: string
  if (!isUp(glance.robot)) text = 'Activate the robot to record'
  else if (glance.driver === null) return null
  else if (glance.driver.kind === 'episode_replay') text = replayText(glance.driver.status)
  else if (glance.driver?.kind === 'leader_follower') return null
  else if (glance.mode?.control === 'keyboard') {
    text = `The controls and the keys on ${glance.robot?.sim ? 'Sim' : 'Drive'} move the arms`
  } else {
    const bindings = (questConfig?.config.bindings ?? {}) as Record<string, string>
    const holds = (questConfig?.config.holds ?? {}) as Record<string, string>
    const said = HINTED.flatMap(([verb, what]) =>
      [
        ...Object.entries(bindings).map(([button, binding]): [string, string] => [buttonLabel(button), binding]),
        ...Object.entries(holds).map(([button, binding]): [string, string] => [`hold ${buttonLabel(button)}`, binding]),
      ]
        .filter(([, binding]) => parseBinding(binding).verb === verb)
        .map(([pressed]) => `${pressed} ${what}`)
    )
    text = said.length > 0 ? `Quest: ${said.join(' · ')}` : 'No Quest button records: use the button above'
  }
  return <span className="px-1 text-center text-[13px] text-muted">{text}</span>
}

/** Where an episode replaying on the robot is, in a line. */
function replayText(replay: EpisodeReplayStatus): string {
  const episode = `Episode ${episodeLabel(replay.index)}`
  if (replay.error !== null) return `${episode} stopped: ${replay.error}`
  if (replay.phase === 'interrupted') return `${episode}: the arms were moved under the replay, which holds there`
  if (replay.phase === 'holding') return `${episode} replayed: holding where it ended. Stop the replay to drive again`
  if (replay.phase === 'playing' && replay.episode_s !== null) {
    return `Replaying episode ${episodeLabel(replay.index)} at ${replay.speed}x: ${clockText(replay.episode_s)} of ${clockText(replay.duration_s)}`
  }
  return `${episode}: easing the arms to where it began`
}
