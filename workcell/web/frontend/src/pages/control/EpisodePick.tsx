import { ChevronDown, ChevronRight } from 'lucide-react'
import { useEffect, useRef } from 'react'

import type { Schemas } from '@/api/client'
import { episodeLabel, episodesText, sizeText } from '@/api/teleop'

import { bySession, episodeKey } from './archive'
import { clockText } from './time'

/**
 * A pick of sessions and episodes: every session with an episode in `episodes`, each opened out to its episodes, a
 * session picked whole or an episode at a time. `picked` holds each picked episode's `episodeKey`, `opened` each
 * session shown opened out.
 */
export function EpisodePick({
  sessions,
  episodes,
  picked,
  setPicked,
  opened,
  setOpened,
}: {
  sessions: Schemas['SessionInfo'][]
  episodes: Schemas['Episode'][]
  picked: ReadonlySet<string>
  setPicked: (update: (was: ReadonlySet<string>) => ReadonlySet<string>) => void
  opened: ReadonlySet<string>
  setOpened: (update: (was: ReadonlySet<string>) => ReadonlySet<string>) => void
}) {
  const grouped = bySession(episodes)
  const listed = sessions.filter((session) => grouped.has(session.name))
  const toggle = (keys: string[], on: boolean) =>
    setPicked((was) => {
      const next = new Set(was)
      for (const key of keys) {
        if (on) next.add(key)
        else next.delete(key)
      }
      return next
    })

  return (
    <ul className="flex max-h-[55dvh] flex-col gap-1 overflow-y-auto" data-testid="download-pick">
      {listed.map((session) => {
        const held = grouped.get(session.name) ?? []
        const keys = held.map(episodeKey)
        const count = keys.filter((key) => picked.has(key)).length
        const isOpen = opened.has(session.name)
        return (
          <li key={session.name} className="flex flex-col rounded-[10px] bg-[#f7f7f5]">
            <div className="flex min-h-12 items-center gap-2 px-2">
              <button
                type="button"
                aria-label={`${isOpen ? 'Hide' : 'Show'} the episodes of ${session.name}`}
                aria-expanded={isOpen}
                onClick={() =>
                  setOpened((was) => {
                    const next = new Set(was)
                    if (isOpen) next.delete(session.name)
                    else next.add(session.name)
                    return next
                  })
                }
                className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-sm hover:bg-surface"
              >
                {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
              </button>
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                <PickBox
                  checked={count === keys.length}
                  partly={count > 0 && count < keys.length}
                  onChange={(on) => toggle(keys, on)}
                  label={`Pick every episode of ${session.name}`}
                />
                <span className="min-w-0 flex-1 truncate font-semibold">{session.name}</span>
                <span className="shrink-0 text-sm text-muted">
                  {count > 0 && count < keys.length ? `${count} of ` : ''}
                  {episodesText(keys.length)} ·{' '}
                  {sizeText(held.reduce((total, episode) => total + episode.size_bytes, 0))}
                </span>
              </label>
            </div>
            {isOpen && (
              <ul className="flex flex-col pb-1.5 pl-13">
                {[...held]
                  .sort((a, b) => a.index - b.index)
                  .map((episode) => (
                    <li key={episode.index}>
                      <label className="flex min-h-10 cursor-pointer items-center gap-3 pr-3 text-sm">
                        <PickBox
                          checked={picked.has(episodeKey(episode))}
                          partly={false}
                          onChange={(on) => toggle([episodeKey(episode)], on)}
                          label={`Pick episode ${episodeLabel(episode.index)} of ${session.name}`}
                        />
                        <span className="font-mono font-semibold">{episodeLabel(episode.index)}</span>
                        <span className="flex-1 font-mono text-muted">
                          {episode.duration_s === null ? '—' : clockText(episode.duration_s)}
                        </span>
                        {episode.outcome === 'success' || episode.outcome === 'failure' ? (
                          <span className="text-muted capitalize">{episode.outcome}</span>
                        ) : null}
                        <span className="w-18 text-right font-mono text-muted">{sizeText(episode.size_bytes)}</span>
                      </label>
                    </li>
                  ))}
              </ul>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** A checkbox that also shows a pick in part, which a plain input can only be told through its DOM node. */
export function PickBox({
  checked,
  partly,
  onChange,
  label,
}: {
  checked: boolean
  partly: boolean
  onChange: (on: boolean) => void
  label: string
}) {
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (box.current) box.current.indeterminate = partly
  }, [partly])
  return (
    <input
      ref={box}
      type="checkbox"
      aria-label={label}
      className="size-5 shrink-0 accent-ink"
      checked={checked}
      onChange={(event) => onChange(event.target.checked)}
    />
  )
}
