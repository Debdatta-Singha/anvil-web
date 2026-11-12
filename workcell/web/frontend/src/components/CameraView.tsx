import { useEffect, useRef, useState } from 'react'

import { cameraStream, type Frame } from '@/api/cameras'
import { cn } from '@/lib/utils'

// A camera is called stalled once no frame has come for this many of its periods, and never sooner than this.
const STALE_PERIODS = 3
const STALE_MIN_MS = 2000
const STALE_CHECK_MS = 500

/**
 * One camera, drawn newest-wins: a frame that arrives while the last is still decoding replaces any waiting, so a slow
 * device shows fewer frames, never a growing lag. Fitted whole into its box.
 */
export function CameraView({
  camera,
  rate,
  label = camera,
  className,
}: {
  camera: string
  rate: number
  /** What it is called over the view, where its stream's name is not what a person calls it. */
  label?: string
  className?: string
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [drawn, setDrawn] = useState(false)
  // When the last frame came, once frames have stopped coming: the frame left on the canvas is no longer what it sees.
  const [staleSince, setStaleSince] = useState<Date | null>(null)

  useEffect(() => {
    let decoding = false
    let waiting: Frame | null = null
    let stopped = false
    let lastFrameMs: number | null = null
    let lastFrameAt = new Date()
    const staleAfterMs = Math.max(STALE_PERIODS * (1000 / rate), STALE_MIN_MS)
    const watch = setInterval(() => {
      if (lastFrameMs !== null && performance.now() - lastFrameMs > staleAfterMs) setStaleSince(lastFrameAt)
    }, STALE_CHECK_MS)

    async function draw(frame: Frame) {
      decoding = true
      try {
        const canvas = canvasRef.current
        // Decoded at the size it is shown, never larger than it came: a thumbnail of a 1080p camera is not decoded
        // into a 1080p canvas.
        const { width_px: width, height_px: height } = frame.header
        const shown = canvas === null ? 1 : Math.min(canvas.clientWidth / width, canvas.clientHeight / height)
        const scale = Math.min(1, (shown || 1) * window.devicePixelRatio)
        const bitmap = await createImageBitmap(new Blob([frame.jpeg], { type: 'image/jpeg' }), {
          resizeWidth: Math.max(1, Math.round(width * scale)),
          resizeHeight: Math.max(1, Math.round(height * scale)),
        })
        if (!stopped && canvas !== null) {
          if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
            canvas.width = bitmap.width
            canvas.height = bitmap.height
          }
          canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
          setDrawn(true)
          setError(null)
        }
        bitmap.close()
      } catch (decodeError) {
        if (!stopped) setError(`a frame from ${camera} would not decode: ${String(decodeError)}`)
      }
      decoding = false
      const next = waiting
      waiting = null
      if (next !== null && !stopped) void draw(next)
    }

    const unsubscribe = cameraStream.subscribe(camera, rate, {
      frame: (frame) => {
        lastFrameMs = performance.now()
        lastFrameAt = new Date()
        setStaleSince(null)
        if (decoding) {
          waiting = frame
          return
        }
        void draw(frame)
      },
      error: setError,
    })
    return () => {
      stopped = true
      clearInterval(watch)
      unsubscribe()
    }
  }, [camera, rate])

  return (
    <div className={cn('relative overflow-hidden rounded-lg bg-ink', className)}>
      <canvas ref={canvasRef} aria-label={label} className="size-full object-contain" />
      {(!drawn || error !== null || staleSince !== null) && (
        <div
          title={error ?? undefined}
          className={cn(
            'absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-faint',
            drawn && 'bg-ink/70'
          )}
        >
          {error !== null
            ? 'No video'
            : staleSince !== null
              ? `No frame from ${camera} since ${staleSince.toLocaleTimeString([], { hour12: false })}`
              : `Waiting for ${camera}…`}
        </div>
      )}
      <span className="absolute top-2 left-2 rounded-sm bg-ink/60 px-2 py-1 font-mono text-xs text-white">{label}</span>
    </div>
  )
}
