import { LoaderCircle } from 'lucide-react'

import type { RobotStatus } from '@/api/client'
import type { Mode, WorkcellWire } from '@/api/workcell'
import { Button } from '@/components/ui/Button'
import { DialogClose, DialogContent } from '@/components/ui/Dialog'

import { RobotEditor } from './mode/RobotEditor'

/** Change mode: the robot editor as a dialog over the command center. */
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
    <DialogContent title="Change hardware mode" className="max-w-190">
      <RobotEditor robot={robot} saved={saved} mode={current} guideLink onSaved={onApplied}>
        {({ lead, body, save }) => (
          <>
            {lead && <p className="text-sm text-muted">{lead}</p>}
            {body}
            <div className="-mx-6 -mb-6 flex items-center justify-end gap-2.5 border-t border-line px-5 py-4">
              <DialogClose asChild>
                <Button variant="quiet" size="md">
                  Cancel
                </Button>
              </DialogClose>
              <Button
                variant={save.failed ? 'danger' : 'dark'}
                size="md"
                disabled={save.blocked || save.unchanged}
                onClick={save.run}
              >
                {save.pending ? <LoaderCircle className="animate-spin" /> : null}
                {save.unchanged
                  ? 'Current mode'
                  : save.checking
                    ? 'Checking…'
                    : save.failed
                      ? 'Apply anyway'
                      : 'Apply mode'}
              </Button>
            </div>
          </>
        )}
      </RobotEditor>
    </DialogContent>
  )
}
