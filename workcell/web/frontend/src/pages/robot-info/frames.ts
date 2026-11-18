import * as THREE from 'three'
import type { URDFRobot } from 'urdf-loader'

import type { Schemas } from '@/api/client'

import { AXIS_COLORS } from '@/lib/axes'

/** Which coordinate frames the 3D views draw, and whether each drawn is named. */
export type ViewFrames = Schemas['ViewFrames']

/** A kind of frame the views draw: the world's, a unit's base, an arm's base, a hand's tool frame, one picked by name,
 * or any other link's. */
export type FrameKind = 'world' | 'units' | 'arms' | 'tools' | 'picked' | 'links'

/** A preset of frames, as the preferences name it. */
export type FramePreset = NonNullable<ViewFrames['preset']>

/** Nothing drawn: what a view draws until the preferences are read. */
export const NO_FRAMES: ViewFrames = {
  world: false,
  units: false,
  arms: false,
  links: false,
  names: false,
  custom: [],
  name_size_px: 11,
}

// How long each kind's axes are drawn, meters: the more frames of a kind there are, the shorter, so a link's stays
// inside the link and the world's stands out from all of them.
const LENGTH_M: Record<FrameKind, number> = {
  world: 0.2,
  units: 0.14,
  arms: 0.1,
  tools: 0.08,
  picked: 0.07,
  links: 0.05,
}
// Each axis is a rod this thick, as a share of its length.
const THICKNESS = 0.07
// Where a mesh hides an axis, it shows through this faint.
const HIDDEN_OPACITY = 0.3

// One rod along +y from the origin, a unit long, turned and scaled into each axis.
const ROD = new THREE.CylinderGeometry(THICKNESS / 2, THICKNESS / 2, 1, 8).translate(0, 0.5, 0)
// Each rod turned from +y onto its axis.
const TURNS = [new THREE.Euler(0, 0, -Math.PI / 2), new THREE.Euler(), new THREE.Euler(Math.PI / 2, 0, 0)]

/** The kinds each preset draws, found on whatever robot is shown; `custom` draws the links it names instead. */
const PRESET_KINDS: Record<Exclude<FramePreset, 'custom'>, FrameKind[]> = {
  main: ['world', 'tools'],
  hands: ['tools'],
  bases: ['world', 'units', 'arms'],
  all: ['world', 'links'],
  none: [],
}

/** Whether `shown` draws any frame at all: a preset other than none, or, saved before presets, any switch on. */
export function framesDrawn(shown: ViewFrames): boolean {
  if (shown.preset != null) return shown.preset !== 'none' && (shown.preset !== 'custom' || shown.custom.length > 0)
  return shown.world || shown.units || shown.arms || shown.links
}

/** A URDF's links as a tree, by name: its root, and each link's parent link, `null` for the root's. */
export interface LinkTree {
  root: string
  parentOf: Map<string, string | null>
  /** Each joint's parent link, by the joint's name. */
  jointParent: Map<string, string>
}

/** The link tree `urdf` states, in its own order, read from the text alone so a page need not load the robot. */
export function linkTreeOf(urdf: string): LinkTree {
  const doc = new DOMParser().parseFromString(urdf, 'application/xml')
  const robot = doc.documentElement
  const parentOf = new Map<string, string | null>()
  for (const link of robot.querySelectorAll(':scope > link')) parentOf.set(link.getAttribute('name') ?? '', null)
  const jointParent = new Map<string, string>()
  for (const joint of robot.querySelectorAll(':scope > joint')) {
    const parent = joint.querySelector('parent')?.getAttribute('link')
    const child = joint.querySelector('child')?.getAttribute('link')
    if (parent == null || child == null) continue
    parentOf.set(child, parent)
    jointParent.set(joint.getAttribute('name') ?? '', parent)
  }
  const root = [...parentOf].find(([, parent]) => parent === null)?.[0] ?? ''
  return { root, parentOf, jointParent }
}

/**
 * The links `shown` draws, by name, each with its kind, the larger kind where two pick one link: the root for the world,
 * the link a unit hangs off the root by, each arm's base its first joint turns on, each hand's `tools` link, every link,
 * or under `custom` the links it names. A file saved before presets says it with its switches. `firstJoints` names each
 * arm's first joint.
 */
export function framedNames(
  tree: LinkTree,
  firstJoints: string[],
  tools: string[],
  shown: ViewFrames
): Map<string, FrameKind> {
  const framed = new Map<string, FrameKind>()
  const add = (link: string | null | undefined, kind: FrameKind) => {
    if (link != null && tree.parentOf.has(link) && !framed.has(link)) framed.set(link, kind)
  }
  if (shown.preset === 'custom') {
    for (const name of shown.custom) add(name, name === tree.root ? 'world' : 'picked')
    return framed
  }
  const kinds = new Set<FrameKind>(
    shown.preset == null
      ? (['world', 'units', 'arms', 'links'] as const).filter((kind) => shown[kind])
      : PRESET_KINDS[shown.preset]
  )
  const armBases = firstJoints.map((joint) => tree.jointParent.get(joint))
  if (kinds.has('world')) add(tree.root, 'world')
  if (kinds.has('units')) for (const base of armBases) add(unitBaseOf(tree, base), 'units')
  if (kinds.has('arms')) for (const base of armBases) add(base, 'arms')
  if (kinds.has('tools')) for (const tool of tools) add(tool, 'tools')
  if (kinds.has('links')) for (const link of tree.parentOf.keys()) add(link, 'links')
  return framed
}

/** Each arm's first joint, by its URDF name: the one of the arm's lowest actuator. */
export function firstJointsOf(joints: { name: string; arm: string | null; actuator: number | null }[]): string[] {
  const first = new Map<string, { name: string; actuator: number }>()
  for (const { name, arm, actuator } of joints) {
    if (arm === null || actuator === null) continue
    const kept = first.get(arm)
    if (kept === undefined || actuator < kept.actuator) first.set(arm, { name, actuator })
  }
  return [...first.values()].map(({ name }) => name)
}

/** The link `link`'s unit stands on: its ancestor, or itself, whose parent is the root; `null` for the root's. */
function unitBaseOf(tree: LinkTree, link: string | undefined): string | null {
  for (let at = link ?? null; at !== null; at = tree.parentOf.get(at) ?? null) {
    if (tree.parentOf.get(at) === tree.root) return at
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

  /** Draws `framed`, links of `robot` by name with their kinds, named where `shown` asks, and takes away any other. */
  show(robot: URDFRobot, framed: Map<string, FrameKind>, shown: ViewFrames): void {
    this.clear()
    for (const [name, kind] of framed) {
      const link: THREE.Object3D | undefined = name === robot.urdfName ? robot : robot.links[name]
      if (link === undefined) continue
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
        label.textContent = name
        label.style.fontSize = `${shown.name_size_px}px`
        label.className =
          'pointer-events-none absolute -translate-x-1/2 -translate-y-full rounded-sm bg-card/80 px-1 font-mono text-ink-2'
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
