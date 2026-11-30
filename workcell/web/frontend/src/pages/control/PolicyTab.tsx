import { Send } from 'lucide-react'
import { useState } from 'react'

import { call, client, errorText } from '@/api/client'
import { REMOTE_CONTROLLERS, type RemoteController } from '@/api/workcell'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { cn } from '@/lib/utils'

import { CameraStage } from './CameraStage'
import type { Glance } from './glance'
import { AgentNote, RemoteInstructions, SENDING } from './RemoteHelp'
import { SimCameras, SimWorld } from './SimTab'
import { SimView } from './SimView'
import { TeleopAside } from './TeleopTab'

/**
 * Control while a policy drives: the cameras, or the sim's world while the robot is in the sim, and under them how a
 * program drives the arms, which controller it commands and a box to send one command by hand; beside them, the session
 * and the record button, and in the sim the world's scene and lift, as the Sim tab has them, and the robot's cameras. In
 * full screen, the view alone.
 */
export function PolicyTab({ glance, fullscreen, idle }: { glance: Glance; fullscreen: boolean; idle: boolean }) {
  const sim = glance.robot?.sim === true
  if (fullscreen) {
    return sim ? <SimView glance={glance} fullscreen /> : <CameraStage glance={glance} fullscreen idle={idle} />
  }
  return (
    <div className="flex shrink-0 flex-col gap-2 md:min-h-0 md:flex-1 md:shrink md:flex-row">
      <div className="flex min-w-0 flex-col gap-2 md:min-h-0 md:flex-1 md:overflow-y-auto">
        <div className="flex h-[50vh] min-h-72 shrink-0 flex-col">
          {sim ? <SimView glance={glance} /> : <CameraStage glance={glance} />}
        </div>
        <PolicyConsole glance={glance} />
      </div>
      <TeleopAside glance={glance} below={sim && <SimCameras glance={glance} />}>
        {sim && <SimWorld glance={glance} />}
      </TeleopAside>
    </div>
  )
}

/** How a policy drives the arms: each controller's command shape, and one sent by hand to see it land. Each command
 *  names its own controller, so choosing one here only shows its shape. */
function PolicyConsole({ glance }: { glance: Glance }) {
  const [controller, setController] = useState((glance.robot?.policy?.controller ?? 'ee_pose') as RemoteController)

  return (
    <section className="flex flex-col gap-4 rounded-lg bg-card p-4" data-testid="policy-console">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">Deploy a policy</h2>
        <p className="text-sm text-muted">{SENDING}</p>
        <AgentNote />
      </div>
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-muted">What your model commands</h3>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {REMOTE_CONTROLLERS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={option.id === controller}
              onClick={() => setController(option.id)}
              className={cn(
                'flex cursor-pointer flex-col gap-1 rounded-md border-2 px-4 py-3 text-left disabled:cursor-not-allowed',
                option.id === controller ? 'border-ink bg-card' : 'border-surface bg-surface hover:border-line-strong'
              )}
            >
              <span className="flex items-center gap-2 text-[15px] font-semibold">{option.label}</span>
              <span className="text-[13px] text-muted">{option.description}</span>
            </button>
          ))}
        </div>
      </section>
      <RemoteInstructions controller={controller} />
      <TryIt key={controller} glance={glance} controller={controller} />
    </section>
  )
}

/**
 * A command typed by hand and sent to the endpoint a program sends to, with what came back: filled in with one that
 * keeps the arms where they are, a hold or where the joints stand now, so trying it moves nothing until it is changed.
 */
function TryIt({ glance, controller }: { glance: Glance; controller: RemoteController }) {
  const [text, setText] = useState(() => JSON.stringify(example(glance, controller), null, 2))
  const [answer, setAnswer] = useState<{ ok: boolean; text: string } | null>(null)
  const [sending, setSending] = useState(false)

  async function send() {
    let body: unknown
    try {
      body = JSON.parse(text)
    } catch (error) {
      setAnswer({ ok: false, text: `Not JSON: ${String(error)}` })
      return
    }
    setSending(true)
    try {
      // The program's own endpoint, sent as a program would: the command as typed, checked by the backend alone.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await call(client.POST('/api/v1/policy/command', { body: body as any }))
      setAnswer({ ok: true, text: '204: taken' })
    } catch (error) {
      setAnswer({ ok: false, text: errorText(error) })
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-muted">Try it</h3>
      <p className="text-[13px] text-muted">
        Sends one command to the arms, as your model would. It starts as one that holds them where they are; change it
        and the arms move.
      </p>
      <textarea
        aria-label="Command to send"
        value={text}
        spellCheck={false}
        onChange={(event) => setText(event.target.value)}
        className="min-h-40 rounded-md border border-line-strong bg-surface p-3 font-mono text-[12px] leading-5"
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="dark" size="sm" disabled={sending} onClick={() => void send()}>
          {sending ? <Spinner /> : <Send />}
          Send
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setText(JSON.stringify(example(glance, controller), null, 2))
            setAnswer(null)
          }}
        >
          Reset
        </Button>
        {answer !== null && (
          <span className={cn('min-w-0 font-mono text-[13px]', answer.ok ? 'text-ok-ink' : 'text-warn')}>
            {answer.text}
          </span>
        )}
      </div>
    </section>
  )
}

const round = (value: number) => Math.round(value * 1000) / 1000

/**
 * A command for `controller` that leaves the arms where they are: every arm held, or the joints where they stand, and
 * each gripper at the opening it has now.
 */
function example(glance: Glance, controller: RemoteController): unknown {
  // Each follower by its place among the workcell's arms, the order the robot's tool poses come in.
  const followers = (glance.saved?.robot.arms ?? []).flatMap((arm, index) => (arm.role === 'follower' ? [index] : []))
  const grip = (index: number) => round(glance.robot?.tcp[index]?.grip_m ?? 0.02)
  const q = (glance.state?.q ?? []).map(round)
  const grips = followers.map((index) => ({ opening_m: grip(index) }))
  if (controller === 'joint') return { controller, q_rad: q, grips }
  if (controller === 'joint_trajectory') {
    return { controller, points: [{ time_from_start_ns: 2_000_000_000, q_rad: q }] }
  }
  return {
    controller,
    arms: followers.map((index) => ({
      position_m: [0, 0, 0],
      orientation: [0, 0, 0, 1],
      grip_m: grip(index),
      hold: true,
    })),
  }
}
