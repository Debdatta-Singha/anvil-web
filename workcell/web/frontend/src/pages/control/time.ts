/** Seconds as `mm:ss`. */
export function clockText(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  return `${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`
}

/** How long ago `iso` was, as an operator says it: just now, 4 min ago, 2 h ago, else the date. */
export function agoText(iso: string, now: number = Date.now()): string {
  const seconds = (now - Date.parse(iso)) / 1000
  if (seconds < 60) return 'just now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h ago`
  return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' })
}

/** When something was last written, as an operator says it: today at its time, else the date. */
export function modifiedText(iso: string): string {
  const modified = new Date(iso)
  const today = new Date()
  return modified.toDateString() === today.toDateString()
    ? `today ${modified.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}`
    : modified.toLocaleDateString([], { month: 'short', day: 'numeric' })
}
