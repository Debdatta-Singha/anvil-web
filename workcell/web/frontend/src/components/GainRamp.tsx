import { CircleCheck, Gauge } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'

import type { Schemas } from '@/api/client'
import { useRobot } from '@/api/robot'
import { useTopic } from '@/api/stream'
import { controllerLabel } from '@/api/tuning'
import { useHealth } from '@/health/context'
import { cn } from '@/lib/utils'

// Watched for a ramp at the rate the health tiles already have the loop's state at, so watching adds nothing to the
// stream; read while one runs fast enough to draw a one-second ramp as motion rather than a flicker.
const WATCH_RATE_HZ = 2
const RAMP_RATE_HZ = 10
// How long the bar says where the gains landed once they have, then how long it takes to fade: long enough for
// whoever is watching the robot rather than the screen to look up and read it.
const LANDED_MS = 2500
const FADE_MS = 1000

/** A controller moving from one tuning profile to another, by name; `null` for a tuning on no profile. */
interface ProfileSwitch {
  controller: string
  from: string | null
  to: string | null
}

type Phase = 'hidden' | 'ramping' | 'landed' | 'fading'

function profileName(preferences: Schemas['Preferences'] | undefined, controller: string): string | null {
  const id = preferences?.tuning.active[controller]
  return preferences?.tuning.profiles.find((profile) => profile.id === id)?.name ?? null
}

/** The controller whose profile `before` and `after` differ on, and from which to which, else `null`. */
function switchOf(
  before: Schemas['Preferences'] | undefined,
  after: Schemas['Preferences'] | undefined
): ProfileSwitch | null {
  if (before === undefined || after === undefined) return null
  const controllers = new Set([...Object.keys(before.tuning.active), ...Object.keys(after.tuning.active)])
  for (const controller of controllers) {
    if (before.tuning.active[controller] === after.tuning.active[controller]) continue
    return { controller, from: profileName(before, controller), to: profileName(after, controller) }
  }
  return null
}

/** A profile's name as the bar says it, set apart from the words around it. */
function Name({ children }: { children: string }) {
  return <span className="rounded-[6px] bg-surface-2 px-1.5 py-px font-bold">{children}</span>
}

/** What the bar says the gains are doing, and where they end up, each profile it names set apart. */
function storyOf(
  controller: string,
  current: string | null,
  profileSwitch: ProfileSwitch | null,
  activated: boolean
): { going: ReactNode; landed: ReactNode } {
  const landed = current ? (
    <>
      Now on <Name>{current}</Name>
    </>
  ) : (
    'Gains at the new tuning'
  )
  if (profileSwitch?.controller === controller) {
    const { from, to } = profileSwitch
    if (from && to)
      return {
        going: (
          <>
            Ramping gains from <Name>{from}</Name> to <Name>{to}</Name>
          </>
        ),
        landed,
      }
    if (from)
      return {
        going: (
          <>
            Ramping gains from <Name>{from}</Name> to a tuning set by hand
          </>
        ),
        landed,
      }
    if (to)
      return {
        going: (
          <>
            Ramping gains to <Name>{to}</Name>
          </>
        ),
        landed,
      }
  }
  if (current)
    return {
      going: (
        <>
          {activated ? 'Ramping up to' : 'Ramping gains to'} <Name>{current}</Name>
        </>
      ),
      landed,
    }
  return { going: activated ? 'Ramping up to the workcell’s tuning' : 'Ramping gains to the new tuning', landed }
}

/**
 * The active controller's gains on their way to its tuning, on every page: a retune, a profile switch, a controller
 * switch and Activate all ease the gains there over the gain ramp under Settings > Safety rather than stepping them,
 * and this is that ramp as it runs, saying which profile it leaves and which it goes to, then where it landed.
 */
export function GainRamp() {
  const robot = useRobot()
  const { preferences } = useHealth()
  const live = robot?.phase === 'up' || robot?.phase === 'homing' || robot?.phase === 'burning_in'
  const [phase, setPhase] = useState<Phase>('hidden')
  const state = useTopic('state', phase === 'ramping' ? RAMP_RATE_HZ : WATCH_RATE_HZ)?.data
  const ramp = live && state?.gain_ramp !== null ? state?.gain_ramp : undefined
  const ramping = ramp !== undefined && ramp < 1

  // A profile switch and the ramp it starts are seen apart, each at its own pace, so a switch is kept for the ramp it
  // starts and let go once that ramp's bar has gone; so is the robot's coming up, which Activate's ramp follows. A
  // switch made while the robot was down ramped nothing, so coming up starts afresh.
  const [wasLive, setWasLive] = useState(live)
  const [cameUp, setCameUp] = useState(false)
  const [seenPreferences, setSeenPreferences] = useState(preferences)
  const [profileSwitch, setProfileSwitch] = useState<ProfileSwitch | null>(null)
  if (wasLive !== live) {
    setWasLive(live)
    setCameUp(live)
    setProfileSwitch(null)
  }
  if (seenPreferences !== preferences) {
    setSeenPreferences(preferences)
    const changed = switchOf(seenPreferences, preferences)
    if (changed) setProfileSwitch(changed)
  }
  if (ramping && phase !== 'ramping') setPhase('ramping')
  else if (!ramping && phase === 'ramping') setPhase(live ? 'landed' : 'hidden')
  useEffect(() => {
    if (phase !== 'landed' && phase !== 'fading') return
    const timer = setTimeout(
      () => {
        if (phase === 'landed') return setPhase('fading')
        setPhase('hidden')
        setProfileSwitch(null)
        setCameUp(false)
      },
      phase === 'landed' ? LANDED_MS : FADE_MS
    )
    return () => clearTimeout(timer)
  }, [phase])

  if (phase === 'hidden') return null
  const controller = state?.active ?? profileSwitch?.controller ?? ''
  const story = storyOf(controller, profileName(preferences, controller), profileSwitch, cameUp)
  const going = phase === 'ramping'
  const fraction = going ? (ramp ?? 0) : 1
  const slew_s = preferences?.gain_slew_s

  return (
    <div
      role="status"
      data-testid="gain-ramp"
      className={cn(
        'pointer-events-none fixed bottom-5 left-1/2 z-40 flex w-[min(560px,calc(100vw-32px))] -translate-x-1/2 flex-col gap-2.5 rounded-lg border bg-card px-5 py-4 shadow-2xl transition-opacity ease-out',
        going ? 'border-accent/60' : 'border-ok/50',
        phase === 'fading' ? 'opacity-0' : 'opacity-100'
      )}
      style={{ transitionDuration: `${FADE_MS}ms` }}
    >
      <div className="flex items-center gap-3">
        <span
          className={cn(
            'flex size-9 shrink-0 items-center justify-center rounded-full',
            going ? 'bg-accent/15 text-ink' : 'bg-ok/15 text-ok-ink'
          )}
        >
          {going ? <Gauge className="size-5 animate-pulse" /> : <CircleCheck className="size-5" />}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-base font-semibold">{going ? story.going : story.landed}</span>
          <span className="truncate text-xs text-muted">
            {controller ? controllerLabel(controller) : 'The controller'}
            {going && slew_s !== undefined ? ` · easing in over ${slew_s.toFixed(1)} s, never a jump` : ' · done'}
          </span>
        </span>
        <span className="font-mono text-sm font-semibold text-muted">{Math.round(fraction * 100)}%</span>
      </div>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-2">
        <div
          className={cn(
            'h-full rounded-full transition-[width] duration-100 ease-linear',
            going ? 'bg-accent' : 'bg-ok'
          )}
          style={{ width: `${fraction * 100}%` }}
        />
      </div>
    </div>
  )
}
