import { Send } from 'lucide-react'
import { useState } from 'react'

import { call, client, errorText } from '@/api/client'
import { REMOTE_CONTROLLERS, type RemoteController } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

import { CameraStage } from './CameraStage'
import type { Glance } from './glance'
import { RemoteInstructions, SENDING } from './RemoteHelp'
import { SimView } from './SimView'
import { TeleopAside } from './TeleopTab'

/**
 * Control while a policy drives: the cameras, or the sim's world while the robot is in the sim, and under them how a
 * program drives the arms, which controller it commands and a box to send one command by hand; beside them, the session
 * and the record button. In full screen, the view alone.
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
      <TeleopAside glance={glance} />
    </div>
  )
}

/** The controller a policy commands, as the attached driver has it, else as the mode saved it. */
function controllerOf(glance: Glance): RemoteController {
  if (glance.driver?.kind === 'remote') return glance.driver.status.controller
  return glance.mode?.remote ?? 'ee_pose'
}

/** How a policy drives the arms: which controller, the command's shape, and one sent by hand to see it land. */
function PolicyConsole({ glance }: { glance: Glance }) {
  const switching = useAction()
  const controller = controllerOf(glance)
  const attached = glance.driver?.kind === 'remote'

  async function choose(next: RemoteController) {
    await switching.run(next, async () => {
      await call(client.PATCH('/api/v1/preferences', { body: { driver: 'remote', options: { controller: next } } }))
      if (!attached) return
      // The arms hold between the two, as on any switch of driver.
      await call(client.DELETE('/api/v1/driver'))
      await call(client.PUT('/api/v1/driver', { body: { name: 'remote', options: { controller: next } } }))
    })
  }

  return (
    <section className="flex flex-col gap-4 rounded-lg bg-card p-4" data-testid="policy-console">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">Deploy a policy</h2>
        <p className="text-sm text-muted">{SENDING}</p>
      </div>
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-muted">What your program commands</h3>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {REMOTE_CONTROLLERS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={option.id === controller}
              disabled={switching.pending !== null}
              onClick={() => void choose(option.id)}
              className={cn(
                'flex cursor-pointer flex-col gap-1 rounded-md border-2 px-4 py-3 text-left disabled:cursor-not-allowed',
                option.id === controller ? 'border-ink bg-card' : 'border-surface bg-surface hover:border-line-strong'
              )}
            >
              <span className="flex items-center gap-2 text-[15px] font-semibold">
                {option.label}
                {switching.pending === option.id && <Spinner className="size-4" />}
              </span>
              <span className="text-[13px] text-muted">{option.description}</span>
            </button>
          ))}
        </div>
        <ErrorNote error={switching.error} />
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
      await call(client.POST('/api/v1/driver/command', { body: body as any }))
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
        Sends one command to the arms, as your program would. It starts as one that holds them where they are; change it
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

/** A command for `controller` that leaves the arms where they are: every arm held, or the joints where they stand. */
function example(glance: Glance, controller: RemoteController): unknown {
  const arms = glance.saved?.robot.arms.filter((arm) => arm.role === 'follower') ?? []
  const q = (glance.state?.q ?? []).map(round)
  const grips = arms.map(() => ({ opening_m: 0.02 }))
  if (controller === 'joint') return { controller, q_rad: q, grips }
  if (controller === 'joint_trajectory') {
    return { controller, points: [{ time_from_start_ns: 2_000_000_000, q_rad: q }] }
  }
  return {
    controller,
    arms: arms.map(() => ({ position_m: [0, 0, 0], orientation: [0, 0, 0, 1], grip_m: 0.02, hold: true })),
  }
}
