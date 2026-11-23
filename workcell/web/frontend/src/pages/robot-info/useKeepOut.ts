import { useMemo } from 'react'

import type { RobotStatus } from '@/api/client'
import type { CollisionBox, Collisions } from '@/api/collisions'

import { toneOf, type Tone } from './clearance'
import type { DrawnBox } from './keepOutScene'

/**
 * The workcell's keep-out boxes as the scene draws them, each in its color, and its tone from how near the arms stand
 * to it against its own margin, a box the collision stop holds the arms short of inside it and one a rule warns of at
 * least near; a box nothing watches, as every box while collision avoidance is off, is never anything but clear.
 */
export function useKeepOut(collisions: Collisions | undefined, robot: RobotStatus | undefined) {
  const boxes = collisions?.boxes
  const watches = (box: CollisionBox) => collisions?.collision_avoidance === true && box.rule.action !== 'off'
  const gaps = useMemo(() => new Map((robot?.keep_out ?? []).map((gap) => [gap.name, gap])), [robot?.keep_out])
  const boxesKey = JSON.stringify((boxes ?? []).map((box) => ({ ...box, watched: watches(box) })))
  const acting = new Map(
    (robot?.collisions ?? []).flatMap((near) => (near.keep_out === null ? [] : [[near.keep_out, near.state]]))
  )
  const toneOfBox = (box: CollisionBox): Tone => {
    if (!watches(box)) return 'clear'
    if (acting.get(box.name) === 'holding') return 'inside'
    const tone = toneOf(gaps.get(box.name)?.distance_m, box.rule.margin_m)
    return acting.has(box.name) && tone === 'clear' ? 'near' : tone
  }
  const tonesKey = JSON.stringify((boxes ?? []).map((box) => [box.name, toneOfBox(box)]))
  const keepOut = useMemo(
    () => ({
      boxes: (JSON.parse(boxesKey) as (CollisionBox & { watched: boolean })[]).map(
        ({ name, center_m, size_m, rule, watched }): DrawnBox => ({
          name,
          center_m,
          size_m,
          color: rule.color,
          watched,
        })
      ),
      tones: new Map(JSON.parse(tonesKey) as [string, Tone][]),
    }),
    [boxesKey, tonesKey]
  )
  return { keepOut, gaps }
}
