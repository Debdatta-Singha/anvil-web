import { useState } from 'react'

import type { Schemas } from '@/api/client'
import { episodeLabel, episodeOfPath, nextEpisode } from '@/api/teleop'
import { Dialog } from '@/components/ui/Dialog'
import { cn } from '@/lib/utils'

import { OutcomeMark } from './EpisodeOutcome'
import { EpisodeSummary } from './EpisodeSummary'
import type { Glance } from './glance'
import { DataHealth } from './DataHealth'
import { DeleteEpisode } from './DeleteEpisode'
import { Peek } from './Peek'
import { clockText } from './time'

/** The pinned session's episodes, newest first, each with how it went and its Delete, the one being recorded on top;
 * one tapped opens Peek. */
export function Episodes({ glance }: { glance: Glance }) {
  const { sessions, recording } = glance
  const [opened, setOpen] = useState<Schemas['Episode'] | null>(null)
  // As the list last read it, so a relabel made in Peek shows there.
  const open =
    opened &&
    (sessions.episodes.find((episode) => episode.session === opened.session && episode.index === opened.index) ??
      opened)
  const pinned = sessions.pinned?.name
  const isRecording = recording?.recording === true
  const elapsed = isRecording ? (recording.elapsed_s ?? 0) : 0
  const recordingIndex = isRecording ? episodeOfPath(recording.path) : null
  const listed = sessions.episodes
    .filter((episode) => episode.session === pinned && episode.index !== recordingIndex)
    .sort((a, b) => b.index - a.index)

  return (
    <div className="flex min-h-40 flex-1 flex-col gap-2 overflow-hidden rounded-lg bg-card p-3">
      <div className="flex items-baseline justify-between gap-2 px-1">
        <span className="text-sm font-semibold">Episodes</span>
        <span className="truncate text-xs text-muted">
          {pinned ? `${listed.length} saved · ${pinned}` : 'No session yet: recording makes one'}
        </span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto" data-testid="episodes">
        {isRecording && (
          <div className="flex min-h-11 items-center gap-2 rounded-[10px] bg-[#fff1ea] px-2.5">
            <span className="font-mono text-sm font-semibold">
              {recordingIndex === null ? '' : episodeLabel(recordingIndex)}
            </span>
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
              <DataHealth shares={recording} />
            </span>
            <span className="font-mono text-sm">{clockText(elapsed)}</span>
            <span className="rounded-[7px] bg-accent px-2 py-0.5 text-xs font-bold">REC</span>
          </div>
        )}
        {listed.map((episode) => (
          <div
            key={episode.index}
            className="flex min-h-11 min-w-0 items-center rounded-[10px] bg-[#f7f7f5] pr-1 hover:bg-surface-2"
          >
            <button
              type="button"
              onClick={() => setOpen(episode)}
              aria-label={`Open episode ${episodeLabel(episode.index)}`}
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 self-stretch py-1.5 pl-2.5 text-left"
            >
              <EpisodeSummary episode={episode} />
              <OutcomeMark outcome={episode.outcome} />
            </button>
            <DeleteEpisode episode={episode} size="icon" onDeleted={sessions.reload} />
          </div>
        ))}
        {pinned && listed.length === 0 && !isRecording && (
          <span className={cn('px-1 text-sm text-muted')}>
            Nothing recorded into {pinned} yet: episode {episodeLabel(nextEpisode(sessions.episodes, pinned))} is next.
          </span>
        )}
      </div>
      <Dialog open={open !== null} onOpenChange={(next) => !next && setOpen(null)}>
        {open !== null && (
          <Peek episode={open} episodes={listed} saved={glance.saved} onStep={setOpen} onChanged={sessions.reload} />
        )}
      </Dialog>
    </div>
  )
}
