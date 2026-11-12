import type { WorkcellWire } from '@/api/workcell'
import { Card, CardLabel } from '@/components/ui/Card'
import { useHealth } from '@/health/context'
import { useHeadsetView } from '@/quest/headset'
import { HeadsetAbout, HeadsetChecks } from '@/quest/QuestHealth'

import { QuestButtons } from './QuestButtons'

/** The Quest: the headset coming up and which one it is, for a workcell it drives, over what its motion and buttons do. */
export function Quest({ saved }: { saved: WorkcellWire | null | undefined }) {
  const { mode } = useHealth().glance
  return (
    <div className="flex flex-col gap-4">
      {mode?.control === 'quest' && <Headset />}
      <QuestButtons saved={saved} />
    </div>
  )
}

/** One watch of the headset for both cards, mounted only while the workcell is one the Quest drives. */
function Headset() {
  const view = useHeadsetView()
  return (
    <>
      <Card className="gap-3">
        <CardLabel>Headset</CardLabel>
        <HeadsetChecks view={view} />
      </Card>
      <Card className="gap-3">
        <CardLabel>About the headset</CardLabel>
        <HeadsetAbout view={view} />
      </Card>
    </>
  )
}
