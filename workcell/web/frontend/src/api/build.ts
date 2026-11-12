import { useEffect } from 'react'

import { call, client } from './client'
import { stream } from './stream'

/**
 * Reloads the page once the box serves another build of it: an update restarts the backend, and a page left open
 * through it would otherwise run its old code against the new API. Asked each time the stream connects, since that is
 * the moment a restarted backend is back.
 */
export function useReloadOnUpdate() {
  useEffect(() => {
    let loaded: string | null | undefined
    const check = () => {
      if (!stream.connected) return
      call(client.GET('/api/v1/system')).then(
        (system) => {
          if (loaded === undefined) loaded = system.page_build
          else if (system.page_build !== loaded) window.location.reload()
        },
        () => undefined
      )
    }
    check()
    return stream.onConnectedChange(check)
  }, [])
}
