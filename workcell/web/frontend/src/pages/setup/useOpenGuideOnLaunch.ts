import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router'

import { call, client } from '@/api/client'

// Once per page load, on the page it loaded on: a return to the command center later does not open the guide again.
let launchChecked = false

/** Opens the setup guide when the page starts on the command center, unless the operator asked it not to. */
export function useOpenGuideOnLaunch() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  useEffect(() => {
    if (launchChecked) return
    launchChecked = true
    if (pathname !== '/') return
    call(client.GET('/api/v1/preferences')).then(
      (preferences) => {
        if (!preferences.setup_guide.hidden) navigate('/setup')
      },
      () => undefined
    )
  }, [navigate, pathname])
}
