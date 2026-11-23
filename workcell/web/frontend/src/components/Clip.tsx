import type { WorkcellWire } from '@/api/workcell'
import { cn } from '@/lib/utils'

// The clips scripts/explainer-clips renders, by file name: `<family>-v<version>-<kind>.webm`.
const CLIPS = import.meta.glob<string>('@/assets/clips/*.webm', { eager: true, query: '?url', import: 'default' })

/** What a clip shows: the automatic zeroing run, a hand sweep, the zero pose, or a burn-in. */
export type ClipKind = 'zero-auto' | 'zero-sweep' | 'zero-pose' | 'burn-in'

/** The clip of `kind` for the arms `wire` stands, `undefined` for arms none was rendered for. */
function clipFor(wire: WorkcellWire | null | undefined, kind: ClipKind): string | undefined {
  const description = wire?.robot.arms[0]?.description
  if (description === undefined) return undefined
  const name = `${description.family}-v${description.version}-${kind}.webm`
  return Object.entries(CLIPS).find(([path]) => path.endsWith(`/${name}`))?.[1]
}

/** A rendered clip of the robot doing a run, looping silently; nothing where the robot has none. */
export function Clip({
  wire,
  kind,
  label,
  className,
}: {
  wire: WorkcellWire | null | undefined
  kind: ClipKind
  label: string
  className?: string
}) {
  const src = clipFor(wire, kind)
  if (src === undefined) return null
  return (
    <video
      key={src}
      src={src}
      aria-label={label}
      autoPlay
      muted
      loop
      playsInline
      className={cn('aspect-[16/10] w-full rounded-md bg-ink object-cover', className)}
    />
  )
}
