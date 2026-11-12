import {
  Activity,
  Box,
  Camera,
  ChevronDown,
  Database,
  LoaderCircle,
  Maximize,
  OctagonPause,
  Power,
  Square,
  TriangleAlert,
  Undo2,
} from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { call, client, type RobotStatus } from '@/api/client'
import { gapLabel, holdOf, pairLabel, type NearCollision } from '@/api/collisions'
import { STEP_LABELS } from '@/api/teleop'
import { BoxAddress } from '@/components/BoxAddress'
import { ErrorNote } from '@/components/ErrorNote'
import { GlobalControls } from '@/components/GlobalControls'
import { Logo } from '@/components/Logo'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { useHealth } from '@/health/context'
import type { HealthTone } from '@/health/categories'
import { tilesOf, type Tile } from '@/health/tiles'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

import { ChangeMode } from '../ChangeMode'
import { ControlLabel } from '../mode/ControlLabel'
import { problemsOf, type Glance, type Run } from './glance'
import { clockText } from './time'

/** What the robot is doing, beside its buttons: the step a run is on, else its phase. */
function stateOf(
  robot: RobotStatus | undefined,
  run: Run | null
): { tone: 'ok' | 'off' | 'bad' | 'busy'; label: string } {
  if (run?.step) return { tone: 'busy', label: STEP_LABELS[run.step] }
  switch (robot?.phase) {
    case undefined:
      return { tone: 'off', label: 'Not connected' }
    case 'down':
      return { tone: 'off', label: 'Inactive' }
    case 'starting':
      return { tone: 'busy', label: 'Activating…' }
    case 'up':
      return { tone: 'ok', label: robot.homed ? 'Active' : 'Not homed' }
    case 'homing':
      return { tone: 'busy', label: 'Homing…' }
    case 'burning_in':
      return { tone: 'busy', label: 'Burn-in running' }
    case 'stopping':
      return { tone: 'busy', label: 'Deactivating…' }
    case 'estopped':
      return { tone: 'bad', label: 'E-stopped' }
    case 'failed':
      return { tone: 'bad', label: 'Fault · drives holding' }
  }
}

const DOT = { ok: 'bg-ok', off: 'bg-off', bad: 'bg-bad animate-pulse', busy: 'bg-accent animate-pulse' }

/**
 * The bar on top of the Command Center: the mode and the robot's own controls, then the tiles that say at a glance
 * whether everything is well, each tapped to the details that explain it.
 */
export function ControlHeader({
  glance,
  run,
  onActivate,
  onWorkcellChanged,
}: {
  glance: Glance
  run: Run | null
  onActivate: () => void
  onWorkcellChanged: () => void
}) {
  const { robot, saved, driver, recording, mode } = glance
  const action = useAction()
  const [modeOpen, setModeOpen] = useState(false)
  const phase = robot?.phase
  const busy = action.pending !== null || run !== null
  const isRecording = recording?.recording === true
  const state = stateOf(robot, run)
  const { categories, open: openCategory } = useHealth()
  // Active already, the button reads Return to home pose and attaches a driver Hold detached too. Never while an
  // episode records, since it moves the robot.
  const canActivate = saved !== null && saved !== undefined && !isRecording && (phase === 'down' || phase === 'up')
  const activateTitle =
    phase === 'up'
      ? `Back to the home pose${driver === null ? ', then attaches the driver' : ''}`
      : `Brings the robot up ${robot?.sim ? 'in the sim' : 'on the hardware'}, moves it to the home pose and attaches the driver`

  return (
    <header className="flex shrink-0 flex-col gap-2 border-b border-line bg-card pt-2.5 pr-4 pb-2.5 pl-3">
      {/* Wraps on a phone, so the e-stop at its end stays on screen. */}
      <div className="flex min-w-0 items-center gap-2 max-sm:flex-wrap">
        <Link to="/" className="shrink-0 px-2 hover:text-ink" aria-label="Command Center">
          <Logo />
        </Link>
        <Dialog open={modeOpen} onOpenChange={setModeOpen}>
          <button
            type="button"
            onClick={() => setModeOpen(true)}
            disabled={robot === undefined}
            aria-label={`Hardware mode: ${mode?.robotLabel ?? 'none chosen'}${robot?.sim ? ', in the sim' : ''}. Change mode`}
            className="flex h-11 w-44 shrink-0 cursor-pointer items-center justify-between gap-2 rounded-sm border border-line-strong px-3 text-left hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-sm font-semibold">
                  {mode?.robotLabel ?? (saved === null ? 'Choose a mode' : '…')}
                </span>
                {robot?.sim && (
                  <span className="shrink-0 rounded-[5px] bg-accent px-1.5 text-[11px] font-semibold text-white">
                    Sim
                  </span>
                )}
              </span>
              <span className="truncate text-xs text-muted">
                {mode ? <ControlLabel control={mode.control} /> : 'No workcell saved'}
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
        <span className="flex-1" />
        <BoxAddress />
        <span className="hidden min-w-0 flex-col px-1 md:flex" data-testid="phase">
          <span className="flex min-w-0 items-center gap-2 text-[13px] font-semibold">
            <span className={cn('size-2.5 shrink-0 rounded-full', DOT[state.tone])} />
            <span className="truncate">{state.label}</span>
          </span>
          <CollisionLine collisions={robot?.collisions} />
        </span>
        <Button
          variant="primary"
          size="sm"
          disabled={busy || !canActivate}
          title={isRecording ? 'An episode is recording: stop it first' : activateTitle}
          onClick={onActivate}
        >
          {run?.kind === 'activate' || phase === 'starting' ? (
            <LoaderCircle className="animate-spin" />
          ) : phase === 'up' ? (
            <Undo2 />
          ) : (
            <Power />
          )}
          {phase === 'up' ? 'Return to home pose' : 'Activate'}
        </Button>
        <Button
          variant="dark"
          size="sm"
          disabled={busy || (phase !== 'up' && phase !== 'estopped' && phase !== 'failed')}
          title={
            phase === 'burning_in'
              ? 'A burn-in holds the robot: stop it first'
              : phase === 'failed'
                ? 'Turns the torque off where the arms stand, with no dehome after a fault: support them first'
                : phase === 'estopped'
                  ? 'Turns the torque off where the arms froze, with no dehome: support them first, or Release, then Deactivate to go back to rest'
                  : 'Takes the arms back to rest, then turns the torque off'
          }
          onClick={() =>
            action.run('deactivate', () => call(client.DELETE('/api/v1/robot', { body: { dehome: true } })))
          }
        >
          {action.pending === 'deactivate' || phase === 'stopping' ? (
            <LoaderCircle className="animate-spin" />
          ) : (
            <Square className="size-4 fill-current" />
          )}
          Deactivate
        </Button>
        <GlobalControls />
      </div>
      <ErrorNote error={action.error} />
      <div className="flex h-14 gap-1 overflow-x-auto">
        <RecordingTile recording={glance.recording} />
        {tilesOf(glance, categories).map((tile) => (
          <HealthTile key={tile.id} tile={tile} onOpen={() => openCategory(tile.opens)} />
        ))}
      </div>
    </header>
  )
}

/** What a collision rule acts on now, shown first: what the stop holds the arms for, else the nearest warning. */
function shownOf(collisions: NearCollision[] | undefined): NearCollision | undefined {
  return holdOf(collisions) ?? collisions?.[0]
}

/** Every collision rule acting now, a line each, as a title says them. */
function titleOf(collisions: NearCollision[]): string {
  return collisions.map((near) => `${near.state === 'holding' ? 'Held' : 'Warning'}: ${near.why}`).join('\n')
}

/**
 * Under the phase, what a collision rule does and how near: `Hold · 43 mm` in amber, flashing as the stop takes hold,
 * or `Warn · 18 mm`, quieter. Its line is kept while nothing is near, so the phase never moves; the bar has no room for
 * more, which its title and the tabs' bar give.
 */
function CollisionLine({ collisions }: { collisions: NearCollision[] | undefined }) {
  const shown = shownOf(collisions)
  const held = shown?.state === 'holding'
  return (
    <span
      data-testid="collision-line"
      title={collisions === undefined ? undefined : titleOf(collisions)}
      className={cn(
        'flex items-center gap-1 rounded-[6px] px-1 text-[11px] leading-4 whitespace-nowrap text-hold-ink',
        shown === undefined && 'invisible',
        held ? 'animate-hold-flash bg-hold font-bold text-ink' : 'border border-dashed border-hold font-semibold'
      )}
    >
      {held ? <OctagonPause className="size-3" /> : <TriangleAlert className="size-3" />}
      {held ? 'Hold' : 'Warn'} · {shown === undefined ? '00 mm' : gapLabel(shown.distance_m)}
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
  { id: 'teleop', label: 'Teleop', to: '/', Icon: Camera },
  { id: 'info', label: 'Robot info', to: '/info', Icon: Activity },
  { id: 'sim', label: 'Sim', to: '/sim', Icon: Box },
  { id: 'data', label: 'Data', to: '/data', Icon: Database },
] as const

export type Tab = (typeof TABS)[number]['id']

/**
 * Teleop, Robot info, Sim while the robot is in the sim, and Data, on a bar of their own under the header; Robot info
 * counts the problems it explains. The room the bar leaves after them says what a collision rule acts on, where nothing
 * else is to move.
 */
export function ControlTabs({ tab, glance, onFullscreen }: { tab: Tab; glance: Glance; onFullscreen: () => void }) {
  const problems = problemsOf(glance)
  const shown = TABS.filter(({ id }) => id !== 'sim' || glance.robot?.sim === true)
  return (
    <nav aria-label="Page" className="flex h-11.5 shrink-0 items-end gap-1 border-b border-line-strong bg-card px-4">
      {shown.map(({ id, label, to, Icon }) => (
        <Link
          key={id}
          to={to}
          aria-current={tab === id ? 'page' : undefined}
          className={cn(
            '-mb-px flex h-11 items-center gap-2 rounded-t-[12px] border px-3 text-base whitespace-nowrap hover:text-ink sm:px-5',
            tab === id
              ? 'border-line-strong border-b-[3px] border-b-ink bg-surface font-bold text-ink'
              : 'border-transparent font-medium text-muted'
          )}
        >
          <Icon className="size-4.5" />
          {/* Icons alone on a phone, where four names would push full screen off the bar. */}
          <span className={cn(shown.length > 3 && 'max-sm:sr-only')}>{label}</span>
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
      <button
        type="button"
        aria-label="Full screen"
        title="Full screen: this tab alone (Esc leaves)"
        className="mb-0.5 flex size-10 shrink-0 cursor-pointer items-center justify-center self-center rounded-sm text-muted hover:bg-surface hover:text-ink"
        onClick={onFullscreen}
      >
        <Maximize className="size-5" />
      </button>
    </nav>
  )
}

function RecordingTile({ recording }: { recording: Glance['recording'] }) {
  const isRecording = recording?.recording === true
  const elapsed = isRecording ? (recording.elapsed_s ?? 0) : 0
  return (
    <div
      role="status"
      aria-label={isRecording ? `Recording, ${clockText(elapsed)}` : 'Not recording'}
      data-testid="recording"
      className={cn(
        'flex w-34 shrink-0 items-center gap-2 rounded-[10px] px-2.5 whitespace-nowrap',
        isRecording ? 'bg-accent text-ink' : 'bg-surface text-muted'
      )}
    >
      <span
        className={cn('size-3 shrink-0 rounded-full', isRecording ? 'animate-pulse bg-ink' : 'border-2 border-current')}
      />
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="text-[11px] font-semibold tracking-[0.06em] uppercase">
          {isRecording ? 'Recording' : 'Not recording'}
        </span>
        <span className="font-mono text-[17px] font-semibold">{isRecording ? clockText(elapsed) : '— —'}</span>
      </span>
    </div>
  )
}

const TILE_TONES: Record<HealthTone, { frame: string; label: string; dot: string; value: string }> = {
  good: { frame: 'bg-[#e9f5ee] border-transparent', label: 'text-ok-ink', dot: 'bg-ok', value: 'text-ink' },
  warn: { frame: 'bg-warn-bg border-warn', label: 'text-warn', dot: 'bg-warn', value: 'text-warn' },
  bad: { frame: 'bg-bad-bg border-bad', label: 'text-bad-ink', dot: 'bg-bad animate-pulse', value: 'text-bad-ink' },
  neutral: { frame: 'bg-surface border-transparent', label: 'text-muted', dot: 'bg-off', value: 'text-ink' },
}

/** One tile at a glance; tapped, its category's details open over the page. */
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
        'flex min-w-0 flex-auto cursor-pointer flex-col justify-center gap-0.5 rounded-[10px] border-2 px-2 text-left',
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
