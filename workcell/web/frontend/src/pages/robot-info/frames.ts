import * as THREE from 'three'
import type { URDFJoint, URDFLink, URDFRobot } from 'urdf-loader'

import type { Schemas } from '@/api/client'

import { AXIS_COLORS } from '@/lib/axes'

/** Which coordinate frames the 3D views draw, and whether each drawn is named. */
export type ViewFrames = Schemas['ViewFrames']

/** A kind of frame the views draw, each on its own switch. */
export type FrameKind = 'world' | 'units' | 'arms' | 'links'

/** Nothing drawn: what a view draws until the preferences are read. */
export const NO_FRAMES: ViewFrames = { world: false, units: false, arms: false, links: false, names: false }

// How long each kind's axes are drawn, meters: the more frames of a kind there are, the shorter, so a link's stays
// inside the link and the world's stands out from all of them.
const LENGTH_M: Record<FrameKind, number> = { world: 0.2, units: 0.14, arms: 0.1, links: 0.05 }
// Each axis is a rod this thick, as a share of its length.
const THICKNESS = 0.07
// Where a mesh hides an axis, it shows through this faint.
const HIDDEN_OPACITY = 0.3

// One rod along +y from the origin, a unit long, turned and scaled into each axis.
const ROD = new THREE.CylinderGeometry(THICKNESS / 2, THICKNESS / 2, 1, 8).translate(0, 0.5, 0)
// Each rod turned from +y onto its axis.
const TURNS = [new THREE.Euler(0, 0, -Math.PI / 2), new THREE.Euler(), new THREE.Euler(Math.PI / 2, 0, 0)]

/**
 * The link each frame kind draws in `robot`, the larger kind where two pick one link: the URDF's root for the world, the
 * link its mount joint hangs off the root for each unit, and the link each arm's first joint turns on for each arm.
 * `firstJoints` holds each arm's first joint.
 */
export function framedLinks(
  robot: URDFRobot,
  firstJoints: URDFJoint[],
  shown: ViewFrames
): Map<THREE.Object3D, FrameKind> {
  const framed = new Map<THREE.Object3D, FrameKind>()
  const add = (link: THREE.Object3D | null | undefined, kind: FrameKind) => {
    if (link && !framed.has(link)) framed.set(link, kind)
  }
  if (shown.world) add(robot, 'world')
  if (shown.units) for (const joint of firstJoints) add(unitBaseOf(robot, joint), 'units')
  if (shown.arms) for (const joint of firstJoints) add(joint.parent, 'arms')
  if (shown.links) for (const link of Object.values(robot.links)) add(link, 'links')
  return framed
}

/** The link `joint`'s unit stands on: the one its mount joint hangs off the root, `null` for a joint not under it. */
function unitBaseOf(robot: URDFRobot, joint: URDFJoint): THREE.Object3D | null {
  for (let at: THREE.Object3D | null = joint; at !== null; at = at.parent) {
    if ((at as URDFLink).isURDFLink && at.parent?.parent === robot) return at
  }
  return null
}

/**
 * Axes drawn at links of the robot, red x, green y and blue z, each as long as its kind says and named if asked; where a
 * mesh hides one, it shows through faintly. They stand beside the robot rather than in it, so its ghost does not copy
 * them and a tap does not land on them, and follow their links each frame drawn.
 */
export class Frames {
  readonly group = new THREE.Group()
  private readonly materials = AXIS_COLORS.map((color) => ({
    seen: new THREE.MeshBasicMaterial({ color }),
    hidden: new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: HIDDEN_OPACITY,
      depthTest: false,
      depthWrite: false,
    }),
  }))
  private drawn: { link: THREE.Object3D; axes: THREE.Group; label: HTMLElement | null }[] = []
  private readonly at = new THREE.Vector3()

  constructor(private readonly container: HTMLElement) {}

  /** Draws the frames `shown` asks for on `robot`, `firstJoints` each arm's first joint, and takes away any other. */
  show(robot: URDFRobot, firstJoints: URDFJoint[], shown: ViewFrames): void {
    this.clear()
    for (const [link, kind] of framedLinks(robot, firstJoints, shown)) {
      const axes = new THREE.Group()
      axes.matrixAutoUpdate = false
      this.materials.forEach(({ seen, hidden }, index) => {
        for (const material of [seen, hidden]) {
          const rod = new THREE.Mesh(ROD, material)
          rod.rotation.copy(TURNS[index] ?? new THREE.Euler())
          rod.scale.setScalar(LENGTH_M[kind])
          rod.renderOrder = material === hidden ? 3 : 0
          axes.add(rod)
        }
      })
      this.group.add(axes)
      let label: HTMLElement | null = null
      if (shown.names) {
        label = document.createElement('div')
        label.textContent = (link as URDFLink).urdfName || link.name
        label.className =
          'pointer-events-none absolute -translate-x-1/2 -translate-y-full rounded-sm bg-card/80 px-1 font-mono text-[10px] text-ink-2'
        this.container.append(label)
      }
      this.drawn.push({ link, axes, label })
    }
  }

  /** Stands each frame's axes where its link is now; after the scene's world matrices are brought up to date. */
  follow(): void {
    for (const { link, axes } of this.drawn) axes.matrix.copy(link.matrixWorld)
  }

  /** Puts each name just over its frame's origin as `camera` sees it, and hides one behind the camera. */
  placeLabels(camera: THREE.Camera, width: number, height: number): void {
    for (const { link, label } of this.drawn) {
      if (label === null) continue
      link.getWorldPosition(this.at).project(camera)
      label.style.display = this.at.z > 1 ? 'none' : ''
      label.style.left = `${((this.at.x + 1) / 2) * width}px`
      label.style.top = `${((1 - this.at.y) / 2) * height - 4}px`
    }
  }

  dispose(): void {
    this.clear()
    for (const { seen, hidden } of this.materials) {
      seen.dispose()
      hidden.dispose()
    }
  }

  private clear(): void {
    for (const { axes, label } of this.drawn) {
      this.group.remove(axes)
      label?.remove()
    }
    this.drawn = []
  }
}
