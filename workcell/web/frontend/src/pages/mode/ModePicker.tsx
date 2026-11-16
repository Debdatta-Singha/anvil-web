import { CircleHelp } from 'lucide-react'
import type { ReactNode } from 'react'

import {
  arrangementLabel,
  CONTROLS,
  familyLabel,
  OPENYAM_MOUNTS,
  REMOTE_CONTROLLERS,
  SOURCES,
  versionLabel,
} from '@/api/workcell'
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/Dialog'
import { cn } from '@/lib/utils'
import { RemoteInstructions, SENDING } from '@/pages/control/RemoteHelp'

import { levels, pickRobot, type RobotChange } from './robotChoice'
import type { ModeChoice } from './useModeChoice'

function optionClass(selected: boolean) {
  return cn(
    'flex min-h-19 cursor-pointer flex-col gap-1 rounded-md border-2 px-4 py-3 text-left disabled:cursor-not-allowed disabled:opacity-40',
    selected ? 'border-ink bg-card' : 'border-surface bg-surface hover:border-line-strong'
  )
}

/** Whether Activate brings the robot up in the sim, in which scene, or on the hardware, and the robots the presets
 * cover, by family and then its version and arrangement. What the buses `detected` is pre-selected and marked at each
 * level, and `detectedSim` the sim where no motor answered, the hardware where one did, `null` unread; every level stays
 * the operator's to change. */
export function RobotOptions({
  choice,
  detected,
  detectedSim = null,
}: {
  choice: ModeChoice
  detected?: string | null
  detectedSim?: boolean | null
}) {
  const { robots, chosenRobot, setRobot, control, sim, setSim, presetOf } = choice
  const chosen = robots.find((robot) => robot.robot === chosenRobot)
  const found = robots.find((robot) => robot.robot === detected)
  return (
    <>
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-muted">Runs on</h3>
        <div className="grid grid-cols-2 gap-2.5">
          {SOURCES.map((option) => (
            <div key={option.label} className={cn(optionClass(option.sim === sim), 'relative')}>
              <button
                type="button"
                aria-pressed={option.sim === sim}
                aria-label={option.label}
                className="absolute inset-0 cursor-pointer rounded-md disabled:cursor-not-allowed"
                onClick={() => setSim(option.sim)}
              />
              <span className="pointer-events-none flex items-center gap-2 text-[17px] font-semibold">
                {option.label}
                {option.sim === detectedSim && (
                  <span
                    className="size-1.5 rounded-full bg-accent"
                    title={option.sim ? 'Nothing answers on CAN' : 'Motors answer on CAN'}
                  />
                )}
              </span>
              <span className="pointer-events-none text-[13px] text-muted">{option.description}</span>
              {option.sim && <SceneSelect choice={choice} />}
            </div>
          ))}
        </div>
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-muted">Robot</h3>
        <div className="grid grid-cols-2 gap-2.5">
          {[...new Set(robots.map((robot) => robot.family))].map((name) => {
            const selected = name === chosen?.family
            // The robot this card stands for: the chosen one, else where choosing the family would land.
            const shown = selected ? chosen : pickRobot(robots, chosen, { family: name }, found)
            if (!shown) return null
            const family = robots.filter((robot) => robot.family === name)
            const pick = (change: RobotChange) => {
              const picked = pickRobot(robots, shown, change, found)
              if (picked) setRobot(picked.robot)
            }
            const versions = levels(family, (robot) => robot.version)
            const arrangements = levels(
              family.filter((robot) => robot.version === shown.version),
              (robot) => robot.followers
            )
            return (
              <div key={name} className={cn(optionClass(selected), 'relative justify-between gap-3')}>
                <button
                  type="button"
                  aria-pressed={selected}
                  aria-label={familyLabel(name)}
                  className="absolute inset-0 cursor-pointer rounded-md disabled:cursor-not-allowed"
                  onClick={() => setRobot(shown.robot)}
                />
                <span className="pointer-events-none flex flex-col gap-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-[17px] font-semibold">{familyLabel(name)}</span>
                    {name === found?.family && (
                      <span className="rounded-[6px] bg-ink px-2 py-0.5 text-xs font-semibold text-white">
                        Detected on CAN
                      </span>
                    )}
                  </span>
                  <span className="text-[13px] text-muted">
                    {(presetOf(shown.robot, control) ?? presetOf(shown.robot, 'quest'))?.mode.robotDescription ??
                      shown.robotDescription}
                  </span>
                </span>
                {(versions.length > 1 || arrangements.length > 1) && (
                  <span className="relative flex flex-wrap gap-2">
                    {versions.length > 1 && (
                      <Chips
                        label={`${familyLabel(name)} version`}
                        caption={name === 'openyam' ? 'Base plate' : undefined}
                        captionTitle="Mount the base plate whichever way suits your table, then pick that here"
                        selected={selected}
                        options={versions.map((version) => ({
                          id: version,
                          ...chipLabel(name, version),
                          detected: found?.family === name && found.version === version,
                        }))}
                        chosen={shown.version}
                        onChoose={(version) => pick({ version })}
                      />
                    )}
                    {arrangements.length > 1 && (
                      <Chips
                        label={`${familyLabel(name)} arms`}
                        selected={selected}
                        options={arrangements.map((followers) => ({
                          id: followers,
                          label: arrangementLabel(followers),
                          detected:
                            found?.family === name && found.version === shown.version && found.followers === followers,
                        }))}
                        chosen={shown.followers}
                        onChoose={(followers) => pick({ followers })}
                      />
                    )}
                  </span>
                )}
              </div>
            )
          })}
        </div>
      </section>
      <GripperOptions choice={choice} />
    </>
  )
}

/**
 * What the followers end in: the gripper they ship with, as nearly everyone keeps, or the customer's own, a dexterous
 * hand say, which their code drives and the robot then drives no gripper for, so none is ever missing.
 */
function GripperOptions({ choice }: { choice: ModeChoice }) {
  const { chosenRobot, control, presetOf, externalGripper, setExternalGripper } = choice
  const shipped = (presetOf(chosenRobot, control) ?? presetOf(chosenRobot, 'quest'))?.wire.robot.arms.find(
    (arm) => arm.role === 'follower'
  )?.description.gripper as { family?: string } | undefined
  const options = [
    {
      external: false,
      label: shipped?.family === 'anvil-gripper' ? 'Anvil gripper' : 'Standard gripper',
      description: 'The gripper the arms ship with',
    },
    {
      external: true,
      label: 'External',
      description: 'Your own end effector, a dexterous hand for example, driven by your code',
    },
  ]
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-muted">Gripper</h3>
      <div className="grid grid-cols-2 gap-2.5">
        {options.map((option) => (
          <button
            key={option.label}
            type="button"
            aria-pressed={option.external === externalGripper}
            className={cn(optionClass(option.external === externalGripper), 'min-h-0 py-2.5')}
            onClick={() => setExternalGripper(option.external)}
          >
            <span className="text-[15px] font-semibold">{option.label}</span>
            <span className="text-[13px] text-muted">{option.description}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

/** The sim's scene, in the Sim card: choosing one chooses the sim too. */
function SceneSelect({ choice }: { choice: ModeChoice }) {
  const { scenes, scene, setScene, setSim } = choice
  return (
    <span className="relative mt-1.5 flex flex-col gap-1">
      <select
        aria-label="Scene"
        value={scene ?? ''}
        onChange={(event) => {
          setSim(true)
          setScene(event.target.value === '' ? null : event.target.value)
        }}
        className="h-10 cursor-pointer rounded-md border border-line-strong bg-card px-2.5 text-[15px] font-semibold disabled:cursor-not-allowed"
      >
        {[null, ...sceneOrder(scenes)].map((name) => (
          <option key={name ?? 'stand'} value={name ?? ''}>
            Scene: {sceneCopy(name).label}
          </option>
        ))}
      </select>
      <span className="pointer-events-none text-[13px] text-muted">{sceneCopy(scene).description}</span>
    </span>
  )
}

/** How the robot is driven, each control a card; a policy's card says how to send its commands, and chooses which
 * controller they command. */
export function ControlOptions({ choice }: { choice: ModeChoice }) {
  const { chosenRobot, control, setControl, presetOf } = choice
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-muted">Control</h3>
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {CONTROLS.map((option) => {
          const exists = presetOf(chosenRobot, option.id) !== undefined
          return (
            <div key={option.id} className="relative grid">
              <button
                type="button"
                aria-pressed={option.id === control}
                disabled={!exists}
                title={exists ? undefined : 'No preset drives this robot this way'}
                className={cn(optionClass(option.id === control), option.id === 'remote' && 'pr-10')}
                onClick={() => setControl(option.id)}
              >
                <span className="text-[17px] font-semibold">{option.label}</span>
                <span className="text-[13px] text-muted">
                  {exists ? option.description : 'No preset drives this robot this way'}
                </span>
              </button>
              {option.id === 'remote' && exists && <PolicyHelp choice={choice} />}
            </div>
          )
        })}
      </div>
    </section>
  )
}

/** How to deploy a policy, from a question mark on its card: the controller its commands drive, chosen here, and how
 * to send them. */
function PolicyHelp({ choice }: { choice: ModeChoice }) {
  const { remote, setRemote, setControl } = choice
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label="How to deploy a policy"
          title="How to deploy a policy"
          className="absolute top-2 right-2 flex size-8 cursor-pointer items-center justify-center rounded-sm text-muted hover:bg-surface-2 hover:text-ink"
        >
          <CircleHelp className="size-4.5" />
        </button>
      </DialogTrigger>
      <DialogContent title="Deploying a policy" description={SENDING} className="max-w-160">
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-muted">What your program commands</h3>
          <div className="grid grid-cols-3 gap-2.5">
            {REMOTE_CONTROLLERS.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={option.id === remote}
                className={optionClass(option.id === remote)}
                onClick={() => {
                  setControl('remote')
                  setRemote(option.id)
                }}
              >
                <span className="text-[15px] font-semibold">{option.label}</span>
                <span className="text-[13px] text-muted">{option.description}</span>
              </button>
            ))}
          </div>
        </section>
        <RemoteInstructions controller={remote} />
        <span className="text-[14px] text-muted">
          Once the robot is active, there is more guidance in the Command Center, under the record button.
        </span>
      </DialogContent>
    </Dialog>
  )
}

/** How an OpenYAM's base plate sits against the table edge, the line under it, seen from above. */
function MountGlyph({ along }: { along: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 16 14" className="size-3.5 shrink-0">
      <line x1="1" y1="13" x2="15" y2="13" stroke="currentColor" strokeWidth="1.5" />
      {along ? (
        <rect x="2.5" y="7.5" width="11" height="4" rx="0.5" fill="currentColor" />
      ) : (
        <rect x="6" y="1" width="4" height="10.5" rx="0.5" fill="currentColor" />
      )}
    </svg>
  )
}

// What each of the sim's scenes is called and holds, by its name; `null` is the robot's stand alone.
const SCENES: Record<string, { label: string; description: string }> = {
  stand: { label: 'Just the stand', description: 'The robot on its stand, the ground around it' },
  workbench: { label: 'Workbench', description: 'A Devbox 2.0, a leader handle and two cameras to push and pick' },
  fruit_bowl: { label: 'Fruit bowl', description: 'Fruit in a bowl and a cutting board, to pick and place' },
  table: { label: 'Table', description: 'Three blocks on a table, the robot on the ground' },
  two_tables: { label: 'Two tables', description: 'A block to carry across a gap' },
  empty: { label: 'Empty', description: 'The robot on the ground, nothing else' },
}

/** The scenes with props first, then the rest in the order the sim lists them. */
function sceneOrder(scenes: string[]): string[] {
  const first = ['workbench', 'fruit_bowl'].filter((name) => scenes.includes(name))
  return [...first, ...scenes.filter((name) => !first.includes(name))]
}

/** A scene as its card says it; one this page knows nothing of is named as the sim names it. */
function sceneCopy(name: string | null): { label: string; description?: string } {
  const known = SCENES[name ?? 'stand']
  if (known) return known
  const words = (name ?? '').replaceAll('_', ' ')
  return { label: words.charAt(0).toUpperCase() + words.slice(1) }
}

/** A version as its chip says it: by its mount, in a word and a picture, where the family's versions are mounts. */
function chipLabel(family: string, version: number): { label: string; icon?: ReactNode } {
  const mount = family === 'openyam' ? OPENYAM_MOUNTS.find((found) => found.version === version) : undefined
  return mount
    ? { label: mount.short, icon: <MountGlyph along={mount.id === 'parallel'} /> }
    : { label: versionLabel(family, version) ?? String(version) }
}

/** One level of a robot card's choice as a compact segmented control, sized to its options; a dot marks the one the
 *  buses detected. On a card not chosen, a click chooses that family with it. */
function Chips({
  label,
  caption,
  captionTitle,
  selected,
  options,
  chosen,
  onChoose,
}: {
  label: string
  /** What the options choose, said before them where their own words leave it unclear. */
  caption?: string
  captionTitle?: string
  selected: boolean
  options: { id: number; label: string; icon?: ReactNode; detected: boolean }[]
  chosen: number
  onChoose: (id: number) => void
}) {
  return (
    <span
      role="group"
      aria-label={label}
      className={cn('inline-flex gap-0.5 rounded-[9px] p-0.5', selected ? 'bg-surface' : 'bg-line/60')}
    >
      {caption !== undefined && (
        <span title={captionTitle} className="flex items-center pr-1.5 pl-2 text-[13px] font-medium text-muted">
          {caption}
        </span>
      )}
      {options.map((option) => {
        const on = option.id === chosen
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={selected && on}
            onClick={() => onChoose(option.id)}
            title={option.detected ? 'Detected on CAN' : undefined}
            className={cn(
              'flex h-7 cursor-pointer items-center gap-1.5 rounded-[7px] px-2.5 text-[13px] whitespace-nowrap disabled:cursor-not-allowed',
              on
                ? 'bg-card font-semibold text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08),0_0_0_0.5px_rgb(0_0_0/0.05)]'
                : 'font-medium text-muted hover:text-ink'
            )}
          >
            {option.icon}
            {option.label}
            {option.detected && <span className="size-1.5 rounded-full bg-accent" />}
          </button>
        )
      })}
    </span>
  )
}
