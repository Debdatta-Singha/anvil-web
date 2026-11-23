import * as THREE from 'three'
import type { URDFJoint } from 'urdf-loader'

import { Scene } from '@/pages/robot-info/scene'

// The table drawn under the robot, meters: how far it runs out ahead of the robot and past each side, and how thick.
const TABLE_AHEAD_M = 0.75
const TABLE_SIDE_M = 0.3
const TABLE_THICK_M = 0.03
// The table's edge runs this far behind the back of the robot's base, drawn this wide.
const EDGE_GAP_M = 0.02
const EDGE_WIDTH_M = 0.014
const TABLE = 0xe6e4de
const EDGE = 0x2b2b2b
const CLEAR = 0xff5b1a
const BASE = 0xff5b1a
// How much of the arm shows over its base when looking down on it.
const ARM_OPACITY = 0.3
// How much room is left around the robot when looking down on it, meters, and the way the camera looks from: standing
// at the table edge behind the robot and high, so the edge runs across the view and the base shows past the arm.
const ABOVE_ROOM_M = 0.06
const ABOVE_FROM = new THREE.Vector3(-0.45, 1.3, 0).normalize()
// How much room is left around a wrist looked at closely, meters, and the way the camera looks from: in front of the
// robot, a little above and to the arm's side, where the linkage that drives the wrist shows.
const WRIST_ROOM_M = 0.09
const WRIST_FROM = new THREE.Vector3(1, 0.25, -0.9).normalize()
const CLEAR_OPACITY = 0.12
// How fast the moves are played, radians a second at the joint that moves furthest, and the rest between rounds.
const PLAY_RAD_S = 1.4
const REST_MS = 1200
// How finely a move is sampled for the space it sweeps, radians at the joint that moves furthest.
const SWEEP_STEP_RAD = 0.05

/**
 * The robot on a table whose edge runs behind its base, as the setup guide shows how it stands: the robot faces +x, as
 * `Scene` has it. It plays a run's moves over and over, and shades the space they sweep around each arm's first joint
 * as a column to clear.
 */
export class PreviewScene extends Scene {
  // The URDF's frame, Z up, as the robot is turned into three.js's Y up.
  private readonly world = new THREE.Group()
  private playing = 0
  private tableTopZ = 0

  constructor(container: HTMLElement) {
    super(container)
    // Telling the robot and which way it stands needs no axes to orient by.
    this.hideGizmo()
    this.world.rotation.x = -Math.PI / 2
    this.scene.add(this.world)
  }

  /**
   * Draws the table under the robot as it stands now, its top at the robot's lowest point and its edge just behind the
   * bases of `axes`, each an arm's first joint, as arms clamped at the edge stand; behind the whole robot without one.
   */
  showTable(axes: string[]): void {
    const box = this.urdfBox()
    if (box === null) return
    this.tableTopZ = box.min.z
    const bases = this.urdfBox(this.baseOf(axes))
    const edgeX = (bases ?? box).min.x - EDGE_GAP_M
    const width = box.max.y - box.min.y + 2 * TABLE_SIDE_M
    const centerY = (box.max.y + box.min.y) / 2
    const top = new THREE.Mesh(
      new THREE.BoxGeometry(TABLE_AHEAD_M, width, TABLE_THICK_M),
      new THREE.MeshPhongMaterial({ color: TABLE })
    )
    top.position.set(edgeX + TABLE_AHEAD_M / 2, centerY, box.min.z - TABLE_THICK_M / 2)
    const edge = new THREE.Mesh(
      new THREE.BoxGeometry(EDGE_WIDTH_M, width, TABLE_THICK_M * 1.05),
      new THREE.MeshBasicMaterial({ color: EDGE })
    )
    edge.position.set(edgeX + EDGE_WIDTH_M / 2, centerY, box.min.z - TABLE_THICK_M / 2)
    this.world.add(top, edge)
    this.render()
  }

  /**
   * Plays `keyframes`, each a `q` by actuator, over and over, and shades the column each of `axes`, the first joint of
   * an arm, sweeps through them: every mesh past it, at every pose sampled between the keyframes.
   */
  play(keyframes: number[][], axes: string[]): void {
    const robot = this.robot
    if (robot === null || keyframes.length < 2) return
    const moves = keyframes.slice(1).map((to, index) => {
      const from = keyframes[index] ?? to
      const furthest = Math.max(...to.map((value, actuator) => Math.abs(value - (from[actuator] ?? value))))
      return { from, to, furthest, ms: (1000 * furthest) / PLAY_RAD_S }
    })
    for (const name of axes) {
      const joint = robot.joints[name]
      if (joint === undefined) continue
      const swept = { radius: 0, top: this.tableTopZ }
      for (const { from, to, furthest } of moves) {
        const samples = Math.max(1, Math.ceil(furthest / SWEEP_STEP_RAD))
        for (let sample = 0; sample <= samples; sample++) {
          this.pose(lerp(from, to, sample / samples))
          this.sweep(joint, swept)
        }
      }
      this.drawColumn(joint, swept)
    }
    const totalMs = moves.reduce((sum, move) => sum + move.ms, 0) + REST_MS
    const startMs = performance.now()
    const tick = (nowMs: number) => {
      let atMs = (nowMs - startMs) % totalMs
      for (const move of moves) {
        if (atMs <= move.ms) {
          this.pose(lerp(move.from, move.to, move.ms > 0 ? atMs / move.ms : 1))
          break
        }
        atMs -= move.ms
      }
      this.playing = requestAnimationFrame(tick)
    }
    this.playing = requestAnimationFrame(tick)
  }

  /**
   * Draws the link each of `axes` turns on, the arm's base, in the accent, and the arm on it see-through, so how the
   * base sits shows wherever the arm lies over it.
   */
  markBase(axes: string[]): void {
    const base = this.baseOf(axes)
    this.robot?.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      const [first] = [object.material].flat() as THREE.MeshPhongMaterial[]
      const drawn = base.has(object)
        ? new THREE.MeshPhongMaterial({ color: BASE })
        : new THREE.MeshPhongMaterial({
            color: first?.color,
            transparent: true,
            opacity: ARM_OPACITY,
            depthWrite: false,
          })
      for (const material of [object.material].flat()) (material as THREE.Material).dispose()
      object.material = drawn
    })
    this.render()
  }

  /** Looks down on the robot from high behind it, close in, so how its base sits against the table edge shows. */
  viewFromAbove(): void {
    if (this.robot === null) return
    this.lookAt(new THREE.Box3().setFromObject(this.robot).expandByScalar(ABOVE_ROOM_M), ABOVE_FROM)
  }

  /**
   * Looks closely at the links `joints` turn, an arm's wrist, from in front of it, so one version's wrist is told from
   * another's.
   */
  viewWrist(joints: string[]): void {
    this.scene.updateMatrixWorld(true)
    const box = new THREE.Box3()
    for (const name of joints) {
      for (const link of this.robot?.joints[name]?.children ?? []) {
        for (const object of ownMeshes(link)) box.expandByObject(object, false)
      }
    }
    if (!box.isEmpty()) this.lookAt(box.expandByScalar(WRIST_ROOM_M), WRIST_FROM)
  }

  /** Fills the view with `box`, seen from the way `from` points. */
  private lookAt(box: THREE.Box3, from: THREE.Vector3): void {
    const center = box.getCenter(new THREE.Vector3())
    const distance = box.getSize(new THREE.Vector3()).length() / 2 / Math.sin((this.camera.fov * Math.PI) / 360)
    this.camera.position.copy(center).addScaledVector(from, distance)
    this.camera.near = distance / 100
    this.camera.far = distance * 10
    this.camera.updateProjectionMatrix()
    this.controls.target.copy(center)
    this.controls.update()
    this.render()
  }

  override dispose(): void {
    cancelAnimationFrame(this.playing)
    super.dispose()
  }

  /** What each of `axes` turns on, the arm's base: the link's own meshes, not the arm past its joints. */
  private baseOf(axes: string[]): Set<THREE.Object3D> {
    const base = new Set<THREE.Object3D>()
    for (const name of axes) {
      const link = this.robot?.joints[name]?.parent
      if (link) for (const object of ownMeshes(link)) base.add(object)
    }
    return base
  }

  /** The bounding box of `only`'s meshes, else the whole robot's, in the URDF's frame; `null` with no mesh. */
  private urdfBox(only?: Set<THREE.Object3D>): THREE.Box3 | null {
    if (this.robot === null) return null
    this.scene.updateMatrixWorld(true)
    const box = new THREE.Box3()
    if (only === undefined) box.setFromObject(this.robot)
    else for (const object of only) if (object instanceof THREE.Mesh) box.expandByObject(object, false)
    return box.isEmpty() ? null : box.applyMatrix4(this.world.matrixWorld.clone().invert())
  }

  /** Widens `swept` to every mesh past `joint` as the robot stands now: how far out from its axis, and how high. */
  private sweep(joint: THREE.Object3D, swept: { radius: number; top: number }): void {
    this.scene.updateMatrixWorld(true)
    const toUrdf = this.world.matrixWorld.clone().invert()
    const axis = joint.getWorldPosition(new THREE.Vector3()).applyMatrix4(toUrdf)
    const corner = new THREE.Vector3()
    joint.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      const box = new THREE.Box3().setFromObject(object).applyMatrix4(toUrdf)
      for (const x of [box.min.x, box.max.x])
        for (const y of [box.min.y, box.max.y]) {
          corner.set(x, y, 0)
          swept.radius = Math.max(swept.radius, Math.hypot(corner.x - axis.x, corner.y - axis.y))
        }
      swept.top = Math.max(swept.top, box.max.z)
    })
  }

  /** Shades the column `swept` stands around `joint`'s axis, from the table up, with its footprint outlined. */
  private drawColumn(joint: THREE.Object3D, swept: { radius: number; top: number }): void {
    this.scene.updateMatrixWorld(true)
    const axis = joint.getWorldPosition(new THREE.Vector3()).applyMatrix4(this.world.matrixWorld.clone().invert())
    const height = swept.top - this.tableTopZ
    const column = new THREE.Mesh(
      new THREE.CylinderGeometry(swept.radius, swept.radius, height, 64, 1, true),
      new THREE.MeshBasicMaterial({
        color: CLEAR,
        transparent: true,
        opacity: CLEAR_OPACITY,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    )
    // A cylinder stands along three.js's Y; the URDF's vertical is Z.
    column.rotation.x = Math.PI / 2
    column.position.set(axis.x, axis.y, this.tableTopZ + height / 2)
    const footprint = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(
        Array.from({ length: 64 }, (_, index) => {
          const angle = (2 * Math.PI * index) / 64
          return new THREE.Vector3(Math.cos(angle) * swept.radius, Math.sin(angle) * swept.radius, 0)
        })
      ),
      new THREE.LineBasicMaterial({ color: CLEAR })
    )
    footprint.position.set(axis.x, axis.y, this.tableTopZ + 0.001)
    this.world.add(column, footprint)
    this.render()
  }
}

/** Everything `link` draws itself, not what hangs past its joints. */
function ownMeshes(link: THREE.Object3D): THREE.Object3D[] {
  const own: THREE.Object3D[] = []
  for (const child of link.children) {
    if (!(child as URDFJoint).isURDFJoint) child.traverse((object) => own.push(object))
  }
  return own
}

/** The pose `share` of the way from `from` to `to`, actuator by actuator. */
function lerp(from: number[], to: number[], share: number): number[] {
  return to.map((value, actuator) => {
    const start = from[actuator] ?? value
    return start + (value - start) * share
  })
}
