import type { Schemas } from '@/api/client'

/** How the Data tab orders a session's episodes. */
export type EpisodeSort = 'newest' | 'oldest' | 'longest' | 'shortest' | 'outcome'

/** Which outcome the Data tab shows, or every one. */
export type OutcomeFilter = Schemas['Outcome'] | 'all'

/** Each outcome filter, as a `Select` offers it. */
export const OUTCOME_FILTERS: { value: OutcomeFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'success', label: 'Success' },
  { value: 'failure', label: 'Failure' },
  { value: 'unlabeled', label: 'Unlabeled' },
]

// Successes first, then failures, then what nobody judged; an episode never stopped has no outcome and comes last.
const OUTCOME_RANK: Record<Schemas['Outcome'], number> = { success: 0, failure: 1, unlabeled: 2 }

/**
 * The episodes `outcome` keeps whose note or annotations hold `text`, in any case, in `sort`'s order: an equal pair
 * newest first, and one with no duration, cut off by a crash, last by length.
 */
export function shownEpisodes(
  episodes: Schemas['Episode'][],
  sort: EpisodeSort,
  outcome: OutcomeFilter,
  text: string
): Schemas['Episode'][] {
  const wanted = text.trim().toLowerCase()
  const kept = episodes.filter(
    (episode) =>
      (outcome === 'all' || episode.outcome === outcome) &&
      (!wanted || [episode.note ?? '', ...episode.annotations].some((said) => said.toLowerCase().includes(wanted)))
  )
  const newest = (a: Schemas['Episode'], b: Schemas['Episode']) => b.index - a.index
  const duration = (episode: Schemas['Episode']) => episode.duration_s ?? -1
  const order: Record<EpisodeSort, (a: Schemas['Episode'], b: Schemas['Episode']) => number> = {
    newest,
    oldest: (a, b) => a.index - b.index,
    longest: (a, b) => duration(b) - duration(a) || newest(a, b),
    shortest: (a, b) => (a.duration_s ?? Infinity) - (b.duration_s ?? Infinity) || newest(a, b),
    outcome: (a, b) =>
      (a.outcome ? OUTCOME_RANK[a.outcome] : 3) - (b.outcome ? OUTCOME_RANK[b.outcome] : 3) || newest(a, b),
  }
  return kept.sort(order[sort])
}
