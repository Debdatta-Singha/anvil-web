import { Link } from 'react-router'

import skipUrl from '@/assets/animations/openarm-skip.json?url'
import { Animation } from '@/components/Animation'
import { Page } from '@/components/Page'
import { Card } from '@/components/ui/Card'

export function NotFound() {
  return (
    <Page title="Not found">
      <Card className="items-center">
        {/* The OpenArm turning a skipping rope that a ball hops. */}
        <Animation src={skipUrl} loops={5} className="size-40" />
        <p>
          There is no page here. <Link to="/">Go to the Command Center.</Link>
        </p>
      </Card>
    </Page>
  )
}
