import * as THREE from 'three'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'

import type { Schemas } from '@/api/client'

import { TONES, type Tone } from './clearance'
import { ReachCloud, type ReachEnvelope } from './reachCloud'
import { Scene } from './scene'

/** A keep-out box where it stands: its center and its size along the URDF frame's axes, meters. */
export type KeepOutBox = Pick<Schemas['CollisionBox'], 'name' | 'center_m' | 'size_m'>
/** A box as the scene draws it: where it stands, in the color the operator gave it, and whether a rule watches it. */
export type DrawnBox = KeepOutBox & { color: string; watched: boolean }
/** What dragging the selected box's handles does to it. */
export type EditMode = 'translate' | 'scale'

const SELECTED = 0xff5b1a
const FILL_OPACITY = 0.18
// A box nothing watches is drawn faint and dashed, so it never reads as one the arms are kept out of. A dash is a share
// of the box's side.
const UNWATCHED_FILL_OPACITY = 0.05
const DASH = 0.06
// No side is dragged thinner than this, meters: a box the collision stop cannot see is no box.
const MIN_SIDE_M = 0.01
// Shared by every box: each is this unit cube scaled to its size.
const UNIT_CUBE = new THREE.BoxGeometry(1, 1, 1)
const UNIT_EDGES = new THREE.EdgesGeometry(UNIT_CUBE)

interface Drawn {
  fill: THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>
  edges: THREE.LineSegments<THREE.EdgesGeometry, THREE.LineDashedMaterial>
}

/**
 * The robot scene with the workcell's keep-out boxes drawn in the URDF's frame, each in its own color and outlined by
 * how near the arms stand to it, faint and dashed where nothing watches it, the selected one with handles that move or
 * resize it. A tap on a box selects it; a drag of its handles ends in `onMoved` with the box as it now stands. Where the
 * grippers can reach is drawn with it, carved by the boxes.
 */
export class KeepOutScene extends Scene {
  // The URDF's frame, Z up, as the robot is turned into three.js's Y up.
  private readonly world = new THREE.Group()
  private readonly handles: TransformControls
  private drawn = new Map<string, Drawn>()
  private readonly reach = new ReachCloud()
  // The boxes as last shown, and their text, which the reach is carved by again only when it changes.
  private boxes: KeepOutBox[] = []
  private boxesKey = ''
  private selected: string | null = null
  // A press on the handles, whose release is the end of a drag rather than a tap on whatever lies under it.
  private handled = false

  constructor(
    container: HTMLElement,
    onTap: (actuator: number | null, event: PointerEvent) => void,
    private readonly onBoxTap: (name: string | null) => void,
    private readonly onMoved: (box: KeepOutBox) => void
  ) {
    super(container, onTap)
    this.world.rotation.x = -Math.PI / 2
    this.scene.add(this.world)
    this.reach.visible = false
    this.world.add(this.reach)
    // Ahead of the handles' own listener, which marks a press as theirs after this clears it.
    this.renderer.domElement.addEventListener(
      'pointerdown',
      () => {
        this.handled = false
      },
      { capture: true }
    )
    this.handles = new TransformControls(this.camera, this.renderer.domElement)
    this.handles.setSize(0.8)
    this.handles.addEventListener('change', () => this.render())
    this.handles.addEventListener('mouseDown', () => {
      this.handled = true
    })
    this.handles.addEventListener('dragging-changed', (event) => {
      this.controls.enabled = !event.value
      const drawn = this.selected === null ? undefined : this.drawn.get(this.selected)
      if (event.value || drawn === undefined || this.selected === null) return
      const { position, scale } = drawn.fill
      this.onMoved({
        name: this.selected,
        center_m: [position.x, position.y, position.z],
        size_m: [scale.x, scale.y, scale.z],
      })
    })
    this.handles.addEventListener('objectChange', () => {
      const scale = this.handles.object?.scale
      if (scale) scale.set(Math.max(scale.x, MIN_SIDE_M), Math.max(scale.y, MIN_SIDE_M), Math.max(scale.z, MIN_SIDE_M))
    })
    this.scene.add(this.handles.getHelper())
  }

  /** Draws `boxes` as they are saved, each outlined in its tone, with handles on `selected` that drag as `mode` says. */
  showKeepOut(boxes: DrawnBox[], tones: Map<string, Tone>, selected: string | null, mode: EditMode): void {
    // Mid-drag the box is where the handles put it, not where it was saved.
    if (this.handles.dragging) return
    const boxesKey = JSON.stringify(boxes)
    if (boxesKey !== this.boxesKey) {
      this.boxes = boxes
      this.boxesKey = boxesKey
      if (this.reach.visible) this.reach.carve(boxes)
    }
    const names = new Set(boxes.map((box) => box.name))
    for (const [name, drawn] of this.drawn) {
      if (names.has(name)) continue
      if (this.handles.object === drawn.fill) this.handles.detach()
      this.world.remove(drawn.fill)
      drawn.fill.material.dispose()
      drawn.edges.material.dispose()
      this.drawn.delete(name)
    }
    for (const box of boxes) {
      const drawn = this.drawn.get(box.name) ?? this.draw(box.name)
      drawn.fill.position.set(...box.center_m)
      drawn.fill.scale.set(...box.size_m)
      const tone = tones.get(box.name) ?? 'clear'
      drawn.fill.material.color.set(box.color)
      drawn.fill.material.opacity = box.watched ? FILL_OPACITY : UNWATCHED_FILL_OPACITY
      drawn.edges.material.gapSize = box.watched ? 0 : DASH
      const outline = tone === 'clear' ? new THREE.Color(box.color) : new THREE.Color(TONES[tone])
      drawn.edges.material.color.set(box.name === selected ? new THREE.Color(SELECTED) : outline)
    }
    this.selected = selected !== null && names.has(selected) ? selected : null
    const chosen = this.selected === null ? undefined : this.drawn.get(this.selected)
    if (chosen === undefined) {
      this.handles.detach()
    } else {
      this.handles.attach(chosen.fill)
      this.handles.setMode(mode)
    }
    this.render()
  }

  /** Draws where each follower's gripper can reach, carved by the boxes; `null` draws none. */
  showReach(envelope: ReachEnvelope | null): void {
    this.reach.visible = envelope !== null && this.robot !== null
    if (envelope !== null && this.robot !== null) this.reach.show(envelope, this.robot, this.boxes)
    this.render()
  }

  override dispose(): void {
    this.reach.dispose()
    this.handles.detach()
    this.handles.dispose()
    super.dispose()
  }

  protected override tapped(actuator: number | null, event: PointerEvent): void {
    if (this.handled) {
      this.handled = false
      return
    }
    // The raycaster is aimed through the tap already; a box over the robot is what the tap lands on.
    const hit = this.raycaster.intersectObjects(
      [...this.drawn.values()].map(({ fill }) => fill),
      false
    )[0]
    const name = hit?.object.userData.name as string | undefined
    this.onBoxTap(name ?? null)
    if (name === undefined) super.tapped(actuator, event)
  }

  private draw(name: string): Drawn {
    const fill = new THREE.Mesh(
      UNIT_CUBE,
      new THREE.MeshBasicMaterial({ transparent: true, opacity: FILL_OPACITY, depthWrite: false })
    )
    fill.userData.name = name
    const edges = new THREE.LineSegments(UNIT_EDGES, new THREE.LineDashedMaterial({ dashSize: DASH, gapSize: 0 }))
    edges.computeLineDistances()
    fill.add(edges)
    this.world.add(fill)
    const drawn = { fill, edges }
    this.drawn.set(name, drawn)
    return drawn
  }
}
