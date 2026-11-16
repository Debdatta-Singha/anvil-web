import * as Popover from '@radix-ui/react-popover'
import { Cable, MonitorSmartphone, Wifi as WifiIcon } from 'lucide-react'
import { useEffect, useState } from 'react'

import { readNetwork, wifiOf, type Wifi } from '@/api/network'
import { CopyLine } from '@/components/CopyLine'

const LABEL = 'Open from another computer'

/**
 * A chip in every bar that says, when tapped, where another computer on the machine's network opens this page: its Wi-Fi
 * named where it has one, Ethernet as well. None on a phone, which is that other computer already, and whose bar has
 * no room for it.
 */
export function BoxAddress() {
  const [found, setFound] = useState<{ urls: string[]; wifi: Wifi | null } | null>(null)
  useEffect(() => {
    readNetwork().then(
      (status) => setFound({ urls: status.page_urls, wifi: wifiOf(status) }),
      () => setFound(null)
    )
  }, [])
  if (found === null || found.urls.length === 0) return null
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={LABEL}
        title={LABEL}
        data-testid="box-address"
        className="flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-sm px-2.5 text-sm font-medium whitespace-nowrap text-ink-2 hover:bg-surface data-[state=open]:bg-surface max-sm:hidden"
      >
        <MonitorSmartphone className="size-4" />
        <span className="hidden min-[1280px]:inline">{LABEL}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          className="z-50 flex w-80 flex-col gap-3 rounded-lg border border-line bg-card p-4 text-sm shadow-xl"
        >
          <OpenElsewhere urls={found.urls} wifi={found.wifi} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

/** Where another computer or phone on the machine's network opens this page: the network, as a chip, and each address
 * to copy. The bar's chip opens it, and setup's first step shows it. */
export function OpenElsewhere({ urls, wifi }: { urls: string[]; wifi: Wifi | null }) {
  return (
    <>
      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-ink-2">
        From another computer or phone on
        <span className="inline-flex items-center gap-1.5 rounded-sm border border-line bg-surface px-2 py-0.5 font-mono text-[13px] font-semibold text-ink">
          {wifi === null ? <Cable className="size-3.5" /> : <WifiIcon className="size-3.5" />}
          {wifi === null ? 'Ethernet' : (wifi.ssid ?? 'Wi-Fi')}
        </span>
        open
      </p>
      {urls.map((url) => (
        <CopyLine key={url} text={url} label="the address" />
      ))}
    </>
  )
}
