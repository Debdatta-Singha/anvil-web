import { Check, Lightbulb, LoaderCircle, RotateCw } from 'lucide-react'
import { useEffect, useRef } from 'react'

import { call, client, type Schemas } from '@/api/client'
import type { WorkcellWire } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'
import { armLabel } from '@/pages/robot-info/data'

import type { ArmLink } from './armLinks'

type HardwareReport = Schemas['HardwareReport']

/**
 * Which arm is on which port, where the drives do not say: one port's motors at a time enabled limp, their lights green
 * against the other arms' red, and someone says which arm lit up, which outranks how the drives are flashed.
 * `confirmed` are the arms said; "Looks right" says every arm is where the survey placed it, offered where it placed
 * each by more than a guess. With fewer ports answering than arms, it says so, and the ports are read again once the
 * missing arm is plugged in. Leaving lets the lit port go.
 */
export function AssignArms({
  wire,
  links,
  hardware,
  confirmed,
  lit,
  onLit,
  onAssign,
  onLooksRight,
  onReread,
}: {
  wire: WorkcellWire
  links: ArmLink[]
  hardware: HardwareReport
  confirmed: string[]
  lit: string | null
  onLit: (port: string | null) => void
  /** Puts `arm` on `link`, and says whether every arm is said now. */
  onAssign: (arm: string, link: string) => boolean
  onLooksRight: () => void
  /** Reads the CAN ports again, for an arm plugged in or powered since. */
  onReread: () => void
}) {
  const action = useAction()
  const ports = (hardware.interfaces ?? []).filter((port) => port.motors.length > 0)
  const done = links.every((link) => confirmed.includes(link.arm))
  const placed = new Set(links.map((link) => link.link)).size === links.length
  const sure = placed && links.every((link) => link.link !== null && link.placedBy !== 'guess')
  const anyLit = useRef(false)

  async function light(port: string) {
    const enabled = await action.run(port, () =>
      call(client.PUT('/api/v1/hardware/enabled', { body: { interface: port } }))
    )
    if (enabled) {
      anyLit.current = true
      onLit(port)
    }
  }

  // Every arm said, the lit port goes, so the hardware check can have the buses.
  async function say(arm: string, port: string) {
    if (!onAssign(arm, port)) return
    if (await action.run('off', () => call(client.DELETE('/api/v1/hardware/enabled')))) onLit(null)
  }

  // Leaving with a port lit lets it go, past `action`, which ignores a call while another runs.
  useEffect(
    () => () => {
      if (anyLit.current) void call(client.DELETE('/api/v1/hardware/enabled')).catch(() => undefined)
    },
    []
  )

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-muted">Which arm is on which port</h3>
        <Button variant="ghost" size="sm" disabled={action.pending !== null || lit !== null} onClick={onReread}>
          <RotateCw className="size-4" />
          Read the ports again
        </Button>
      </div>
      <p className="text-sm">
        The drives don&apos;t say which arm is on which port, so light up each port and say which arm it is. What you
        say outranks how the drives are flashed. The arms stay limp, so nothing moves.
      </p>
      {ports.length < links.length && (
        <p className="text-sm font-medium text-bad-ink">
          {ports.length === 0
            ? 'No port has motors answering. '
            : `Only ${ports.length} ${ports.length === 1 ? 'port has' : 'ports have'} motors answering, for ${links.length} arms. `}
          Plug in and power every arm, then read the ports again.
        </p>
      )}
      <div className="flex flex-col divide-y divide-line rounded-md border border-line">
        {links.map((link) => {
          const said = confirmed.includes(link.arm)
          return (
            <div key={link.arm} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[15px]">
              <span>
                <span className="font-semibold">{armLabel(wire, link.arm)}</span>
                <span className="text-muted"> · </span>
                {link.link === null ? (
                  <span className="text-muted">on no port yet</span>
                ) : (
                  <span className="font-mono">{link.link}</span>
                )}
              </span>
              {said ? (
                <span className="flex items-center gap-1.5 text-sm text-ok-ink">
                  <Check className="size-4" />
                  Assigned
                </span>
              ) : (
                <span className="text-sm text-muted">Not assigned yet</span>
              )}
            </div>
          )
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {ports.map((port) => (
          <Button
            key={port.interface}
            variant={lit === port.interface ? 'dark' : 'quiet'}
            size="sm"
            disabled={action.pending !== null}
            onClick={() => void light(port.interface)}
          >
            {action.pending === port.interface ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <Lightbulb className="size-4" />
            )}
            Light up <span className="font-mono">{port.interface}</span>
          </Button>
        ))}
        {sure && !done && lit === null && (
          <Button variant="dark" size="sm" onClick={onLooksRight}>
            <Check className="size-4" />
            Looks right
          </Button>
        )}
      </div>
      {lit !== null && (
        <div className="flex flex-col gap-2 rounded-md bg-surface px-4 py-3">
          <p className="flex flex-wrap items-center gap-x-2 text-[15px]">
            <Lights color="bg-ok" label="Green" /> is the arm on <b className="font-mono">{lit}</b>.
            <Lights color="bg-bad" label="Red" /> are the others. Which arm is green?
          </p>
          <div className="flex flex-wrap gap-2">
            {links.map((link) => (
              <Button
                key={link.arm}
                variant={link.link === lit && confirmed.includes(link.arm) ? 'dark' : 'quiet'}
                size="sm"
                onClick={() => void say(link.arm, lit)}
              >
                {armLabel(wire, link.arm)}
              </Button>
            ))}
          </div>
        </div>
      )}
      <ErrorNote error={action.error} />
    </section>
  )
}

/** A light the color an arm's motors show, and the word for it, so the color is said as well as shown. */
function Lights({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 font-semibold">
      <span className={cn('size-3 rounded-full', color)} />
      {label}
    </span>
  )
}
