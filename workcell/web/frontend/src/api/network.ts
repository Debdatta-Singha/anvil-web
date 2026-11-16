import { call, client, type Schemas } from './client'

/** The Wi-Fi network the box is on, and its address there: what another computer opens the page at. */
export interface Wifi {
  address: string
  ssid: string | null
}

// Asked once per page load: the backend takes up to a couple of seconds, waiting on the internet to answer.
let networkOnce: Promise<Schemas['NetworkStatus']> | null = null

/** What the machine is connected to, read once per page load; asked again after a failure. */
export function readNetwork(): Promise<Schemas['NetworkStatus']> {
  networkOnce ??= call(client.GET('/api/v1/system/network')).catch((refused: unknown) => {
    networkOnce = null
    throw refused
  })
  return networkOnce
}

/** The machine's first Wi-Fi interface that is up with an IPv4 address, `null` while it has none. */
export function wifiOf(status: Schemas['NetworkStatus']): Wifi | null {
  for (const link of status.interfaces) {
    if (link.kind !== 'wifi' || !link.up) continue
    const address = link.addresses.find((candidate) => !candidate.includes(':'))
    if (address !== undefined) return { address, ssid: link.ssid }
  }
  return null
}
