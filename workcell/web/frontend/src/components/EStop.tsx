import { LoaderCircle, OctagonX, Play } from 'lucide-react'
import { useState } from 'react'

import { call, client } from '@/api/client'
import { useRobot } from '@/api/robot'
import { stream } from '@/api/stream'
import { notify } from '@/health/notifications'
import { cn } from '@/lib/utils'

/**
 * The e-stop: freezes the arms where they are, torque on, whatever the robot is doing — teleop, a homing run, a
 * burn-in. Never disabled by another action under way, since stopping one is the point; frozen, it becomes Release,
 * which hands the robot back holding where it stopped. A software stop: the robot's power switch is the hardware one.
 *
 * Drawn above every dialog and menu and taking clicks through them, which leave it out of what they block.
 */
export function EStop({ className }: { className?: string }) {
  const robot = useRobot()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const frozen = robot?.phase === 'estopped'
  const press = async () => {
    setPending(true)
    setError(null)
    try {
      await call(frozen ? client.POST('/api/v1/robot/release') : client.POST('/api/v1/robot/estop'))
      await stream.flush()
    } catch (refused) {
      const said = refused instanceof Error ? refused.message : String(refused)
      setError(said)
      // Said where it is seen on a touchscreen too, which shows no tooltip.
      notify('control', {
        key: `estop:${frozen ? 'release' : 'stop'}:${said}`,
        tone: 'bad',
        text: `${frozen ? 'Release' : 'The e-stop'} did not go through: ${said}`,
      })
    } finally {
      setPending(false)
    }
  }
  if (frozen) {
    return (
      <button
        type="button"
        onClick={() => void press()}
        disabled={pending}
        title={error ?? 'Hands the robot back holding where the arms stopped; then Return to home pose or Deactivate'}
        data-estop
        className={cn(
          'pointer-events-auto relative z-60 flex h-11 w-30 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-sm border-2 border-bad bg-card px-3.5 text-sm font-bold text-bad-ink hover:bg-bad-bg disabled:opacity-50',
          className
        )}
      >
        {pending ? <LoaderCircle className="size-4 animate-spin" /> : <Play className="size-4" />}
        Release
      </button>
    )
  }
  return (
    <button
      type="button"
      onClick={() => void press()}
      disabled={robot?.estoppable !== true}
      aria-label="E-stop: freeze the arms where they are"
      title={
        error ??
        'Freezes the arms where they are, torque on, whatever they are doing. A software stop: the power switch is the hardware one.'
      }
      data-estop
      className={cn(
        'pointer-events-auto relative z-60 flex h-11 w-30 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-sm bg-bad px-3.5 text-sm font-extrabold tracking-[0.04em] text-white uppercase hover:bg-bad-ink disabled:cursor-not-allowed disabled:opacity-35',
        className
      )}
    >
      {pending ? <LoaderCircle className="size-4 animate-spin" /> : <OctagonX className="size-4.5" />}
      E-stop
    </button>
  )
}
