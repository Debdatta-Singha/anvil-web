import { FolderInput } from 'lucide-react'
import { useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { episodesText } from '@/api/teleop'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Dialog, DialogClose, DialogContent } from '@/components/ui/Dialog'
import { Spinner } from '@/components/ui/Spinner'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

// The choice that makes a session rather than naming one there is.
const NEW = ''

/**
 * Move to…, for the `picked` episodes of the session `from`: into another session there is, or a new one named here.
 * Each becomes the next episode of the session it goes into; what its file says it was recorded under stays.
 */
export function MoveEpisodes({
  sessions,
  from,
  picked,
  onMoved,
}: {
  sessions: Schemas['SessionInfo'][]
  from: string
  picked: string[]
  onMoved: (session: string) => void
}) {
  const [open, setOpen] = useState(false)
  const others = sessions.filter((session) => session.name !== from)
  const [into, setInto] = useState(NEW)
  const [name, setName] = useState('')
  const move = useAction()
  const target = into === NEW ? name.trim() : into

  async function save() {
    const moved = await move.run('move', () =>
      call(client.POST('/api/v1/episodes/move', { body: { episodes: picked, session: target } }))
    )
    if (!moved) return
    setOpen(false)
    onMoved(target)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        variant="quiet"
        size="sm"
        disabled={picked.length === 0}
        onClick={() => {
          move.clearError()
          setInto(others[0]?.name ?? NEW)
          setName('')
          setOpen(true)
        }}
      >
        <FolderInput className="size-4" />
        Move to…
      </Button>
      {open && (
        <DialogContent
          title={`Move ${episodesText(picked.length)}`}
          description={`Out of ${from}, each as the next episode of the session you pick. Its file keeps the task it was recorded with.`}
          className="max-w-110"
        >
          <form
            className="contents"
            onSubmit={(event) => {
              event.preventDefault()
              if (move.pending === null && target) void save()
            }}
          >
            <div
              role="radiogroup"
              aria-label="Session to move into"
              className="flex max-h-72 flex-col gap-1 overflow-y-auto"
            >
              {others.map((session) => (
                <SessionChoice
                  key={session.name}
                  checked={into === session.name}
                  onCheck={() => setInto(session.name)}
                  label={session.name}
                  detail={`${episodesText(session.episodes)}${session.task ? ` · ${session.task}` : ''}`}
                />
              ))}
              <SessionChoice checked={into === NEW} onCheck={() => setInto(NEW)} label="A new session" />
            </div>
            {into === NEW && (
              <label className="flex flex-col gap-1.5 text-sm font-semibold">
                New session&apos;s name
                <input
                  className="rounded-sm border border-line-strong bg-card px-3.5 py-3 text-base font-normal outline-none focus:border-ink"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="e.g. cube-picks-best"
                  autoComplete="off"
                  autoFocus
                />
              </label>
            )}
            <ErrorNote error={move.error} />
            <div className="flex justify-end gap-2.5">
              <DialogClose asChild>
                <Button variant="quiet">Cancel</Button>
              </DialogClose>
              <Button type="submit" variant="dark" disabled={move.pending !== null || !target}>
                {move.pending ? <Spinner /> : <FolderInput className="size-4" />}
                Move
              </Button>
            </div>
          </form>
        </DialogContent>
      )}
    </Dialog>
  )
}

function SessionChoice({
  checked,
  onCheck,
  label,
  detail,
}: {
  checked: boolean
  onCheck: () => void
  label: string
  detail?: string
}) {
  return (
    <label
      className={cn(
        'flex min-h-12 cursor-pointer items-center gap-3 rounded-[10px] px-3',
        checked ? 'bg-surface-2' : 'bg-[#f7f7f5] hover:bg-surface'
      )}
    >
      <input type="radio" className="size-4.5 shrink-0 accent-ink" checked={checked} onChange={onCheck} />
      <span className="min-w-0 flex-1 truncate font-semibold">{label}</span>
      {detail && <span className="shrink-0 truncate text-sm text-muted">{detail}</span>}
    </label>
  )
}
