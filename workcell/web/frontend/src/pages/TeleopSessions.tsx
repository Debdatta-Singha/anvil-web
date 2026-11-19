import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { Check, ChevronDown, Plus } from 'lucide-react'
import { useState } from 'react'

import { call, client } from '@/api/client'
import type { Sessions } from '@/api/sessions'
import { episodesText, NO_SESSIONS } from '@/api/teleop'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Dialog, DialogClose, DialogContent } from '@/components/ui/Dialog'
import { Spinner } from '@/components/ui/Spinner'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

import { whenText } from './control/time'

/**
 * The session recording goes into, the pinned one, for the page and the headset alike: picking one in the menu pins
 * it. Refused while recording, since the episode under way is the pinned session's.
 */
export function SessionMenu({
  sessions,
  recording,
  action,
}: {
  sessions: Sessions
  recording: boolean
  action: ReturnType<typeof useAction>
}) {
  const [creating, setCreating] = useState(false)
  const listed = sessions.sessions ?? []

  return (
    <>
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild disabled={recording}>
          <button
            type="button"
            data-testid="session-menu"
            title={recording ? 'Stop recording to change the session' : 'Where recording goes'}
            className="flex h-11 w-full shrink-0 cursor-pointer items-center gap-2 rounded-sm border border-line-strong bg-card pr-3 pl-3.5 text-[15px] hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40 data-[state=open]:border-ink"
          >
            <span className="text-muted">Session</span>
            <b className="flex-1 truncate text-left font-semibold">{sessions.pinned?.name ?? 'none yet'}</b>
            {action.pending === 'pin' ? <Spinner className="size-4" /> : <ChevronDown className="size-4" />}
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="start"
            sideOffset={8}
            className="z-50 flex max-h-[min(480px,var(--radix-dropdown-menu-content-available-height))] w-90 flex-col overflow-y-auto rounded-lg border border-line bg-card p-2 shadow-xl"
          >
            <DropdownMenu.Label className="px-3 pt-1.5 pb-1 text-xs font-semibold text-muted">
              Sessions on the robot&apos;s computer · recording goes into the checked one
            </DropdownMenu.Label>
            {sessions.sessions === null && <p className="px-3 py-2 text-sm text-muted">Reading…</p>}
            {sessions.sessions !== null && listed.length === 0 && (
              <p className="px-3 py-2 text-sm text-muted">{NO_SESSIONS}</p>
            )}
            <DropdownMenu.RadioGroup
              value={sessions.pinned?.name ?? ''}
              onValueChange={(name) =>
                void action.run('pin', () =>
                  call(client.POST('/api/v1/sessions/{name}/pin', { params: { path: { name } } }))
                )
              }
            >
              {listed.map((session) => (
                <DropdownMenu.RadioItem
                  key={session.name}
                  value={session.name}
                  className="flex min-h-14 cursor-pointer items-center gap-3 rounded-sm px-3 py-1.5 outline-none data-highlighted:bg-surface data-[state=checked]:bg-surface"
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate font-semibold">{session.name}</span>
                    <span className="truncate text-[13px] text-muted">
                      {episodesText(session.episodes)} · {whenText(session.modified_at)}
                      {session.task ? ` · ${session.task}` : ''}
                    </span>
                  </span>
                  <DropdownMenu.ItemIndicator>
                    <Check className="size-4.5" />
                  </DropdownMenu.ItemIndicator>
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
            <DropdownMenu.Separator className="my-1 h-px bg-line" />
            <DropdownMenu.Item
              onSelect={() => setCreating(true)}
              className="flex h-12 cursor-pointer items-center gap-3 rounded-sm px-3 font-semibold outline-none data-highlighted:bg-surface"
            >
              <span className="flex size-7 items-center justify-center rounded-[8px] bg-accent">
                <Plus className="size-4" />
              </span>
              New session
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <Dialog open={creating} onOpenChange={setCreating}>
        {creating && <NewSession onCreated={() => setCreating(false)} />}
      </Dialog>
    </>
  )
}

const field = 'flex flex-col gap-1.5 text-sm font-semibold'
const input =
  'rounded-sm border border-line-strong bg-card px-3.5 py-3 text-base font-normal outline-none focus:border-ink'

function NewSession({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState('')
  const [task, setTask] = useState('')
  const [operator, setOperator] = useState('')
  const [pin, setPin] = useState(true)
  const save = useAction()

  async function create() {
    const created = await save.run('save', () =>
      call(
        client.POST('/api/v1/sessions', {
          body: { name: name.trim() || null, task: task.trim() || null, operator: operator.trim() || null, pin },
        })
      )
    )
    if (created) onCreated()
  }

  return (
    <DialogContent title="New session" className="max-w-130">
      <form
        className="contents"
        onSubmit={(event) => {
          event.preventDefault()
          if (save.pending === null) void create()
        }}
      >
        <label className={field}>
          Session name
          <input
            className={input}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. cup-stacking"
            autoComplete="off"
          />
          <span className="text-xs font-normal text-muted">
            The folder its episodes go in, under the episodes root on the robot&apos;s computer. Lowercase and dashes
            work best; left empty, the robot&apos;s computer picks a name. A name that exists already is that session
            again.
          </span>
        </label>
        <label className={field}>
          Task description
          <textarea
            className={cn(input, 'resize-none')}
            rows={3}
            value={task}
            onChange={(event) => setTask(event.target.value)}
            placeholder="What should the robot do in each episode?"
          />
        </label>
        <label className={field}>
          Operator
          <input
            className={input}
            value={operator}
            onChange={(event) => setOperator(event.target.value)}
            placeholder="Your name"
          />
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px]">
          <input
            type="checkbox"
            className="size-5 accent-ink"
            checked={pin}
            onChange={(event) => setPin(event.target.checked)}
          />
          <span>
            Record into it from now on{' '}
            <span className="text-muted">(this page and the headset&apos;s record buttons)</span>
          </span>
        </label>
        <ErrorNote error={save.error} />
        <div className="-mx-6 -mb-6 flex items-center justify-end gap-2.5 border-t border-line px-5 py-4">
          <DialogClose asChild>
            <Button variant="quiet">Cancel</Button>
          </DialogClose>
          <Button type="submit" variant="dark" disabled={save.pending !== null}>
            {save.pending ? <Spinner /> : null}
            Save new session
          </Button>
        </div>
      </form>
    </DialogContent>
  )
}
