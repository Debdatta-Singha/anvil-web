import { useCallback, useEffect, useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { loadNewestBeta, loadPort, loadRemoteSupport, loadSoftware } from '@/api/software'
import { ErrorNote } from '@/components/ErrorNote'
import { PasswordDialog } from '@/components/PasswordDialog'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { Switch } from '@/components/ui/Switch'
import { useAction } from '@/lib/useAction'
import { usePoll } from '@/lib/usePoll'

import { useLoaded } from '../robot-info/data'

import { Port } from './Port'

// How often the page asks how an update is going; the backend restarts at its end, so some asks go unanswered.
const UPDATE_POLL_MS = 2000

/** The releases this machine runs and the newest on PyPI, the update between them, and remote support. */
export function Software() {
  const software = useLoaded(loadSoftware)
  const support = useLoaded(loadRemoteSupport)
  const port = useLoaded(loadPort)
  // The cards below the first come in together once every ask has answered, so none moves another as it loads.
  const settled = [software, support, port].every((loaded) => loaded.value !== undefined || loaded.error !== null)
  const action = useAction()
  // What the password is asked for: the update, to the newest beta or not, or remote support switched to this.
  const [asking, setAsking] = useState<{ betas: boolean } | { support: boolean } | null>(null)
  // The newest release, betas among them, once asked for: PyPI is asked only then.
  const [beta, setBeta] = useState<Schemas['BetaRelease'] | null>(null)
  // The release the machine ran when the update started: the page reloads into the new one once the backend reports it.
  const [updatingFrom, setUpdatingFrom] = useState<string | null>(null)
  const status = software.value
  // Until the backend says it is done: unanswered while it restarts, it keeps the last answer, which said running.
  const updating = status?.updating === true
  const { reload: reloadSoftware } = software
  const { reload: reloadSupport } = support

  usePoll(reloadSoftware, updating ? UPDATE_POLL_MS : null)
  // Done and on the old release is a failed update, which the log below says the why of.
  useEffect(() => {
    if (updatingFrom !== null && status !== undefined && status.installed !== updatingFrom) window.location.reload()
  }, [updatingFrom, status])

  const update = useCallback(
    async (password: string | null, betas: boolean) => {
      const started = await call(client.POST('/api/v1/system/software/update', { body: { password, betas } }))
      setUpdatingFrom(started.installed)
      reloadSoftware()
    },
    [reloadSoftware]
  )
  const setSupport = useCallback(
    async (enabled: boolean, password: string) => {
      await call(client.PUT('/api/v1/system/remote-support', { body: { enabled, password } }))
      reloadSupport()
    },
    [reloadSupport]
  )

  const startUpdate = (betas: boolean) =>
    status?.needs_password ? setAsking({ betas }) : void action.run('update', () => update(null, betas))

  const latest = status?.latest ?? null
  const remote = support.value
  let summary = 'Checking…'
  if (updating) summary = `Updating to anvil-web ${latest ?? 'the newest release'}…`
  else if (status?.update_available && latest !== null && latest !== status.installed)
    summary = `anvil-web ${latest} is available`
  else if (status?.update_available) summary = `anvil-robotics ${status.sdk_latest} is available`
  else if (status !== undefined && latest === null) summary = 'Cannot reach PyPI to check for updates'
  else if (status !== undefined) summary = 'Up to date'

  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-3">
        <div className="flex items-start justify-between gap-6">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <CardLabel>Software</CardLabel>
              {/* Only on the beta stream, which a customer otherwise never hears of; inline, so it moves nothing. */}
              {status?.betas === true && (
                <span className="inline-flex items-center rounded-[5px] border border-line bg-surface px-1.5 text-[11px] leading-4 font-semibold tracking-wide text-muted uppercase">
                  Beta releases
                </span>
              )}
            </div>
            <span className="text-[17px] font-semibold">{summary}</span>
            <p className="max-w-150 text-sm leading-5 text-muted">
              {status === undefined
                ? ''
                : status.command !== null
                  ? `This computer runs anvil-web ${status.installed} with anvil-robotics ${status.sdk}, installed some other way than uv tool, so this page cannot update it: ${status.command}.`
                  : `This computer runs anvil-web ${status.installed} with anvil-robotics ${status.sdk}. Updating restarts the web app, so the robot has to be down and nothing recording; the page reloads when it is done.`}
            </p>
          </div>
          {/* Whenever the page can update, not only once the backend's check found a newer release: the update asks
              PyPI itself, so it never waits on that check. */}
          {(status === undefined || status.command === null) && (
            <Button
              variant="primary"
              size="md"
              // Its place kept while the first answer comes, so the summary beside it does not move.
              className={status === undefined ? 'invisible' : undefined}
              disabled={status === undefined || updating || action.pending !== null}
              onClick={() => startUpdate(false)}
            >
              Update
            </Button>
          )}
        </div>
        {(status?.log.length ?? 0) > 0 && (
          <details open={updating}>
            <summary className="cursor-pointer text-sm text-muted">The last update&rsquo;s log</summary>
            <pre className="mt-2 max-h-60 overflow-auto rounded-sm bg-surface p-3 text-xs leading-5">
              {status?.log.join('\n')}
            </pre>
          </details>
        )}
      </Card>
      {settled && port.value !== undefined && <Port status={port.value} />}
      {settled && remote?.installed === true && (
        <Card className="gap-3">
          <div className="flex items-start justify-between gap-6">
            <div className="flex flex-col gap-1">
              <CardLabel>Remote support</CardLabel>
              <span className="text-[17px] font-semibold">
                {remote.enabled ? (remote.active ? 'On' : 'On, but not running') : 'Off'}
              </span>
              <p className="max-w-150 text-sm leading-5 text-muted">
                A private connection to Anvil, which only Anvil&rsquo;s support staff can use to reach this box. It sees
                nothing on your network and changes none of its settings. Off, Anvil cannot help remotely.
              </p>
            </div>
            <Switch
              checked={remote.enabled}
              disabled={action.pending !== null}
              onCheckedChange={(next) => setAsking({ support: next })}
              aria-label="Remote support"
            />
          </div>
        </Card>
      )}
      {settled && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-1 text-sm text-muted">
          <span>{betaSummary(beta, status?.installed)}</span>
          <Button
            variant="ghost"
            size="sm"
            disabled={action.pending !== null}
            onClick={() => void action.run('beta', async () => setBeta(await loadNewestBeta()))}
          >
            {action.pending === 'beta' ? 'Checking…' : 'Check for a beta'}
          </Button>
          {beta?.update_available === true && status?.command === null && (
            <Button
              variant="quiet"
              size="sm"
              disabled={updating || action.pending !== null}
              onClick={() => startUpdate(true)}
            >
              Update to the beta
            </Button>
          )}
        </div>
      )}
      <PasswordDialog
        open={asking !== null}
        title={
          asking === null
            ? ''
            : 'support' in asking
              ? `Turn remote support ${asking.support ? 'on' : 'off'}`
              : asking.betas
                ? 'Update to the beta'
                : 'Update'
        }
        description="This runs as root, so it takes your password on this computer. It is handed to sudo and kept nowhere."
        confirm={asking !== null && 'support' in asking ? (asking.support ? 'Turn on' : 'Turn off') : 'Update'}
        onSubmit={(password) =>
          asking !== null && 'support' in asking
            ? setSupport(asking.support, password)
            : update(password, asking?.betas ?? false)
        }
        onClose={() => setAsking(null)}
      />
      <ErrorNote error={software.error ?? support.error ?? action.error} />
    </div>
  )
}

/** What checking for a beta found, in a line; before it, what a beta is. */
function betaSummary(beta: Schemas['BetaRelease'] | null, installed: string | undefined): string {
  if (beta === null) return 'Betas are releases ahead of the final ones, to try what is coming. This checks for one.'
  if (!beta.update_available) return `Nothing newer than anvil-web ${installed ?? ''}, betas included.`
  if (beta.latest !== null && beta.latest !== installed)
    return `anvil-web ${beta.latest} is the newest, betas included.`
  return `anvil-robotics ${beta.sdk_latest} is the newest, betas included.`
}
