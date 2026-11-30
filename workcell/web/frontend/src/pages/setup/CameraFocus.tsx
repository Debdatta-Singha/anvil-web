import { RotateCw } from 'lucide-react'
import { useEffect, useState } from 'react'

import { call, client, errorText } from '@/api/client'
import { CameraView } from '@/components/CameraView'
import { Spinner } from '@/components/ui/Spinner'
import { useHealth } from '@/health/context'
import { cn } from '@/lib/utils'

// Frames a second asked of the camera while focusing: enough to follow a hand on the lens.
const FOCUS_RATE_HZ = 15

type Opened =
  | { state: 'opening' }
  | { state: 'open'; names: string[]; failing: string[] }
  | { state: 'failed'; error: string }

/** The workcell's cameras, opened as this is shown, a camera plugged back in included; they stay open while watched. */
function useOpenCameras(): Opened {
  const [opened, setOpened] = useState<Opened>({ state: 'opening' })
  useEffect(() => {
    let stale = false
    void (async () => {
      try {
        const open = await call(client.POST('/api/v1/cameras'))
        const failing = open.filter((camera) => camera.error !== null)
        if (!stale) {
          setOpened({
            state: 'open',
            names: open.filter((camera) => camera.error === null).map((camera) => camera.name),
            failing: failing.map((camera) => `${camera.name} ${camera.error}`),
          })
        }
      } catch (refused) {
        if (!stale) setOpened({ state: 'failed', error: errorText(refused) })
      }
    })()
    return () => {
      stale = true
    }
  }, [])
  return opened
}

/**
 * Guides a hand turning a manual-focus lens, where the camera has one: one camera at a time, live and as big as the
 * page allows, under what to do. How sharp it is is the operator's eye to judge: a score of it depends on how far away
 * what the camera sees is.
 */
export function CameraFocus() {
  const opened = useOpenCameras()
  const [picked, setPicked] = useState<string | null>(null)
  const inSim = useHealth().glance.sim === true

  if (opened.state === 'opening') {
    return (
      <p className="flex items-center gap-2 text-sm text-muted">
        <Spinner className="size-4" />
        Opening the cameras…
      </p>
    )
  }
  if (opened.state === 'failed') {
    return <p className="text-sm text-bad-ink">The cameras did not open: {opened.error}</p>
  }
  if (opened.names.length === 0) {
    return opened.failing.length > 0 ? (
      <p className="text-sm text-bad-ink">No camera is delivering: {opened.failing.join('; ')}</p>
    ) : (
      <p className="text-sm text-muted">The workcell names no camera, so there is nothing to focus.</p>
    )
  }
  const camera = picked !== null && opened.names.includes(picked) ? picked : opened.names[0]!
  return (
    <div className="flex flex-col gap-4">
      {!inSim && (
        <p
          className="flex items-center gap-3 rounded-md border-2 border-accent bg-accent/10 px-4 py-3 text-base font-semibold"
          data-testid="focus-note"
        >
          <RotateCw className="size-5 shrink-0 text-accent" />
          Anvil cameras focus by hand: twist the lens in or out until the image is sharp. A RealSense focuses itself, so
          there is nothing to turn; just check its image is sharp.
        </p>
      )}
      {opened.names.length > 1 && (
        <div role="group" aria-label="Camera" className="flex flex-wrap gap-1 self-start rounded-md bg-surface p-1">
          {opened.names.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={name === camera}
              onClick={() => setPicked(name)}
              className={cn(
                'h-10 cursor-pointer rounded-[11px] px-4 font-mono text-sm',
                name === camera ? 'bg-ink font-semibold text-white' : 'hover:bg-surface-2'
              )}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      <CameraView key={camera} camera={camera} rate={FOCUS_RATE_HZ} className="aspect-video w-full max-w-240" />
    </div>
  )
}
