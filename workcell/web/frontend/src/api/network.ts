import { call, client } from './client'

/** The Wi-Fi network the box is on, and its address there: what another computer opens the page at. */
export interface Wifi {
  address: string
  ssid: string | null
}

// Asked once per page load: the backend takes up to a couple of seconds, waiting on the internet to answer.
let wifiOnce: Promise<Wifi | null> | null = null

/** The box's first Wi-Fi interface that is up with an IPv4 address, `null` while it has none. */
export function readWifi(): Promise<Wifi | null> {
  wifiOnce ??= call(client.GET('/api/v1/system/network')).then(
    (status) => {
      for (const link of status.interfaces) {
        if (link.kind !== 'wifi' || !link.up) continue
        const address = link.addresses.find((candidate) => !candidate.includes(':'))
        if (address !== undefined) return { address, ssid: link.ssid }
      }
      return null
    },
    (refused: unknown) => {
      wifiOnce = null
      throw refused
    }
  )
  return wifiOnce
}

/** How a page names the box's Wi-Fi: "the Lab network", the name set apart, so an odd one still reads as a network. */
export function networkName(wifi: Wifi): string {
  return wifi.ssid === null ? 'the same Wi-Fi network' : `the ${wifi.ssid} network`
}
