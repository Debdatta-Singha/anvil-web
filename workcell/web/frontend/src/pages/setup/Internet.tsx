import { Globe, Laptop, RefreshCw } from 'lucide-react'

import type { Schemas } from '@/api/client'
import { wifiOf } from '@/api/network'
import { OpenElsewhere } from '@/components/BoxAddress'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { cn } from '@/lib/utils'

import { NextButton, StepLayout } from './StepLayout'

export type NetworkStatus = Schemas['NetworkStatus']

/** Step 1: whether the box is online, and where else the page opens; on to the next step either way. */
export function Internet({
  network,
  error,
  checking,
  onCheck,
  onNext,
}: {
  network: NetworkStatus | undefined
  error: unknown
  checking: boolean
  onCheck: () => void
  onNext: () => void
}) {
  const online = network?.internet === true
  const via = network?.interfaces.find((link) => link.name === network.default_route)
  return (
    <StepLayout
      title="Connect to the internet"
      lead="The robot’s computer uses the internet to download software updates. You can continue without it and connect later."
      actions={<NextButton onClick={onNext} />}
    >
      <div
        className={cn(
          'flex items-center gap-4 rounded-md border px-5 py-4',
          network === undefined
            ? 'border-line bg-surface'
            : online
              ? 'border-ok-line bg-ok-bg'
              : 'border-warn/30 bg-warn-bg'
        )}
      >
        <Globe className="size-6 shrink-0" />
        <div className="flex flex-1 flex-col gap-0.5">
          <span className="text-[17px] font-semibold">
            {network === undefined ? (error ? 'Not checked' : 'Checking…') : online ? 'Online' : 'No internet'}
          </span>
          <span className="text-sm text-muted">
            {network === undefined
              ? error
                ? 'The robot’s computer did not say what it is connected to: see below.'
                : 'Asking the robot’s computer what it is connected to.'
              : online
                ? via?.kind === 'wifi'
                  ? `Through Wi-Fi${via.ssid ? ` “${via.ssid}”` : ''}.`
                  : via?.kind === 'ethernet'
                    ? 'Through Ethernet.'
                    : `Through ${network.default_route ?? 'the default route'}.`
                : network.default_route
                  ? 'The robot’s computer is on a network, but it does not reach the internet.'
                  : 'Plug in Ethernet, or join Wi-Fi in the robot’s computer’s own settings, then check again.'}
          </span>
        </div>
        <Button variant="quiet" size="sm" onClick={onCheck} disabled={checking}>
          {checking ? <Spinner /> : <RefreshCw className="size-4" />}
          Check again
        </Button>
      </div>
      {network !== undefined && network.page_urls.length > 0 && (
        <div className="flex items-start gap-4 rounded-md border border-line bg-card px-5 py-4">
          <Laptop className="size-6 shrink-0" />
          <div className="flex min-w-0 flex-1 flex-col gap-3 text-sm">
            <span className="text-[17px] font-semibold">Open from another computer</span>
            <OpenElsewhere urls={network.page_urls} wifi={wifiOf(network)} />
          </div>
        </div>
      )}
      <ErrorNote error={error} />
    </StepLayout>
  )
}
