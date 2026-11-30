import { ChevronRight, TriangleAlert } from 'lucide-react'

import { raisedOn } from './categories'
import { useHealth } from './context'

/**
 * What stopped the robot or leaves it undrivable, across the command center: one banner however many there are, the
 * worst in full and the rest in a line under it. Tapped, it opens the details that explain it. Everything else
 * off-nominal is said by its tile or in the bell, never here.
 */
export function Banner() {
  const { categories, open } = useHealth()
  const [worst, ...rest] = raisedOn(categories, 'banner')
  if (worst === undefined) return null
  const { problem } = worst
  return (
    <div role="alert" data-testid="banner" className="shrink-0">
      <button
        type="button"
        onClick={() => open(worst.category)}
        className="flex w-full cursor-pointer items-start gap-3 rounded-lg border border-bad-line bg-bad-bg px-5 py-3 text-left text-bad-ink"
      >
        <TriangleAlert className="mt-0.5 size-5 shrink-0" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
          <span className="font-semibold">{problem.text}</span>
          {problem.detail && <span className="line-clamp-2">{problem.detail}</span>}
          {rest.length > 0 && (
            <span className="truncate text-ink-2">Also: {rest.map((other) => other.problem.text).join(' · ')}</span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-0.5 self-center text-sm font-medium">
          Details
          <ChevronRight className="size-4" />
        </span>
      </button>
    </div>
  )
}
