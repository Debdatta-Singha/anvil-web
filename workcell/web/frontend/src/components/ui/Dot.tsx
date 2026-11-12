import { cn } from '@/lib/utils'

export type Tone = 'ok' | 'off' | 'warn' | 'bad' | 'busy'

const TONES: Record<Tone, string> = {
  ok: 'bg-ok',
  off: 'bg-off',
  warn: 'bg-warn-dot',
  bad: 'bg-bad',
  busy: 'bg-accent animate-pulse',
}

/** The design's status dot: green running, gray off, amber degraded, red fault, orange while something is under way. */
export function Dot({ tone, className }: { tone: Tone; className?: string }) {
  return <span aria-hidden className={cn('inline-block size-2.5 shrink-0 rounded-full', TONES[tone], className)} />
}
