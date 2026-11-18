import * as THREE from 'three'

import { LOCK_AXES, type LockAxis, type LockFrame } from '@/api/teleop'
import { AXIS_COLORS } from '@/lib/axes'
import { Scene } from '@/pages/robot-info/scene'

// Each translation's arrow runs this far either side of the tool frame, meters, and each turn's ring sits around its
// arrow this far out, this wide.
const ARROW_M = 0.1
const SHAFT_M = 0.0035
const HEAD_M = 0.012
const RING_AT_M = 0.068
const RING_M = 0.024
const RING_TUBE_M = 0.0035
// How far the camera stands from the tool frame, meters, and the way it looks from: off the arm's left side, a little
// ahead and above, so the gripper's reach runs across the view (three.js is Y up, the URDF's left its -Z).
const VIEW_M = 0.55
const VIEW_FROM = new THREE.Vector3(0.45, 0.55, -1).normalize()
// An axis dropped from the lock, drawn faint.
const DROPPED = 0x8f8e89
const DROPPED_OPACITY = 0.75

// Each rod and ring built along or about +Y, turned onto its axis: x, y and z of the frame.
const TURNS = [new THREE.Euler(0, 0, -Math.PI / 2), new THREE.Euler(), new THREE.Euler(Math.PI / 2, 0, 0)]

/** The axis a rod or ring of `index`, 0 to 2, stands for: its translation, else the turn about it. */
function axisOf(index: number, turn: boolean): LockAxis {
  return LOCK_AXES[index + (turn ? 3 : 0)]!
}

/**
 * The robot with one arm's tool frame picked out: the six ways its gripper can move, an arrow along each of the frame's
 * axes and a ring about each, colored where the lock keeps it and faint where it drops it, each toggled by a tap. The
 * frame is the gripper's own, turning with it, or the robot's world.
 */
export class AxisLockScene extends Scene {
  private readonly marks = new THREE.Group()
  private readonly materials = new Map<LockAxis, THREE.MeshBasicMaterial>()
  private tcpLink: string | null = null
  private frameKind: LockFrame = 'gripper'

  constructor(
    container: HTMLElement,
    private readonly onToggle: (axis: LockAxis) => void
  ) {
    super(container)
    this.hideGizmo()
    for (const axis of LOCK_AXES) {
      this.materials.set(axis, new THREE.MeshBasicMaterial({ depthTest: false, depthWrite: false, transparent: true }))
    }
    this.buildMarks()
    this.marks.renderOrder = 10
    this.scene.add(this.marks)
    this.listenForHover()
  }

  /** Stands the marks on `tcpLink` in `frame`, lit where `kept` keeps them, and looks at them once first asked. */
  show(tcpLink: string, frame: LockFrame, kept: LockAxis[]): void {
    const moved = this.tcpLink !== tcpLink
    this.tcpLink = tcpLink
    this.frameKind = frame
    for (const [axis, material] of this.materials) {
      const on = kept.includes(axis)
      const index = LOCK_AXES.indexOf(axis) % 3
      material.color.set(on ? AXIS_COLORS[index]! : DROPPED)
      material.opacity = on ? 1 : DROPPED_OPACITY
    }
    this.place()
    if (moved) this.lookAtMarks()
    this.render()
  }

  /** Poses the robot, then stands the marks where its tool frame went. */
  override pose(q: number[]): void {
    super.pose(q)
    this.place()
    this.render()
  }

  /** A tap on a mark toggles its axis; anywhere else does nothing. */
  protected override tapped(): void {
    const axis = this.markHit()
    if (axis !== null) this.onToggle(axis)
  }

  override dispose(): void {
    this.marks.traverse((part) => {
      if (part instanceof THREE.Mesh) part.geometry.dispose()
    })
    for (const material of this.materials.values()) material.dispose()
    super.dispose()
  }

  private buildMarks(): void {
    const shaft = new THREE.CylinderGeometry(SHAFT_M, SHAFT_M, 2 * (ARROW_M - HEAD_M), 12)
    const head = new THREE.ConeGeometry(HEAD_M / 2.2, HEAD_M, 16)
    // Most of a circle, so the head at its end says which way is a turn.
    const ring = new THREE.TorusGeometry(RING_M, RING_TUBE_M, 8, 40, Math.PI * 1.6).rotateX(Math.PI / 2)
    const ringHead = new THREE.ConeGeometry(HEAD_M / 2.6, HEAD_M * 0.8, 12)
    TURNS.forEach((turn, index) => {
      const along = new THREE.Group()
      along.rotation.copy(turn)
      const translate = this.materials.get(axisOf(index, false))!
      const rotate = this.materials.get(axisOf(index, true))!
      const tipUp = new THREE.Mesh(head, translate)
      tipUp.position.y = ARROW_M - HEAD_M / 2
      const tipDown = new THREE.Mesh(head, translate)
      tipDown.position.y = -(ARROW_M - HEAD_M / 2)
      tipDown.rotation.x = Math.PI
      const parts = [new THREE.Mesh(shaft, translate), tipUp, tipDown]
      for (const part of parts) part.userData.axis = axisOf(index, false)
      const ringMesh = new THREE.Mesh(ring, rotate)
      ringMesh.position.y = RING_AT_M
      const end = Math.PI * 1.6
      const ringTip = new THREE.Mesh(ringHead, rotate)
      ringTip.position.set(RING_M * Math.cos(end), RING_AT_M, -RING_M * Math.sin(end))
      // Tangent to the ring at its end, pointing on round it.
      ringTip.rotation.set(Math.PI / 2, 0, -end + Math.PI)
      for (const part of [ringMesh, ringTip]) part.userData.axis = axisOf(index, true)
      for (const part of [...parts, ringMesh, ringTip]) {
        part.renderOrder = 10
        along.add(part)
      }
      this.marks.add(along)
    })
  }

  /** Stands the marks at the tool frame, turned as it is or square with the robot's world. */
  private place(): void {
    const link = this.tcpLink === null ? undefined : this.robot?.links[this.tcpLink]
    if (link === undefined || this.robot === null) return
    this.scene.updateMatrixWorld()
    link.getWorldPosition(this.marks.position)
    const frame = this.frameKind === 'gripper' ? link : this.robot
    frame.getWorldQuaternion(this.marks.quaternion)
  }

  private lookAtMarks(): void {
    const target = this.marks.position.clone()
    this.camera.position.copy(target).add(VIEW_FROM.clone().multiplyScalar(VIEW_M))
    this.camera.near = VIEW_M / 50
    this.camera.far = VIEW_M * 40
    this.camera.updateProjectionMatrix()
    this.controls.target.copy(target)
    this.controls.update()
  }

  /** The axis of the mark under the raycaster, which the last tap or hover aimed; `null` for none. */
  private markHit(): LockAxis | null {
    const hit = this.raycaster.intersectObject(this.marks, true)[0]
    return (hit?.object.userData.axis as LockAxis | undefined) ?? null
  }

  /** A pointer over a mark shows it can be clicked. */
  private listenForHover(): void {
    const canvas = this.renderer.domElement
    canvas.addEventListener('pointermove', (event) => {
      const rect = canvas.getBoundingClientRect()
      const pointer = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1
      )
      this.raycaster.setFromCamera(pointer, this.camera)
      canvas.style.cursor = this.markHit() === null ? '' : 'pointer'
    })
  }
}
