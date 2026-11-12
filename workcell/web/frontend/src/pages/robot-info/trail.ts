import * as THREE from 'three'

// How long a trail lasts, and the most samples it holds: its length at up to 40 samples a second.
const TRAIL_MS = 3000
const SAMPLES = 120
const COLOR = new THREE.Color(0x2f6fdf)
// A gripper moving less than this between samples, meters, has stopped.
const STILL_M = 1e-4

/**
 * A fading line through where one gripper has been, newest opaque, gone after `TRAIL_MS`: a fixed ring of samples, each
 * written twice, at its index and `SAMPLES` past it, so oldest to newest is always one run of vertices to draw.
 */
export class Trail {
  readonly line: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>
  private readonly positions = new Float32Array(2 * SAMPLES * 3)
  private readonly colors = new Float32Array(2 * SAMPLES * 4)
  private readonly positionAttribute = new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage)
  private readonly colorAttribute = new THREE.BufferAttribute(this.colors, 4).setUsage(THREE.DynamicDrawUsage)
  private readonly stampsMs = new Float64Array(SAMPLES)
  private head = -1
  private count = 0
  private movedMs = -Infinity

  constructor() {
    for (let index = 0; index < 2 * SAMPLES; index++) COLOR.toArray(this.colors, index * 4)
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', this.positionAttribute)
    geometry.setAttribute('color', this.colorAttribute)
    geometry.setDrawRange(0, 0)
    this.line = new THREE.Line(
      geometry,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false })
    )
    // Its bounds move with every sample; it is small and always near the robot in view.
    this.line.frustumCulled = false
  }

  /** Adds where the gripper is at `nowMs` and fades the rest: whether the trail drawn changed. */
  add(at: THREE.Vector3, nowMs: number): boolean {
    const last = this.head * 3
    if (
      this.count > 0 &&
      Math.hypot(at.x - this.positions[last]!, at.y - this.positions[last + 1]!, at.z - this.positions[last + 2]!) >
        STILL_M
    ) {
      this.movedMs = nowMs
    }
    this.head = (this.head + 1) % SAMPLES
    this.count = Math.min(this.count + 1, SAMPLES)
    this.stampsMs[this.head] = nowMs
    at.toArray(this.positions, this.head * 3)
    at.toArray(this.positions, (this.head + SAMPLES) * 3)
    for (let rank = 0; rank < this.count; rank++) {
      const index = (this.head - rank + SAMPLES) % SAMPLES
      const alpha = Math.max(0, 1 - (nowMs - this.stampsMs[index]!) / TRAIL_MS)
      this.colors[index * 4 + 3] = alpha
      this.colors[(index + SAMPLES) * 4 + 3] = alpha
    }
    this.line.geometry.setDrawRange((this.head - this.count + 1 + SAMPLES) % SAMPLES, this.count)
    this.positionAttribute.needsUpdate = true
    this.colorAttribute.needsUpdate = true
    // Once still for a whole trail's length, every sample sits where the gripper does: nothing left to fade.
    return nowMs - this.movedMs <= TRAIL_MS
  }

  dispose(): void {
    this.line.geometry.dispose()
    this.line.material.dispose()
  }
}
