import * as Popover from '@radix-ui/react-popover'
import { MonitorSmartphone, Wifi as WifiIcon } from 'lucide-react'
import { useEffect, useState } from 'react'

import { networkName, readWifi, type Wifi } from '@/api/network'
import { CopyLine } from '@/components/CopyLine'

const LABEL = 'Open from another computer'

/** A chip in every bar that says, when tapped, where another computer on the box's Wi-Fi opens this page. None on a phone,
 * which is that other computer already, and whose bar has no room for it. */
export function BoxAddress() {
  const [wifi, setWifi] = useState<Wifi | null>(null)
  useEffect(() => {
    readWifi().then(setWifi, () => setWifi(null))
  }, [])
  if (wifi === null) return null
  const url = `http://${wifi.address}:${window.location.port || '80'}`
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={LABEL}
        title={LABEL}
        data-testid="box-address"
        className="flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-sm px-2.5 max-sm:hidden text-sm font-medium whitespace-nowrap text-ink-2 hover:bg-surface data-[state=open]:bg-surface"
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
          <p className="text-ink-2">
            From another computer on <WifiIcon className="inline size-4 align-[-3px]" />{' '}
            <span className="font-semibold text-ink">{networkName(wifi)}</span>, open
          </p>
          <CopyLine text={url} label="the address" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
