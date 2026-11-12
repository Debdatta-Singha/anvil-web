import { Dot, type Tone } from '@/components/ui/Dot'
import { GOOD_PCT_MIN } from '@/health/categories'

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
 * How much of an episode's joint and image data got through: one green dot when all of it that was measured did,
 * otherwise a smaller dot each, amber for some lost and red below the bar. Hovering says the numbers.
 */
export function DataHealth({ shares }: { shares: Shares }) {
  const said = MEASURES.map(({ label, key }) => `${label} ${shareText(shares[key])}`).join(' · ')
  const tones = MEASURES.map(({ key }) => ({ key, tone: shareTone(shares[key]) }))
  const complete = tones.every(({ tone }) => tone === 'ok' || tone === 'off')
  return (
    <span role="img" title={said} aria-label={said} className="flex h-4 items-center gap-1">
      {complete ? (
        <Dot tone={tones.some(({ tone }) => tone === 'ok') ? 'ok' : 'off'} />
      ) : (
        tones.map(({ key, tone }) => <Dot key={key} tone={tone} className="size-2" />)
      )}
    </span>
  )
}
