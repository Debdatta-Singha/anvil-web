import { Bot, Camera, Cable, Check, Glasses, ListChecks, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import type { Schemas } from '@/api/client'
import { SetUp } from '@/components/SetUp'
import { cn } from '@/lib/utils'
import { QuestHealth } from '@/quest/QuestHealth'

import type { CheckKind, CheckRow, CheckState, Chip } from './checks'

/**
 * The checks, a card each. The headset's card carries the button that sets this computer up for one, and its stages
 * while it is watched.
 */
export function CheckList({ rows, headset }: { rows: CheckRow[]; headset: Schemas['HeadsetStatus'] | undefined }) {
  return (
    <div className="flex flex-col gap-2.5" data-testid="checks">
      <Progress rows={rows} />
      {rows.map((row) => (
        <CheckCard key={row.id} row={row}>
          {row.kind === 'quest' && (
            <div className="flex flex-col items-start gap-3">
              <SetUp what="quest" />
              {headset && headset.checks.length > 0 && (
                <QuestHealth checks={headset.checks} batteries={headset.batteries} hands={null} />
              )}
            </div>
          )}
        </CheckCard>
      ))}
    </div>
  )
}

const KIND_ICONS: Record<CheckKind, LucideIcon> = {
  can: Cable,
  arm: Bot,
  rest: ListChecks,
  cameras: Camera,
  quest: Glasses,
}

// Each state's tile behind a card's icon, and its chips.
const TILES: Record<CheckState, string> = {
  pass: 'bg-ok-bg text-ok-ink',
  warn: 'bg-warn text-white',
  running: 'bg-surface text-muted',
  skipped: 'bg-surface text-subtle',
}
const CHIPS: Record<CheckState, string> = {
  pass: 'border-ok-line bg-ok-bg text-ok-ink',
  warn: 'border-warn bg-warn-bg text-warn',
  running: 'border-line bg-surface text-muted',
  skipped: 'border-line bg-surface text-subtle',
}
const BAR: Record<CheckState, string> = {
  pass: 'bg-ok',
  warn: 'bg-warn',
  running: 'bg-line animate-pulse',
  skipped: 'bg-line',
}

/** The checks as a bar, a segment each in its state's color. */
function Progress({ rows }: { rows: CheckRow[] }) {
  return (
    <div className="flex h-2 gap-1" aria-hidden>
      {rows.map((row) => (
        <span key={row.id} className={cn('flex-1 rounded-full', BAR[row.state])} />
      ))}
    </div>
  )
}

/** One check: what it looked at and how it came out, then each thing it found, the problems and what to do. */
function CheckCard({ row, children }: { row: CheckRow; children?: ReactNode }) {
  const Icon = KIND_ICONS[row.kind]
  const warn = row.state === 'warn'
  return (
    <div
      className={cn(
        'flex flex-col gap-2.5 rounded-[14px] border px-4 py-3',
        warn ? 'border-warn bg-warn-bg' : 'border-line bg-card'
      )}
      data-state={row.state}
    >
      <div className="flex items-center gap-3.5">
        <span
          className={cn('relative flex size-10 shrink-0 items-center justify-center rounded-[10px]', TILES[row.state])}
        >
          <Icon className="size-5" />
          {row.state === 'running' && (
            <span className="absolute inset-0 animate-spin rounded-[10px] border-2 border-transparent border-t-ink" />
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-base font-semibold">{row.label}</span>
          <span className={cn('text-sm', warn ? 'font-semibold text-warn' : 'text-muted')}>{row.result}</span>
        </span>
        {row.state === 'pass' && <Check className="size-5 shrink-0 text-ok" />}
      </div>
      {row.chips && row.chips.length > 0 && (
        <div className="ml-13.5 flex flex-wrap gap-1.5">
          {row.chips.map((chip) => (
            <ChipView key={chip.label} chip={chip} />
          ))}
        </div>
      )}
      {row.lines.length > 0 && (
        <ul className="ml-13.5 flex flex-col gap-0.5 text-[13px] text-ink-2">
          {row.lines.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      )}
      {children && <div className="ml-13.5">{children}</div>}
      {row.help && <p className="ml-13.5 text-sm leading-5 font-medium">{row.help}</p>}
    </div>
  )
}

function ChipView({ chip }: { chip: Chip }) {
  return (
    <span className={cn('flex items-baseline gap-1.5 rounded-[8px] border px-2.5 py-1 text-[13px]', CHIPS[chip.state])}>
      <span className="font-mono font-semibold">{chip.label}</span>
      {chip.detail && <span className="opacity-80">{chip.detail}</span>}
    </span>
  )
}
