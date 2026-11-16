import { AppWindow, Crosshair } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'

import { call, client } from '@/api/client'
import { socketUrl } from '@/api/socket'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { AXIS_COLORS } from '@/lib/axes'
import { useAction } from '@/lib/useAction'
import { FullscreenToggle } from '@/components/Fullscreen'
import { cn } from '@/lib/utils'

import { useDrive } from './drive'
import { DriveOverlay } from './DriveOverlay'
import type { Glance } from './glance'
import {
  cameraAxes,
  meet,
  nearestOnVertical,
  pictureRay,
  toRobot,
  toRobotDirection,
  type FreeCamera,
  type RobotPose,
} from './simFrame'
import { SimGuides } from './SimGuides'

/** What the free camera sees at a point of its picture, as `WS /sim/view` says it; `null` where only sky is there. */
type Picked = { point_m: [number, number, number]; body: string } | null

// How far a drag across the view's whole height turns it, degrees, and pans it, as a share of the distance.
const ORBIT_DEG_PER_HEIGHT = 180
const PAN_PER_HEIGHT = 1
// How much a wheel's notch of 100 zooms, as a power of e.
const ZOOM_PER_100 = 0.12
// Short of straight up or down, where the view would flip.
const MAX_ELEVATION_DEG = 89
const MIN_DISTANCE_M = 0.1
// The view is rendered at the size it is shown in CSS pixels, not the screen's: about one of the robot's cameras.
const MAX_PIXEL_RATIO = 1
// How long the view's size has to hold before the stream is opened again at it.
const RESIZE_SETTLE_MS = 300
const RETRY_MS = 1500
// The axes gizmo: its size and how far from its center an axis ends, CSS pixels.
const GIZMO_PX = 76
const GIZMO_REACH_PX = 26
// How far a press may move and still be a click rather than the start of a drag, CSS pixels.
const CLICK_SLOP_PX = 4
// How long a click's ring stays where it landed.
const RING_MS = 600
// Where the browser keeps whether the keyboard driver's guides are drawn over the view, for the next visit.
const GUIDES_KEY = 'anvil.sim.guides'

const RAD = Math.PI / 180

function readGuides(): boolean {
  try {
    return localStorage.getItem(GUIDES_KEY) !== 'hidden'
  } catch {
    return true
  }
}

function keepGuides(shown: boolean): void {
  try {
    localStorage.setItem(GUIDES_KEY, shown ? 'shown' : 'hidden')
  } catch {
    // A browser that keeps nothing draws the guides on the next visit.
  }
}

/** The view's size in CSS pixels, as it changes. */
function useSize(box: React.RefObject<HTMLDivElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const view = box.current
    if (view === null) return
    const observer = new ResizeObserver(() => setSize({ width: view.clientWidth, height: view.clientHeight }))
    observer.observe(view)
    return () => observer.disconnect()
  }, [box])
  return size
}

/** Whether this page is open on the machine running the backend, whose screen the sim's own window opens on. */
function useOnTheBox(): boolean {
  const [onTheBox, setOnTheBox] = useState(false)
  useEffect(() => {
    call(client.GET('/api/v1/viewer')).then(
      (viewer) => setOnTheBox(viewer.on_the_box),
      () => setOnTheBox(false)
    )
  }, [])
  return onTheBox
}

/**
 * The sim's world as MuJoCo renders it, from its free camera, streamed at the size it is shown: drag to orbit,
 * right-drag or shift-drag to pan, scroll or pinch to zoom. Only while the page is in sight, so a view nobody sees
 * renders nothing. The camera's last place is the page's to send; what it sends back is where the world put it. `shown`
 * is the camera the frame on screen was rendered from, which trails that place while it moves, for what is drawn over it.
 */
function useSimStream(
  box: React.RefObject<HTMLDivElement | null>,
  canvas: React.RefObject<HTMLCanvasElement | null>,
  onPicked: React.RefObject<(picked: Picked) => void>
) {
  const [shown, setShown] = useState<FreeCamera | null>(null)
  const [world, setWorld] = useState<{ fovyDeg: number; robotPose: RobotPose } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [drawn, setDrawn] = useState(false)
  const freeRef = useRef<FreeCamera | null>(null)
  const socket = useRef<WebSocket | null>(null)
  const sendQueued = useRef(false)

  useEffect(() => {
    const view = box.current
    if (view === null) return
    let stopped = false
    let retry: ReturnType<typeof setTimeout> | null = null
    let settle: ReturnType<typeof setTimeout> | null = null
    let shownAt = ''
    let decoding = false
    let waiting: { jpeg: ArrayBuffer; shows: FreeCamera | null } | null = null
    // Why the last stream stopped, said only if the next fails too: a world set up anew stops one and is there for the next.
    let stoppedFor: string | null = null

    async function draw({ jpeg, shows }: { jpeg: ArrayBuffer; shows: FreeCamera | null }) {
      decoding = true
      try {
        const bitmap = await createImageBitmap(new Blob([jpeg], { type: 'image/jpeg' }))
        const target = canvas.current
        if (!stopped && target !== null) {
          if (target.width !== bitmap.width || target.height !== bitmap.height) {
            target.width = bitmap.width
            target.height = bitmap.height
          }
          target.getContext('2d')?.drawImage(bitmap, 0, 0)
          setShown(shows)
          setDrawn(true)
        }
        bitmap.close()
      } catch (decodeError) {
        if (!stopped) setError(`a frame of the sim would not decode: ${String(decodeError)}`)
      }
      decoding = false
      const next = waiting
      waiting = null
      if (next !== null && !stopped) void draw(next)
    }

    const close = () => {
      const open = socket.current
      socket.current = null
      if (open !== null) {
        open.onclose = null
        open.close()
      }
    }
    const open = () => {
      close()
      if (retry !== null) clearTimeout(retry)
      retry = null
      if (stopped || document.hidden) return
      const ratio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO)
      const width = Math.round(view.clientWidth * ratio)
      const height = Math.round(view.clientHeight * ratio)
      if (width === 0 || height === 0) return
      shownAt = `${view.clientWidth}x${view.clientHeight}`
      // The camera the frames from here on were rendered from, as the socket says before the first and each change.
      let shows: FreeCamera | null = null
      const opened = new WebSocket(socketUrl(`/api/v1/sim/view?width_px=${width}&height_px=${height}`))
      opened.binaryType = 'arraybuffer'
      opened.onmessage = (message: MessageEvent<string | ArrayBuffer>) => {
        if (typeof message.data !== 'string') {
          const frame = { jpeg: message.data, shows }
          if (decoding) waiting = frame
          else void draw(frame)
          return
        }
        const said = JSON.parse(message.data) as {
          free_camera?: FreeCamera
          fovy_deg?: number
          robot_pose?: RobotPose
          picked?: Picked
          shows?: FreeCamera
          error?: string
        }
        if (said.shows !== undefined) shows = said.shows
        if (said.fovy_deg !== undefined && said.robot_pose !== undefined) {
          setWorld({ fovyDeg: said.fovy_deg, robotPose: said.robot_pose })
        }
        if (said.picked !== undefined) onPicked.current(said.picked)
        if (said.free_camera !== undefined) {
          // A move made while the stream reopened is the page's to keep.
          const kept = freeRef.current ?? said.free_camera
          freeRef.current = kept
          stoppedFor = null
          setError(null)
          if (kept !== said.free_camera) opened.send(JSON.stringify({ free_camera: kept }))
        }
        if (said.error !== undefined) {
          if (stoppedFor !== null) setError(said.error)
          stoppedFor = said.error
        }
      }
      opened.onclose = () => {
        if (socket.current === opened) socket.current = null
        if (!stopped) retry = setTimeout(open, RETRY_MS)
      }
      socket.current = opened
    }
    const resized = new ResizeObserver(() => {
      if (`${view.clientWidth}x${view.clientHeight}` === shownAt) return
      if (settle !== null) clearTimeout(settle)
      settle = setTimeout(open, RESIZE_SETTLE_MS)
    })
    const onHidden = () => (document.hidden ? close() : open())
    resized.observe(view)
    document.addEventListener('visibilitychange', onHidden)
    open()
    return () => {
      stopped = true
      resized.disconnect()
      document.removeEventListener('visibilitychange', onHidden)
      if (retry !== null) clearTimeout(retry)
      if (settle !== null) clearTimeout(settle)
      close()
    }
  }, [box, canvas, onPicked])

  /** Takes this as the camera's place at once, and sends it once a frame however often it is moved. */
  const move = useCallback((next: FreeCamera) => {
    freeRef.current = next
    if (sendQueued.current) return
    sendQueued.current = true
    requestAnimationFrame(() => {
      sendQueued.current = false
      const latest = freeRef.current
      if (latest !== null && socket.current?.readyState === WebSocket.OPEN) {
        socket.current.send(JSON.stringify({ free_camera: latest }))
      }
    })
  }, [])

  /** Asks what the picture shows `x` across and `y` down it, each 0 to 1; the answer goes to `onPicked`. */
  const pick = useCallback((x: number, y: number) => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify({ pick: { x, y } }))
  }, [])

  return { shown, freeRef, world, move, pick, error, drawn }
}

/** The world's axes as the view sees them, bottom left as in every view, so a slider's X, Y or Z can be found in the picture. */
function AxesGizmo({ free }: { free: FreeCamera }) {
  const { forward, right, up } = cameraAxes(free)
  const half = GIZMO_PX / 2
  const ends = [0, 1, 2]
    .map((axis) => ({
      axis,
      x: half + right[axis]! * GIZMO_REACH_PX,
      y: half - up[axis]! * GIZMO_REACH_PX,
      // Nearer the viewer is drawn last, over the rest.
      depth: -forward[axis]!,
    }))
    .sort((first, second) => first.depth - second.depth)
  return (
    <svg
      width={GIZMO_PX}
      height={GIZMO_PX}
      aria-label="The world's axes"
      className="pointer-events-none rounded-full bg-card/60"
    >
      {ends.map(({ axis, x, y }) => (
        <g key={axis}>
          <line x1={half} y1={half} x2={x} y2={y} stroke={AXIS_COLORS[axis]} strokeWidth={3} strokeLinecap="round" />
          <circle cx={x} cy={y} r={8} fill={AXIS_COLORS[axis]} />
          <text x={x} y={y + 3.5} textAnchor="middle" fontSize={10} fontWeight={700} fill="white">
            {'XYZ'[axis]}
          </text>
        </g>
      ))}
    </svg>
  )
}

/**
 * The Sim tab's view: the world as MuJoCo shows it, orbited with the mouse or a finger, and the robot driven in it from
 * the on-screen controls, the keys, which move the way the view faces, or a click: the driven gripper goes where the
 * click meets the grid at its height, or with shift straight up or down to the height the click points at; a click on
 * another arm drives that arm. MuJoCo's own window opens from here too, on the box's screen, for whoever wants it.
 */
export function SimView({ glance, fullscreen = false }: { glance: Glance; fullscreen?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const onPicked = useRef<(picked: Picked) => void>(() => undefined)
  const { shown, freeRef, world, move, pick, error, drawn } = useSimStream(box, canvas, onPicked)
  const size = useSize(box)
  const [guides, setGuides] = useState(readGuides)
  const heading = useCallback(() => (freeRef.current?.azimuth_deg ?? 0) * RAD, [freeRef])
  const drive = useDrive(glance, heading)
  const keyboard = glance.mode?.control === 'keyboard'
  const onTheBox = useOnTheBox()
  const nativeWindow = useAction()
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  // Where the one pointer down pressed, and whether it has moved far enough to be a drag.
  const press = useRef<{ x: number; y: number; dragged: boolean } | null>(null)
  // Each click asked about and not yet answered, oldest first: where in the picture, and whether it was a shift-click.
  const asked = useRef<{ x: number; y: number; width: number; height: number; shift: boolean }[]>([])
  const [ring, setRing] = useState<{ x: number; y: number; at: number } | null>(null)

  // Reads the drive as it is when the answer comes, which outlives the render that asked.
  useLayoutEffect(() => {
    onPicked.current = (picked) => {
      const click = asked.current.shift()
      const { status, live, send } = drive
      const free = freeRef.current
      if (click === undefined || status === null || !live || world === null || free === null) return
      const other = status.arms.find((arm) => arm.name !== status.driven && picked?.body.startsWith(`${arm.name}_`))
      if (other !== undefined) {
        send({ drive: other.name })
        return
      }
      const driven = status.arms.find((arm) => arm.name === status.driven)
      if (driven?.target_m === null || driven === undefined) return
      const target = driven.target_m as [number, number, number]
      // Across the grid at the gripper's height where the click meets it, or with shift straight up or down to the
      // height the click points at above or below it. In the robot's frame, which stands a little off the world's.
      const { origin, direction } = pictureRay(free, world.fovyDeg, click.width, click.height, click.x, click.y)
      const from = toRobot(world.robotPose, origin)
      const along = toRobotDirection(world.robotPose, direction)
      const goal = click.shift ? nearestOnVertical(from, along, target) : meet(from, along, target, [0, 0, 1])
      if (goal !== null) send({ goal: { arm: driven.name, position_m: goal } })
    }
  })

  useEffect(() => {
    if (ring === null) return
    const timer = setTimeout(() => setRing(null), RING_MS)
    return () => clearTimeout(timer)
  }, [ring])

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    press.current =
      pointers.current.size === 1 && event.button === 0 ? { x: event.clientX, y: event.clientY, dragged: false } : null
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const last = pointers.current.get(event.pointerId)
    const now = freeRef.current
    if (last === undefined || now === null || box.current === null) return
    const pressed = press.current
    if (pressed !== null && !pressed.dragged) {
      // Still a click until it moves past the slop; only then does it orbit, from where it is.
      if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) <= CLICK_SLOP_PX) return
      pressed.dragged = true
    }
    const height = box.current.clientHeight || 1
    const others = [...pointers.current].filter(([id]) => id !== event.pointerId).map(([, at]) => at)
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (others.length === 1) {
      // Two fingers: the gap between them zooms.
      const other = others[0]!
      const before = Math.hypot(last.x - other.x, last.y - other.y)
      const after = Math.hypot(event.clientX - other.x, event.clientY - other.y)
      if (before > 0 && after > 0)
        move({ ...now, distance_m: Math.max(MIN_DISTANCE_M, (now.distance_m * before) / after) })
      return
    }
    const dx = (event.clientX - last.x) / height
    const dy = (event.clientY - last.y) / height
    if (event.buttons === 2 || event.shiftKey) {
      const { right, up } = cameraAxes(now)
      const scale = PAN_PER_HEIGHT * now.distance_m
      move({
        ...now,
        lookat_m: [0, 1, 2].map((axis) => now.lookat_m[axis]! + (-dx * right[axis]! + dy * up[axis]!) * scale) as [
          number,
          number,
          number,
        ],
      })
      return
    }
    move({
      ...now,
      azimuth_deg: now.azimuth_deg - dx * ORBIT_DEG_PER_HEIGHT,
      elevation_deg: Math.max(
        -MAX_ELEVATION_DEG,
        Math.min(MAX_ELEVATION_DEG, now.elevation_deg - dy * ORBIT_DEG_PER_HEIGHT)
      ),
    })
  }
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId)
    const pressed = press.current
    press.current = null
    if (event.type !== 'pointerup' || pressed === null || pressed.dragged || box.current === null) return
    const bounds = box.current.getBoundingClientRect()
    const x = event.clientX - bounds.left
    const y = event.clientY - bounds.top
    asked.current.push({ x, y, width: bounds.width, height: bounds.height, shift: event.shiftKey })
    pick(x / bounds.width, y / bounds.height)
    setRing({ x, y, at: performance.now() })
  }

  useEffect(() => {
    const view = box.current
    if (view === null) return
    // Not React's onWheel, which is passive and cannot keep the page from scrolling.
    const onWheel = (event: WheelEvent) => {
      const now = freeRef.current
      if (now === null) return
      event.preventDefault()
      move({
        ...now,
        distance_m: Math.max(MIN_DISTANCE_M, now.distance_m * Math.exp((event.deltaY / 100) * ZOOM_PER_100)),
      })
    }
    view.addEventListener('wheel', onWheel, { passive: false })
    return () => view.removeEventListener('wheel', onWheel)
  }, [freeRef, move])

  return (
    <div
      className={cn(
        'relative flex-1 overflow-hidden bg-ink',
        // Tall enough for the controls on a phone held upright, where they wrap into rows; full screen is the screen's
        // height instead, so a phone held sideways, shorter than that, still shows them.
        fullscreen ? 'rounded-none' : 'min-h-[36rem] rounded-lg sm:min-h-96'
      )}
      data-testid="sim-view"
    >
      <div
        ref={box}
        role="img"
        aria-label="The sim's world: click to send the gripper there, drag to orbit, right-drag or shift-drag to pan, scroll or pinch to zoom"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onContextMenu={(event) => event.preventDefault()}
        className="absolute inset-0 cursor-grab touch-none active:cursor-grabbing"
      >
        <canvas ref={canvas} className="size-full" />
        {ring !== null && (
          <span
            key={ring.at}
            aria-hidden
            className="pointer-events-none absolute size-6 -translate-x-1/2 -translate-y-1/2 animate-ping rounded-full border-2 border-accent"
            style={{ left: ring.x, top: ring.y }}
          />
        )}
      </div>
      {!drawn && error === null && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-sm text-subtle">
          <Spinner className="size-4" />
          Opening the sim's view…
        </span>
      )}
      {keyboard && guides && shown !== null && world !== null && drive.status !== null && (
        <SimGuides
          arms={drive.status.arms}
          driven={drive.status.driven}
          free={shown}
          fovyDeg={world.fovyDeg}
          robotPose={world.robotPose}
          width={size.width}
          height={size.height}
        />
      )}
      {keyboard ? (
        <DriveOverlay
          glance={glance}
          drive={drive}
          fullscreen={fullscreen}
          corner={onTheBox && <NativeWindow action={nativeWindow} />}
          gizmo={shown !== null && <AxesGizmo free={shown} />}
          beside={
            <button
              type="button"
              aria-pressed={guides}
              title="Draw where each gripper is aimed, where a click sent it, and the grid at its height"
              onClick={() => {
                setGuides(!guides)
                keepGuides(!guides)
              }}
              className={cn(
                'flex h-9 cursor-pointer items-center gap-1.5 rounded-sm px-3 text-sm font-semibold',
                guides ? 'bg-ink text-white' : 'bg-card/90 text-muted hover:bg-card'
              )}
            >
              <Crosshair className="size-4" />
              Guides
            </button>
          }
          hint="Click: send the gripper across the grid · Shift-click: up and down · Click an arm to drive it"
        />
      ) : (
        <>
          <div className={cn('absolute right-3 z-20 flex items-center gap-1.5', fullscreen ? 'top-16' : 'top-3')}>
            {onTheBox && <NativeWindow action={nativeWindow} />}
            <FullscreenToggle />
          </div>
          {shown !== null && (
            <div className="absolute bottom-3 left-3 z-20">
              <AxesGizmo free={shown} />
            </div>
          )}
        </>
      )}
      {(error !== null || nativeWindow.error !== null) && (
        <div className="absolute inset-x-3 top-14 z-40 flex flex-col gap-2">
          {error !== null && <ErrorNote error={new Error(error)} />}
          <ErrorNote error={nativeWindow.error} />
        </div>
      )}
    </div>
  )
}

/** Opens MuJoCo's own window on the world, on the box's screen, for whoever knows MuJoCo's controls and wants them. */
function NativeWindow({ action }: { action: ReturnType<typeof useAction> }) {
  return (
    <Button
      variant="quiet"
      size="sm"
      className="pointer-events-auto bg-card/90 font-sans"
      disabled={action.pending !== null}
      title="Opens MuJoCo's own window on the sim's world, on this machine: drag to orbit, scroll to zoom"
      onClick={() => action.run('window', () => call(client.POST('/api/v1/robot/sim/window')))}
    >
      {action.pending !== null ? <Spinner /> : <AppWindow />}
      Open native MuJoCo window
    </Button>
  )
}
