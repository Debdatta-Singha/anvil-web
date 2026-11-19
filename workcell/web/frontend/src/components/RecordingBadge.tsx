import { Link } from 'react-router'

import { useTopic } from '@/api/stream'
import { cn } from '@/lib/utils'
import { clockText } from '@/pages/control/time'

// Enough for the badge to show within a second of a start from the headset, and its clock to tick.
const RECORDING_RATE_HZ = 2

/**
 * An episode being recorded, on every page's bar and over full screen: a red dot that flickers, REC and how long, and
 * nothing at all while none is. Started from the headset or left running, it is otherwise easy to miss.
 */
export function RecordingBadge({ className }: { className?: string }) {
  const recording = useTopic('recording', RECORDING_RATE_HZ)?.data
  if (recording?.recording !== true) return null
  return (
    <Link
      to="/"
      title={`Recording into ${recording.session ?? 'a session'}: Success or Failure on Control stops it`}
      data-testid="recording"
      className={cn(
        'flex h-9 shrink-0 items-center gap-2 rounded-sm bg-ink px-3 text-sm font-bold text-white hover:text-white',
        className
      )}
    >
      <span className="size-2.5 animate-pulse rounded-full bg-bad" />
      <span className="tracking-[0.08em]">REC</span>
      <span className="font-mono font-semibold">{clockText(recording.elapsed_s ?? 0)}</span>
    </Link>
  )
}
