import { LoaderCircle } from 'lucide-react'
import { lazy, Suspense, useCallback, useMemo, useRef } from 'react'

import { armsOf } from '@/api/motors'
import { useTopic } from '@/api/stream'
import { ErrorNote } from '@/components/ErrorNote'
import { useHealth } from '@/health/context'
import { cn } from '@/lib/utils'
import { armLabel } from '@/pages/robot-info/data'

import { useDrive } from './drive'
import { DriveOverlay } from './DriveOverlay'
import type { Glance } from './glance'

// three.js and the URDF loader are most of the page's weight; only the views that draw the robot need them.
const DriveScene = lazy(() => import('./DriveScene'))

// The pose drawn at this rate while the keys drive; the page's own is slower.
const STATE_RATE_HZ = 30

/**
 * The robot drawn live with where each gripper is aimed, driven by the on-screen controls, by the keys the way the view
 * faces, and across the grid by a click. The cameras are Teleop's other view, not this one's. In full screen, edge to
 * edge, its readout leaving the corner to the way back.
 */
export function KeyboardDrive({ glance, fullscreen = false }: { glance: Glance; fullscreen?: boolean }) {
  const { motors, saved } = glance
  const { joints, urdf } = useHealth()
  const q = useTopic('state', STATE_RATE_HZ)?.data?.q
  const headingRef = useRef<(() => number) | null>(null)
  const heading = useCallback(() => headingRef.current?.() ?? 0, [])
  const drive = useDrive(glance, heading)
  const { status, live, send } = drive
  // A click that brings the view into focus only focuses it: the clicks after it send the gripper.
  const view = useRef<HTMLDivElement>(null)
  const clicksSend = useRef(false)

  const labels = useMemo(
    () =>
      armsOf(motors).map((arm) => ({
        text: armLabel(saved, arm).replace(/ arm$/, '').toUpperCase(),
        actuator: motors.find((motor) => motor.arm === arm)?.actuator ?? 0,
      })),
    [motors, saved]
  )
  const actuatorArm = useMemo(() => new Map(motors.map((motor) => [motor.actuator, motor.arm])), [motors])

  return (
    <div
      ref={view}
      tabIndex={-1}
      onPointerDownCapture={() => {
        clicksSend.current = document.hasFocus() && view.current?.contains(document.activeElement) === true
        if (!clicksSend.current) view.current?.focus({ preventScroll: true })
      }}
      className={cn(
        'relative flex-1 overflow-hidden bg-[#f7f7f5] outline-none focus-within:ring-2 focus-within:ring-accent/60',
        // Tall enough that the controls clear the arm buttons above them, the taller on a phone held upright, where
        // the buttons wrap into rows above the sliders. Full screen is the screen's height instead, so a phone held
        // sideways, shorter than that, still shows Stop.
        fullscreen ? 'rounded-none' : 'min-h-[36rem] rounded-lg sm:min-h-96'
      )}
      data-testid="keyboard-drive"
    >
      <div className="absolute inset-0">
        {urdf.error !== null && <ErrorNote error={urdf.error} className="m-10" />}
        {urdf.value !== undefined && joints !== undefined && (
          <Suspense
            fallback={
              <span className="flex size-full items-center justify-center gap-2 text-sm text-muted">
                <LoaderCircle className="size-4 animate-spin" />
                Loading the 3D view…
              </span>
            }
          >
            <DriveScene
              urdf={urdf.value}
              joints={joints}
              labels={labels}
              actuatorArm={actuatorArm}
              q={q}
              arms={status?.arms ?? []}
              driven={status?.driven ?? null}
              headingRef={headingRef}
              onClick={(goal) => live && clicksSend.current && send({ goal })}
              onArm={(arm) => live && clicksSend.current && send({ drive: arm })}
            />
          </Suspense>
        )}
      </div>
      <DriveOverlay
        glance={glance}
        drive={drive}
        fullscreen={fullscreen}
        hint="Click: send the gripper across the grid · Shift-click: up and down"
      />
    </div>
  )
}
