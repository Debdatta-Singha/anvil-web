import { Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { episodeLabel } from '@/api/teleop'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Dialog, DialogClose, DialogContent } from '@/components/ui/Dialog'
import { useAction } from '@/lib/useAction'

/**
 * Delete, from a trigger showing `children` beside its icon, or the icon alone, once confirmed; a refusal stays on the
 * confirmation, saying why.
 */
export function DeleteEpisode({
  episode,
  size,
  onDeleted,
  children,
}: {
  episode: Schemas['Episode']
  size?: 'sm' | 'md' | 'icon'
  onDeleted: () => void
  children?: ReactNode
}) {
  const [confirming, setConfirming] = useState(false)
  const remove = useAction()
  return (
    <Dialog open={confirming} onOpenChange={setConfirming}>
      <Button
        variant="quiet"
        size={size}
        className="text-bad-ink"
        aria-label={`Delete episode ${episodeLabel(episode.index)}`}
        title={children === undefined ? 'Delete' : undefined}
        onClick={() => {
          remove.clearError()
          setConfirming(true)
        }}
      >
        <Trash2 className="size-4" />
        {children}
      </Button>
      {confirming && (
        <DialogContent
          title={`Delete episode ${episodeLabel(episode.index)}?`}
          description="This permanently deletes the episode, its camera video and joint data from the robot’s computer. It can’t be undone."
          className="max-w-110"
        >
          <ErrorNote error={remove.error} />
          <div className="flex justify-end gap-2.5">
            <DialogClose asChild>
              <Button variant="quiet">Cancel</Button>
            </DialogClose>
            <Button
              variant="danger"
              disabled={remove.pending !== null}
              onClick={async () => {
                const path = { session: episode.session, index: episode.index }
                const deleted = await remove.run('delete', () =>
                  call(client.DELETE('/api/v1/episodes/{session}/{index}', { params: { path } }))
                )
                if (!deleted) return
                setConfirming(false)
                onDeleted()
              }}
            >
              <Trash2 className="size-4" />
              Delete permanently
            </Button>
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}
