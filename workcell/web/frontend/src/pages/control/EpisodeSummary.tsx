import type { Schemas } from '@/api/client'
import { episodeLabel, sizeText, storedLabel } from '@/api/teleop'

import { DataHealth } from './DataHealth'
import { StoredBadge } from './StoredBadge'
import { clockText } from './time'

/**
 * A saved episode at a glance, as every list of episodes shows it: its number, where its camera video stands and its
 * length over how much of its joint and image data got through and its size, two lines that fit the Teleop list's
 * narrow rows.
 */
export function EpisodeSummary({ episode }: { episode: Schemas['Episode'] }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="flex items-center gap-2">
        <span className="font-mono text-sm font-semibold">{episodeLabel(episode.index)}</span>
        <StoredBadge stored={storedLabel(episode)} />
        <span className="flex-1" />
        <span className="font-mono text-sm">{episode.duration_s === null ? '—' : clockText(episode.duration_s)}</span>
      </span>
      <span className="flex items-center gap-2">
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
          <DataHealth shares={episode} />
        </span>
        <span className="font-mono text-xs whitespace-nowrap text-muted">{sizeText(episode.size_bytes)}</span>
      </span>
    </span>
  )
}
