import { ArrowRightLeft } from 'lucide-react'
import { useState } from 'react'

import { call, client } from '@/api/client'
import type { WorkcellWire } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { useRobotRun } from '@/components/robotRunContext'
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/Dialog'
import { Spinner } from '@/components/ui/Spinner'
import { useAction } from '@/lib/useAction'

import type { Glance } from './glance'

/**
 * Whether `saved` is a bimanual OpenYAM, the one workcell offered a swap: its two arms ship identical, so which is left
 * rests on which port each cable went into, and a replug can cross them.
 */
function swappable(saved: WorkcellWire | null | undefined): boolean {
  const arms = saved?.robot.arms ?? []
  const sides = new Set(arms.map((arm) => arm.side))
  return (
    arms.length === 2 &&
    sides.has('left') &&
    sides.has('right') &&
    arms.every((arm) => arm.description.family === 'openyam')
  )
}

/**
 * The quick fix for arms plugged back in crossed: a small link on Robot that trades the two arms' sides in the saved
 * workcell, and restarts the robot when it is up so the fix shows at once. Picking which arm is which in the first place
 * is the setup guide's, by lighting each up.
 */
export function SwapArms({ glance }: { glance: Glance }) {
  const action = useAction()
  const { start } = useRobotRun()
  const [open, setOpen] = useState(false)
  if (!swappable(glance.saved)) return null
  const phase = glance.robot?.phase
  const up = phase === 'up'
  const recording = glance.recording?.recording === true
  const usable = (phase === 'down' || up) && !recording

  async function swap() {
    if (!(await action.run('swap', () => call(client.POST('/api/v1/workcell/swap'))))) return
    setOpen(false)
    if (up) start('restart')
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          data-testid="swap"
          disabled={!usable}
          title={recording ? 'Stop recording first' : undefined}
          className="flex cursor-pointer items-center gap-1 self-center text-xs text-subtle hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
        >
          <ArrowRightLeft className="size-3" />
          Left and right arms crossed?
        </button>
      </DialogTrigger>
      <DialogContent
        title="Swap left and right?"
        description="For arms plugged back into each other's CAN interfaces: the arm driven as left becomes right, and right becomes left. It is saved, so it stays that way."
        className="max-w-120"
      >
        {up && (
          <p className="text-[15px] text-ink-2">
            The robot goes back to rest and restarts to pick it up, homing on the way.
          </p>
        )}
        <ErrorNote error={action.error} />
        <div className="flex justify-end gap-2.5">
          <DialogClose asChild>
            <Button variant="quiet">Cancel</Button>
          </DialogClose>
          <Button variant="dark" disabled={action.pending !== null} onClick={() => void swap()}>
            {action.pending === 'swap' ? <Spinner className="size-4" /> : <ArrowRightLeft className="size-4" />}
            {up ? 'Swap and restart' : 'Swap'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
