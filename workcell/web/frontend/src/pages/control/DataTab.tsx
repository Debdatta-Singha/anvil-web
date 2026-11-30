import { Download, Maximize2, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { call, client, type Schemas } from '@/api/client'
import {
  episodeLabel,
  episodeMcapPath,
  episodeOfPath,
  episodesText,
  NO_SESSIONS,
  savedEpisodes,
  sizeText,
} from '@/api/teleop'
import traceUrl from '@/assets/animations/openyam-trace-3d.json?url'
import { Animation } from '@/components/Animation'
import { ErrorNote } from '@/components/ErrorNote'
import { buttonVariants } from '@/components/ui/Button'
import { Select } from '@/components/ui/Select'
import { FullscreenToggle } from '@/components/Fullscreen'
import { cn } from '@/lib/utils'

import { useLoaded } from '../robot-info/data'
import { CompressEpisode } from './CompressEpisode'
import { DeleteEpisode } from './DeleteEpisode'
import { DownloadEpisodes } from './DownloadEpisodes'
import { EpisodeOutcome } from './EpisodeOutcome'
import { PickBox } from './EpisodePick'
import { OUTCOME_FILTERS, shownEpisodes, type EpisodeSort, type OutcomeFilter } from './episodeOrder'
import { EpisodeSummary } from './EpisodeSummary'
import { ExportLeRobot } from './ExportLeRobot'
import { episodeKey } from './archive'
import type { Glance } from './glance'
import { inspectPath } from './inspection'
import { MoveEpisodes } from './MoveEpisodes'
import { OwnData } from './OwnData'
import { DeleteSession, RenameSession } from './SessionActions'
import { whenText } from './time'

const loadPreferences = () => call(client.GET('/api/v1/preferences'))
const loadDisk = () => call(client.GET('/api/v1/episodes/disk'))

const SORTS: { value: EpisodeSort; label: string }[] = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'longest', label: 'Longest first' },
  { value: 'shortest', label: 'Shortest first' },
  { value: 'outcome', label: 'By outcome' },
]

/**
 * Data: every session on the box, renamed or deleted from its header, and the chosen one's episodes, newest first or as
 * sorted and filtered, each with what its file holds, where its camera video stands, how it went, and its Inspect,
 * Download, Compress and Delete, and a box selecting it to move into another session; whether auto-compress is on; a
 * Download and an export to LeRobot of any pick of sessions and episodes, opening on the episodes selected; and how a
 * program logs its own data into every episode. The session is in the address, the
 * pinned one when it names none.
 */
export function DataTab({ glance }: { glance: Glance }) {
  const { sessions, recording } = glance
  const [params, setParams] = useSearchParams()
  const [sort, setSort] = useState<EpisodeSort>('newest')
  const [outcome, setOutcome] = useState<OutcomeFilter>('all')
  const [text, setText] = useState('')
  // By `episodeKey`; only the chosen session's shown episodes count, so one filtered away or in another session is not.
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const preferences = useLoaded(loadPreferences)
  const disk = useLoaded(loadDisk)
  const reloadDisk = disk.reload
  // Read again whenever the episodes are: what was recorded, deleted or compressed is what moves it.
  useEffect(reloadDisk, [sessions.episodes, reloadDisk])
  const listed = sessions.sessions ?? []
  const chosen = listed.find((session) => session.name === params.get('session')) ?? sessions.pinned ?? listed[0]
  const recordingIndex =
    recording?.recording === true && recording.session === chosen?.name ? episodeOfPath(recording.path) : null
  // Every episode but the one being recorded, which is not finished, for what is picked from them.
  const pickable = savedEpisodes(sessions.episodes, recording)
  const saved = sessions.episodes.filter(
    (episode) => episode.session === chosen?.name && episode.index !== recordingIndex
  )
  const episodes = shownEpisodes(saved, sort, outcome, text)
  const selectedKeys = episodes.map(episodeKey).filter((key) => selected.has(key))
  // What Download and LeRobot open with: the episodes selected, else the chosen session whole.
  const initial = selectedKeys.length > 0 ? selectedKeys : saved.map(episodeKey)
  const select = (keys: string[], on: boolean) =>
    setSelected((was) => {
      const next = new Set(was)
      for (const key of keys) {
        if (on) next.add(key)
        else next.delete(key)
      }
      return next
    })

  return (
    <section className="flex min-h-[560px] min-w-0 flex-1 flex-col overflow-hidden rounded-lg bg-card md:flex-row lg:min-h-0">
      <nav
        aria-label="Sessions"
        className="flex max-h-60 shrink-0 flex-col gap-1 overflow-y-auto border-b border-line p-3 md:max-h-none md:w-64 md:border-r md:border-b-0"
      >
        <span className="flex flex-wrap items-center justify-between gap-2 pb-1 pl-1">
          <span className="text-sm font-semibold">Sessions</span>
          <span className="flex flex-wrap items-center gap-1">
            <ExportLeRobot sessions={listed} episodes={pickable} initial={initial} />
            <DownloadEpisodes sessions={listed} episodes={pickable} initial={initial} />
            <FullscreenToggle className="bg-surface" />
          </span>
        </span>
        {listed.map((session) => (
          <button
            key={session.name}
            type="button"
            aria-current={session.name === chosen?.name ? 'true' : undefined}
            onClick={() => setParams({ session: session.name }, { replace: true })}
            className={cn(
              'flex min-h-11 shrink-0 cursor-pointer flex-col items-start gap-0.5 rounded-[10px] px-3 py-2 text-left',
              session.name === chosen?.name ? 'bg-ink text-white' : 'hover:bg-surface'
            )}
          >
            <span className="flex w-full items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-semibold">{session.name}</span>
              {session.pinned && <PinnedBadge />}
            </span>
            <span className={cn('text-xs', session.name === chosen?.name ? 'text-white/70' : 'text-muted')}>
              {episodesText(session.episodes)} · {whenText(session.modified_at)}
            </span>
          </button>
        ))}
        {sessions.sessions !== null && listed.length === 0 && (
          <span className="px-1 text-sm text-muted">{NO_SESSIONS}</span>
        )}
        <div className="mt-auto flex shrink-0 flex-col items-start gap-3 pt-3">
          <OwnData />
          {disk.value && <DiskSpace disk={disk.value} />}
        </div>
      </nav>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {chosen && (
          <div className="flex shrink-0 items-center gap-3 border-b border-line px-4 py-3">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex items-center gap-2">
                <span className="truncate text-lg font-semibold">{chosen.name}</span>
                {chosen.pinned && <PinnedBadge />}
              </span>
              <span className="flex flex-wrap gap-x-4 gap-y-0.5 text-sm">
                <Said label="Task" value={chosen.task} />
                <Said label="Operator" value={chosen.operator} />
                <Said label="Episodes" value={String(chosen.episodes)} />
                {preferences.value && (
                  <span className="flex gap-1.5">
                    <span className="text-muted">Auto-compress</span>
                    <span>{preferences.value.auto_compress ? 'on' : 'off'}</span>
                    <Link to="/settings?tab=compression" className="font-medium text-muted underline">
                      Change
                    </Link>
                  </span>
                )}
              </span>
            </div>
            <RenameSession session={chosen} onRenamed={(name) => setParams({ session: name }, { replace: true })} />
            <DeleteSession
              session={chosen}
              recording={recordingIndex !== null}
              onDeleted={() => setParams({}, { replace: true })}
            />
          </div>
        )}
        {chosen && saved.length > 0 && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-3 py-2">
            <span className="flex size-9 items-center justify-center">
              <PickBox
                checked={episodes.length > 0 && selectedKeys.length === episodes.length}
                partly={selectedKeys.length > 0 && selectedKeys.length < episodes.length}
                onChange={(on) => select(episodes.map(episodeKey), on)}
                label="Select every episode shown"
              />
            </span>
            <Select value={sort} options={SORTS} onChange={setSort} label="Sort" size="sm" className="w-44" />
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
                aria-label="Search notes and annotations"
                className="min-w-0 flex-1 bg-transparent outline-none"
              />
            </label>
            <span className="text-xs text-muted">
              {selectedKeys.length > 0
                ? `${selectedKeys.length} selected`
                : episodes.length === saved.length
                  ? episodesText(saved.length)
                  : `${episodes.length} of ${saved.length}`}
            </span>
            <MoveEpisodes
              sessions={listed}
              from={chosen.name}
              picked={selectedKeys}
              onMoved={() => setSelected(new Set())}
            />
          </div>
        )}
        <ErrorNote error={sessions.error} />
        <ul className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto p-3" data-testid="data-episodes">
          {recordingIndex !== null && (
            <li className="flex min-h-11 items-center gap-2 rounded-[10px] bg-[#fff1ea] px-3">
              <span className="font-mono text-sm font-semibold">{episodeLabel(recordingIndex)}</span>
              <span className="flex-1 text-sm text-muted">Recording: listed here once it stops</span>
              <span className="rounded-[7px] bg-accent px-2 py-0.5 text-xs font-bold">REC</span>
            </li>
          )}
          {episodes.map((episode) => (
            <EpisodeItem
              key={episode.index}
              episode={episode}
              selected={selected.has(episodeKey(episode))}
              onSelect={(on) => select([episodeKey(episode)], on)}
              onChanged={sessions.reload}
            />
          ))}
          {chosen && saved.length > 0 && episodes.length === 0 && (
            <li className="flex flex-1 items-center justify-center text-sm text-muted">
              No episode of {chosen.name} matches.
            </li>
          )}
          {chosen && saved.length === 0 && recordingIndex === null && (
            <li className="flex flex-1 flex-col items-center justify-center gap-1 text-sm text-muted">
              {/* An OpenYAM drawing a figure eight in the air, waiting on the first episode. */}
              <Animation src={traceUrl} loops={3} className="h-32 w-40" />
              Nothing recorded into {chosen.name} yet.
            </li>
          )}
        </ul>
      </div>
    </section>
  )
}

/** How full the disk the episodes are on is, the bar filling as it does; low once a recording would be refused for
 * want of room. */
function DiskSpace({ disk }: { disk: Schemas['Disk'] }) {
  const usedPct = disk.total_bytes ? 100 * (1 - disk.free_bytes / disk.total_bytes) : 100
  return (
    <div className="flex w-full flex-col gap-1.5 px-1" data-testid="disk-space">
      <span className={cn('text-xs', disk.low ? 'font-semibold text-bad-ink' : 'text-muted')}>
        {sizeText(disk.total_bytes - disk.free_bytes)} used of {sizeText(disk.total_bytes)} ·{' '}
        {sizeText(disk.free_bytes)} free
      </span>
      <span className="h-1.5 overflow-hidden rounded-full bg-surface-2">
        <span
          className={cn('block h-full rounded-full', disk.low ? 'bg-bad' : 'bg-ink')}
          style={{ width: `${usedPct}%` }}
        />
      </span>
      {disk.low && (
        <span className="text-xs text-bad-ink">Too full to record: delete or compress episodes to make room.</span>
      )}
    </div>
  )
}

function PinnedBadge() {
  return (
    <span
      title="Recording goes into this session"
      className="shrink-0 rounded-[6px] bg-accent px-1.5 py-0.5 text-[11px] font-bold text-ink"
    >
      Pinned
    </span>
  )
}

function Said({ label, value }: { label: string; value: string | null }) {
  return (
    <span className="flex min-w-0 gap-1.5">
      <span className="text-muted">{label}</span>
      <span className={cn('truncate', value === null && 'text-subtle')}>{value ?? '—'}</span>
    </span>
  )
}

/**
 * One saved episode: its box to select it by, the summary every list shows, what its file holds, and what can be done
 * with it.
 */
function EpisodeItem({
  episode,
  selected,
  onSelect,
  onChanged,
}: {
  episode: Schemas['Episode']
  selected: boolean
  onSelect: (on: boolean) => void
  onChanged: () => void
}) {
  const label = episodeLabel(episode.index)
  // A file cut off before its summary says no recording time; when it was last written is the nearest there is.
  const recordedAt = whenText(episode.recorded_at ?? episode.modified_at)
  const held = [
    episode.message_count === null ? null : `${episode.message_count.toLocaleString()} messages`,
    episode.topic_count === null ? null : `${episode.topic_count} topics`,
  ].filter((part) => part !== null)
  // The episode being recorded is not listed, so one not finished is one whose recording was cut off.
  const cameras = !episode.finished
    ? 'Cut off: its recording stopped without finishing the file, by a crash or a power cut. Download or delete it.'
    : episode.cameras.length
      ? episode.cameras.join(' · ')
      : 'No cameras'
  return (
    <li className="flex flex-col gap-3 rounded-[10px] bg-[#f7f7f5] p-3">
      <div className="flex flex-col gap-2 lg:flex-row lg:gap-8">
        <div className="flex items-start gap-3 lg:w-80 lg:shrink-0">
          <PickBox checked={selected} partly={false} onChange={onSelect} label={`Select episode ${label}`} />
          <EpisodeSummary episode={episode} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1 text-[13px]">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{recordedAt}</span>
            {episode.finished && <EpisodeOutcome episode={episode} onChanged={onChanged} />}
          </span>
          {held.length > 0 && <span className="text-muted">{held.join(' · ')}</span>}
          <span className="truncate text-muted" title={cameras}>
            {cameras}
          </span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {episode.finished && (
          <Link
            to={inspectPath(episode)}
            aria-label={`Inspect episode ${label}`}
            className={buttonVariants({ variant: 'dark', size: 'sm' })}
          >
            <Maximize2 className="size-4" />
            Inspect
          </Link>
        )}
        <a
          href={episodeMcapPath(episode.session, episode.index)}
          download
          aria-label={`Download episode ${label}`}
          className={buttonVariants({ variant: 'quiet', size: 'sm' })}
        >
          <Download className="size-4" />
          Download
        </a>
        {episode.finished && !episode.compressed && <CompressEpisode episode={episode} size="sm" />}
        <span className="flex-1" />
        <DeleteEpisode episode={episode} size="icon" onDeleted={onChanged} />
      </div>
    </li>
  )
}
