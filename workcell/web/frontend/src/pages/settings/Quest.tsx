import type { WorkcellWire } from '@/api/workcell'
import { Card, CardLabel } from '@/components/ui/Card'
import { useHeadsetView } from '@/quest/headset'
import { HeadsetAbout, HeadsetChecks } from '@/quest/QuestHealth'

import { QuestButtons } from './QuestButtons'

/** The Quest: the headset coming up and which one it is, over what its motion and buttons do, whatever drives now, so
 * it is set up before Quest teleop is chosen. */
export function Quest({ saved }: { saved: WorkcellWire | null | undefined }) {
  return (
    <div className="flex flex-col gap-4">
      <Headset />
      <QuestButtons saved={saved} />
    </div>
  )
}

/** One watch of the headset for both cards. */
function Headset() {
  const view = useHeadsetView(true)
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
