import type { KeyboardArm } from '@/api/teleop'

import { project, toWorld, type FreeCamera, type RobotPose, type Vec3 } from './simFrame'

const DRIVEN = '#ff5b1a'
const IDLE = '#8f8f8b'
const BLOCKED = '#d92d20'
// The grid a click lands on, as the 3D drive view draws it: this wide around the driven gripper, at its height.
const GRID_RADIUS_M = 0.35
const GRID_RINGS = 5
const GRID_RAYS = 12
const RING_POINTS = 48

/**
 * The keyboard driver's guides over the sim's picture, as the 3D drive view draws them over its robot: every arm's
 * target as a ball, the driven one in the accent and a blocked one in red, a line from the driven one down to the
 * floor under it, a goal a click set as a ring with a line to it, and the grid at the driven gripper's height a click
 * reads against. Drawn over everything, never hidden behind the robot, from the robot's frame into the world's.
 */
export function SimGuides({
  arms,
  driven,
  free,
  fovyDeg,
  robotPose,
  width,
  height,
}: {
  arms: KeyboardArm[]
  driven: string | null
  free: FreeCamera
  fovyDeg: number
  robotPose: RobotPose
  width: number
  height: number
}) {
  const at = (point: Vec3) => project(free, fovyDeg, width, height, toWorld(robotPose, point))
  const path = (points: Vec3[]) =>
    points
      .map(at)
      .filter((point) => point !== null)
      .map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
      .join(' ')
  const drivenArm = arms.find((arm) => arm.name === driven)
  const center = drivenArm?.target_m as Vec3 | null | undefined
  return (
    <svg
      aria-hidden
      width={width}
      height={height}
      className="pointer-events-none absolute inset-0 z-10"
      data-testid="sim-guides"
    >
      {center && (
        <g stroke={DRIVEN} strokeOpacity={0.45} fill="none" strokeWidth={1}>
          {Array.from({ length: GRID_RINGS }, (_, ring) => {
            const radius = (GRID_RADIUS_M * (ring + 1)) / GRID_RINGS
            const points = Array.from({ length: RING_POINTS + 1 }, (_, step): Vec3 => {
              const angle = (2 * Math.PI * step) / RING_POINTS
              return [center[0] + radius * Math.cos(angle), center[1] + radius * Math.sin(angle), center[2]]
            })
            return <path key={ring} d={path(points)} />
          })}
          {Array.from({ length: GRID_RAYS }, (_, ray) => {
            const angle = (2 * Math.PI * ray) / GRID_RAYS
            const end: Vec3 = [
              center[0] + GRID_RADIUS_M * Math.cos(angle),
              center[1] + GRID_RADIUS_M * Math.sin(angle),
              center[2],
            ]
            return <path key={ray} d={path([center, end])} />
          })}
        </g>
      )}
      {arms.map((arm) => {
        const isDriven = arm.name === driven
        const color = arm.blocked ? BLOCKED : isDriven ? DRIVEN : IDLE
        const target = arm.target_m as Vec3 | null
        const goal = arm.goal_m as Vec3 | null
        const ball = target === null ? null : at(target)
        const ring = goal === null ? null : at(goal)
        return (
          <g key={arm.name}>
            {target !== null && isDriven && (
              <path d={path([target, [target[0], target[1], 0]])} stroke={DRIVEN} strokeOpacity={0.5} />
            )}
            {target !== null && goal !== null && (
              <path d={path([target, goal])} stroke={DRIVEN} strokeOpacity={0.8} strokeDasharray="4 3" />
            )}
            {ring !== null && <circle cx={ring[0]} cy={ring[1]} r={9} fill="none" stroke={DRIVEN} strokeWidth={2.5} />}
            {ball !== null && (
              <circle cx={ball[0]} cy={ball[1]} r={7} fill={color} fillOpacity={0.85} stroke="white" strokeWidth={1} />
            )}
          </g>
        )
      })}
    </svg>
  )
}
