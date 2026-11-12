import { Link } from 'react-router'

import { Page } from '@/components/Page'
import { Card } from '@/components/ui/Card'

export function NotFound() {
  return (
    <Page title="Not found">
      <Card>
        <p>
          There is no page here. <Link to="/">Go to the Command Center.</Link>
        </p>
      </Card>
    </Page>
  )
}
