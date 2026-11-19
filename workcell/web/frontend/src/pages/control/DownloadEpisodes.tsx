import { Download } from 'lucide-react'
import { useState } from 'react'

import type { Schemas } from '@/api/client'
import { episodesText, sizeText } from '@/api/teleop'
import { Button, buttonVariants } from '@/components/ui/Button'
import { Dialog, DialogContent } from '@/components/ui/Dialog'
import { cn } from '@/lib/utils'

import { archiveUrl, bySession, episodeKey } from './archive'
import { EpisodePick } from './EpisodePick'

/**
 * Download, from a pick of sessions and episodes: every session on the box, each opened out to its episodes, the
 * `chosen` one picked as the dialog opens. What is picked downloads as one tar laid out as the box keeps it. The
 * episode being recorded is not listed, so `episodes` leaves it out.
 */
export function DownloadEpisodes({
  sessions,
  episodes,
  chosen,
}: {
  sessions: Schemas['SessionInfo'][]
  episodes: Schemas['Episode'][]
  chosen: string | undefined
}) {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const grouped = bySession(episodes)
  const pickedEpisodes = episodes.filter((episode) => picked.has(episodeKey(episode)))
  const pickedBytes = pickedEpisodes.reduce((total, episode) => total + episode.size_bytes, 0)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        variant="quiet"
        size="sm"
        disabled={episodes.length === 0}
        onClick={() => {
          setPicked(new Set((chosen === undefined ? [] : (grouped.get(chosen) ?? [])).map(episodeKey)))
          setOpened(new Set(chosen === undefined ? [] : [chosen]))
          setOpen(true)
        }}
      >
        <Download className="size-4" />
        Download
      </Button>
      {open && (
        <DialogContent
          title="Download episodes"
          description="Pick whole sessions or single episodes. They download as one .tar, laid out by session as the robot’s computer keeps them."
          className="max-w-2xl"
        >
          <EpisodePick
            sessions={sessions}
            episodes={episodes}
            picked={picked}
            setPicked={setPicked}
            opened={opened}
            setOpened={setOpened}
          />
          <div className="flex flex-wrap items-center justify-end gap-3">
            <span className="flex-1 text-sm text-muted">
              {pickedEpisodes.length === 0
                ? 'Nothing picked'
                : `${episodesText(pickedEpisodes.length)} · ${sizeText(pickedBytes)}`}
            </span>
            <Button variant="quiet" onClick={() => setPicked(new Set(episodes.map(episodeKey)))}>
              Pick all
            </Button>
            <a
              href={archiveUrl(picked, episodes)}
              download
              aria-disabled={pickedEpisodes.length === 0}
              onClick={(event) => {
                if (pickedEpisodes.length === 0) event.preventDefault()
                else setOpen(false)
              }}
              className={cn(
                buttonVariants({ variant: 'dark' }),
                pickedEpisodes.length === 0 && 'pointer-events-none opacity-40'
              )}
            >
              <Download className="size-4" />
              Download
            </a>
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}
