import * as THREE from 'three'
import type { URDFRobot } from 'urdf-loader'

import type { Schemas } from '@/api/client'

import type { KeepOutBox } from './keepOutScene'

export type ReachEnvelope = Schemas['ReachEnvelope']

const COLOR = 0x7a5af8
const OPACITY = 0.3
// Screen pixels, whatever the distance: a voxel's center, not its volume.
const SIZE_PX = 2

/**
 * Where each follower's gripper can reach, as the backend computed it once: one point per voxel on the envelope's
 * surface, in the URDF's frame, all in one draw call. The points inside a keep-out box are left out of what is drawn,
 * worked out when the boxes change and never per frame.
 */
export class ReachCloud extends THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> {
  // Every point, three coordinates each, from which what is drawn is copied.
  private all = new Float32Array(0)

  constructor() {
    super(
      new THREE.BufferGeometry(),
      new THREE.PointsMaterial({
        color: COLOR,
        size: SIZE_PX,
        sizeAttenuation: false,
        transparent: true,
        opacity: OPACITY,
        depthWrite: false,
      })
    )
    // Its bounds change with what is carved, and it is never off screen enough to be worth culling.
    this.frustumCulled = false
  }

  /** Places each arm's envelope where the workcell stands the unit carrying it, then leaves out what `boxes` hold. */
  show(envelope: ReachEnvelope, robot: URDFRobot, boxes: KeepOutBox[]): void {
    robot.updateMatrixWorld(true)
    const toUrdf = robot.matrixWorld.clone().invert()
    const arms = envelope.arms.flatMap((arm) => {
      const joint = robot.joints[arm.joint]
      if (joint === undefined) return []
      // The envelope stands in the frame of the unit the arm comes in: the joint that hangs it off the robot's root.
      let unit: THREE.Object3D = joint
      while (unit.parent !== null && unit.parent !== robot) unit = unit.parent
      const bytes = Uint8Array.from(atob(arm.voxels), (char) => char.charCodeAt(0))
      return [{ voxels: new Int16Array(bytes.buffer), placed: toUrdf.clone().multiply(unit.matrixWorld) }]
    })
    this.all = new Float32Array(arms.reduce((count, { voxels }) => count + voxels.length, 0))
    const point = new THREE.Vector3()
    let at = 0
    for (const { voxels, placed } of arms) {
      for (let i = 0; i < voxels.length; i += 3) {
        point
          .set(voxels[i]! + 0.5, voxels[i + 1]! + 0.5, voxels[i + 2]! + 0.5)
          .multiplyScalar(envelope.voxel_m)
          .applyMatrix4(placed)
        point.toArray(this.all, at)
        at += 3
      }
    }
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.all.length), 3))
    this.carve(boxes)
  }

  /** Draws every point no box holds. */
  carve(boxes: KeepOutBox[]): void {
    const drawn = this.geometry.getAttribute('position') as THREE.BufferAttribute | undefined
    if (drawn === undefined) return
    const kept = drawn.array as Float32Array
    const held = boxes.map(({ center_m, size_m }) =>
      new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(...center_m), new THREE.Vector3(...size_m))
    )
    const point = new THREE.Vector3()
    let count = 0
    for (let i = 0; i < this.all.length; i += 3) {
      point.fromArray(this.all, i)
      if (held.some((box) => box.containsPoint(point))) continue
      point.toArray(kept, count * 3)
      count++
    }
    drawn.needsUpdate = true
    this.geometry.setDrawRange(0, count)
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
  }
}
