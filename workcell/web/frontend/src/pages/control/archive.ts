import type { Schemas } from '@/api/client'

/** An episode as a pick names it, `<session>/<index>`, the way `GET /episodes/archive` takes one. */
export function episodeKey(episode: Pick<Schemas['Episode'], 'session' | 'index'>): string {
  return `${episode.session}/${episode.index}`
}

/** The sessions the episodes `keys` name, each once: what a pick opens out. */
export function sessionsOf(keys: string[]): Set<string> {
  return new Set(keys.map((key) => key.slice(0, key.lastIndexOf('/'))))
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
 * The `picked` episodes as a request names them: a session every listed episode of which is picked goes as the session,
 * so the request stays short however many it holds, and the rest one by one.
 */
export function pickOf(
  picked: ReadonlySet<string>,
  episodes: Schemas['Episode'][]
): { sessions: string[]; episodes: string[] } {
  const named = { sessions: [] as string[], episodes: [] as string[] }
  for (const [session, held] of bySession(episodes)) {
    const keys = held.map(episodeKey).filter((key) => picked.has(key))
    if (keys.length === 0) continue
    if (keys.length === held.length) named.sessions.push(session)
    else named.episodes.push(...keys)
  }
  return named
}

/** Where the tar of the `picked` episodes downloads from. */
export function archiveUrl(picked: ReadonlySet<string>, episodes: Schemas['Episode'][]): string {
  const { sessions, episodes: single } = pickOf(picked, episodes)
  const params = new URLSearchParams([
    ...sessions.map((session) => ['session', session]),
    ...single.map((key) => ['episode', key]),
  ])
  return `/api/v1/episodes/archive?${params}`
}
