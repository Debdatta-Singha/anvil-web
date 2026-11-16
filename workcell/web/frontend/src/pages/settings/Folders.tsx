import { useState } from 'react'

import { useExperimental } from '@/api/experimental'
import { call, client } from '@/api/client'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { useAction } from '@/lib/useAction'
import { ExperimentalBadge } from '@/components/ui/ExperimentalBadge'

import { useLoaded } from '../robot-info/data'

type Preference = 'episodes_root' | 'lerobot_exports_root' | 'projects_root'

const loadPreferences = () => call(client.GET('/api/v1/preferences'))

/** Where the box keeps what the operator records, exports and makes: each folder, changed on its own. */
export function Folders() {
  const preferences = useLoaded(loadPreferences)
  const experimental = useExperimental()
  const saved = preferences.value

  return (
    <div className="flex flex-col gap-4">
      <Folder
        label="Episodes"
        preference="episodes_root"
        saved={saved?.episodes_root}
        onSaved={preferences.reload}
        about="Where each episode is recorded, a folder per session. Teleop and Data list what is in this folder: episodes already in the old one stay there."
      />
      {experimental.lerobot_export && (
        <Folder
          label="LeRobot exports"
          experimental
          preference="lerobot_exports_root"
          saved={saved?.lerobot_exports_root}
          onSaved={preferences.reload}
          about="Where the LeRobot datasets exported on the machine go, a folder each. Data lists what is in this folder."
        />
      )}
      <Folder
        label="Projects"
        preference="projects_root"
        saved={saved?.projects_root}
        onSaved={preferences.reload}
        about="Where a project made on the Developer page goes, a folder each. Projects already made stay where they are."
      />
      <ErrorNote error={preferences.error} />
    </div>
  )
}

/** One folder: where it is, and a path to move it to, which has to be a folder already on the box. */
function Folder({
  label,
  preference,
  saved,
  onSaved,
  about,
  experimental = false,
}: {
  label: string
  preference: Preference
  saved: string | undefined
  onSaved: () => void
  about: string
  /** The folder only an experimental feature uses, marked with the beaker. */
  experimental?: boolean
}) {
  const action = useAction()
  const [entered, setEntered] = useState<string | null>(null)
  const wanted = entered ?? saved ?? ''
  const changed = saved !== undefined && wanted.trim() !== '' && wanted.trim() !== saved

  const save = () =>
    action.run(preference, async () => {
      await call(client.PATCH('/api/v1/preferences', { body: { [preference]: wanted.trim() } }))
      setEntered(null)
      onSaved()
    })

  return (
    <Card className="gap-3">
      <div className="flex flex-col gap-1">
        <CardLabel className="flex items-center gap-1.5">
          {label}
          {experimental && <ExperimentalBadge />}
        </CardLabel>
        <span className="font-mono text-[17px] font-semibold break-all">{saved ?? '…'}</span>
        <p className="max-w-150 text-sm leading-5 text-muted">{about}</p>
      </div>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (changed) void save()
        }}
      >
        <input
          type="text"
          aria-label={`${label} folder`}
          value={wanted}
          onChange={(event) => setEntered(event.target.value)}
          disabled={saved === undefined}
          autoComplete="off"
          spellCheck={false}
          className="min-w-0 flex-1 rounded-sm border border-line-strong bg-card px-3.5 py-2.5 font-mono text-[15px] outline-none focus:border-ink"
        />
        <Button type="submit" variant="primary" size="md" disabled={!changed || action.pending !== null}>
          {action.pending === preference ? 'Saving…' : 'Save'}
        </Button>
      </form>
      <ErrorNote error={action.error} />
    </Card>
  )
}
