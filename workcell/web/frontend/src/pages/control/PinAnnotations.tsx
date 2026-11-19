import { Check, Pin } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { call, client } from '@/api/client'
import { useEvents, type StreamEvent } from '@/api/stream'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import type { useAction } from '@/lib/useAction'
import { useLoaded } from '@/pages/robot-info/data'

const loadPresets = () => call(client.GET('/api/v1/annotation-presets'))

// How long a pinned annotation's button shows it was pinned.
const PINNED_MS = 1500

/** The annotations defined under Settings › Annotations, a button each that pins it to now in the episode being
 *  recorded, as a Quest button set to Pin annotation does; nothing while none is defined. */
export function PinAnnotations({ recording, action }: { recording: boolean; action: ReturnType<typeof useAction> }) {
  const presets = useLoaded(loadPresets)
  const { reload } = presets
  useEvents(
    useCallback(
      (event: StreamEvent) => {
        if (event.kind === 'settings') reload()
      },
      [reload]
    )
  )
  const [pinned, setPinned] = useState<number | null>(null)
  useEffect(() => {
    if (pinned === null) return
    const timer = setTimeout(() => setPinned(null), PINNED_MS)
    return () => clearTimeout(timer)
  }, [pinned])

  const list = presets.value ?? []
  if (list.length === 0) return null
  const pin = async (preset_id: number) => {
    const path = { preset_id }
    if (
      await action.run(`pin:${preset_id}`, () =>
        call(client.POST('/api/v1/annotation-presets/{preset_id}/pin', { params: { path } }))
      )
    ) {
      setPinned(preset_id)
    }
  }
  return (
    <section aria-label="Pin annotation" className="flex shrink-0 flex-col gap-1.5">
      <span className="px-1 text-[13px] font-semibold text-muted">Pin annotation</span>
      <div className="flex flex-wrap gap-1.5">
        {list.map((preset) => (
          <Button
            key={preset.id}
            size="sm"
            className="max-w-full"
            title={recording ? undefined : 'Start recording to pin an annotation'}
            disabled={!recording || action.pending !== null}
            onClick={() => void pin(preset.id)}
          >
            {action.pending === `pin:${preset.id}` ? (
              <Spinner />
            ) : pinned === preset.id ? (
              <Check className="size-4" />
            ) : (
              <Pin className="size-4" />
            )}
            <span className="truncate">{preset.value ? `${preset.key} = ${preset.value}` : preset.key}</span>
          </Button>
        ))}
      </div>
    </section>
  )
}
