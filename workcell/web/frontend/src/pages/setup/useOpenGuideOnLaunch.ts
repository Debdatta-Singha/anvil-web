import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router'

import { call, client } from '@/api/client'
import { savedWorkcell } from '@/api/workcell'

// Once per page load, on the page it loaded on: a return to the command center later does not open the guide again.
let launchChecked = false

/** Opens the setup guide when the page starts on the command center, unless the operator asked it not to and a
 * workcell is saved: with none there is nothing to command, so it opens however it was left. */
export function useOpenGuideOnLaunch() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  useEffect(() => {
    if (launchChecked) return
    launchChecked = true
    if (pathname !== '/') return
    // Read at once, but waited on only for a guide hidden, so a shown one opens as soon as the preferences answer. A
    // workcell that does not read is not none saved: the operator's choice stands.
    const saved = savedWorkcell().catch(() => undefined)
    call(client.GET('/api/v1/preferences'))
      .then(async (preferences) => {
        if (!preferences.setup_guide.hidden || (await saved) === null) navigate('/setup')
      })
      .catch(() => undefined)
  }, [navigate, pathname])
}
