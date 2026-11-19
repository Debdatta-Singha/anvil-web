import { ChevronDown, ChevronRight, ListTree } from 'lucide-react'
import { useMemo, useState } from 'react'

import { call, client } from '@/api/client'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/Dialog'
import { InfoTip } from '@/components/ui/InfoTip'
import { Switch } from '@/components/ui/Switch'
import { useHealth } from '@/health/context'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

import { useLoaded } from './data'
import {
  firstJointsOf,
  framedNames,
  framesDrawn,
  linkTreeOf,
  NO_FRAMES,
  type FrameKind,
  type FramePreset,
  type LinkTree,
  type ViewFrames,
} from './frames'

const loadTcpLinks = () => call(client.GET('/api/v1/workcell/urdf/tcp_links'))

// The presets offered, in order, each a set of frames found on whatever robot is shown.
const PRESETS: { id: Exclude<FramePreset, 'custom'>; label: string }[] = [
  { id: 'main', label: 'Main frames' },
  { id: 'hands', label: 'Hands only' },
  { id: 'bases', label: 'Bases' },
  { id: 'all', label: 'All links' },
  { id: 'none', label: 'None' },
]
// The range a frame's name may be drawn at, pixels, as the preferences keep it.
const NAME_PX = { min: 8, max: 20 }
// What the tree calls a link a preset finds, beside its name.
const KIND_TAGS: Partial<Record<FrameKind, string>> = { world: 'world', tools: 'hand', units: 'unit', arms: 'arm' }

const patchFrames = (change: Partial<ViewFrames>) =>
  call(client.PATCH('/api/v1/preferences', { body: { view_frames: change } }))

/**
 * Which coordinate frames the 3D views draw: a preset as a chip, the robot's whole link tree to pick any links from,
 * which makes the pick its own, and whether each is named and how large. The Layers panel and Settings > 3D view both
 * show it.
 */
export function FramePicker() {
  const { preferences, urdf, joints } = useHealth()
  const tools = useLoaded(loadTcpLinks).value ?? NO_TOOLS
  const action = useAction()
  const shown = preferences?.view_frames ?? NO_FRAMES
  const tree = useMemo(() => (urdf.value === undefined ? null : linkTreeOf(urdf.value)), [urdf.value])
  const framed = useMemo(
    () => (tree === null ? new Map<string, FrameKind>() : framedNames(tree, firstJointsOf(joints ?? []), tools, shown)),
    [tree, joints, tools, shown]
  )
  // The size dragged to, shown at once and saved as the slider is let go.
  const [dragged, setDragged] = useState<number | null>(null)
  const disabled = preferences === undefined || action.pending !== null
  const set = (name: string, change: Partial<ViewFrames>) => void action.run(name, () => patchFrames(change))
  const sizePx = dragged ?? shown.name_size_px

  // A view saved before presets, or never set, that draws no frame reads as None.
  const chosen = (id: FramePreset) => shown.preset === id || (id === 'none' && !framesDrawn(shown))
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Coordinate frames">
        {PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            role="radio"
            aria-checked={chosen(preset.id)}
            disabled={disabled}
            onClick={() => set(`preset:${preset.id}`, { preset: preset.id })}
            className={cn(
              'h-8 cursor-pointer rounded-full px-3 text-[13px] font-semibold disabled:cursor-not-allowed',
              chosen(preset.id) ? 'bg-ink text-white' : 'bg-surface text-ink-2 hover:bg-surface-2'
            )}
          >
            {preset.label}
          </button>
        ))}
        {shown.preset === 'custom' && (
          <span className="h-8 rounded-full bg-ink px-3 text-[13px] leading-8 font-semibold text-white">Custom</span>
        )}
        <InfoTip>
          Red x, green y, blue z. Hands are each gripper&rsquo;s tool point; bases are where each unit and arm stand.
        </InfoTip>
      </div>
      <TreePicker
        tree={tree}
        framed={framed}
        disabled={disabled}
        onPick={(custom) => set('custom', { preset: 'custom', custom })}
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-2.5 text-sm font-semibold">
          <Switch
            checked={shown.names}
            disabled={disabled}
            onCheckedChange={(names) => set('names', { names })}
            aria-label="Names"
            className="h-6 w-10 p-0.5 [&>span]:size-5 [&>span[data-state=checked]]:translate-x-4"
          />
          Names
        </label>
        {shown.names && (
          <label className="flex max-w-80 min-w-48 flex-1 items-center gap-2.5 text-[13px] text-muted">
            Size
            <input
              type="range"
              aria-label="Name size"
              min={NAME_PX.min}
              max={NAME_PX.max}
              step={1}
              value={sizePx}
              disabled={disabled}
              onChange={(event) => setDragged(Number(event.target.value))}
              onPointerUp={() => dragged !== null && set('name size', { name_size_px: dragged })}
              onKeyUp={() => dragged !== null && set('name size', { name_size_px: dragged })}
              className="min-w-0 flex-1 cursor-pointer accent-accent"
            />
            <span className="w-10 text-right font-mono text-xs tabular-nums">{Math.round(sizePx)} px</span>
          </label>
        )}
      </div>
      <ErrorNote error={action.error} />
    </div>
  )
}

// No hand's tool frame, while the workcell's are read: the same array every render.
const NO_TOOLS: string[] = []

/**
 * The robot's links as a tree in a dialog, each checked where it is drawn now; checking or clearing one makes the frames
 * drawn a pick of their own, starting from what was drawn.
 */
function TreePicker({
  tree,
  framed,
  disabled,
  onPick,
}: {
  tree: LinkTree | null
  framed: Map<string, FrameKind>
  disabled: boolean
  onPick: (custom: string[]) => void
}) {
  const [folded, setFolded] = useState<Set<string>>(new Set())
  const children = useMemo(() => {
    const byParent = new Map<string, string[]>()
    for (const [link, parent] of tree?.parentOf ?? []) {
      if (parent !== null) byParent.set(parent, [...(byParent.get(parent) ?? []), link])
    }
    return byParent
  }, [tree])
  const toggle = (link: string) => {
    const next = new Set(framed.keys())
    if (next.has(link)) next.delete(link)
    else next.add(link)
    onPick([...next])
  }
  const rows: { link: string; depth: number }[] = []
  const walk = (link: string, depth: number) => {
    rows.push({ link, depth })
    if (folded.has(link)) return
    for (const child of children.get(link) ?? []) walk(child, depth + 1)
  }
  if (tree !== null) walk(tree.root, 0)

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="quiet" size="sm" className="self-start" disabled={tree === null}>
          <ListTree className="size-4" />
          Pick frames…
        </Button>
      </DialogTrigger>
      <DialogContent title="Pick frames" description="Check any link to draw its frame." className="max-w-120">
        <div className="flex max-h-[60dvh] flex-col overflow-y-auto rounded-md border border-line py-1">
          {rows.map(({ link, depth }) => {
            const hasChildren = (children.get(link)?.length ?? 0) > 0
            const kind = framed.get(link)
            return (
              <div key={link} className="flex items-center gap-1.5 py-0.5 pr-3" style={{ paddingLeft: 8 + depth * 16 }}>
                <button
                  type="button"
                  aria-label={folded.has(link) ? `Open ${link}` : `Fold ${link}`}
                  className={cn(
                    'flex size-6 cursor-pointer items-center justify-center text-muted',
                    !hasChildren && 'invisible'
                  )}
                  onClick={() => {
                    const next = new Set(folded)
                    if (next.has(link)) next.delete(link)
                    else next.add(link)
                    setFolded(next)
                  }}
                >
                  {folded.has(link) ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
                </button>
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-sm px-1.5 py-1 hover:bg-surface">
                  <input
                    type="checkbox"
                    checked={kind !== undefined}
                    disabled={disabled}
                    onChange={() => toggle(link)}
                    className="size-4 shrink-0 cursor-pointer accent-ink"
                  />
                  <span className="truncate font-mono text-[13px]">{link}</span>
                  {kind !== undefined && KIND_TAGS[kind] && (
                    <span className="rounded-[5px] bg-surface-2 px-1.5 text-[11px] font-semibold text-muted">
                      {KIND_TAGS[kind]}
                    </span>
                  )}
                </label>
              </div>
            )
          })}
        </div>
        <div className="flex justify-end">
          <DialogClose asChild>
            <Button variant="dark" size="sm">
              Done
            </Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  )
}
