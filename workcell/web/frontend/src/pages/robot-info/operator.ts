import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js'

import type { QuestOperator, QuestPose } from '@/api/teleop'
import logoSvg from '@/assets/anvil-logo.svg?raw'
// Meta's Touch Plus controllers, the Quest 3S's, from the WebXR input profiles (`@webxr-input-profiles/assets`).
import leftControllerUrl from '@/assets/quest/touch-plus-left.glb?url'
import rightControllerUrl from '@/assets/quest/touch-plus-right.glb?url'
// "Quest 3S with controllers" by OG_MATTER, CC BY 4.0 (sketchfab.com/3d-models/448519e4ef0b40619592000db3729aaa): its
// headset without the straps, in meters, the eyes at the origin looking along -z.
import headsetUrl from '@/assets/quest/quest-3s.glb?url'

// The headset's height off the stage floor while someone wears it, meters. Outside this it is on a table, a shelf or
// the floor, and a figure drawn under it would be nonsense.
const WORN_MIN_M = 1.0
const WORN_MAX_M = 2.0
// A headset whose own up is within this of the world's, as a cosine, looks the way its wearer faces.
const UPRIGHT_COS = 0.7
// The controllers this far apart from the headset, horizontally, say which way the operator faces, meters.
const FACING_MIN_M = 0.1
// How much of the way to the newest facing each reading turns the figure, so a wave of one hand does not spin it.
const FACING_EASE = 0.2
// A controller further than this past the arm's reach from its shoulder is set down, not held, meters.
const HELD_SLACK_M = 0.25

// The figure, meters: a cartoon, proportioned off where the headset puts the eyes.
const HEAD_RADIUS_M = 0.12
// The head's center from the eyes, in the head's frame: behind them, a little above.
const HEAD_FROM_EYES_M = new THREE.Vector3(0, 0.02, 0.09)
const NECK_RADIUS_M = 0.055
// The neck's base below the eyes, and the torso hung from it: its height, half width and half depth.
const NECK_BELOW_EYES_M = 0.12
const TORSO_M = 0.48
const TORSO_HALF_M = 0.15
const TORSO_DEPTH_M = 0.105
const SHOULDER_HALF_M = 0.18
const HIP_HALF_M = 0.08
const ANKLE_M = 0.07
const UPPER_ARM_M = 0.29
const FOREARM_M = 0.27
const REACH_M = UPPER_ARM_M + FOREARM_M
// How far short of a controller's grip the forearm ends, meters.
const WRIST_TO_GRIP_M = 0.07
const LOGO_M = 0.085

// The headset pushed down round the neck, in the body's frame from the neck's base: under the chin, its front tipped
// down and its lenses up at the chin, the strap round the back of the neck.
const HUNG_AT_M = new THREE.Vector3(0, -0.04, -0.13)
const HUNG_TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (-40 * Math.PI) / 180)

// The grip space, the controller model's and where the hand closes, in the aim space the headset sends: Horizon OS's
// grip-to-aim offset, inverted, behind a half turn about z, since an app linking OpenXR 1.1.49 to 1.1.52, as the
// streamer does, gets an aim pose rolled upside down.
const GRIP_IN_AIM_M = new THREE.Vector3(0, 0.078, 0.068)
const GRIP_IN_AIM_TURN = new THREE.Quaternion()
  .setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI)
  .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 3))

const BODY = 0xb9bec7
const SHOE = 0x8a909a
// The controllers, darkened: white, as Meta makes them, they vanish against the light figure.
const CONTROLLER = 0x3a3e46
const ACCENT = 0xff5b1a

const UP = new THREE.Vector3(0, 1, 0)

function vectorOf(pose: QuestPose): THREE.Vector3 {
  const [x = 0, y = 0, z = 0] = pose.position
  return new THREE.Vector3(x, y, z)
}

function quaternionOf(pose: QuestPose): THREE.Quaternion {
  const [x = 0, y = 0, z = 0, w = 1] = pose.orientation
  return new THREE.Quaternion(x, y, z, w)
}

/** The headset someone is wearing, else `null`: lost, too old to say, or set down somewhere. */
export function wornHead(operator: QuestOperator | null): QuestPose | null {
  const head = operator?.head
  if (head === null || head === undefined || !head.tracked) return null
  const [, y = 0] = head.pose.position
  return y >= WORN_MIN_M && y <= WORN_MAX_M ? head.pose : null
}

/** The yaw that turns -z, the way a stage frame faces, toward `forward`. */
function yawOf(forward: THREE.Vector3): number {
  return Math.atan2(-forward.x, -forward.z)
}

/** A limb: a rod tapering from one ball to a smaller one, laid from one point to another and stretched to fit. */
class Limb extends THREE.Group {
  private readonly rod: THREE.Mesh
  private readonly end: THREE.Mesh

  constructor(fromRadius: number, toRadius: number, material: THREE.Material) {
    super()
    this.rod = new THREE.Mesh(new THREE.CylinderGeometry(toRadius, fromRadius, 1, 16), material)
    this.end = new THREE.Mesh(new THREE.SphereGeometry(toRadius, 16, 10), material)
    this.add(this.rod, new THREE.Mesh(new THREE.SphereGeometry(fromRadius, 16, 10), material), this.end)
  }

  lay(from: THREE.Vector3, to: THREE.Vector3): void {
    const along = to.clone().sub(from)
    const length = Math.max(along.length(), 1e-3)
    this.position.copy(from)
    this.quaternion.setFromUnitVectors(UP, along.lengthSq() > 1e-12 ? along.normalize() : UP)
    this.rod.scale.set(1, length, 1)
    this.rod.position.y = length / 2
    this.end.position.y = length
  }
}

/**
 * The model at `url`, placed at `at` turned by `turn` and its colors multiplied by `tint`; it arrives on its own and
 * `onLoaded` asks for a frame.
 */
function model(
  url: string,
  onLoaded: () => void,
  at = new THREE.Vector3(),
  turn = new THREE.Quaternion(),
  tint: number | null = null
): THREE.Group {
  const group = new THREE.Group()
  new GLTFLoader().load(url, (gltf) => {
    gltf.scene.position.copy(at)
    gltf.scene.quaternion.copy(turn)
    if (tint !== null)
      gltf.scene.traverse((object) => {
        if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial)
          object.material.color.setHex(tint)
      })
    group.add(gltf.scene)
    onLoaded()
  })
  return group
}

/**
 * The anvil mark in the accent, `LOGO_M` across, centered on the origin and facing -z; with `bulge`, each point is
 * pushed back onto a sphere of that radius round a center that far behind it, so it lies on a round head.
 */
function logo(bulge: number | null): THREE.Group {
  const group = new THREE.Group()
  const material = new THREE.MeshBasicMaterial({ color: ACCENT, side: THREE.DoubleSide })
  const scale = LOGO_M / 100
  // The SVG's currentColor is no color three.js reads; the material colors it anyway.
  for (const path of new SVGLoader().parse(logoSvg.replaceAll('currentColor', '#000')).paths) {
    for (const shape of path.toShapes()) {
      // The SVG is 100 units square with y down: centered, scaled to size and turned to face -z.
      const geometry = new THREE.ShapeGeometry(shape, 6).translate(-50, -50, 0).scale(-scale, -scale, scale)
      if (bulge !== null) {
        const position = geometry.getAttribute('position')
        for (let i = 0; i < position.count; i++) {
          const [x, y] = [position.getX(i), position.getY(i)]
          position.setZ(i, bulge - Math.sqrt(Math.max(bulge ** 2 - x ** 2 - y ** 2, 0)))
        }
      }
      group.add(new THREE.Mesh(geometry, material))
    }
  }
  return group
}

/**
 * The Quest's operator as a cartoon: a blank figure with the anvil mark on its face and back, its head where the
 * headset is, the headset drawn pushed down round its neck, and its hands on the controllers. Built in the headset's
 * stage frame moved and turned so the operator, where first seen, stands at the origin facing -z: the parent places
 * that beside the robot, and from there the figure walks and turns as the operator does.
 */
export class OperatorFigure extends THREE.Group {
  // Everything that turns with the operator's facing rather than following a tracked device.
  private readonly body = new THREE.Group()
  private readonly torso: THREE.Mesh
  private readonly back: THREE.Group
  private readonly legs: Limb[]
  private readonly feet: THREE.Mesh[]
  private readonly neck: Limb
  private readonly headset: THREE.Group
  // The head and the mark on its face, posed as the headset is.
  private readonly head = new THREE.Group()
  // The left side, then the right: each one's upper arm, forearm, and the controller it holds.
  private readonly sides: { upper: Limb; fore: Limb; controller: THREE.Group }[]
  private yaw: number | null = null
  // Where the operator stood and which way they faced when first seen, in the stage frame: the figure's origin.
  private origin: { at: THREE.Vector3; yaw: number } | null = null

  /** `onLoaded` asks for a frame once something that loads on its own, a model, has arrived. */
  constructor(onLoaded: () => void) {
    super()
    const body = new THREE.MeshPhongMaterial({ color: BODY, shininess: 12 })
    const shoe = new THREE.MeshPhongMaterial({ color: SHOE, shininess: 20 })
    // A unit capsule, 4.4 tall, squashed to the torso's size: its rounded ends short, for shoulders and hips.
    this.torso = new THREE.Mesh(new THREE.CapsuleGeometry(1, 2.4, 8, 24), body)
    this.torso.scale.set(TORSO_HALF_M, TORSO_M / 4.4, TORSO_DEPTH_M)
    // On the back: beside the robot and facing as it does, the figure is mostly seen from behind.
    this.back = logo(null)
    this.back.rotation.y = Math.PI
    this.legs = [0, 1].map(() => new Limb(0.075, 0.06, body))
    this.feet = [0, 1].map(() => {
      const foot = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), shoe)
      foot.scale.set(0.06, 0.045, 0.1)
      return foot
    })
    this.neck = new Limb(NECK_RADIUS_M, NECK_RADIUS_M, body)
    this.headset = model(headsetUrl, onLoaded, new THREE.Vector3(), HUNG_TURN)
    this.body.add(this.torso, this.back, ...this.legs, ...this.feet, this.neck, this.headset)
    const face = logo(HEAD_RADIUS_M)
    face.position.z = -HEAD_RADIUS_M - 0.002
    this.head.add(new THREE.Mesh(new THREE.SphereGeometry(HEAD_RADIUS_M, 32, 20), body), face)
    this.sides = [leftControllerUrl, rightControllerUrl].map((url) => ({
      upper: new Limb(0.045, 0.038, body),
      fore: new Limb(0.038, 0.032, body),
      controller: model(url, onLoaded, GRIP_IN_AIM_M, GRIP_IN_AIM_TURN, CONTROLLER),
    }))
    this.add(this.body, this.head)
    for (const { upper, fore, controller: held } of this.sides) this.add(upper, fore, held)
    this.visible = false
  }

  /** Poses the figure off the newest reading, or hides it when there is nobody wearing the headset to draw. */
  update(operator: QuestOperator | null): void {
    const eyes = wornHead(operator)
    if (operator === null || eyes === null) {
      this.hide()
      return
    }
    const eyesAt = vectorOf(eyes)
    const headTurn = quaternionOf(eyes)
    this.face(eyesAt, headTurn, [operator.left, operator.right])
    const yaw = this.yaw ?? 0
    const facing = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
    // The spine is under the back of the head, behind the eyes.
    const spine = eyesAt.clone().addScaledVector(facing, -HEAD_FROM_EYES_M.z).setY(0)
    this.origin ??= { at: spine.clone(), yaw }
    const { at: originAt, yaw: originYaw } = this.origin
    const unturn = new THREE.Quaternion().setFromAxisAngle(UP, -originYaw)
    const local = (at: THREE.Vector3) => at.clone().sub(originAt).applyQuaternion(unturn)
    this.body.position.copy(local(spine))
    this.body.rotation.y = yaw - originYaw
    this.body.updateMatrix()
    const fromBody = (at: THREE.Vector3) => at.applyMatrix4(this.body.matrix)
    const toBody = (at: THREE.Vector3) => at.clone().applyMatrix4(this.body.matrix.clone().invert())

    // The head is where the headset says, nodding and turning with it.
    this.head.quaternion.copy(unturn).multiply(headTurn)
    this.head.position.copy(HEAD_FROM_EYES_M).applyQuaternion(this.head.quaternion).add(local(eyesAt))

    const neckY = eyesAt.y - NECK_BELOW_EYES_M
    const topY = neckY
    const hipY = topY - TORSO_M + 0.06
    this.torso.position.set(0, topY - TORSO_M / 2, 0)
    this.back.position.set(0, topY - 0.17, TORSO_DEPTH_M + 0.004)
    this.neck.lay(new THREE.Vector3(0, topY - 0.02, 0), toBody(this.head.position))
    this.headset.position.copy(HUNG_AT_M).setY(neckY + HUNG_AT_M.y)
    for (const [index, leg] of this.legs.entries()) {
      const x = (index === 0 ? -1 : 1) * HIP_HALF_M
      leg.lay(new THREE.Vector3(x, hipY, 0), new THREE.Vector3(x * 1.1, ANKLE_M, 0))
      this.feet[index]?.position.set(x * 1.1, 0.045, -0.035)
    }

    for (const [index, { upper, fore, controller: shown }] of this.sides.entries()) {
      const hand = index === 0 ? operator.left : operator.right
      const side = index === 0 ? -1 : 1
      const shoulder = fromBody(new THREE.Vector3(side * SHOULDER_HALF_M, neckY - 0.07, 0))
      shown.visible = hand.tracked
      const controllerAt = local(vectorOf(hand.pose))
      const controllerTurn = unturn.clone().multiply(quaternionOf(hand.pose))
      if (hand.tracked) {
        shown.position.copy(controllerAt)
        shown.quaternion.copy(controllerTurn)
      }
      const held = hand.tracked && controllerAt.distanceTo(shoulder) < REACH_M + HELD_SLACK_M
      const gripAt = GRIP_IN_AIM_M.clone().applyQuaternion(controllerTurn).add(controllerAt)
      // The arm stops short of the grip, so the controller, as light as the figure, stands out as its hand.
      const wristAt = gripAt.clone().addScaledVector(gripAt.clone().sub(shoulder).normalize(), -WRIST_TO_GRIP_M)
      const hangs = fromBody(new THREE.Vector3(side * (SHOULDER_HALF_M + 0.04), neckY - 0.07 - REACH_M * 0.95, 0))
      const handAt = held ? wristAt : hangs
      const pole = new THREE.Vector3(side * 0.6, -1, 0.5).applyAxisAngle(UP, this.body.rotation.y)
      const elbow = elbowOf(shoulder, handAt, pole)
      upper.lay(shoulder, elbow)
      fore.lay(elbow, handAt)
    }
    this.visible = true
  }

  dispose(): void {
    this.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      object.geometry.dispose()
      for (const material of [object.material].flat()) material.dispose()
    })
  }

  /** Starts the figure again from the next reading: beside the robot, facing as it does, wherever the operator is. */
  recenter(): void {
    this.origin = null
    this.yaw = null
  }

  private hide(): void {
    this.visible = false
    this.yaw = null
  }

  /** Turns toward the controllers held out in front, else the way an upright headset looks; else stays as it was. */
  private face(eyesAt: THREE.Vector3, headTurn: THREE.Quaternion, hands: QuestOperator['left'][]): void {
    // A shoulder's width more than an arm's reach from the headset, a controller is set down and says nothing.
    const held = hands
      .filter((hand) => hand.tracked)
      .map((hand) => vectorOf(hand.pose))
      .filter((at) => at.distanceTo(eyesAt) < REACH_M + HELD_SLACK_M + SHOULDER_HALF_M)
    let forward: THREE.Vector3 | null = null
    if (held.length > 0) {
      const middle = held.reduce((sum, at) => sum.add(at), new THREE.Vector3()).divideScalar(held.length)
      const out = middle.sub(eyesAt).setY(0)
      if (out.length() > FACING_MIN_M) forward = out
    }
    const upright = UP.clone().applyQuaternion(headTurn).y > UPRIGHT_COS
    if (forward === null && upright) forward = new THREE.Vector3(0, 0, -1).applyQuaternion(headTurn).setY(0)
    if (forward === null || forward.lengthSq() < 1e-6) {
      this.yaw ??= 0
      return
    }
    const target = yawOf(forward)
    if (this.yaw === null) {
      this.yaw = target
      return
    }
    const turn = Math.atan2(Math.sin(target - this.yaw), Math.cos(target - this.yaw))
    this.yaw += FACING_EASE * turn
  }
}

/** Where the elbow goes between `shoulder` and `hand`, bending toward `pole`; a reach too far straightens the arm. */
function elbowOf(shoulder: THREE.Vector3, hand: THREE.Vector3, pole: THREE.Vector3): THREE.Vector3 {
  const along = hand.clone().sub(shoulder)
  const reach = Math.min(along.length(), REACH_M - 1e-3)
  const direction = along.lengthSq() > 1e-9 ? along.normalize() : new THREE.Vector3(0, -1, 0)
  const cos = (UPPER_ARM_M ** 2 + reach ** 2 - FOREARM_M ** 2) / (2 * UPPER_ARM_M * Math.max(reach, 1e-3))
  const angle = Math.acos(Math.max(-1, Math.min(1, cos)))
  const bend = pole.clone().addScaledVector(direction, -pole.dot(direction))
  if (bend.lengthSq() < 1e-9) bend.set(0, -1, 0)
  bend.normalize()
  return shoulder
    .clone()
    .addScaledVector(direction, UPPER_ARM_M * Math.cos(angle))
    .addScaledVector(bend, UPPER_ARM_M * Math.sin(angle))
}
