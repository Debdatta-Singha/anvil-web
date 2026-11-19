import { ChevronLeft, ChevronRight, Maximize2 } from 'lucide-react'
import { Link } from 'react-router'

import type { Schemas } from '@/api/client'
import { episodeLabel } from '@/api/teleop'
import type { WorkcellWire } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { Button, buttonVariants } from '@/components/ui/Button'
import { DialogContent } from '@/components/ui/Dialog'
import { Spinner } from '@/components/ui/Spinner'

import { EpisodeOutcome } from './EpisodeOutcome'
import { annotationTime, useAnnotations } from './episodeAnnotations'
import { EpisodeFrame, Scrubber } from './Inspect'
import { episodeLine, inspectPath, leadCamera, neighborsOf, STEP_S, useInspection, usePlayback } from './inspection'
import { clockText } from './time'

/**
 * Peek, an episode at a glance: its lead camera on the scrubber, how it went and the menu that relabels it, and the
 * episodes either side of it in its session a tap or an arrow key away, for going through a session marking each.
 * Open takes it to its Inspect page, for everything else.
 */
export function Peek({
  episode,
  episodes,
  saved,
  onStep,
  onChanged,
}: {
  episode: Schemas['Episode']
  episodes: Schemas['Episode'][]
  saved: WorkcellWire | null | undefined
  onStep: (episode: Schemas['Episode']) => void
  onChanged: () => void
}) {
  const { previous, next } = neighborsOf(episodes, episode)
  const label = episodeLabel(episode.index)
  return (
    <DialogContent
      title={`Episode ${label}`}
      description={episode.session}
      className="max-w-[min(880px,calc(100vw-32px))]"
      onKeyDown={(event) => {
        // The scrubber, focused, takes the arrows for itself.
        if (event.target instanceof HTMLInputElement) return
        const to = event.key === 'ArrowLeft' ? previous : event.key === 'ArrowRight' ? next : undefined
        if (to === undefined) return
        event.preventDefault()
        onStep(to)
      }}
    >
      <PeekBody key={`${episode.session}/${episode.index}`} episode={episode} saved={saved} onChanged={onChanged} />
      <div className="-mx-6 -mb-6 flex items-center gap-2 border-t border-line px-5 py-3">
        <Button
          size="sm"
          disabled={previous === undefined}
          aria-label="Previous episode"
          onClick={() => previous && onStep(previous)}
        >
          <ChevronLeft />
          {previous ? episodeLabel(previous.index) : 'First'}
        </Button>
        <span className="flex-1 text-center text-xs text-muted">← → step through the session</span>
        <Button size="sm" disabled={next === undefined} aria-label="Next episode" onClick={() => next && onStep(next)}>
          {next ? episodeLabel(next.index) : 'Last'}
          <ChevronRight />
        </Button>
      </div>
    </DialogContent>
  )
}

function PeekBody({
  episode,
  saved,
  onChanged,
}: {
  episode: Schemas['Episode']
  saved: WorkcellWire | null | undefined
  onChanged: () => void
}) {
  const path = { session: episode.session, index: episode.index }
  const inspection = useInspection(path)
  const annotations = useAnnotations(path)
  const duration = inspection.value?.duration_s ?? 0
  const playback = usePlayback(duration)
  const camera = leadCamera(saved, inspection.value?.cameras ?? [])
  const interventions = inspection.value?.interventions ?? []
  const marks = (annotations.value ?? []).flatMap((annotation) => {
    const time = annotationTime(annotation)
    return time === null ? [] : [time]
  })

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <EpisodeOutcome episode={episode} onChanged={onChanged} />
        <span className="min-w-0 flex-1 truncate text-sm text-muted">
          {episodeLine(episode, duration, interventions.length)}
        </span>
        <Link
          to={inspectPath(episode)}
          aria-label={`Inspect episode ${episodeLabel(episode.index)}`}
          className={buttonVariants({ variant: 'dark', size: 'sm' })}
        >
          <Maximize2 className="size-4" />
          Inspect
        </Link>
      </div>
      {inspection.error !== null && <ErrorNote error={inspection.error} />}
      <div className="relative h-[52vh] min-h-56 overflow-hidden rounded-lg bg-ink">
        {inspection.value === undefined && inspection.error === null && (
          <span className="flex size-full items-center justify-center gap-2 text-sm text-subtle">
            <Spinner className="size-4" />
            Reading the episode…
          </span>
        )}
        {inspection.value !== undefined &&
          (camera ? (
            <>
              <EpisodeFrame
                path={path}
                camera={camera}
                t_s={Math.round(playback.t_s / STEP_S) * STEP_S}
                className="size-full object-contain"
              />
              <span className="absolute top-2.5 left-2.5 rounded-sm bg-ink/60 px-2 py-0.5 font-mono text-xs text-white">
                {camera.toUpperCase()} · {clockText(playback.t_s)}
              </span>
            </>
          ) : (
            <span className="flex size-full items-center justify-center text-sm text-subtle">
              No camera was recorded in this episode
            </span>
          ))}
      </div>
      <Scrubber playback={playback} duration_s={duration} marks={marks} interventions={interventions} />
    </>
  )
}
