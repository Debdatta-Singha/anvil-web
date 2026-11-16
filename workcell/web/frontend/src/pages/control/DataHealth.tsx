import { Dot, type Tone } from '@/components/ui/Dot'
import { GOOD_PCT_MIN } from '@/health/categories'
import { useHealth } from '@/health/context'

const MEASURES = [
  { label: 'Joint data', key: 'can_good_pct' },
  { label: 'Image data', key: 'frames_good_pct' },
] as const

type Shares = Record<(typeof MEASURES)[number]['key'], number | null>

function shareText(pct: number | null): string {
  return pct === null ? 'not measured' : `${pct.toFixed(1)}%`
}

function shareTone(pct: number | null): Tone {
  if (pct === null) return 'off'
  if (pct >= 100) return 'ok'
  return pct >= GOOD_PCT_MIN ? 'warn' : 'bad'
}

/**
 * How much of an episode's joint and image data got through, a dot each: green for all of it, amber for some lost, red
 * below the bar, grey where it was not measured. Hovering says the numbers. In the sim it is
 * what a healthy robot's episode shows, everything measured through, as the sim stands in for one; the episode's own
 * numbers are untouched.
 */
export function DataHealth({ shares: measured }: { shares: Shares }) {
  const sim = useHealth().glance.sim === true
  const shares: Shares = sim
    ? { can_good_pct: 100, frames_good_pct: measured.frames_good_pct === null ? null : 100 }
    : measured
  const said = MEASURES.map(({ label, key }) => `${label} ${shareText(shares[key])}`).join(' · ')
  return (
    <span role="img" title={said} aria-label={said} className="flex h-4 items-center gap-1">
      {MEASURES.map(({ key }) => (
        <Dot key={key} tone={shareTone(shares[key])} className="size-2" />
      ))}
    </span>
  )
}
