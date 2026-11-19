import { Maximize, Minimize } from 'lucide-react'
import { useContext } from 'react'

import { EStop } from '@/components/EStop'
import { RecordingBadge } from '@/components/RecordingBadge'
import { RobotButtons } from '@/components/RobotRun'
import { cn } from '@/lib/utils'

import { FullscreenContext } from './fullscreenContext'

/** The way in to full screen, or out of it, inside the view it fills the screen with; nothing where none is offered. */
export function FullscreenToggle({ className }: { className?: string }) {
  const fullscreen = useContext(FullscreenContext)
  if (fullscreen === null) return null
  const label = fullscreen.on ? 'Leave full screen' : 'Full screen'
  return (
    <button
      type="button"
      aria-label={label}
      title={fullscreen.on ? 'Leave full screen (Esc)' : 'Full screen: this tab alone (Esc leaves)'}
      onClick={fullscreen.toggle}
      className={cn(
        'pointer-events-auto flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-sm bg-card/90 text-ink-2 hover:bg-card hover:text-ink',
        className
      )}
    >
      {fullscreen.on ? <Minimize className="size-4.5" /> : <Maximize className="size-4.5" />}
    </button>
  )
}

/**
 * The robot's controls over a view in full screen, with no bar under them: Activate and Deactivate, which get out of
 * the way while the pointer rests, an episode recording, and the E-stop, which never do. Wrapped in a narrow window,
 * so the E-stop stays on screen.
 */
export function FullscreenBar({ idle }: { idle: boolean }) {
  return (
    <div className="pointer-events-none fixed top-3 left-1/2 z-50 flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2 flex-wrap items-center justify-center gap-2">
      <span
        className={cn('pointer-events-auto transition-opacity duration-300', idle && 'pointer-events-none opacity-0')}
      >
        <RobotButtons />
      </span>
      <RecordingBadge className="pointer-events-auto" />
      <span className="pointer-events-auto">
        <EStop />
      </span>
    </div>
  )
}
