import { FileArchive } from 'lucide-react'
import { useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { episodeLabel } from '@/api/teleop'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Dialog, DialogClose, DialogContent } from '@/components/ui/Dialog'
import { Spinner } from '@/components/ui/Spinner'
import { useHealth } from '@/health/context'
import { useAction } from '@/lib/useAction'
import { sentence } from '@/lib/utils'

import { busyFor } from './glance'

/**
 * Compress, once confirmed, which re-encodes the episode's cameras as H.264 for good; it says Compressing… and then
 * Compressed as the list does, and a refusal stays on the confirmation, saying why.
 */
export function CompressEpisode({ episode, size }: { episode: Schemas['Episode']; size?: 'sm' | 'md' }) {
  const [confirming, setConfirming] = useState(false)
  const compress = useAction()
  const busy = busyFor(useHealth().glance)
  return (
    <Dialog open={confirming} onOpenChange={setConfirming}>
      <Button
        variant="quiet"
        size={size}
        disabled={episode.compressed || episode.compressing || compress.pending !== null}
        onClick={() => {
          compress.clearError()
          setConfirming(true)
        }}
      >
        {episode.compressing ? <Spinner className="size-4" /> : <FileArchive className="size-4" />}
        {episode.compressing ? 'Compressing…' : episode.compressed ? 'Compressed' : 'Compress'}
      </Button>
      {confirming && (
        <DialogContent
          title={`Compress episode ${episodeLabel(episode.index)}?`}
          description="Its camera frames are re-encoded as H.264 video, a small part of their size, and the recording on the machine is replaced. Compression is lossy: the original frames are gone for good and it can’t be undone. Nothing else in the recording changes."
          className="max-w-110"
        >
          {busy !== null && (
            <p className="text-sm text-warn">
              {sentence(busy)}, and compressing steps aside for it: compress once the robot is idle.
            </p>
          )}
          <ErrorNote error={compress.error} />
          <div className="flex justify-end gap-2.5">
            <DialogClose asChild>
              <Button variant="quiet">Cancel</Button>
            </DialogClose>
            <Button
              variant="dark"
              disabled={compress.pending !== null || busy !== null}
              onClick={async () => {
                const path = { session: episode.session, index: episode.index }
                const asked = await compress.run('compress', () =>
                  call(client.POST('/api/v1/episodes/{session}/{index}/compress', { params: { path } }))
                )
                if (asked) setConfirming(false)
              }}
            >
              <FileArchive className="size-4" />
              Compress for good
            </Button>
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}
