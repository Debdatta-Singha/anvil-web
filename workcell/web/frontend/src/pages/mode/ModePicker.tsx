import {
  arrangementLabel,
  CONTROLS,
  familyLabel,
  mountLabel,
  OPENYAM_MOUNTS,
  REMOTE_CONTROLLERS,
  SOURCES,
  versionLabel,
  type Mode,
} from '@/api/workcell'
import { cn } from '@/lib/utils'

import { levels, pickRobot, type RobotChange } from './robotChoice'
import type { ModeChoice } from './useModeChoice'

function optionClass(selected: boolean) {
  return cn(
    'flex min-h-19 cursor-pointer flex-col gap-1 rounded-md border-2 px-4 py-3 text-left disabled:cursor-not-allowed disabled:opacity-40',
    selected ? 'border-ink bg-card' : 'border-surface bg-surface hover:border-line-strong'
  )
}

/** Whether Activate brings the robot up in the sim or on the hardware, the robots the presets cover, by family and then
 * its version and arrangement, and the controls each is driven by; what was `detected` on the buses tagged at each
 * level, and `detectedSim` the sim where no motor answered, the hardware where one did, `null` unread. `found` is every
 * robot the buses could be; a family whose versions are mounts says the one they were found as, where they tell one.
 * Nothing can be picked while `disabled`. */
export function ModeOptions({
  choice,
  detected,
  detectedSim = null,
  found: foundModes = [],
  disabled = false,
}: {
  choice: ModeChoice
  detected?: string | null
  detectedSim?: boolean | null
  found?: Mode[]
  disabled?: boolean
}) {
  const { robots, chosenRobot, setRobot, control, setControl, remote, setRemote, sim, setSim, presetOf } = choice
  const { scenes, scene, setScene } = choice
  const chosen = robots.find((robot) => robot.robot === chosenRobot)
  const found = robots.find((robot) => robot.robot === detected)
  return (
    <>
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-muted">Runs on</h3>
        <div className="grid grid-cols-2 gap-2.5">
          {SOURCES.map((option) => (
            <button
              key={option.label}
              type="button"
              aria-pressed={option.sim === sim}
              disabled={disabled}
              className={optionClass(option.sim === sim)}
              onClick={() => setSim(option.sim)}
            >
              <span className="flex items-center gap-2 text-[17px] font-semibold">
                {option.label}
                {option.sim === detectedSim && (
                  <span
                    className="size-1.5 rounded-full bg-accent"
                    title={option.sim ? 'Nothing answers on CAN' : 'Motors answer on CAN'}
                  />
                )}
              </span>
              <span className="text-[13px] text-muted">{option.description}</span>
            </button>
          ))}
        </div>
      </section>
      {sim && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-muted">
            <label htmlFor="sim-scene">Scene</label>
          </h3>
          <div className="flex items-center gap-3">
            <select
              id="sim-scene"
              value={scene ?? ''}
              disabled={disabled}
              onChange={(event) => setScene(event.target.value === '' ? null : event.target.value)}
              className="h-11 w-56 shrink-0 cursor-pointer rounded-md border-2 border-surface bg-surface px-3 text-[15px] font-semibold hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-40"
            >
              {[null, ...sceneOrder(scenes)].map((name) => (
                <option key={name ?? 'stand'} value={name ?? ''}>
                  {sceneCopy(name).label}
                </option>
              ))}
            </select>
            <span className="text-[13px] text-muted">{sceneCopy(scene).description}</span>
          </div>
        </section>
      )}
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
            const foundVersions = [
              ...new Set(foundModes.filter((mode) => mode.family === name).map((mode) => mode.version)),
            ]
            const mounted = foundVersions.length === 1 ? mountLabel(name, foundVersions[0] ?? 0) : null
            const arrangements = levels(
              family.filter((robot) => robot.version === shown.version),
              (robot) => robot.followers
            )
            return (
              <div
                key={name}
                className={cn(optionClass(selected), 'relative justify-between gap-3', disabled && 'opacity-40')}
              >
                <button
                  type="button"
                  aria-pressed={selected}
                  aria-label={familyLabel(name)}
                  disabled={disabled}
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
                    {versions.length > 1 && mounted !== null && (
                      <span className="flex h-8 items-center text-[13px] text-muted">
                        Detected: mounted {mounted.toLowerCase()}
                      </span>
                    )}
                    {versions.length > 1 && mounted === null && (
                      <Chips
                        label={`${familyLabel(name)} version`}
                        selected={selected}
                        options={versions.map((version) => ({
                          id: version,
                          label: chipLabel(name, version),
                          detected: found?.family === name && found.version === version,
                        }))}
                        chosen={shown.version}
                        disabled={disabled}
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
                        disabled={disabled}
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
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-muted">Control</h3>
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {CONTROLS.map((option) => {
            const exists = presetOf(chosenRobot, option.id) !== undefined
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={option.id === control}
                disabled={!exists || disabled}
                title={exists ? undefined : 'No preset drives this robot this way'}
                className={optionClass(option.id === control)}
                onClick={() => setControl(option.id)}
              >
                <span className="text-[17px] font-semibold">{option.label}</span>
                <span className="text-[13px] text-muted">
                  {exists ? option.description : 'No preset drives this robot this way'}
                </span>
              </button>
            )
          })}
        </div>
      </section>
      {control === 'remote' && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-muted">What the program sends</h3>
          <p className="text-[13px] text-muted">
            Your program sends these to the box over HTTP. <b>How to send</b>, under the record button, shows the
            address, each command&rsquo;s shape and a Python example.
          </p>
          <div className="grid grid-cols-3 gap-2.5">
            {REMOTE_CONTROLLERS.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={option.id === remote}
                disabled={disabled}
                className={optionClass(option.id === remote)}
                onClick={() => setRemote(option.id)}
              >
                <span className="text-[17px] font-semibold">{option.label}</span>
                <span className="text-[13px] text-muted">{option.description}</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </>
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

/** A version as its chip says it: by its mount, in a word, where the family's versions are mounts. */
function chipLabel(family: string, version: number): string {
  const mount = mountLabel(family, version) && OPENYAM_MOUNTS.find((found) => found.version === version)
  return mount ? mount.id.charAt(0).toUpperCase() + mount.id.slice(1) : versionLabel(family, version)
}

/** One level of a robot card's choice as a compact segmented control, sized to its options; a dot marks the one the
 *  buses detected. On a card not chosen, a click chooses that family with it. */
function Chips({
  label,
  selected,
  options,
  chosen,
  disabled,
  onChoose,
}: {
  label: string
  selected: boolean
  options: { id: number; label: string; detected: boolean }[]
  chosen: number
  disabled: boolean
  onChoose: (id: number) => void
}) {
  return (
    <span
      role="group"
      aria-label={label}
      className={cn('inline-flex gap-0.5 rounded-[9px] p-0.5', selected ? 'bg-surface' : 'bg-line/60')}
    >
      {options.map((option) => {
        const on = option.id === chosen
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={selected && on}
            disabled={disabled}
            onClick={() => onChoose(option.id)}
            title={option.detected ? 'Detected on CAN' : undefined}
            className={cn(
              'flex h-7 cursor-pointer items-center gap-1.5 rounded-[7px] px-2.5 text-[13px] whitespace-nowrap disabled:cursor-not-allowed',
              on
                ? 'bg-card font-semibold text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08),0_0_0_0.5px_rgb(0_0_0/0.05)]'
                : 'font-medium text-muted hover:text-ink'
            )}
          >
            {option.label}
            {option.detected && <span className="size-1.5 rounded-full bg-accent" />}
          </button>
        )
      })}
    </span>
  )
}
