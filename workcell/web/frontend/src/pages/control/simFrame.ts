export type Vec3 = [number, number, number]

/** Where the world's free camera looks from, as `WS /sim/view` says it. */
export interface FreeCamera {
  lookat_m: Vec3
  distance_m: number
  azimuth_deg: number
  elevation_deg: number
}

/** Where the robot's own frame, its targets', sits in the sim's world: meters, and a unit quaternion x y z w. */
export interface RobotPose {
  position: Vec3
  orientation: [number, number, number, number]
}

const RAD = Math.PI / 180
// Nearer the camera than this is behind it, or too close to draw.
const NEAR_M = 0.02

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]

/** The camera's right, up and forward, world frame, as MuJoCo's free camera stands at `azimuth` and `elevation`. */
export function cameraAxes(free: FreeCamera): { forward: Vec3; right: Vec3; up: Vec3 } {
  const [a, e] = [free.azimuth_deg * RAD, free.elevation_deg * RAD]
  const forward: Vec3 = [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)]
  const right: Vec3 = [Math.sin(a), -Math.cos(a), 0]
  return { forward, right, up: cross(right, forward) }
}

/** `v` turned by the unit quaternion `q`, x y z w. */
function rotate([x, y, z, w]: RobotPose['orientation'], v: Vec3): Vec3 {
  const axis: Vec3 = [x, y, z]
  const t = cross(axis, v).map((value) => 2 * value) as Vec3
  const u = cross(axis, t)
  return [v[0] + w * t[0] + u[0], v[1] + w * t[1] + u[1], v[2] + w * t[2] + u[2]]
}

/** A point in the robot's frame, where it is in the world. */
export function toWorld(pose: RobotPose, point: Vec3): Vec3 {
  const turned = rotate(pose.orientation, point)
  return [turned[0] + pose.position[0], turned[1] + pose.position[1], turned[2] + pose.position[2]]
}

/** A point in the world, where it is in the robot's frame: what a target is stated in. */
export function toRobot(pose: RobotPose, point: Vec3): Vec3 {
  const [x, y, z, w] = pose.orientation
  return rotate(
    [-x, -y, -z, w],
    [point[0] - pose.position[0], point[1] - pose.position[1], point[2] - pose.position[2]]
  )
}

/** Where a world point falls in the free camera's picture, CSS pixels from its top left; `null` behind the camera. */
export function project(
  free: FreeCamera,
  fovyDeg: number,
  width: number,
  height: number,
  point: Vec3
): [number, number] | null {
  const { forward, right, up } = cameraAxes(free)
  const eye = free.lookat_m.map((value, axis) => value - forward[axis]! * free.distance_m) as Vec3
  const seen: Vec3 = [point[0] - eye[0], point[1] - eye[1], point[2] - eye[2]]
  const depth = dot(seen, forward)
  if (depth < NEAR_M) return null
  const focal = height / 2 / Math.tan((fovyDeg * RAD) / 2)
  return [width / 2 + (dot(seen, right) / depth) * focal, height / 2 - (dot(seen, up) / depth) * focal]
}

/** A direction in the world, as the robot's frame sees it. */
export function toRobotDirection(pose: RobotPose, direction: Vec3): Vec3 {
  const [x, y, z, w] = pose.orientation
  return rotate([-x, -y, -z, w], direction)
}

/** The ray a point of the free camera's picture looks along, world frame: from the camera, and which way. */
export function pictureRay(
  free: FreeCamera,
  fovyDeg: number,
  width: number,
  height: number,
  x: number,
  y: number
): { origin: Vec3; direction: Vec3 } {
  const { forward, right, up } = cameraAxes(free)
  const focal = height / 2 / Math.tan((fovyDeg * RAD) / 2)
  const across = (x - width / 2) / focal
  const down = (y - height / 2) / focal
  return {
    origin: free.lookat_m.map((value, axis) => value - forward[axis]! * free.distance_m) as Vec3,
    direction: [0, 1, 2].map((axis) => forward[axis]! + across * right[axis]! - down * up[axis]!) as Vec3,
  }
}

/** Where a ray meets the plane through `point` square to `normal`; `null` where it runs along it or away from it. */
export function meet(origin: Vec3, direction: Vec3, point: Vec3, normal: Vec3): Vec3 | null {
  const along = dot(direction, normal)
  if (Math.abs(along) < 1e-9) return null
  const t = dot([point[0] - origin[0], point[1] - origin[1], point[2] - origin[2]], normal) / along
  if (t <= 0) return null
  return [origin[0] + t * direction[0], origin[1] + t * direction[1], origin[2] + t * direction[2]]
}

// How nearly straight down or up a ray may look and still pick a height on a vertical line: within about 11° of it,
// a click a pixel away moves the height a long way.
const MIN_TILT_SQ = 0.04

/**
 * The point of the vertical line through `point` nearest a ray: how high along it the ray seems to point; `null` where
 * the ray looks nearly straight down or up it, and says nothing about height.
 */
export function nearestOnVertical(origin: Vec3, direction: Vec3, point: Vec3): Vec3 | null {
  const lengthSq = dot(direction, direction)
  const tiltSq = lengthSq - direction[2] * direction[2]
  if (tiltSq < MIN_TILT_SQ * lengthSq) return null
  const offset: Vec3 = [origin[0] - point[0], origin[1] - point[1], origin[2] - point[2]]
  const rise = (lengthSq * offset[2] - direction[2] * dot(direction, offset)) / tiltSq
  return [point[0], point[1], point[2] + rise]
}
