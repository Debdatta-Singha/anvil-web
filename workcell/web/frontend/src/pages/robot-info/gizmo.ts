import * as THREE from 'three'

import { AXIS_COLORS } from '@/lib/axes'

const SVG = 'http://www.w3.org/2000/svg'
// The gizmo's size, CSS pixels, and how far from its center an axis ends.
const SIZE_PX = 92
const REACH_PX = 32
const BALL_PX = 9
const BACK_BALL_PX = 7

// The URDF's axes, Z up, in three.js's frame, Y up, as `Scene` turns the robot.
const AXES = [
  { name: 'X', color: AXIS_COLORS[0], direction: new THREE.Vector3(1, 0, 0) },
  { name: 'Y', color: AXIS_COLORS[1], direction: new THREE.Vector3(0, 0, -1) },
  { name: 'Z', color: AXIS_COLORS[2], direction: new THREE.Vector3(0, 1, 0) },
]

/** One end of an axis: the direction it points, its group, the ball in it moved to where the end is seen, and the
 * line out to it from the center, which only a positive end has. */
interface End {
  direction: THREE.Vector3
  group: SVGGElement
  ball: SVGGElement
  line: SVGLineElement | null
  depth: number
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number>) {
  const element = document.createElementNS(SVG, tag)
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value))
  return element
}

/**
 * The world frame's axes as the camera sees them, in a corner of a 3D view, as modeling tools draw them: each positive
 * end a ball in its axis's color and named, each negative end a paler ball. A click on a ball turns the view to look at
 * the robot from that side, in `onPick`, with the direction from the view's center toward where the camera is to stand.
 */
export class ViewGizmo {
  readonly element: SVGSVGElement
  private readonly ends: End[] = []
  // The ends' order nearest last, as last drawn, so the DOM is reordered only when it changes.
  private order = ''
  private readonly inverse = new THREE.Quaternion()
  private readonly seen = new THREE.Vector3()

  constructor(onPick: (direction: THREE.Vector3) => void) {
    const half = SIZE_PX / 2
    this.element = svg('svg', {
      width: SIZE_PX,
      height: SIZE_PX,
      viewBox: `${-half} ${-half} ${SIZE_PX} ${SIZE_PX}`,
      role: 'group',
      'aria-label': 'World axes: tap one to look along it',
    })
    this.element.append(svg('circle', { r: half - 1, class: 'fill-card/0 transition-colors group-hover:fill-card/70' }))
    for (const { name, color, direction: axis } of AXES) {
      for (const sign of [1, -1]) {
        const label = `View from ${sign > 0 ? '+' : '−'}${name}`
        const group = svg('g', {
          class: 'cursor-pointer outline-none',
          role: 'button',
          tabindex: 0,
          'aria-label': label,
        })
        const title = svg('title', {})
        title.textContent = label
        const ball = svg('g', {})
        let line: SVGLineElement | null = null
        if (sign > 0) {
          line = svg('line', { x1: 0, y1: 0, stroke: color, 'stroke-width': 2.5, 'stroke-linecap': 'round' })
          const letter = svg('text', {
            'text-anchor': 'middle',
            'dominant-baseline': 'central',
            fill: '#fff',
            'font-size': 11,
            'font-weight': 700,
            'font-family': 'ui-sans-serif, system-ui, sans-serif',
          })
          letter.textContent = name
          ball.append(svg('circle', { r: BALL_PX, fill: color }), letter)
          group.append(title, line, ball)
        } else {
          ball.append(
            svg('circle', { r: BACK_BALL_PX, fill: color, 'fill-opacity': 0.25, stroke: color, 'stroke-width': 1.5 })
          )
          group.append(title, ball)
        }
        const direction = axis.clone().multiplyScalar(sign)
        group.addEventListener('click', () => onPick(direction.clone()))
        group.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') onPick(direction.clone())
        })
        this.element.append(group)
        this.ends.push({ direction, group, ball, line, depth: 0 })
      }
    }
  }

  /** Turns the axes as `camera` looks, the ends nearest it drawn over the rest. */
  update(camera: THREE.Camera): void {
    this.inverse.copy(camera.quaternion).invert()
    for (const end of this.ends) {
      this.seen.copy(end.direction).applyQuaternion(this.inverse)
      const x = this.seen.x * REACH_PX
      const y = -this.seen.y * REACH_PX
      end.depth = this.seen.z
      end.ball.setAttribute('transform', `translate(${x} ${y})`)
      end.line?.setAttribute('x2', String(x))
      end.line?.setAttribute('y2', String(y))
    }
    const sorted = [...this.ends].sort((a, b) => a.depth - b.depth)
    const order = sorted.map((end) => this.ends.indexOf(end)).join()
    if (order === this.order) return
    this.order = order
    for (const end of sorted) this.element.append(end.group)
  }
}
