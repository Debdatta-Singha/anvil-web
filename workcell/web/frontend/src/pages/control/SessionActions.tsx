import { Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { episodesText } from '@/api/teleop'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Dialog, DialogClose, DialogContent } from '@/components/ui/Dialog'
import { Spinner } from '@/components/ui/Spinner'
import { useAction } from '@/lib/useAction'

/** Rename, from its icon, once a new name is given; a refusal, a name taken say, stays in the dialog saying why. */
export function RenameSession({
  session,
  onRenamed,
}: {
  session: Schemas['SessionInfo']
  onRenamed: (name: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(session.name)
  const rename = useAction()
  const trimmed = name.trim()

  async function save() {
    const path = { name: session.name }
    const renamed = await rename.run('rename', () =>
      call(client.POST('/api/v1/sessions/{name}/rename', { params: { path }, body: { name: trimmed } }))
    )
    if (!renamed) return
    setOpen(false)
    onRenamed(trimmed)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        size="icon"
        aria-label={`Rename the session ${session.name}`}
        title="Rename"
        onClick={() => {
          rename.clearError()
          setName(session.name)
          setOpen(true)
        }}
      >
        <Pencil className="size-4" />
      </Button>
      {open && (
        <DialogContent
          title={`Rename ${session.name}`}
          description="Its folder on the machine takes the new name, and its episodes move with it."
          className="max-w-110"
        >
          <form
            className="contents"
            onSubmit={(event) => {
              event.preventDefault()
              if (rename.pending === null && trimmed && trimmed !== session.name) void save()
            }}
          >
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              Session name
              <input
                className="rounded-sm border border-line-strong bg-card px-3.5 py-3 text-base font-normal outline-none focus:border-ink"
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="off"
                autoFocus
              />
            </label>
            <ErrorNote error={rename.error} />
            <div className="flex justify-end gap-2.5">
              <DialogClose asChild>
                <Button variant="quiet">Cancel</Button>
              </DialogClose>
              <Button
                type="submit"
                variant="dark"
                disabled={rename.pending !== null || !trimmed || trimmed === session.name}
              >
                {rename.pending ? <Spinner /> : null}
                Rename
              </Button>
            </div>
          </form>
        </DialogContent>
      )}
    </Dialog>
  )
}

/**
 * Delete, from its icon, once confirmed by a dialog saying how many episodes go with it; held, saying why, while one is
 * being `recording` into it, which the backend refuses too.
 */
export function DeleteSession({
  session,
  recording,
  onDeleted,
}: {
  session: Schemas['SessionInfo']
  recording: boolean
  onDeleted: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  const remove = useAction()
  const pinned = session.pinned ? ' It’s the pinned session, so recording goes into a new one after.' : ''
  return (
    <Dialog open={confirming} onOpenChange={setConfirming}>
      <Button
        size="icon"
        className="text-bad-ink"
        aria-label={`Delete the session ${session.name}`}
        title="Delete"
        onClick={() => {
          remove.clearError()
          setConfirming(true)
        }}
      >
        <Trash2 className="size-4" />
      </Button>
      {confirming && (
        <DialogContent
          title={`Delete ${session.name}?`}
          description={
            recording
              ? `An episode is being recorded into ${session.name}. Stop the recording to delete the session.`
              : session.episodes === 0
                ? `This deletes the empty session from the machine.${pinned}`
                : `This permanently deletes the session and its ${episodesText(session.episodes)}, their camera video and joint data, from the machine. It can’t be undone.${pinned}`
          }
          className="max-w-110"
        >
          <ErrorNote error={remove.error} />
          <div className="flex justify-end gap-2.5">
            <DialogClose asChild>
              <Button variant="quiet">Cancel</Button>
            </DialogClose>
            <Button
              variant="danger"
              disabled={recording || remove.pending !== null}
              onClick={async () => {
                const path = { name: session.name }
                const deleted = await remove.run('delete', () =>
                  call(client.DELETE('/api/v1/sessions/{name}', { params: { path } }))
                )
                if (!deleted) return
                setConfirming(false)
                onDeleted()
              }}
            >
              {remove.pending ? <Spinner /> : <Trash2 className="size-4" />}
              {session.episodes === 0 ? 'Delete' : `Delete ${episodesText(session.episodes)}`}
            </Button>
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}
