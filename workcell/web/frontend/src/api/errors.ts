import { ApiError, call, client, errorText, type Schemas } from './client'

type Mechanism = Schemas['PageCrash']['mechanism']
type Frame = Schemas['PageFrame']

// A frame of a V8 stack, Chrome's and Edge's: `    at Tile (http://box/assets/index.js:12:345)`, or without the
// function and its parentheses where it has none.
const V8_FRAME = /^\s*at (?:(.+?) \()?(.+?):(\d+):\d+\)?$/
// A frame of Firefox's and Safari's: `Tile@http://box/assets/index.js:12:345`, the function empty where it has none.
const GECKO_FRAME = /^(.*?)@(.+?):(\d+):\d+$/

// What this page load has reported, by type and message: an error thrown on every frame or every message is one report.
const reported = new Set<string>()

/**
 * Reports an error the page caught in its own code, through the backend, which sends it on with its own: nothing with
 * telemetry off. A refusal or a failure of the API is not one: the page shows it, and the backend reports its own bugs.
 */
export function reportError(error: unknown, mechanism: Mechanism, componentStack: string | null = null): void {
  if (error instanceof ApiError) return
  const type = error instanceof Error ? error.name : typeof error
  const value = errorText(error)
  const key = `${type}: ${value}`
  if (reported.has(key)) return
  reported.add(key)
  const frames = error instanceof Error && error.stack !== undefined ? framesOf(error.stack) : []
  const body = {
    exception: { type, value, frames },
    mechanism,
    path: window.location.pathname,
    user_agent: navigator.userAgent,
    component_stack: componentStack,
  }
  // A backend that does not answer is no reason to tell the operator anything more than the error already has.
  call(client.POST('/api/v1/telemetry/errors', { body })).catch(() => undefined)
}

/** The frames of a JavaScript `stack`, outermost first, as V8, Firefox and Safari write them; a line that is none is
 * passed over. */
export function framesOf(stack: string): Frame[] {
  const frames: Frame[] = []
  for (const line of stack.split('\n')) {
    const [, name, file, lineNo] = V8_FRAME.exec(line) ?? GECKO_FRAME.exec(line) ?? []
    if (file === undefined) continue
    frames.push({ function: name || '?', file, line: Number(lineNo) })
  }
  return frames.reverse()
}
