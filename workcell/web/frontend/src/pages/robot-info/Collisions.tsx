import { OctagonPause, Settings2, TriangleAlert } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'

import { actionLabel, gapLabel, pairLabel, type NearCollision } from '@/api/collisions'
import type { UrdfJoint } from '@/api/motors'
import type { WorkcellWire } from '@/api/workcell'
import { cn } from '@/lib/utils'
import { ExperimentalBadge } from '@/components/ui/ExperimentalBadge'

import { armLabel } from './data'

/**
 * Each URDF link's arm: the arm of the first joint above it that moves one of the arm's actuators. Links above every
 * arm's first such joint, a torso's say, have none.
 */
function linkArms(urdf: string, joints: UrdfJoint[]): Map<string, string> {
  const armOfJoint = new Map(joints.flatMap((joint) => (joint.arm === null ? [] : [[joint.name, joint.arm]])))
  // Each link's parent link and the joint between them.
  const above = new Map<string, { joint: string; parent: string }>()
  const document = new DOMParser().parseFromString(urdf, 'text/xml')
  for (const joint of document.querySelectorAll('robot > joint')) {
    const child = joint.querySelector(':scope > child')?.getAttribute('link')
    const parent = joint.querySelector(':scope > parent')?.getAttribute('link')
    if (child && parent) above.set(child, { joint: joint.getAttribute('name') ?? '', parent })
  }
  const arms = new Map<string, string>()
  for (const link of above.keys()) {
    for (let at = above.get(link); at !== undefined; at = above.get(at.parent)) {
      const arm = armOfJoint.get(at.joint)
      if (arm === undefined) continue
      arms.set(link, arm)
      break
    }
  }
  return arms
}

/** How long ago `since` was, as `12 s`, or `3 min` from two minutes on. */
function heldFor(since: string, nowMs: number): string {
  const s = Math.max(0, Math.round((nowMs - Date.parse(since)) / 1000))
  return s < 120 ? `${s} s` : `${Math.round(s / 60)} min`
}

/** The time now, a second at a time, while `ticking`. */
function useNowMs(ticking: boolean): number {
  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    if (!ticking) return
    const timer = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [ticking])
  return nowMs
}

/**
 * Collisions, as one card: what the collision hold holds the arms for and what each rule warns of, each with its gap,
 * the rule's margin and action, the arm its links are on, and how long it has held or warned; then the keep-out boxes,
 * `keepOut`. It says so in a line while nothing is near.
 */
export function CollisionsCard({
  collisions,
  live,
  urdf,
  joints,
  saved,
  keepOut,
}: {
  collisions: NearCollision[]
  live: boolean
  urdf: string | undefined
  joints: UrdfJoint[] | undefined
  saved: WorkcellWire | null | undefined
  keepOut: ReactNode
}) {
  const arms = useMemo(
    () => (urdf === undefined || joints === undefined ? new Map<string, string>() : linkArms(urdf, joints)),
    [urdf, joints]
  )
  const nowMs = useNowMs(collisions.length > 0)
  const armsOf = (near: NearCollision) => {
    const named = [near.link, near.other_link].flatMap((link) => {
      const arm = link === null ? undefined : arms.get(link)
      return arm === undefined ? [] : [armLabel(saved, arm)]
    })
    return [...new Set(named)].join(' and ') || 'Base'
  }

  return (
    <div
      data-testid="collisions"
      className="flex w-full shrink-0 flex-col gap-1.5 rounded-md border border-line px-3.5 py-3"
    >
      <span className="mb-0.5 flex items-center justify-between text-xs font-semibold text-muted">
        <span className="flex items-center gap-1.5">
          Collisions <ExperimentalBadge />
        </span>
        <Link
          to="/settings?tab=collisions"
          className="-my-2 -mr-2 flex h-8 items-center gap-1.5 rounded-sm px-2 text-xs hover:bg-surface hover:text-ink"
        >
          <Settings2 className="size-3.5" />
          Configure
        </Link>
      </span>
      {collisions.length === 0 && (
        <span className="text-[13px] leading-[18px] text-muted">
          {live ? 'Nothing close' : 'Checked while the robot is active'}
        </span>
      )}
      {collisions.map((near) => {
        const held = near.state === 'holding'
        const Icon = held ? OctagonPause : TriangleAlert
        return (
          <div
            key={`${near.state} ${near.link} ${near.other_link} ${near.keep_out}`}
            title={near.why}
            className={cn(
              'flex flex-col gap-0.5 rounded-sm px-2.5 py-2 text-[13px] text-hold-ink',
              held ? 'border-2 border-hold bg-hold-bg' : 'border border-dashed border-hold'
            )}
          >
            <span className="flex items-center gap-1.5 font-semibold">
              <Icon className="size-4 shrink-0" />
              <span className="min-w-0 truncate">{pairLabel(near)}</span>
              <span className="ml-auto shrink-0 font-mono">{gapLabel(near.distance_m)}</span>
            </span>
            <span className="text-ink-2">
              {armsOf(near)} · {held ? 'held' : near.state} {heldFor(near.since, nowMs)}, since{' '}
              {new Date(near.since).toLocaleTimeString([], { timeStyle: 'medium' })}
            </span>
            <span className="text-muted">
              Margin {(near.margin_m * 1000).toFixed(0)} mm · {actionLabel(near.action)}
            </span>
          </div>
        )
      })}
      {keepOut}
    </div>
  )
}
