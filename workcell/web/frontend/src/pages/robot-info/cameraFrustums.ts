import * as THREE from 'three'
import type { URDFRobot } from 'urdf-loader'

/** One of the workcell's cameras as the 3D view draws it: the link it rides on, and its lens's field of view each way. */
export interface FrustumCamera {
  name: string
  link: string
  fov_h_deg: number
  fov_v_deg: number
}

// How far out from the lens the far plane is drawn, meters: enough to read the image, short of crowding the arms.
const DEPTH_M = 0.12
const EDGE_COLOR = 0x2f6fb0
// The apex to each far corner, then the far rectangle, as line segments.
const SEGMENTS = [0, 1, 0, 2, 0, 3, 0, 4, 1, 2, 2, 3, 3, 4, 4, 1]

interface Drawn {
  key: string
  group: THREE.Group
  edges: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>
  plane: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  texture: THREE.Texture
}

// Neither is something a tap selects, so a tap on the robot behind them lands on the robot.
const untappable = () => undefined

/**
 * Each camera's field of view, a wireframe frustum on its link, with its newest image on the far plane. The link is in
 * the optical convention the sim renders by: z out of the lens, x right and y down in the image. Drawn as a pinhole's,
 * which a fisheye is not, but every lens sees under 180 degrees each way, so the shape holds.
 */
export class CameraFrustums {
  private drawn = new Map<string, Drawn>()

  /** Draws `cameras` on `robot`'s links, dropping any no longer among them. */
  show(robot: URDFRobot, cameras: FrustumCamera[]): void {
    const names = new Set(cameras.map((camera) => camera.name))
    for (const name of this.drawn.keys()) if (!names.has(name)) this.remove(name)
    for (const camera of cameras) {
      const link = robot.links[camera.link]
      if (link === undefined) continue
      const key = `${camera.link}:${camera.fov_h_deg}:${camera.fov_v_deg}`
      const drawn = this.drawn.get(camera.name) ?? this.draw(camera.name)
      if (drawn.key === key) continue
      drawn.key = key
      const halfWidth = DEPTH_M * Math.tan((camera.fov_h_deg * Math.PI) / 360)
      const halfHeight = DEPTH_M * Math.tan((camera.fov_v_deg * Math.PI) / 360)
      const corners = [
        [0, 0, 0],
        [-halfWidth, -halfHeight, DEPTH_M],
        [halfWidth, -halfHeight, DEPTH_M],
        [halfWidth, halfHeight, DEPTH_M],
        [-halfWidth, halfHeight, DEPTH_M],
      ]
      const positions = drawn.edges.geometry.getAttribute('position') as THREE.BufferAttribute
      SEGMENTS.forEach((corner, index) => positions.setXYZ(index, ...(corners[corner] as [number, number, number])))
      positions.needsUpdate = true
      drawn.edges.geometry.computeBoundingSphere()
      // The plane's v runs down its +y, the image's rows down, as an ImageBitmap uploads unflipped.
      drawn.plane.scale.set(2 * halfWidth, 2 * halfHeight, 1)
      drawn.plane.position.z = DEPTH_M
      link.add(drawn.group)
    }
  }

  /**
   * Puts `image` on `name`'s far plane, or leaves it empty for `null`, closing the one it replaces; one for a camera
   * not drawn is closed at once.
   */
  image(name: string, image: ImageBitmap | null): void {
    const drawn = this.drawn.get(name)
    if (drawn === undefined) {
      image?.close()
      return
    }
    const shown = drawn.texture.image as ImageBitmap | null
    drawn.texture.image = image
    if (image !== null) drawn.texture.needsUpdate = true
    drawn.plane.material.visible = image !== null
    // The GPU holds its own copy of the one replaced, or it was never shown.
    shown?.close()
  }

  dispose(): void {
    for (const name of [...this.drawn.keys()]) this.remove(name)
  }

  private draw(name: string): Drawn {
    const edgeGeometry = new THREE.BufferGeometry()
    edgeGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SEGMENTS.length * 3), 3))
    const edges = new THREE.LineSegments(edgeGeometry, new THREE.LineBasicMaterial({ color: EDGE_COLOR }))
    edges.raycast = untappable
    const texture = new THREE.Texture()
    texture.flipY = false
    texture.colorSpace = THREE.SRGBColorSpace
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, visible: false })
    )
    plane.raycast = untappable
    const group = new THREE.Group()
    // Drawn on the robot's link, but no part of the robot: a copy of it, as the commanded-pose ghost is, leaves it out.
    group.userData.overlay = true
    group.add(edges, plane)
    const drawn = { key: '', group, edges, plane, texture }
    this.drawn.set(name, drawn)
    return drawn
  }

  private remove(name: string): void {
    const drawn = this.drawn.get(name)
    if (drawn === undefined) return
    drawn.group.removeFromParent()
    drawn.edges.geometry.dispose()
    drawn.edges.material.dispose()
    drawn.plane.geometry.dispose()
    drawn.plane.material.dispose()
    ;(drawn.texture.image as ImageBitmap | null)?.close()
    drawn.texture.dispose()
    this.drawn.delete(name)
  }
}
