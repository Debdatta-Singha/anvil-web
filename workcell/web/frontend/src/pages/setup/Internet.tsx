import { Cable, Globe, LoaderCircle, MonitorSmartphone, RefreshCw, Wifi } from 'lucide-react'

import type { Schemas } from '@/api/client'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'

import { NextButton, StepLayout } from './StepLayout'

export type NetworkStatus = Schemas['NetworkStatus']

/** Step 1: the connectivity the box can see; on with it online, or skip, which closes the guide. */
export function Internet({
  network,
  error,
  checking,
  onCheck,
  onNext,
  onSkip,
}: {
  network: NetworkStatus | undefined
  error: unknown
  checking: boolean
  onCheck: () => void
  onNext: () => void
  onSkip: () => void
}) {
  // A box's own links: the virtual ones (docker, tailscale, veth) and its CAN buses are not how it reaches the internet.
  const links = (network?.interfaces ?? []).filter((link) => link.kind === 'wifi' || link.kind === 'ethernet')
  const online = network?.internet === true
  return (
    <StepLayout
      title="Connect to the internet"
      lead="The Devbox reaches the internet for updates and model downloads. Without it, skip the guide and go straight to the command center."
      actions={
        <>
          <Button variant="quiet" size="md" className="h-13 px-5.5 text-base font-medium" onClick={onSkip}>
            Skip setup
          </Button>
          <NextButton disabled={!online} onClick={onNext} />
        </>
      }
    >
      <div
        className={cn(
          'flex items-center gap-4 rounded-md border px-5 py-4',
          network === undefined
            ? 'border-line bg-surface'
            : online
              ? 'border-ok-line bg-ok-bg'
              : 'border-bad-line bg-bad-bg'
        )}
        data-testid="internet"
      >
        <Globe className="size-6 shrink-0" />
        <div className="flex flex-1 flex-col gap-0.5">
          <span className="text-[17px] font-semibold">
            {network === undefined ? 'Checking…' : online ? 'Online' : 'No internet'}
          </span>
          <span className="text-sm text-muted">
            {network === undefined
              ? 'Asking the box what it is connected to.'
              : online
                ? `The internet answers, through ${network.default_route ?? 'the default route'}.`
                : network.default_route
                  ? `The box has a default route through ${network.default_route}, but the internet did not answer.`
                  : 'The box has no default route: no network it is on leads to the internet.'}
          </span>
        </div>
        <Button variant="quiet" size="sm" onClick={onCheck} disabled={checking}>
          {checking ? <LoaderCircle className="animate-spin" /> : <RefreshCw className="size-4" />}
          Check again
        </Button>
      </div>
      {network !== undefined && network.page_urls.length > 0 && (
        <div
          className="flex items-center gap-4 rounded-md border border-line bg-card px-5 py-4"
          data-testid="page-urls"
        >
          <MonitorSmartphone className="size-6 shrink-0" />
          <div className="flex flex-col gap-0.5">
            <span className="text-sm text-muted">Open this page from another machine on the same network at</span>
            {network.page_urls.map((url) => (
              <span key={url} className="font-mono text-[17px] font-semibold">
                {url}
              </span>
            ))}
          </div>
        </div>
      )}
      <ErrorNote error={error} />
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-muted">Network</h3>
        <div className="flex flex-col overflow-hidden rounded-md border border-line">
          {network !== undefined && links.length === 0 && (
            <p className="px-4 py-3.5 text-[15px] text-muted">No Wi-Fi or Ethernet interface on this box.</p>
          )}
          {links.map((link) => (
            <div
              key={link.name}
              className={cn(
                'flex min-h-13 items-center gap-3.5 border-b border-line px-4 last:border-b-0',
                link.default_route && 'bg-surface shadow-[inset_3px_0_0_var(--color-accent)]'
              )}
            >
              {link.kind === 'wifi' ? <Wifi className="size-5" /> : <Cable className="size-5" />}
              <span className="flex-1 text-base font-medium">
                {link.kind === 'wifi' ? (link.ssid ?? 'Wi-Fi') : 'Ethernet'}
                <span className="ml-2 font-mono text-xs text-muted">{link.name}</span>
              </span>
              <span className="text-sm text-muted">
                {!link.up
                  ? link.kind === 'ethernet'
                    ? 'No cable'
                    : 'Not connected'
                  : link.addresses.length > 0
                    ? `${link.default_route ? 'Default route · ' : ''}${link.addresses[0]}`
                    : 'Up, no address'}
              </span>
            </div>
          ))}
        </div>
        <p className="text-[13px] text-muted">
          Joining a Wi-Fi network from this page is not built yet: plug in Ethernet, or join one from the Devbox&apos;s
          own settings, then check again.
        </p>
      </section>
    </StepLayout>
  )
}
