import * as THREE from 'three'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'

import type { MountChange, PlacedMount } from '@/api/placement'

import { KeepOutScene, type KeepOutBox } from './keepOutScene'

/** What dragging the selected unit's handles does to it: slide it along any axis, or turn it about any. */
export type PlaceMode = 'translate' | 'rotate'

// A dragged unit lands on a grid this fine, meters and radians, far finer than a bench is measured: what a drag leaves
// in the last digits is rounding, not where the unit is.
const STEP = 1e-4
const snapped = (value: number) => Math.round(value / STEP) * STEP + 0
// A turn lands on whole steps of this, so a drag reaches exactly the upright, hung and wall mounts a bracket makes and
// a unit meant hung is not left a degree off it; any other angle is typed in.
const TURN_STEP_RAD = (5 * Math.PI) / 180
// The floor the mounts are measured from, the root frame's z = 0: two meters across in 10 cm cells, so which
// way is up shows at any angle the view is turned to.
const FLOOR_M = 2
const FLOOR_CELLS = 20
const FLOOR_LINE = 0xd6d6d1

/**
 * The keep-out scene with handles on one copy of the workcell's unit at a time, its root joint, which slide it along
 * any axis or turn it about any, over the floor its mounts are measured from. A drag ends in `onPlaced` with where the
 * unit now stands, and a tap on a unit picks it in `onPicked`. Every shipped unit's root joint stands exactly at its
 * mount, so the joint's pose is the mount's, its turn the URDF's `Rz(yaw) Ry(pitch) Rx(roll)`, which is three.js's
 * `ZYX` Euler order.
 */
export class PlacementScene extends KeepOutScene {
  private readonly placing: TransformControls
  // A press on these handles, whose release is the end of a drag rather than a tap on whatever lies under it.
  private placed = false
  private placingPrefix: string | null = null
  private mounts: PlacedMount[] = []
  private floor: THREE.GridHelper | null = null

  constructor(
    container: HTMLElement,
    onTap: (actuator: number | null, event: PointerEvent) => void,
    onBoxTap: (name: string | null) => void,
    onMoved: (box: KeepOutBox) => void,
    private readonly onPlaced: (mount: MountChange) => void,
    private readonly onPicked: (prefix: string | null) => void
  ) {
    super(container, onTap, onBoxTap, onMoved)
    this.renderer.domElement.addEventListener(
      'pointerdown',
      () => {
        this.placed = false
      },
      { capture: true }
    )
    this.placing = new TransformControls(this.camera, this.renderer.domElement)
    this.placing.setSpace('world')
    // A unit is the size of the view, a box a fraction of it: its handles are drawn big enough to take with a finger.
    this.placing.setSize(1.6)
    this.placing.setRotationSnap(TURN_STEP_RAD)
    // One ring per axis: the view-facing ring and the free trackball turn about no axis a bench is measured on.
    this.placing.showE = false
    this.placing.showXYZE = false
    // In three.js's frame the URDF's vertical is Y: the one plane handle slides a unit across the floor.
    this.placing.showXY = false
    this.placing.showYZ = false
    this.placing.addEventListener('change', () => this.render())
    this.placing.addEventListener('mouseDown', () => {
      this.placed = true
    })
    this.placing.addEventListener('dragging-changed', (event) => {
      this.controls.enabled = !event.value
      const joint = this.placing.object
      if (event.value || joint === undefined || this.placingPrefix === null) return
      const turn = new THREE.Euler().setFromQuaternion(joint.quaternion, 'ZYX')
      this.onPlaced({
        prefix: this.placingPrefix,
        xyz_m: [snapped(joint.position.x), snapped(joint.position.y), snapped(joint.position.z)],
        yaw_rad: snapped(turn.z),
        roll_rad: snapped(turn.x),
        pitch_rad: snapped(turn.y),
      })
    })
    this.scene.add(this.placing.getHelper())
  }

  /** Stands each unit where `mounts` puts it, with handles on the one `selected` names that drag as `mode` says. */
  showMounts(mounts: PlacedMount[], selected: string | null, mode: PlaceMode): void {
    this.mounts = mounts
    if (this.floor === null) {
      this.floor = new THREE.GridHelper(FLOOR_M, FLOOR_CELLS, FLOOR_LINE, FLOOR_LINE)
      this.scene.add(this.floor)
    }
    // Mid-drag the unit is where the handles put it, not where it was saved.
    if (this.placing.dragging || this.robot === null) return
    for (const mount of mounts) {
      const joint = this.robot.joints[mount.joint]
      if (joint === undefined) continue
      joint.position.set(...mount.xyz_m)
      joint.quaternion.setFromEuler(new THREE.Euler(mount.roll_rad, mount.pitch_rad, mount.yaw_rad, 'ZYX'))
    }
    const chosen = mounts.find((mount) => mount.prefix === selected)
    const joint = chosen && this.robot.joints[chosen.joint]
    this.placingPrefix = joint ? chosen.prefix : null
    if (joint === undefined) {
      this.placing.detach()
    } else {
      this.placing.attach(joint)
      this.placing.setMode(mode)
    }
    this.render()
  }

  override dispose(): void {
    this.placing.detach()
    this.placing.dispose()
    this.floor?.dispose()
    super.dispose()
  }

  protected override tapped(actuator: number | null, event: PointerEvent): void {
    if (this.placed) {
      this.placed = false
      return
    }
    if (this.mounts.length > 0) this.onPicked(this.mountTapped())
    super.tapped(actuator, event)
  }

  /** The unit under the tap the raycaster is aimed through: the one whose root joint the mesh hangs from. */
  private mountTapped(): string | null {
    if (this.robot === null) return null
    const roots = new Map<THREE.Object3D | undefined, string>(
      this.mounts.map((mount) => [this.robot?.joints[mount.joint], mount.prefix])
    )
    let at = this.raycaster.intersectObject(this.robot, true)[0]?.object ?? null
    while (at !== null && !roots.has(at)) at = at.parent
    return at === null ? null : (roots.get(at) ?? null)
  }
}
