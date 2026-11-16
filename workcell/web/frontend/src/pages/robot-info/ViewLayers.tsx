import * as Popover from '@radix-ui/react-popover'
import { Camera, ChevronRight, Layers, Palette } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { call, client, type Schemas } from '@/api/client'
import { ErrorNote } from '@/components/ErrorNote'
import { Spinner } from '@/components/ui/Spinner'
import { Switch } from '@/components/ui/Switch'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

import { NO_FRAMES } from './frames'
import { FRAMES, OVERLAYS, patchFrame, TINT_BLURBS, TINT_SHORT } from './layers'
import type { Tint } from './tint'

const patch = (body: Partial<Schemas['Preferences']>) => call(client.PATCH('/api/v1/preferences', { body }))

/**
 * The panel over the robot view that says what it draws and turns each on or off, saved as the box's preferences, the
 * ones Settings > 3D view also sets: every overlay with what it shows, each kind of coordinate frame, the tint as one
 * choice, and each camera's view.
 * Every line says what it is under its name, since the box's screen has no hover to explain it.
 */
export function ViewLayers({
  preferences,
  cameras,
}: {
  preferences: Schemas['Preferences'] | undefined
  cameras: string[]
}) {
  const action = useAction()
  const tint = preferences?.view_tint ?? 'off'
  const frustums = preferences?.view_frustums ?? {}
  const frames = preferences?.view_frames ?? NO_FRAMES
  const shown =
    OVERLAYS.filter(({ key }) => preferences?.[key] === true).length +
    FRAMES.filter(({ key }) => frames[key]).length +
    (tint === 'off' ? 0 : 1) +
    cameras.filter((camera) => frustums[camera] !== false).length
  const total = OVERLAYS.length + FRAMES.length + 1 + cameras.length

  return (
    <>
      <Popover.Root>
        <Popover.Trigger asChild disabled={preferences === undefined}>
          <button
            type="button"
            aria-label="What the 3D view draws"
            className="flex h-9 cursor-pointer items-center gap-2 rounded-sm bg-card/90 px-3 text-sm font-semibold shadow-sm hover:bg-card disabled:opacity-40 data-[state=open]:bg-card"
          >
            {action.pending === null ? <Layers className="size-4" /> : <Spinner className="size-4" />}
            Layers
            <span className="rounded-full bg-surface-2 px-1.5 font-mono text-xs">
              {shown}/{total}
            </span>
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="end"
            sideOffset={6}
            collisionPadding={12}
            className="z-50 flex max-h-[var(--radix-popover-content-available-height)] w-[340px] flex-col overflow-y-auto rounded-lg border border-line bg-card shadow-xl md:w-[680px]"
          >
            <div className="grid md:grid-cols-2 md:divide-x md:divide-line">
              <div>
                <Section title="Drawn over the robot">
                  {OVERLAYS.map(({ key, label, icon: Icon, swatch, blurb }) => (
                    <Row
                      key={key}
                      icon={
                        <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-md', swatch)}>
                          <Icon className="size-4" />
                        </span>
                      }
                      label={label}
                      blurb={blurb}
                      checked={preferences?.[key] === true}
                      onChange={(next) => void action.run(key, () => patch({ [key]: next }))}
                    />
                  ))}
                </Section>
                <Section title="Camera views">
                  <span className="px-4 pb-1 text-xs leading-4 text-muted">
                    {cameras.length === 0
                      ? 'No camera rides on a robot link in this workcell.'
                      : 'What each camera sees, drawn from its lens, with its live image'}
                  </span>
                  {cameras.map((camera) => (
                    <Row
                      key={camera}
                      icon={
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-[#2f6fb0]/12 text-[#2f6fb0]">
                          <Camera className="size-4" />
                        </span>
                      }
                      label={camera}
                      checked={frustums[camera] !== false}
                      onChange={(next) =>
                        void action.run(`frustum:${camera}`, () => patch({ view_frustums: { [camera]: next } }))
                      }
                    />
                  ))}
                </Section>
              </div>
              <div>
                <Section title="Tint links by">
                  <div className="flex gap-3 px-4 pb-1">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-[#e02424]/12 text-[#b81c1c]">
                      <Palette className="size-4" />
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                      <div
                        role="radiogroup"
                        aria-label="Tint links by"
                        className="grid grid-cols-4 rounded-md bg-surface p-0.5"
                      >
                        {(Object.keys(TINT_SHORT) as Tint[]).map((option) => (
                          <button
                            key={option}
                            type="button"
                            role="radio"
                            aria-checked={option === tint}
                            onClick={() => void action.run('view_tint', () => patch({ view_tint: option }))}
                            className={cn(
                              'h-8 cursor-pointer truncate rounded-[6px] px-1 text-xs font-semibold',
                              option === tint ? 'bg-card text-ink shadow-sm' : 'text-muted hover:text-ink'
                            )}
                          >
                            {TINT_SHORT[option]}
                          </button>
                        ))}
                      </div>
                      <span className="text-xs leading-4 text-muted">{TINT_BLURBS[tint]}</span>
                      {tint !== 'off' && (
                        <span aria-hidden className="flex items-center gap-2 text-[11px] text-muted">
                          Own color
                          <span className="h-1.5 flex-1 rounded-full bg-linear-to-r from-[#7f7f7b] to-[#e02424]" />
                          At the limit
                        </span>
                      )}
                    </div>
                  </div>
                </Section>
                <Section title="Coordinate frames">
                  {FRAMES.map(({ key, label, icon: Icon, blurb }) => (
                    <Row
                      key={key}
                      icon={
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-surface text-ink-2">
                          <Icon className="size-4" />
                        </span>
                      }
                      label={label}
                      blurb={blurb}
                      checked={frames[key]}
                      onChange={(next) => void action.run(`frames:${key}`, () => patchFrame(key, next))}
                    />
                  ))}
                </Section>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-2.5 text-xs text-muted">
              <span className="flex items-center gap-1.5">
                <span className="size-3 rounded-full bg-[#e0141e]" />A motor that faults or stops replying
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-3 rounded-full bg-[#ff5b1a]" />
                The joint you tapped
              </span>
            </div>
            <Link
              to="/settings?tab=view"
              className="flex items-center justify-between border-t border-line px-4 py-3 text-sm font-medium text-muted hover:bg-surface hover:text-ink"
            >
              More in Settings › 3D view
              <ChevronRight className="size-4" />
            </Link>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <ErrorNote error={action.error} className="max-w-72" />
    </>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1 border-b border-line py-3 last-of-type:border-b-0">
      <h3 className="px-4 pb-1 text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">{title}</h3>
      {children}
    </section>
  )
}

/** One thing the view draws: its icon, its name over what it shows if said, and its switch; the whole line toggles it. */
function Row({
  icon,
  label,
  blurb,
  checked,
  onChange,
}: {
  icon: ReactNode
  label: string
  blurb?: string
  checked: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <label className="flex cursor-pointer items-center gap-3 px-4 py-1.5 hover:bg-surface">
      {icon}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-semibold">{label}</span>
        {blurb && <span className="text-xs leading-4 text-muted">{blurb}</span>}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </label>
  )
}
