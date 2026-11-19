import { X } from 'lucide-react'
import { useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

import { annotationTime, scrubText } from './episodeAnnotations'

type Annotation = Schemas['EpisodeAnnotation']

const input =
  'h-11 min-w-0 rounded-sm border border-line-strong bg-card px-3 text-[15px] outline-none placeholder:text-subtle focus:border-ink'

/**
 * What is said about an episode, key/value pairs each on the whole episode or pinned to a time on the scrubber, `t_s`:
 * Add annotation pins the new one there. Every change is written into the episode's file at once.
 */
export function Annotations({
  path,
  annotations,
  onSaved,
  ticked,
  t_s,
  onSeek,
}: {
  path: { session: string; index: number }
  annotations: Annotation[]
  onSaved: () => void
  /** Whether the episode recorded a tick, which a pinned annotation counts from. */
  ticked: boolean
  t_s: number
  onSeek: (t_s: number) => void
}) {
  const [key, setKey] = useState('')
  const [value, setValue] = useState('')
  const [whole, setWhole] = useState(false)
  const save = useAction()
  // An episode that recorded no tick has no time to pin to.
  const pinned = !whole && ticked

  const put = (next: Annotation[]) =>
    save.run('annotations', async () => {
      await call(client.PUT('/api/v1/episodes/{session}/{index}/annotations', { params: { path }, body: next }))
      onSaved()
    })

  const add = async () => {
    if (await put([...annotations, { key: key.trim(), value: value.trim(), t_s: pinned ? t_s : null }])) {
      setKey('')
      setValue('')
    }
  }

  // The whole episode's first, then the pinned ones in time order; each keeps its place in the file's list.
  const shown = annotations
    .map((annotation, at) => ({ annotation, at, time: annotationTime(annotation) }))
    .sort((left, right) => (left.time ?? -Infinity) - (right.time ?? -Infinity))

  return (
    <section className="mt-2 flex flex-col gap-2 border-t border-line pt-4" aria-label="Annotations">
      <span className="text-sm font-semibold">Annotations</span>
      {shown.length === 0 ? (
        <span className="text-sm text-muted">
          None yet. A key and an optional value, like <span className="font-mono">contact: cup</span> or{' '}
          <span className="font-mono">slipped</span>, pinned to the time on the scrubber or on the whole episode, and
          written into its file.
        </span>
      ) : (
        <ul className="flex flex-col gap-1">
          {shown.map(({ annotation, at, time }) => (
            <li key={at} className="flex min-h-11 items-center gap-2.5 rounded-md bg-surface py-1 pr-1 pl-1.5">
              {time === null ? (
                <span className="w-20 shrink-0 px-2 text-xs font-semibold text-muted">Episode</span>
              ) : (
                <button
                  type="button"
                  onClick={() => onSeek(time)}
                  aria-label={`Go to ${scrubText(time)}`}
                  className="h-9 w-20 shrink-0 cursor-pointer rounded-sm bg-card font-mono text-xs hover:bg-ink hover:text-white"
                >
                  {scrubText(time)}
                </button>
              )}
              <span className="min-w-0 flex-1 text-sm break-words">
                <span className="font-semibold">{annotation.key}</span>
                {annotation.value !== '' && <span className="text-ink-2">: {annotation.value}</span>}
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${annotation.key}`}
                disabled={save.pending !== null}
                onClick={() => void put(annotations.filter((_, other) => other !== at))}
              >
                <X className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          void add()
        }}
      >
        <input
          className={cn(input, 'w-32')}
          value={key}
          onChange={(event) => setKey(event.target.value)}
          placeholder="Key"
          aria-label="Annotation key"
          autoComplete="off"
        />
        <input
          className={cn(input, 'flex-1 basis-40')}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="Value (optional)"
          aria-label="Annotation value"
          autoComplete="off"
        />
        <label
          className={cn(
            'flex min-h-11 cursor-pointer items-center gap-2 text-sm',
            !ticked && 'cursor-not-allowed opacity-40'
          )}
        >
          <input
            type="checkbox"
            className="size-5 accent-ink"
            checked={!pinned}
            disabled={!ticked}
            onChange={(event) => setWhole(event.target.checked)}
          />
          Whole episode
        </label>
        <Button
          type="submit"
          variant="dark"
          size="sm"
          className="ml-auto"
          disabled={key.trim() === '' || save.pending !== null}
        >
          {pinned ? `Add annotation at ${scrubText(t_s)}` : 'Add annotation'}
        </Button>
      </form>
      <ErrorNote error={save.error} />
    </section>
  )
}
