import { useEffect, useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { pageHidden } from '@/api/socket'
import type { DriverStatus } from '@/api/teleop'
import { useHealth } from '@/health/context'

type CheckStatus = Schemas['QuestCheckStatus']

export type StageState = 'pass' | 'warn' | 'working' | 'waiting'

/** One stage of the headset coming up, as the device groups its checks, and how it stands. */
export interface Stage {
  name: string
  state: StageState
  checks: CheckStatus[]
}

/** Whether each controller is tracked, by the newest frame the Quest driver got; `null` before a frame. */
export interface Hands {
  left: boolean | null
  right: boolean | null
}

// How often a watched headset's checks are read; each read renews the page's watch of it.
const HEADSET_POLL_MS = 1000

/** The checks grouped by stage, in the order the device runs them; a stage on any check that failed is one to look at:
 * a headset unplugged or not set up yet is a reminder, never an alarm. */
export function stagesOf(checks: CheckStatus[]): Stage[] {
  const stages: Stage[] = []
  for (const check of checks) {
    const last = stages.at(-1)
    if (last?.name === check.stage) last.checks.push(check)
    else stages.push({ name: check.stage, state: 'waiting', checks: [check] })
  }
  for (const stage of stages) {
    const outcomes = stage.checks.map((check) => check.outcome)
    stage.state = outcomes.includes('failed')
      ? 'warn'
      : outcomes.includes('in_progress')
        ? 'working'
        : outcomes.includes('untested')
          ? 'waiting'
          : outcomes.includes('warned')
            ? 'warn'
            : 'pass'
  }
  return stages
}

/** What the Quest driver last saw of each controller; `null` while it is not the driver attached. */
export function handsOf(driver: DriverStatus | null): Hands | null {
  if (driver?.kind !== 'quest') return null
  return { left: driver.status.left_tracked, right: driver.status.right_tracked }
}

/**
 * The headset's status while `wanted`, watched for the page: the watch starts the headset's manager if nothing holds
 * it, and each read renews its lease, which lapses once no page reads it.
 */
export function useHeadset(
  wanted: boolean,
  prepare: boolean
): { status: Schemas['HeadsetStatus'] | undefined; error: unknown } {
  const [status, setStatus] = useState<Schemas['HeadsetStatus'] | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    if (!wanted) return
    let stopped = false
    const query = { params: { query: { prepare } } }
    const read = (request: Promise<Schemas['HeadsetStatus']>) =>
      request.then(
        (next) => {
          if (stopped) return
          setStatus(next)
          setError(null)
          // Watched no longer: the backend restarted, or the lease lapsed while no page read it. Watch it again.
          if (!next.watched) void read(call(client.POST('/api/v1/quest', query)))
        },
        (refused: unknown) => {
          if (!stopped) setError(refused)
        }
      )
    // Watched while the page is in sight: a hidden tab's timers slow past the lease, which would let the headset go
    // and take it back by turns. Never let go of here, since another page may be watching it: the lease does that.
    let timer: ReturnType<typeof setInterval> | null = null
    const watch = () => {
      if (timer !== null) clearInterval(timer)
      timer = null
      if (pageHidden()) return
      void read(call(client.POST('/api/v1/quest', query)))
      timer = setInterval(() => void read(call(client.GET('/api/v1/quest', query))), HEADSET_POLL_MS)
    }
    watch()
    document.addEventListener('visibilitychange', watch)
    return () => {
      stopped = true
      if (timer !== null) clearInterval(timer)
      document.removeEventListener('visibilitychange', watch)
    }
  }, [wanted, prepare])
  return { status: wanted ? status : undefined, error: wanted ? error : null }
}

/** The headset as a page outside the guide sees it, and what stops it being seen. */
export interface HeadsetView {
  checks: Schemas['QuestCheckStatus'][]
  batteries: Schemas['QuestBatteries'] | null
  about: Schemas['QuestAbout'] | null
  hands: Hands | null
  /** The streamer's protocol, while the Quest driver has had a frame. */
  protocol: number | null
  error: unknown
}

/**
 * The attached Quest driver's view of the headset, else the page's watch of it for a workcell it drives, else the
 * headset watched for as long as the caller is mounted. With `prepare`, the headset is taken over for as long as the
 * caller is mounted, set up and running the teleop app, which is how an operator sees the whole of it work.
 */
export function useHeadsetView(prepare: boolean): HeadsetView {
  const { driver, headset } = useHealth().glance
  const attached = driver?.kind === 'quest' ? driver.status : null
  const own = useHeadset(attached === null && (prepare || headset === null), prepare)
  const watched = prepare ? own : (headset ?? own)
  if (attached !== null) {
    return {
      checks: attached.headset,
      batteries: attached.batteries,
      about: attached.about,
      hands: handsOf(driver),
      protocol: attached.protocol,
      error: null,
    }
  }
  return {
    checks: watched.status?.checks ?? [],
    batteries: watched.status?.batteries ?? null,
    about: watched.status?.about ?? null,
    hands: null,
    protocol: null,
    error: watched.error,
  }
}
