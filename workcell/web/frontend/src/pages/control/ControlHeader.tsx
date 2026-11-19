import * as Popover from '@radix-ui/react-popover'
import { Bot, Camera, ChevronDown, Database, Gamepad2, LayoutGrid, OctagonPause, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'

import { call, client } from '@/api/client'
import { readNetwork } from '@/api/network'
import { gapLabel, holdOf, pairLabel, type NearCollision } from '@/api/collisions'
import { controlLabel } from '@/api/workcell'
import { BoxAddress } from '@/components/BoxAddress'
import { FaultIndicator, Version } from '@/components/Header'
import { RecordingBadge } from '@/components/RecordingBadge'
import { BarLine } from '@/components/GlobalControls'
import { RobotButtons } from '@/components/RobotRun'
import { Logo } from '@/components/Logo'
import { Dialog } from '@/components/ui/Dialog'
import { Switch } from '@/components/ui/Switch'
import { useHealth } from '@/health/context'
import type { HealthTone } from '@/health/categories'
import { TILE_KINDS, tilesOf, type Tile, type TileExtras, type TileKind } from '@/health/tiles'
import { usePoll } from '@/lib/usePoll'
import { cn } from '@/lib/utils'
import { ExperimentalBadge } from '@/components/ui/ExperimentalBadge'

import { ChangeMode } from '../ChangeMode'
import { ControlLabel } from '../mode/ControlLabel'
import { problemsOf, type Glance } from './glance'
import { clockText } from './time'
import { showTile, useShownTiles } from './tileChoice'

// Anvil's site, tagged so its analytics see a visit came from the web app's logo.
const SITE_URL = 'https://anvil.bot/?utm_source=anvil-web&utm_medium=app&utm_content=logo'

/**
 * The bar on top of the command center and Settings, the same on both: the mode and the robot's own controls, then, on
 * the command center, the tiles that say at a glance whether everything is well, each tapped to the details that
 * explain it. Without them, a recording is a badge in the bar.
 */
export function ControlHeader({
  glance,
  withTiles = true,
  onWorkcellChanged,
}: {
  glance: Glance
  withTiles?: boolean
  onWorkcellChanged: () => void
}) {
  const { robot, saved, mode } = glance
  const [modeOpen, setModeOpen] = useState(false)
  const modeAction = saved === null ? 'Choose robot & control' : 'Change robot & control'
  const { categories, open: openCategory } = useHealth()
  // Only the ones chosen, in the order they always come; with none chosen and nothing recording, the row is gone.
  const shown = useShownTiles()
  const extras = useTileExtras(withTiles ? shown : [])
  const tiles = withTiles ? tilesOf(glance, categories, extras).filter((tile) => shown.includes(tile.kind)) : []
  const recording = glance.recording?.recording === true
  // While the picker is open its row is kept, so the picker is not taken from under the cursor: the row neither
  // collapses with the last tile off nor takes the picker with the first on.
  const [picking, setPicking] = useState<{ row: boolean } | null>(null)
  const rowNow = tiles.length > 0 || recording
  const row = picking === null ? rowNow : picking.row || rowNow
  const pickerInRow = picking === null ? rowNow : picking.row
  const pick = (open: boolean) => setPicking(open ? { row: rowNow } : null)

  return (
    <header
      className={cn(
        'flex shrink-0 flex-col gap-2 bg-card pt-2.5 pr-4 pb-1 pl-3',
        // The command center's tabs draw the line under it; elsewhere it draws its own.
        !withTiles && 'border-b border-line pb-2.5'
      )}
    >
      <BarLine>
        <span className="flex shrink-0 flex-col items-start px-2">
          <a href={SITE_URL} target="_blank" rel="noopener" className="hover:text-ink" aria-label="Anvil's website">
            <Logo />
          </a>
          <Version />
        </span>
        <Dialog open={modeOpen} onOpenChange={setModeOpen}>
          <button
            type="button"
            onClick={() => setModeOpen(true)}
            disabled={robot === undefined}
            title={modeAction}
            aria-label={
              mode
                ? `${modeAction}: ${mode.robotLabel}${robot?.sim ? ' in the sim' : ''}, ${controlLabel(mode)}`
                : modeAction
            }
            className="flex h-11 max-w-72 min-w-36 shrink cursor-pointer items-center justify-between gap-2 rounded-sm border border-line-strong px-3 text-left hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-sm font-semibold">
                  {mode?.robotLabel ?? (saved === null ? modeAction : '…')}
                </span>
                {robot?.sim && (
                  <span className="shrink-0 rounded-[5px] bg-accent px-1.5 text-[11px] font-semibold text-white">
                    Sim
                  </span>
                )}
              </span>
              <span className="truncate text-xs text-muted">
                {mode ? <ControlLabel mode={mode} /> : 'No workcell saved'}
              </span>
            </span>
            <ChevronDown className="size-4 shrink-0" />
          </button>
          {modeOpen && (
            <ChangeMode
              current={mode}
              saved={saved ?? null}
              robot={robot}
              onApplied={() => {
                setModeOpen(false)
                onWorkcellChanged()
              }}
            />
          )}
        </Dialog>
        {withTiles && !pickerInRow && <TilePicker open={picking !== null} onOpenChange={pick} />}
        <span className="flex-1" />
        <BoxAddress />
        <FaultIndicator />
        {!withTiles && <RecordingBadge />}
        <CollisionLine collisions={robot?.collisions} />
        <RobotButtons />
      </BarLine>
      {withTiles && row && (
        <>
          {/* Sets the tiles apart from the bar as a level of their own, inside the header's padding. */}
          <div aria-hidden className="h-px bg-line" />
          <div className="flex h-14 gap-1.5 overflow-x-auto">
            <RecordingTile recording={glance.recording} />
            {tiles.map((tile) => (
              <HealthTile key={tile.id} tile={tile} onOpen={() => openCategory(tile.opens)} />
            ))}
            {pickerInRow && <TilePicker className="self-end" open={picking !== null} onOpenChange={pick} />}
          </div>
        </>
      )}
    </header>
  )
}

/** What a collision rule acts on now, shown first: what the stop holds the arms for, else the nearest warning. */
function shownOf(collisions: NearCollision[] | undefined): NearCollision | undefined {
  return holdOf(collisions) ?? collisions?.[0]
}

/** Every collision rule acting now, a line each, as a title says them. */
function titleOf(collisions: NearCollision[]): string {
  return collisions.map((near) => `${near.state === 'holding' ? 'Collision hold' : 'Warning'}: ${near.why}`).join('\n')
}

/**
 * Beside the robot's state, what a collision rule does and how near: `Collision hold · 43 mm` in amber, flashing as the stop
 * takes hold, or `Warn · 18 mm`, quieter; nothing while none acts. What else, its title and the tabs' bar say.
 */
function CollisionLine({ collisions }: { collisions: NearCollision[] | undefined }) {
  const shown = shownOf(collisions)
  const held = shown?.state === 'holding'
  if (shown === undefined) return null
  return (
    <span
      data-testid="collision-line"
      title={collisions === undefined ? undefined : titleOf(collisions)}
      className={cn(
        'flex items-center gap-1 rounded-[6px] px-1 text-[11px] leading-4 whitespace-nowrap text-hold-ink',
        held ? 'animate-hold-flash bg-hold font-bold text-ink' : 'border border-dashed border-hold font-semibold'
      )}
    >
      <ExperimentalBadge className="size-4 border-0 bg-transparent" />
      {held ? <OctagonPause className="size-3" /> : <TriangleAlert className="size-3" />}
      {held ? 'Collision hold' : 'Warn'} · {gapLabel(shown.distance_m)}
    </span>
  )
}

/**
 * A small amber dot while a collision rule acts: filled and flashing as the stop takes hold, a hollow ring for a
 * warning; else nothing. What it is for, and every other rule acting, is in its title.
 */
function CollisionDot({ collisions }: { collisions: NearCollision[] | undefined }) {
  const shown = shownOf(collisions)
  if (collisions === undefined || shown === undefined) return null
  const held = shown.state === 'holding'
  const label = `${held ? 'Collision hold' : 'Collision warning'}: ${pairLabel(shown)}, ${gapLabel(shown.distance_m)}`
  return (
    <span
      role="status"
      aria-label={label}
      data-testid="collision"
      title={titleOf(collisions)}
      className={cn(
        'mb-4 size-3 shrink-0 self-end rounded-full',
        held ? 'animate-hold-flash bg-hold' : 'border-2 border-hold'
      )}
    />
  )
}

const TABS = [
  { id: 'control', label: 'Control', to: '/', Icon: Gamepad2 },
  { id: 'info', label: 'Robot', to: '/info', Icon: Bot },
  { id: 'cameras', label: 'Cameras', to: '/cameras', Icon: Camera },
  { id: 'data', label: 'Data', to: '/data', Icon: Database },
] as const

export type Tab = (typeof TABS)[number]['id']

/**
 * Control, Robot, Cameras and Data, on a bar of their own under the header; Robot counts the problems it explains. The
 * room the bar leaves says what a collision rule acts on, where nothing else is to move.
 */
export function ControlTabs({ tab, glance }: { tab: Tab; glance: Glance }) {
  const problems = problemsOf(glance)
  return (
    <nav aria-label="Page" className="flex h-11.5 shrink-0 items-end gap-1 border-b border-line bg-card px-3">
      {TABS.map(({ id, label, to, Icon }) => (
        <Link
          key={id}
          to={to}
          aria-current={tab === id ? 'page' : undefined}
          title={label}
          className={cn(
            '-mb-px flex h-11 items-center gap-2 rounded-t-[12px] border px-3 text-base whitespace-nowrap hover:text-ink sm:px-5',
            tab === id
              ? 'border-line-strong border-b-[3px] border-b-ink bg-surface font-bold text-ink'
              : 'border-transparent font-medium text-muted'
          )}
        >
          <Icon className="size-4.5" />
          {/* Icons alone in a narrow window, where four names would push full screen off the bar. */}
          <span className="max-sm:sr-only">{label}</span>
          {id === 'info' && problems > 0 && (
            <span className="flex h-5 min-w-5 animate-pulse items-center justify-center rounded-full bg-bad px-1.5 text-xs font-bold text-white">
              {problems}
            </span>
          )}
        </Link>
      ))}
      <span className="flex min-w-0 flex-1 justify-end">
        <CollisionDot collisions={glance.robot?.collisions} />
      </span>
    </nav>
  )
}

const TILE_TONES: Record<HealthTone, { frame: string; label: string; dot: string; value: string }> = {
  good: { frame: 'bg-[#e9f5ee] border-transparent', label: 'text-ok-ink', dot: 'bg-ok', value: 'text-ink' },
  warn: { frame: 'bg-warn-bg border-warn', label: 'text-warn', dot: 'bg-warn', value: 'text-warn' },
  bad: { frame: 'bg-bad-bg border-bad', label: 'text-bad-ink', dot: 'bg-bad animate-pulse', value: 'text-bad-ink' },
  neutral: { frame: 'bg-surface border-transparent', label: 'text-muted', dot: 'bg-off', value: 'text-ink' },
}

/** An episode recording, as a tile ahead of the rest, flickering; nothing at all while none is. */
function RecordingTile({ recording }: { recording: Glance['recording'] }) {
  if (recording?.recording !== true) return null
  const elapsed = recording.elapsed_s ?? 0
  return (
    <div
      role="status"
      aria-label={`Recording, ${clockText(elapsed)}`}
      data-testid="recording"
      className="flex w-34 shrink-0 items-center gap-2.5 rounded-[10px] bg-ink px-3 whitespace-nowrap text-white"
    >
      <span className="size-3 shrink-0 animate-pulse rounded-full bg-bad" />
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="text-[11px] font-semibold tracking-[0.06em] uppercase">Recording</span>
        <span className="font-mono text-[17px] font-semibold">{clockText(elapsed)}</span>
      </span>
    </div>
  )
}

/** One tile at a glance, as wide as what it says and no wider; tapped, its category's details open over the page. */
function HealthTile({ tile, onOpen }: { tile: Tile; onOpen: () => void }) {
  const tone = TILE_TONES[tile.tone]
  const aria = `${tile.label}: ${tile.value}${
    tile.tone === 'bad' ? ', problem' : tile.tone === 'warn' ? ', warning' : tile.tone === 'good' ? ', OK' : ''
  }`
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={aria}
      className={cn(
        'flex max-w-64 min-w-36 shrink-0 cursor-pointer flex-col justify-center gap-0.5 rounded-[10px] border-2 pr-4 pl-2.5 text-left',
        tone.frame
      )}
    >
      <span
        className={cn(
          'flex items-center gap-1.5 truncate text-[10.5px] font-semibold tracking-normal uppercase',
          tone.label
        )}
      >
        <span className={cn('size-2 shrink-0 rounded-full', tone.dot)} />
        {tile.label}
      </span>
      <span className={cn('truncate font-mono text-[17px] font-semibold', tone.value)}>{tile.value}</span>
    </button>
  )
}

/** The tiles the header shows, chosen from a small button beside them; none chosen gives their row back, and the button
 * moves up beside the mode. */
function TilePicker({
  className,
  open,
  onOpenChange,
}: {
  className?: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const shown = useShownTiles()
  const trigger = useRef<HTMLButtonElement>(null)
  // Where the button stood when the picker opened: the tiles it turns on and off move the button, never the picker.
  const pinned = useRef<{ getBoundingClientRect: () => DOMRect } | null>(null)
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        const rect = trigger.current?.getBoundingClientRect()
        if (next && rect) pinned.current = { getBoundingClientRect: () => rect }
        onOpenChange(next)
      }}
    >
      {open && <Popover.Anchor virtualRef={pinned} />}
      <Popover.Trigger
        ref={trigger}
        aria-label="Choose the tiles"
        title="Choose the tiles"
        className={cn(
          'flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted hover:bg-surface hover:text-ink data-[state=open]:bg-surface',
          className
        )}
      >
        <LayoutGrid className="size-4.5" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          className="z-50 flex max-h-[var(--radix-popover-content-available-height)] w-64 flex-col gap-1 overflow-y-auto rounded-lg border border-line bg-card p-2 text-sm shadow-xl"
        >
          <span className="px-2 pt-1 pb-1.5 text-xs font-semibold text-muted">Tiles in the header</span>
          {TILE_KINDS.map(({ kind, label }) => (
            <label
              key={kind}
              className="flex h-9 cursor-pointer items-center justify-between gap-3 rounded-sm px-2 hover:bg-surface"
            >
              {label}
              <Switch checked={shown.includes(kind)} onCheckedChange={(on) => showTile(kind, on)} aria-label={label} />
            </label>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

// How often the disk tile reads the disk again while shown: free space falls slowly, but a recording fills it.
const DISK_PERIOD_MS = 30_000

/** What the shown tiles need beyond the glance: the disk, read again now and then, and the network, read once. */
function useTileExtras(shown: TileKind[]): TileExtras {
  const [extras, setExtras] = useState<TileExtras>({})
  const wantsDisk = shown.includes('disk')
  const wantsNetwork = shown.includes('network')
  const readDisk = useCallback(() => {
    call(client.GET('/api/v1/episodes/disk')).then(
      (disk) => setExtras((was) => ({ ...was, disk })),
      () => setExtras((was) => ({ ...was, disk: undefined }))
    )
  }, [])
  usePoll(readDisk, wantsDisk ? DISK_PERIOD_MS : null)
  useEffect(() => {
    if (!wantsNetwork) return
    readNetwork().then(
      (network) => setExtras((was) => ({ ...was, network })),
      () => setExtras((was) => ({ ...was, network: undefined }))
    )
  }, [wantsNetwork])
  return extras
}
