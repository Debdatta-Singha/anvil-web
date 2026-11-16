import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { Bell, CircleAlert, CircleCheck, EyeOff, TriangleAlert, X } from 'lucide-react'
import { useEffect } from 'react'
import { useNavigate } from 'react-router'

import { cn } from '@/lib/utils'

import { useHealth } from './context'
import {
  clearAll,
  clearNotice,
  dismissToast,
  hideStrip,
  markAllRead,
  TOAST_MS,
  useNotices,
  type Notice,
} from './notifications'

function ToneIcon({ tone }: { tone: Notice['tone'] }) {
  return tone === 'bad' ? (
    <CircleAlert className="mt-0.5 size-4 shrink-0 text-bad" />
  ) : (
    <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" />
  )
}

/** Opens what a notice is about: its page where it names one, else its health category's details. */
function useFollow(): (notice: Notice) => void {
  const { open } = useHealth()
  const navigate = useNavigate()
  return (notice) => {
    if (notice.to !== undefined) void navigate(notice.to)
    else if (notice.category !== null) open(notice.category)
  }
}

function when(at: Date): string {
  return at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
}

/** A notice as it pops up, bottom right, fading on its own: what lasts stays on the status strip and in the bell. */
function Toast({ notice }: { notice: Notice }) {
  const follow = useFollow()
  useEffect(() => {
    const timer = setTimeout(() => dismissToast(notice.key), TOAST_MS)
    return () => clearTimeout(timer)
  }, [notice.key, notice.at])
  return (
    <div
      role="alert"
      className={cn(
        'flex w-90 items-start gap-2.5 rounded-md border-l-4 bg-card px-3.5 py-3 shadow-xl',
        notice.tone === 'bad' ? 'border-bad' : 'border-warn'
      )}
    >
      <ToneIcon tone={notice.tone} />
      <button
        type="button"
        className="min-w-0 flex-1 cursor-pointer text-left text-sm"
        onClick={() => {
          dismissToast(notice.key)
          follow(notice)
        }}
      >
        {notice.text}
        {notice.count > 1 && <span className="text-muted"> ×{notice.count}</span>}
      </button>
      <button
        type="button"
        aria-label="Dismiss"
        className="cursor-pointer text-muted hover:text-ink"
        onClick={() => dismissToast(notice.key)}
      >
        <X className="size-4" />
      </button>
    </div>
  )
}

/** The notices popping up now, over every page. */
export function Toasts() {
  const toasting = useNotices().filter((notice) => notice.toasting)
  if (toasting.length === 0) return null
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex flex-col-reverse gap-2 [&>*]:pointer-events-auto">
      {toasting.slice(0, 4).map((notice) => (
        <Toast key={notice.key} notice={notice} />
      ))}
    </div>
  )
}

/**
 * The bell: how many notices have come up unread, and opened, every one newest first — each opening its category's
 * details, each clearable, or all at once.
 */
export function NoticeBell() {
  const notices = useNotices()
  const follow = useFollow()
  const unread = notices.filter((notice) => !notice.read).length
  const bad = notices.some((notice) => !notice.read && notice.tone === 'bad' && notice.clearedAt === null)
  return (
    <DropdownMenu.Root onOpenChange={(opened) => !opened && markAllRead()}>
      <DropdownMenu.Trigger
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        className="relative flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-sm hover:bg-surface"
      >
        <Bell className="size-5" />
        {unread > 0 && (
          <span
            className={cn(
              'absolute top-1 right-1 flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-[11px] font-bold text-white',
              bad ? 'bg-bad' : 'bg-warn'
            )}
          >
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          className="z-50 flex max-h-[70dvh] w-100 flex-col overflow-hidden rounded-md border border-line bg-card shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <span className="text-sm font-semibold">Notifications</span>
            {notices.length > 0 && (
              <button type="button" className="cursor-pointer text-sm text-muted hover:text-ink" onClick={clearAll}>
                Clear all
              </button>
            )}
          </div>
          {notices.length === 0 && (
            <p className="px-4 py-6 text-center text-sm text-muted">All clear: nothing needs your attention.</p>
          )}
          <div className="overflow-y-auto">
            {notices.map((notice) => (
              <DropdownMenu.Item
                key={notice.key}
                onSelect={() => follow(notice)}
                className={cn(
                  'flex cursor-pointer items-start gap-2.5 border-b border-line px-4 py-2.5 outline-none last:border-b-0 data-[highlighted]:bg-surface',
                  !notice.read && 'bg-surface/60'
                )}
              >
                {notice.clearedAt === null ? (
                  <ToneIcon tone={notice.tone} />
                ) : (
                  <CircleCheck className="mt-0.5 size-4 shrink-0 text-ok" />
                )}
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-sm">
                    {notice.text}
                    {notice.count > 1 && <span className="text-muted"> ×{notice.count}</span>}
                  </span>
                  {notice.detail && <span className="line-clamp-2 text-[13px] text-muted">{notice.detail}</span>}
                  <span className="font-mono text-[11px] text-muted">
                    {when(notice.at)}
                    {notice.clearedAt !== null && ` · cleared ${when(notice.clearedAt)}`}
                  </span>
                </span>
                <button
                  type="button"
                  aria-label="Clear"
                  className="cursor-pointer text-muted hover:text-ink"
                  onClick={(event) => {
                    event.stopPropagation()
                    event.preventDefault()
                    clearNotice(notice.key)
                  }}
                >
                  <X className="size-4" />
                </button>
              </DropdownMenu.Item>
            ))}
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

// The strip says this many problems by name; the rest it counts.
const STRIP_NAMED = 4

/**
 * What is off-nominal now, atop every page's content, one line: each problem in a few words, opening its details, red
 * where one is, else amber. In the content rather than above the bar, so the bar's controls never move for it. Hidden, it stays away until a problem comes up again or worsens; the tiles and the bell
 * still say it.
 */
export function StatusStrip() {
  const follow = useFollow()
  const shown = useNotices().filter((notice) => notice.condition && notice.clearedAt === null && !notice.hidden)
  if (shown.length === 0) return null
  const bad = shown.some((notice) => notice.tone === 'bad')
  const rest = shown.slice(STRIP_NAMED)
  return (
    <div
      role="status"
      aria-label="Off-nominal"
      className={cn(
        'flex h-10 shrink-0 items-center gap-2 overflow-hidden rounded-lg border px-3',
        bad ? 'border-bad-line bg-bad-bg' : 'border-warn/30 bg-warn-bg'
      )}
    >
      {bad ? (
        <CircleAlert className="size-4 shrink-0 text-bad" />
      ) : (
        <TriangleAlert className="size-4 shrink-0 text-warn" />
      )}
      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
        {shown.slice(0, STRIP_NAMED).map((notice) => (
          <button
            key={notice.key}
            type="button"
            title={notice.detail ?? notice.text}
            onClick={() => follow(notice)}
            className={cn(
              'h-7 shrink-0 cursor-pointer truncate rounded-full border bg-card px-3 text-[13px] font-medium hover:bg-surface',
              notice.tone === 'bad' ? 'border-bad-line text-bad-ink' : 'border-warn/30 text-warn'
            )}
          >
            {notice.text}
          </button>
        ))}
        {rest.length > 0 && (
          <span className="shrink-0 text-[13px] text-muted" title={rest.map((notice) => notice.text).join('\n')}>
            +{rest.length} more
          </span>
        )}
      </div>
      <button
        type="button"
        onClick={hideStrip}
        title="Hide until something else comes up"
        className="flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-sm px-2 text-[13px] text-muted hover:bg-card hover:text-ink"
      >
        <EyeOff className="size-3.5" />
        Hide
      </button>
    </div>
  )
}
