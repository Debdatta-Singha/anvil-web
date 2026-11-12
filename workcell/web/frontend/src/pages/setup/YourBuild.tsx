import { RotateCw } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'

import type { RobotStatus } from '@/api/client'
import { familyLabel, OPENYAM_MOUNTS, versionLabel } from '@/api/workcell'
import { Button } from '@/components/ui/Button'
import { Dialog, DialogContent } from '@/components/ui/Dialog'
import { cn } from '@/lib/utils'
import type { Chosen } from '@/pages/mode/RobotEditor'

import { MOUNT_STEPS } from './assembly'
import { MountDialog } from './MountDialog'
import { presetAs } from './presetAs'

const RobotPreview = lazy(() => import('./RobotPreview'))

/**
 * The robot chosen, standing on its table, for the operator to hold theirs against: an OpenYAM with the base orientation
 * its motors say and a way to change it; a family whose versions look apart with each to compare.
 */
export function YourBuild({
  chosen,
  robot,
  apply,
  onConverted,
}: {
  chosen: Chosen
  robot: RobotStatus | undefined
  apply: () => Promise<boolean>
  onConverted: () => void
}) {
  const [open, setOpen] = useState(false)
  const { mode } = chosen.preset
  const foundVersions = [
    ...new Set(chosen.found.filter((found) => found.family === mode.family).map((found) => found.version)),
  ]
  const detected = foundVersions.length === 1 ? (foundVersions[0] ?? null) : null
  const versions = [
    ...new Set(
      chosen.presets.filter((preset) => preset.mode.family === mode.family).map((preset) => preset.mode.version)
    ),
  ].sort()
  const mount = mode.family === 'openyam' ? OPENYAM_MOUNTS.find((found) => found.version === mode.version) : undefined
  const named = `${familyLabel(mode.family)} ${versionLabel(mode.family, mode.version)}`

  return (
    <section
      className="grid grid-cols-1 gap-4 rounded-lg border border-line p-4 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
      data-testid="your-build"
    >
      <Suspense fallback={<div className="h-56" />}>
        <RobotPreview
          name={chosen.preset.name}
          wire={chosen.preset.wire}
          above={mount !== undefined}
          className="h-56"
        />
      </Suspense>
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-muted">What yours should look like</h3>
        <p className="text-lg leading-7 font-semibold">{mount ? MOUNT_STEPS[mount.id].title : named}</p>
        <p className="text-[15px] leading-6 text-ink-2">
          {mount
            ? detected === mode.version
              ? 'Your arm’s motors say it is built this way. Check yours stands as shown, its base plate against the dark table edge.'
              : 'Your arm’s motors do not say which way it was built. Check yours against the picture, and change it if it stands the other way.'
            : detected === mode.version
              ? 'Detected on CAN. Check yours looks like this.'
              : 'Check yours looks like this.'}
        </p>
        {mount ? (
          <Button variant="dark" className="mt-auto self-start" onClick={() => setOpen(true)}>
            <RotateCw className="size-4" />
            Change base orientation
          </Button>
        ) : (
          versions.length > 1 && (
            <Button variant="quiet" className="mt-auto self-start" onClick={() => setOpen(true)}>
              Compare versions
            </Button>
          )
        )}
      </div>
      {mount && open && (
        <MountDialog
          chosen={chosen}
          detected={detected}
          robot={robot}
          open
          apply={apply}
          onOpenChange={setOpen}
          onConverted={onConverted}
        />
      )}
      {!mount && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent
            title={`${familyLabel(mode.family)} versions`}
            description="Pick the one that looks like yours."
            className="max-w-4xl"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {versions.map((version) => {
                const preset = presetAs(
                  chosen.presets,
                  mode.family,
                  version,
                  mode.followers,
                  chosen.preset.shape.leaders
                )
                return (
                  <button
                    key={version}
                    type="button"
                    aria-pressed={version === mode.version}
                    onClick={() => {
                      chosen.pickVersion(version)
                      setOpen(false)
                    }}
                    className={cn(
                      'flex cursor-pointer flex-col gap-2 rounded-md border-2 p-2 text-left',
                      version === mode.version
                        ? 'border-ink bg-card'
                        : 'border-surface bg-surface hover:border-line-strong'
                    )}
                  >
                    <Suspense fallback={<div className="h-56" />}>
                      {preset && (
                        <RobotPreview name={preset.name} wire={preset.wire} className="pointer-events-none h-56" />
                      )}
                    </Suspense>
                    <span className="flex items-center gap-2 px-2 pb-1">
                      <span className="font-semibold">
                        {familyLabel(mode.family)} {versionLabel(mode.family, version)}
                      </span>
                      {foundVersions.includes(version) && (
                        <span className="rounded-[5px] bg-ink px-1.5 py-0.5 text-[11px] font-semibold text-white">
                          Detected on CAN
                        </span>
                      )}
                    </span>
                  </button>
                )
              })}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </section>
  )
}
