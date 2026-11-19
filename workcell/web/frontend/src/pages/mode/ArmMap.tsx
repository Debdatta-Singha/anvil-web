import { Check, Lightbulb, RotateCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
import type { WorkcellWire } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'
import { armLabel } from '@/pages/robot-info/data'

import type { ArmLink, PlacedBy } from './armLinks'
import { lifeStatus, type ArmLife } from './armsAlive'

type HardwareReport = Schemas['HardwareReport']

/** What filled an arm's port in, in a few words; `null` for someone. */
const PLACED_BY: Record<PlacedBy, string> = {
  records: 'From the motors’ records',
  only: 'The only interface with motors',
  link_name: 'From the interface’s name',
  guess: 'Best guess',
}

/**
 * Which arm is on which CAN port, as a grid to match them: an arm a row, the ports with motors its choices, each port by
 * the name the machine gives it and how many motors answered on it, the one the arm is on filled in from the survey
 * and changed with a click, which swaps whichever arm was there. A port can be lit up, its motors enabled limp and
 * green against the others' red, and the arm that glows picked: once all but one are said, the last is the last. Ports
 * with no motors are listed apart. Beside each arm, what its check heard, once it is in.
 */
export function ArmMap({
  wire,
  links,
  hardware,
  lives,
  checking,
  said,
  lit,
  onLit,
  onAssign,
  onReread,
}: {
  wire: WorkcellWire
  links: ArmLink[]
  hardware: HardwareReport
  /** Each arm as its check heard it, `null` while there is none. */
  lives: ArmLife[] | null
  checking: boolean
  /** The arms someone has put on their ports. */
  said: string[]
  lit: string | null
  onLit: (port: string | null) => void
  /** Puts `arm` on `port`, said by someone, inferring the last arm where it can. */
  onAssign: (arm: string, port: string) => void
  /** Reads the CAN ports again, for an arm plugged in or powered since. */
  onReread: () => void
}) {
  const action = useAction()
  const [lighting, setLighting] = useState<string | null>(null)
  const all = hardware.interfaces ?? []
  const ports = all.filter((port) => port.motors.length > 0)
  const empty = all.filter((port) => port.motors.length === 0)
  const anyLit = useRef(false)

  async function light(port: string) {
    setLighting(port)
    const enabled = await action.run(port, () =>
      call(client.PUT('/api/v1/hardware/enabled', { body: { interface: port } }))
    )
    setLighting(null)
    if (enabled) {
      anyLit.current = true
      onLit(port)
    }
  }
  async function off() {
    if (await action.run('off', () => call(client.DELETE('/api/v1/hardware/enabled')))) onLit(null)
  }

  /** The glowing port is `arm`'s: put there, and on to the next port nobody has said, while two or more are left. */
  function glowing(arm: string) {
    if (lit === null) return
    onAssign(arm, lit)
    const saidPorts = new Set([lit, ...links.filter((link) => said.includes(link.arm)).map((link) => link.link)])
    const next = ports.filter((port) => !saidPorts.has(port.interface))
    if (next.length >= 2) void light(next[0]!.interface)
    else void off()
  }

  // Leaving with a port lit lets it go, past `action`, which ignores a call while another runs.
  useEffect(
    () => () => {
      if (anyLit.current) void call(client.DELETE('/api/v1/hardware/enabled')).catch(() => undefined)
    },
    []
  )

  return (
    <section className="flex flex-col gap-2.5" data-testid="arm-map">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-muted">Arms and CAN interfaces</h3>
        <Button variant="ghost" size="sm" disabled={action.pending !== null || lit !== null} onClick={onReread}>
          <RotateCw className="size-4" />
          Read the interfaces again
        </Button>
      </div>
      <p className="text-[13px] text-muted">
        Which CAN interface each arm is on, filled in from what the motors report. Click one to change it, or light one
        up to see which arm it is.
      </p>
      {ports.length === 0 && (
        <p className="rounded-md border border-warn bg-warn-bg px-4 py-2.5 text-sm text-warn">
          No CAN interface has motors answering yet. Plug in and power the arms, then read the interfaces again, or
          carry on and do it later.
        </p>
      )}
      <div className="flex flex-col divide-y divide-line rounded-md border border-line">
        {links.map((link) => {
          const life = lives?.find((found) => found.arm === link.arm)
          const status = life ? lifeStatus(life) : null
          return (
            <div key={link.arm} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
              <span className="flex w-36 shrink-0 flex-col">
                <span className="text-[15px] font-semibold">{armLabel(wire, link.arm)}</span>
                <span className="text-xs text-muted">
                  {link.link === null
                    ? 'Not on an interface'
                    : said.includes(link.arm) || link.placedBy === null
                      ? 'Set by you'
                      : PLACED_BY[link.placedBy]}
                </span>
              </span>
              <span
                role="radiogroup"
                aria-label={`${armLabel(wire, link.arm)}'s CAN interface`}
                className="flex min-w-0 flex-1 flex-wrap gap-1.5"
              >
                {ports.map((port) => {
                  const on = link.link === port.interface
                  return (
                    <button
                      key={port.interface}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      disabled={lit !== null}
                      onClick={() => onAssign(link.arm, port.interface)}
                      className={cn(
                        'flex h-9 cursor-pointer items-center gap-2 rounded-sm border px-3 disabled:cursor-not-allowed',
                        on
                          ? 'border-ink bg-ink text-white'
                          : 'border-line-strong bg-card text-ink-2 hover:border-ink disabled:opacity-50',
                        lit === port.interface && 'ring-2 ring-ok ring-offset-1'
                      )}
                    >
                      <span className="font-mono text-sm font-semibold">{port.interface}</span>
                      <span className={cn('text-xs', on ? 'text-white/70' : 'text-muted')}>
                        {port.motors.length} {port.motors.length === 1 ? 'motor' : 'motors'}
                      </span>
                    </button>
                  )
                })}
              </span>
              <span className="flex w-44 shrink-0 items-center justify-end gap-1.5 text-sm">
                {checking || lit !== null ? (
                  <span className="flex items-center gap-1.5 text-muted">
                    <Spinner className="size-3.5" />
                    Checking…
                  </span>
                ) : status === null ? null : status.ok ? (
                  <span className="flex items-center gap-1.5 text-ok-ink">
                    <Check className="size-4" />
                    {status.text}
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5 font-medium text-warn">
                    <span className="size-2 shrink-0 rounded-full bg-warn" />
                    {status.text}
                  </span>
                )}
              </span>
            </div>
          )
        })}
      </div>
      {lit === null && lighting === null ? (
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
          {ports.length > 0 && <span>Not sure? Light one up:</span>}
          {ports.map((port) => (
            <Button
              key={port.interface}
              variant="quiet"
              size="sm"
              disabled={action.pending !== null}
              onClick={() => void light(port.interface)}
            >
              <Lightbulb className="size-4" />
              <span className="font-mono">{port.interface}</span>
            </Button>
          ))}
          {empty.length > 0 && (
            <span className="ml-auto">
              No motors on{' '}
              {empty.map((port, index) => (
                <span key={port.interface}>
                  {index > 0 && ', '}
                  <span className="font-mono">{port.interface}</span>
                </span>
              ))}
            </span>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2.5 rounded-md border-2 border-ok bg-ok-bg px-4 py-3" role="status">
          <p className="flex flex-wrap items-center gap-x-2 text-[15px]">
            {lit === null ? (
              <>
                <Spinner className="size-4" />
                Lighting up <b className="font-mono">{lighting}</b>…
              </>
            ) : (
              <>
                <span className="size-3 animate-pulse rounded-full bg-ok" />
                The motors on <b className="font-mono">{lit}</b> glow green, every other arm stays red. Which arm is
                glowing?
              </>
            )}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {links.map((link) => (
              <Button
                key={link.arm}
                variant="dark"
                size="md"
                disabled={lit === null || action.pending !== null}
                onClick={() => glowing(link.arm)}
              >
                {armLabel(wire, link.arm)}
              </Button>
            ))}
            <Button variant="ghost" size="md" disabled={action.pending !== null} onClick={() => void off()}>
              Turn off
            </Button>
          </div>
        </div>
      )}
      <ErrorNote error={action.error} />
    </section>
  )
}
