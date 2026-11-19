import { Link } from 'react-router'

import { Card } from '@/components/ui/Card'

/** What a section that needs a saved workcell shows without one, linked to where it is chosen. */
export function NoWorkcell() {
  return (
    <Card className="items-center gap-2 py-10 text-center">
      <span className="text-xl font-semibold">No workcell chosen yet</span>
      <span className="max-w-110 text-[15px] text-muted">
        Choose the robot and its control first, in{' '}
        <Link to="/settings?tab=setup" className="font-medium underline hover:text-ink">
          Robot & control
        </Link>
        .
      </span>
    </Card>
  )
}
