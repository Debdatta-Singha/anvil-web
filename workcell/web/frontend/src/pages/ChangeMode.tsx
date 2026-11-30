import type { RobotStatus } from '@/api/client'
import type { Mode, WorkcellWire } from '@/api/workcell'
import { Button } from '@/components/ui/Button'
import { DialogClose, DialogContent } from '@/components/ui/Dialog'

import { CanReading } from './mode/CanReading'
import { RobotEditor, SaveButton } from './mode/RobotEditor'

/** Robot & control: the robot editor as a dialog over the command center, its save kept in sight as the rest scrolls. */
export function ChangeMode({
  current,
  saved,
  robot,
  onApplied,
}: {
  current: Mode | null
  saved: WorkcellWire | null
  robot: RobotStatus | undefined
  onApplied: () => void
}) {
  return (
    <DialogContent title="Robot & control" className="max-w-190">
      <RobotEditor robot={robot} saved={saved} mode={current} guideLink onSaved={onApplied} onConverted={onApplied}>
        {({ lead, body, save }) => (
          <>
            {lead && <p className="text-sm text-muted">{lead}</p>}
            {body}
            <div className="sticky -bottom-6 -mx-6 -mb-6 flex items-center justify-end gap-2.5 border-t border-line bg-card px-5 py-4">
              {save.reading && <CanReading className="mr-auto" />}
              <DialogClose asChild>
                <Button variant="quiet" size="md">
                  Cancel
                </Button>
              </DialogClose>
              <SaveButton save={save} />
            </div>
          </>
        )}
      </RobotEditor>
    </DialogContent>
  )
}
