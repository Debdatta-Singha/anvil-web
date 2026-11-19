import { RefreshCw } from 'lucide-react'
import { useState } from 'react'

import type { RobotStatus } from '@/api/client'
import type { WorkcellWire } from '@/api/workcell'
import { Button } from '@/components/ui/Button'
import { useHealth } from '@/health/context'
import { useChecks } from '@/pages/setup/useChecks'
import { summaryOf } from '@/pages/setup/checks'
import { CheckList } from '@/pages/setup/CheckList'

/** Settings › Hardware checks: the setup guide's checks, run again whenever something changed. Moves nothing. */
export function Checks({ robot, saved }: { robot: RobotStatus | undefined; saved: WorkcellWire | null | undefined }) {
  const { mode } = useHealth().glance
  const [run, setRun] = useState(0)
  const { rows, headset } = useChecks(run, robot, saved ?? null, mode)
  const summary = summaryOf(rows)
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-160 text-sm leading-5 text-muted">
          The CAN interfaces, every motor of the workcell, its cameras and the headset, as the setup guide checks them.
        </p>
        <span className="flex items-center gap-3">
          <span className="text-[15px] font-semibold whitespace-nowrap">{summary.text}</span>
          <Button variant="quiet" size="sm" disabled={!summary.done} onClick={() => setRun((count) => count + 1)}>
            <RefreshCw className="size-4" />
            Re-run checks
          </Button>
        </span>
      </div>
      <CheckList rows={rows} headset={headset} />
    </div>
  )
}
