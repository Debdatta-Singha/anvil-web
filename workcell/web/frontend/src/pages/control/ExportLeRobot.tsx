import { Database, Download, Search, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { useEvents, type StreamEvent } from '@/api/stream'
import { episodesText, sizeText } from '@/api/teleop'
import { ErrorNote } from '@/components/ErrorNote'
import { Button, buttonVariants } from '@/components/ui/Button'
import { Dialog, DialogContent } from '@/components/ui/Dialog'
import { Select } from '@/components/ui/Select'
import { Spinner } from '@/components/ui/Spinner'
import { useHealth } from '@/health/context'
import { useAction } from '@/lib/useAction'
import { sentence } from '@/lib/utils'

import { episodeKey, pickOf, sessionsOf } from './archive'
import { EpisodePick } from './EpisodePick'
import { ExportFeatures, type Feature } from './ExportFeatures'
import { OUTCOME_FILTERS, shownEpisodes, type OutcomeFilter } from './episodeOrder'
import { busyFor } from './glance'
import { clockText } from './time'

const DATASETS = '/api/v1/lerobot/datasets'
// How long the columns rest, a name being typed say, before the backend is asked what it makes of them.
const CHOICES_SETTLE_MS = 300
// The anchor camera the backend picks when none is named: the first by name.
const FIRST_CAMERA = ''
const CODECS: { value: Schemas['VideoCodec']; label: string }[] = [
  { value: 'h264', label: 'H.264, faster' },
  { value: 'av1', label: 'AV1, LeRobot’s default' },
]
const FIELD =
  'h-11 min-w-0 rounded-sm border border-line-strong bg-card px-3 text-[15px] outline-none placeholder:text-subtle focus:border-ink'

/** Whether two lists of features say the same, a staleness left to the SDK the same stated or not. */
function sameFeatures(a: Feature[], b: Feature[]): boolean {
  const stated = (features: Feature[]) => JSON.stringify(features, (_key, value: unknown) => value ?? undefined)
  return stated(a) === stated(b)
}

/**
 * Export to LeRobot: the datasets on the box, each to download or delete, the one being exported to cancel, and a new
 * one from the episodes picked that the outcome and the search keep, `initial` picked as the dialog opens, named, framed
 * and encoded as chosen, its columns the ones listed: the joints and every camera the episodes recorded until the
 * operator changes them, then what the last export was told. The episode being recorded is not listed, so `episodes`
 * leaves it out.
 */
export function ExportLeRobot({
  sessions,
  episodes,
  initial,
}: {
  sessions: Schemas['SessionInfo'][]
  episodes: Schemas['Episode'][]
  initial: string[]
}) {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const [outcome, setOutcome] = useState<OutcomeFilter>('all')
  const [text, setText] = useState('')
  const [name, setName] = useState('')
  const [codec, setCodec] = useState<Schemas['VideoCodec']>('h264')
  const [anchor, setAnchor] = useState(FIRST_CAMERA)
  const [task, setTask] = useState('')
  // The columns as the operator set them; `null` is the SDK's own for whichever episodes are picked.
  const [features, setFeatures] = useState<Feature[] | null>(null)
  const [choices, setChoices] = useState<Schemas['ExportChoices'] | null>(null)
  const [datasets, setDatasets] = useState<Schemas['Dataset'][] | null>(null)
  // What the last export said as it ended, which is the only place a failure or a cancel is told.
  const [said, setSaid] = useState<string | null>(null)
  const action = useAction()
  const busy = busyFor(useHealth().glance)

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

  const shown = shownEpisodes(episodes, 'oldest', outcome, text)
  const exported = shown.filter((episode) => picked.has(episodeKey(episode)))
  const hidden = picked.size - exported.length
  const cameras = [...new Set(exported.flatMap((episode) => episode.cameras))].sort()
  const exportedSessions = new Set(exported.map((episode) => episode.session)).size
  const duration_s = exported.reduce((total, episode) => total + (episode.duration_s ?? 0), 0)
  const exporting = datasets?.some((dataset) => dataset.exporting) ?? false
  // Named against every episode, so a session the filter hides one of is named one episode at a time.
  const pick = JSON.stringify(pickOf(new Set(exported.map(episodeKey)), episodes))
  const asked = JSON.stringify(features)
  const nonePicked = exported.length === 0

  useEffect(() => {
    if (!open || nonePicked) return
    let stale = false
    const settled = setTimeout(() => {
      const body = {
        ...(JSON.parse(pick) as ReturnType<typeof pickOf>),
        features: JSON.parse(asked) as Feature[] | null,
      }
      call(client.POST('/api/v1/lerobot/choices', { body })).then(
        (offered) => !stale && setChoices(offered),
        () => !stale && setChoices(null)
      )
    }, CHOICES_SETTLE_MS)
    return () => {
      stale = true
      clearTimeout(settled)
    }
  }, [open, nonePicked, pick, asked])

  const offered = nonePicked ? null : choices
  const columns = features ?? offered?.features ?? []
  const exportPicked = () => {
    // The SDK's own columns are asked for as none, so they follow the episodes rather than this pick's cameras.
    const told = offered !== null && features !== null && sameFeatures(features, offered.features) ? null : features
    const body = {
      ...(JSON.parse(pick) as ReturnType<typeof pickOf>),
      codec,
      name: name.trim() || null,
      anchor_camera: anchor === FIRST_CAMERA || !cameras.includes(anchor) ? null : anchor,
      fallback_task: task.trim() || null,
      features: told,
    }
    void action.run('export', async () => {
      await call(client.POST(DATASETS, { body }))
      await call(client.PATCH('/api/v1/preferences', { body: { lerobot_features: told } }))
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        variant="quiet"
        size="sm"
        disabled={episodes.length === 0}
        onClick={() => {
          setPicked(new Set(initial))
          setOpened(sessionsOf(initial))
          setOutcome('all')
          setText('')
          setName('')
          setChoices(null)
          call(client.GET('/api/v1/preferences')).then(
            (preferences) => setFeatures(preferences.lerobot_features ?? null),
            () => setFeatures(null)
          )
          action.clearError()
          setOpen(true)
        }}
      >
        <Database className="size-4" />
        LeRobot…
      </Button>
      {open && (
        <DialogContent
          title="Export to LeRobot"
          description="Turns the episodes picked into one LeRobot dataset on the robot’s computer, to download and train on. Encoding the video takes minutes, so it runs only while the robot is idle, and stops, keeping nothing, the moment you record, drive or move it."
          className="max-w-3xl"
        >
          <section className="flex flex-col gap-1.5" data-testid="lerobot-datasets">
            <span className="text-sm font-semibold">Datasets on the robot&apos;s computer</span>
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
          <section className="flex flex-col gap-2 border-t border-line pt-4">
            <span className="text-sm font-semibold">Episodes in the new dataset</span>
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={outcome}
                options={OUTCOME_FILTERS}
                onChange={setOutcome}
                label="Outcome"
                prefix="Outcome"
                size="sm"
                className="w-44"
              />
              <label className="flex h-9 min-w-40 flex-1 items-center gap-2 rounded-sm border border-line-strong bg-card px-3 text-sm focus-within:border-ink">
                <Search className="size-4 shrink-0 text-muted" />
                <input
                  type="search"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  placeholder="Search notes and annotations"
                  aria-label="Search the episodes' notes and annotations"
                  className="min-w-0 flex-1 bg-transparent outline-none"
                />
              </label>
              <Button
                variant="quiet"
                size="sm"
                disabled={shown.length === 0}
                onClick={() => setPicked(new Set([...picked, ...shown.map(episodeKey)]))}
              >
                Pick all shown
              </Button>
              <Button variant="quiet" size="sm" disabled={picked.size === 0} onClick={() => setPicked(new Set())}>
                Clear
              </Button>
            </div>
            {shown.length === 0 ? (
              <span className="py-3 text-sm text-muted">No episode matches.</span>
            ) : (
              <EpisodePick
                sessions={sessions}
                episodes={shown}
                picked={picked}
                setPicked={setPicked}
                opened={opened}
                setOpened={setOpened}
              />
            )}
            <span className="min-h-4 text-xs text-muted">
              {hidden > 0 &&
                `${episodesText(hidden)} picked but not shown, so left out: the outcome or the search hides them.`}
            </span>
          </section>
          <section className="flex flex-col gap-2 border-t border-line pt-4">
            <div className="flex min-h-11 flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold">Columns of the new dataset</span>
              <Button variant="quiet" size="sm" disabled={features === null} onClick={() => setFeatures(null)}>
                Reset to the joints and every camera
              </Button>
            </div>
            {offered === null && columns.length === 0 ? (
              <span className="py-3 text-sm text-muted">
                {nonePicked ? 'Pick episodes to see what they hold.' : '…'}
              </span>
            ) : (
              <ExportFeatures features={columns} choices={offered} onChange={setFeatures} />
            )}
            <span className="min-h-4 text-xs text-bad-ink" data-testid="lerobot-refused">
              {offered?.refused}
            </span>
          </section>
          <section className="grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              Name
              <input
                className={FIELD}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Its first session’s, and the time"
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              Task where an episode recorded none
              <input
                className={FIELD}
                value={task}
                onChange={(event) => setTask(event.target.value)}
                placeholder="unspecified"
                autoComplete="off"
              />
            </label>
            <div className="flex flex-col gap-1.5 text-sm font-semibold">
              Frames from
              <Select
                value={cameras.includes(anchor) ? anchor : FIRST_CAMERA}
                options={[
                  {
                    value: FIRST_CAMERA,
                    label: cameras.length === 0 ? 'The joint state' : `The first camera, ${cameras[0]}`,
                    description: 'One dataset frame per frame of it, at the rate it recorded.',
                  },
                  ...cameras.slice(1).map((camera) => ({ value: camera, label: camera })),
                ]}
                onChange={setAnchor}
                label="Frames from"
              />
            </div>
            <div className="flex flex-col gap-1.5 text-sm font-semibold">
              Video
              <Select value={codec} options={CODECS} onChange={setCodec} label="Video" />
            </div>
          </section>
          {busy !== null && (
            <p className="text-sm text-warn">
              {sentence(busy)}, and exporting steps aside for it: export once the robot is idle.
            </p>
          )}
          <ErrorNote error={action.error} />
          <div className="flex flex-wrap items-center justify-end gap-3">
            <span className="flex-1 text-sm text-muted" data-testid="lerobot-picked">
              {exported.length === 0
                ? 'Nothing picked'
                : `${episodesText(exported.length)} from ${exportedSessions === 1 ? 'one session' : `${exportedSessions} sessions`} · ${clockText(duration_s)}`}
            </span>
            <Button
              variant="dark"
              disabled={
                exported.length === 0 ||
                exporting ||
                action.pending !== null ||
                busy !== null ||
                (offered?.refused ?? null) !== null
              }
              onClick={exportPicked}
            >
              {action.pending === 'export' ? <Spinner /> : <Database className="size-4" />}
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
          <Spinner className="size-4" />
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
