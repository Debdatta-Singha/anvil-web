import type { Schemas } from '@/api/client'

/** An episode as a pick names it, `<session>/<index>`, the way `GET /episodes/archive` takes one. */
export function episodeKey(episode: Pick<Schemas['Episode'], 'session' | 'index'>): string {
  return `${episode.session}/${episode.index}`
}

/** `episodes` by session, each session's in the order given. */
export function bySession(episodes: Schemas['Episode'][]): Map<string, Schemas['Episode'][]> {
  const grouped = new Map<string, Schemas['Episode'][]>()
  for (const episode of episodes) {
    const held = grouped.get(episode.session)
    if (held) held.push(episode)
    else grouped.set(episode.session, [episode])
  }
  return grouped
}

/**
 * Where the tar of the `picked` episodes downloads from: a session every listed episode of which is picked goes as the
 * session, so its URL stays short however many it holds, and the rest one by one.
 */
export function archiveUrl(picked: ReadonlySet<string>, episodes: Schemas['Episode'][]): string {
  const params = new URLSearchParams()
  for (const [session, held] of bySession(episodes)) {
    const keys = held.map(episodeKey).filter((key) => picked.has(key))
    if (keys.length === 0) continue
    if (keys.length === held.length) params.append('session', session)
    else for (const key of keys) params.append('episode', key)
  }
  return `/api/v1/episodes/archive?${params}`
}
