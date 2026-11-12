import { Database, Download, LoaderCircle, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { useAlphaPreferences } from '@/api/alpha'
import { call, client, type Schemas } from '@/api/client'
import { useEvents, type StreamEvent } from '@/api/stream'
import { episodesText, sizeText } from '@/api/teleop'
import { ErrorNote } from '@/components/ErrorNote'
import { AlphaBadge } from '@/components/ui/AlphaBadge'
import { Button, buttonVariants } from '@/components/ui/Button'
import { Dialog, DialogContent } from '@/components/ui/Dialog'
import { useHealth } from '@/health/context'
import { useAction } from '@/lib/useAction'
import { sentence } from '@/lib/utils'

import { bySession, episodeKey } from './archive'
import { EpisodePick } from './EpisodePick'
import { busyFor } from './glance'

const DATASETS = '/api/v1/lerobot/datasets'

/**
 * Export to LeRobot: the datasets on the box, each to download or delete, the one being exported to cancel, and a new
 * one from a pick of sessions and episodes, the `chosen` session picked as the dialog opens. An alpha feature, so
 * nothing while it is off. The episode being recorded is not listed, so `episodes` leaves it out.
 */
export function ExportLeRobot({
  sessions,
  episodes,
  chosen,
}: {
  sessions: Schemas['SessionInfo'][]
  episodes: Schemas['Episode'][]
  chosen: string | undefined
}) {
  const shown = useAlphaPreferences().lerobot_export
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const [codec, setCodec] = useState<Schemas['VideoCodec']>('h264')
  const [datasets, setDatasets] = useState<Schemas['Dataset'][] | null>(null)
  // What the last export said as it ended, which is the only place a failure or a cancel is told.
  const [said, setSaid] = useState<string | null>(null)
  const action = useAction()
  const busy = busyFor(useHealth().glance)
  const pickedCount = episodes.filter((episode) => picked.has(episodeKey(episode))).length

  const reload = useCallback(() => {
    call(client.GET(DATASETS)).then(setDatasets, () => setDatasets(null))
  }, [])
  useEffect(() => {
    if (open) reload()
  }, [open, reload])
  useEvents(
    useCallback(
      (event: StreamEvent) => {
        if (event.kind !== 'lerobot') return
        setSaid(event.message)
        reload()
      },
      [reload]
    )
  )

  if (!shown) return null

  const exporting = datasets?.some((dataset) => dataset.exporting) ?? false
  const exportPicked = () => {
    const sessionsPicked: string[] = []
    const episodesPicked: string[] = []
    for (const [session, held] of bySession(episodes)) {
      const keys = held.map(episodeKey).filter((key) => picked.has(key))
      if (keys.length === held.length) sessionsPicked.push(session)
      else episodesPicked.push(...keys)
    }
    void action.run('export', () =>
      call(client.POST(DATASETS, { body: { sessions: sessionsPicked, episodes: episodesPicked, codec } }))
    )
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <button
        type="button"
        disabled={episodes.length === 0}
        className={buttonVariants({ variant: 'quiet', size: 'sm', className: 'gap-1.5' })}
        onClick={() => {
          const held = chosen === undefined ? [] : (bySession(episodes).get(chosen) ?? [])
          setPicked(new Set(held.map(episodeKey)))
          setOpened(new Set(chosen === undefined ? [] : [chosen]))
          action.clearError()
          setOpen(true)
        }}
      >
        <AlphaBadge />
        <span aria-hidden className="h-4 w-px bg-line-strong" />
        <Database className="size-4" />
        LeRobot…
      </button>
      {open && (
        <DialogContent
          title="Export to LeRobot"
          description="Turns the episodes picked into one LeRobot dataset on the box, to download and open with LeRobot. Encoding the video takes minutes, so it runs only while the robot is idle, and stops, keeping nothing, the moment you record, drive or move it."
          className="max-w-2xl"
        >
          <section className="flex flex-col gap-1.5" data-testid="lerobot-datasets">
            <span className="text-sm font-semibold">Datasets on this box</span>
            {datasets?.length === 0 && <span className="text-sm text-muted">None yet.</span>}
            {datasets?.map((dataset) => (
              <DatasetItem key={dataset.name} dataset={dataset} action={action} />
            ))}
            {said && <span className="text-xs text-muted">{said}</span>}
            <p className="text-xs leading-5 text-muted">
              To look at one, unpack it and run LeRobot&apos;s viewer from{' '}
              <code className="font-mono">pip install &apos;lerobot[dataset_viz]&apos;</code>:{' '}
              <code className="font-mono">
                tar -xf NAME.tar &amp;&amp; lerobot-dataset-viz --repo-id local/NAME --root NAME --episode-index 0
              </code>
            </p>
          </section>
          <section className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold">New dataset</span>
            <EpisodePick
              sessions={sessions}
              episodes={episodes}
              picked={picked}
              setPicked={setPicked}
              opened={opened}
              setOpened={setOpened}
            />
          </section>
          {busy !== null && (
            <p className="text-sm text-warn">
              {sentence(busy)}, and exporting steps aside for it: export once the robot is idle.
            </p>
          )}
          <ErrorNote error={action.error} />
          <div className="flex flex-wrap items-center justify-end gap-3">
            <span className="flex-1 text-sm text-muted">
              {pickedCount === 0 ? 'Nothing picked' : episodesText(pickedCount)}
            </span>
            <label className="flex items-center gap-2 text-sm">
              <span className="text-muted">Video</span>
              <select
                className="h-11 rounded-sm border border-line-strong bg-card px-2"
                value={codec}
                onChange={(event) => setCodec(event.target.value as Schemas['VideoCodec'])}
              >
                <option value="h264">H.264, faster</option>
                <option value="av1">AV1, LeRobot&apos;s default</option>
              </select>
            </label>
            <Button
              variant="dark"
              disabled={pickedCount === 0 || exporting || action.pending !== null || busy !== null}
              onClick={exportPicked}
            >
              {action.pending === 'export' ? (
                <LoaderCircle className="animate-spin" />
              ) : (
                <Database className="size-4" />
              )}
              Export
            </Button>
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}

/** One dataset: what it holds, its Download and Delete, or its Cancel while it is being exported. */
function DatasetItem({ dataset, action }: { dataset: Schemas['Dataset']; action: ReturnType<typeof useAction> }) {
  const remove = () =>
    void action.run(`delete ${dataset.name}`, () =>
      call(client.DELETE(`${DATASETS}/{name}`, { params: { path: { name: dataset.name } } }))
    )
  return (
    <div className="flex min-h-12 items-center gap-3 rounded-[10px] bg-[#f7f7f5] px-3">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-semibold">{dataset.name}</span>
        <span className="truncate text-xs text-muted">
          {dataset.exporting
            ? 'Exporting…'
            : `${episodesText(dataset.episodes ?? 0)} · ${(dataset.frames ?? 0).toLocaleString()} frames at ${dataset.fps} fps · ${sizeText(dataset.size_bytes ?? 0)}`}
        </span>
      </span>
      {dataset.exporting ? (
        <>
          <LoaderCircle className="size-4 animate-spin" />
          <Button variant="quiet" size="sm" onClick={remove}>
            <X className="size-4" />
            Cancel
          </Button>
        </>
      ) : (
        <>
          <a
            href={`${DATASETS}/${encodeURIComponent(dataset.name)}/archive`}
            download
            aria-label={`Download the dataset ${dataset.name}`}
            className={buttonVariants({ variant: 'quiet', size: 'sm' })}
          >
            <Download className="size-4" />
            Download
          </a>
          <Button
            variant="quiet"
            size="icon"
            className="text-bad-ink"
            aria-label={`Delete the dataset ${dataset.name}`}
            title="Delete"
            onClick={remove}
          >
            <Trash2 className="size-4" />
          </Button>
        </>
      )}
    </div>
  )
}
