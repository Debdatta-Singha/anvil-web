import { Lock, Square } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { call, client, type RobotStatus, type Schemas } from '@/api/client'
import { useRobot } from '@/api/robot'
import { presetControl, type Control, type Mode, type Preset, type WorkcellWire } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { Spinner } from '@/components/ui/Spinner'
import { cn } from '@/lib/utils'
import { YourBuild } from '@/pages/setup/YourBuild'
import { useRobotRun } from '@/components/robotRunContext'
import { Button } from '@/components/ui/Button'

import { ArmMap } from './ArmMap'
import { armLinks, assignAndInfer, placedArms, savedEdits } from './armLinks'
import { ControlOptions, RobotOptions } from './ModePicker'
import { ProofOfLife } from './ProofOfLife'
import { armsAlive } from './armsAlive'
import { pickRobot } from './robotChoice'
import { sharedPresets, useModeChoice } from './useModeChoice'

type HardwareReport = Schemas['HardwareReport']

/** What the survey of the CAN ports came to: the report, and the robot and control it points at, if any. */
interface Probe {
  hardware: HardwareReport | null
  detected: { robot: string; control: Control | null; policy?: boolean } | null
}

/** The sim where no motor answers on any CAN port, the hardware where one does; `null` without a survey. */
function detectedSimOf(hardware: HardwareReport | null): boolean | null {
  if (!hardware?.interfaces) return null
  return !hardware.interfaces.some((link) => link.motors.length > 0)
}

/** The robot chosen, as its preset, beside every preset and every robot the survey found the buses could be. */
export interface Chosen {
  preset: Preset
  presets: Preset[]
  found: Mode[]
  /** Chooses the same robot built as `version` of its family. */
  pickVersion: (version: number) => void
}

/** What a host lays out around the editor: what to say first, the editor itself, the same wherever it shows, and its
 * save as the host words it. */
export interface EditorParts {
  lead: string
  /** Where it runs, the robot and its gripper, what it should look like, its arms as the hardware answers for them, and
   * how it is driven; greyed and not to be touched while the robot is active, saying why. */
  body: ReactNode
  save: {
    /** The choice is the saved workcell, ports and all. */
    unchanged: boolean
    checking: boolean
    /** The fit check failed, so saving is saving anyway. */
    failed: boolean
    /** A motor of an arm did not answer the fit check. */
    silent: boolean
    pending: boolean
    /** Nothing can be saved: the robot is up, nothing is chosen yet, or a save is under way. */
    blocked: boolean
    /** Saves the choice, unless it is the saved one, then tells the host; nothing when saving was refused. */
    run: () => void
    /** Saves the choice, unless it is the saved one, telling no one; whether it is saved now. */
    apply: () => Promise<boolean>
  }
}

/**
 * The robot, how it is driven and whether in the sim or on the hardware, pre-selected from what the survey of the CAN
 * ports detected, each arm on the port it was found on, checked against the hardware, and saved as the workcell with the
 * control as the driver offered first and the sim or the hardware as what Activate brings it up on.
 * `children` lays it out: the setup guide as a step, Settings as a card, the command center as a dialog. `onConverted`
 * is told an OpenYAM's arms were converted to the other mount, which saved the workcell.
 */
export function RobotEditor({
  robot,
  saved,
  mode,
  guideLink,
  onSaved,
  onConverted,
  children,
}: {
  robot: RobotStatus | undefined
  saved: WorkcellWire | null
  mode: Mode | null
  guideLink: boolean
  onSaved: () => void
  onConverted: () => void
  children: (parts: EditorParts) => ReactNode
}) {
  const robotDown = robot?.phase === 'down'
  // `undefined` while the survey runs; it holds the robot down and configures every bus, but moves nothing.
  const [probe, setProbe] = useState<Probe | undefined>(undefined)
  const [probeError, setProbeError] = useState<unknown>(null)
  // Bumped to read the ports again, for an arm plugged in or powered since.
  const [survey, setSurvey] = useState(0)
  const asked = useRef(false)

  useEffect(() => {
    if (asked.current || !robotDown) return
    asked.current = true
    Promise.all([call(client.GET('/api/v1/hardware')), sharedPresets()]).then(
      ([hardware, presets]) => setProbe({ hardware, detected: detectedMode(hardware, presets, mode) }),
      (refused: unknown) => {
        setProbeError(refused)
        setProbe({ hardware: null, detected: null })
      }
    )
  }, [robotDown, mode, survey])
  function reread() {
    asked.current = false
    setProbe(undefined)
    setProbeError(null)
    setSurvey((count) => count + 1)
  }
  // An active robot holds the buses, so nothing is surveyed and the saved mode stands.
  const shown = robot === undefined ? undefined : !robotDown && probe === undefined ? null : probe

  if (shown === undefined) {
    return children({
      lead: '',
      body: (
        <p className="flex items-center gap-2 text-muted">
          {robot === undefined ? (
            'Not connected to the robot’s computer: its CAN interfaces are read once it is back.'
          ) : (
            <>
              <Spinner className="size-4" />
              Reading the CAN interfaces…
            </>
          )}
        </p>
      ),
      save: {
        unchanged: false,
        checking: true,
        failed: false,
        silent: false,
        pending: false,
        blocked: true,
        run: () => {},
        apply: () => Promise.resolve(false),
      },
    })
  }
  return (
    <Choice
      probe={shown ?? { hardware: null, detected: null }}
      probeError={probeError}
      robot={robot}
      robotDown={robotDown}
      currentSim={robot?.sim === true}
      saved={saved}
      mode={mode}
      guideLink={guideLink}
      onSaved={onSaved}
      onConverted={onConverted}
      onReread={reread}
    >
      {children}
    </Choice>
  )
}

/** The saved mode where the survey found it among what the ports could be, else the first preset it found. */
function detectedMode(hardware: HardwareReport, presets: Preset[], saved: Mode | null) {
  const found = (hardware.presets ?? []).flatMap(
    (detected) => presets.find((preset) => preset.name === detected.name) ?? []
  )
  if (
    saved &&
    found.some((preset) => preset.mode.robot === saved.robot && preset.mode.control === presetControl(saved.control))
  ) {
    return { robot: saved.robot, control: saved.control, policy: saved.policy }
  }
  const first = found[0]
  return first ? { robot: first.mode.robot, control: first.mode.control } : null
}

function Choice({
  probe: { hardware, detected },
  probeError,
  robot,
  robotDown,
  currentSim,
  saved,
  mode,
  guideLink,
  onSaved,
  onConverted,
  onReread,
  children,
}: {
  probe: Probe
  probeError: unknown
  robot: RobotStatus | undefined
  robotDown: boolean
  currentSim: boolean
  saved: WorkcellWire | null
  mode: Mode | null
  guideLink: boolean
  onSaved: () => void
  onConverted: () => void
  onReread: () => void
  children: (parts: EditorParts) => ReactNode
}) {
  const detectedSim = detectedSimOf(hardware)
  const isSaved = (preset: Preset) =>
    mode !== null && preset.mode.robot === mode.robot && preset.mode.control === presetControl(mode.control)
  // Someone's choices of port, by preset and then arm; the saved workcell's are where it starts.
  const [edits, setEdits] = useState<Record<string, Record<string, string>>>({})
  const editsOf = (preset: Preset) =>
    edits[preset.name] ?? (saved && hardware && isSaved(preset) ? savedEdits(preset.name, saved, hardware) : {})
  const linksOf = (preset: Preset) => (hardware ? armLinks(preset.name, preset.wire, hardware, editsOf(preset)) : [])
  // The arms someone has put on their ports, by preset, and the port lit up to tell which arm it is.
  const [said, setSaid] = useState<Record<string, string[]>>({})
  const [lit, setLit] = useState<string | null>(null)
  const saidOf = (preset: Preset) => said[preset.name] ?? []
  const ports = (hardware?.interfaces ?? []).filter((port) => port.motors.length > 0).map((port) => port.interface)
  const choice = useModeChoice({
    current: mode,
    // With nothing on the ports and the hardware saved, there is most likely no headset either: the keyboard drives.
    initial:
      detected ?? (detectedSim === true && !currentSim ? { robot: mode?.robot ?? null, control: 'keyboard' } : mode),
    currentSim,
    // The sim chosen stays, as it can always run; the hardware chosen gives way to the sim where nothing answers.
    initialSim: currentSim || detectedSim === true,
    saved,
    robotDown,
    armsOf: hardware ? (preset) => placedArms(preset.wire, linksOf(preset), hardware) : undefined,
    // Held while a port is lit, whose motors the lighting holds; the check is of the arms as matched once it goes.
    heldFor: () => lit !== null,
  })
  const { presets, loadError, preset, unchanged, checking, failed, result, apply } = choice
  const links = preset ? linksOf(preset) : []
  const lives =
    !choice.sim && preset !== undefined && result !== undefined && 'report' in result
      ? armsAlive(preset.wire, result.report.findings)
      : null
  const silent = lives?.some((life) => life.silent.length > 0) ?? false
  // On the hardware, the arms are matched to the ports surveyed whatever the survey made of them: someone may change it.
  const mapped = preset !== undefined && hardware?.source === 'probe' && !choice.sim

  /** Puts `arm` on `port`, said by someone, and the last arm on the last port once only one of each is left. */
  function assignArm(chosen: Preset, arm: string, port: string) {
    const nextEdits = assignAndInfer(links, editsOf(chosen), saidOf(chosen), ports, arm, port)
    setEdits((all) => ({ ...all, [chosen.name]: nextEdits }))
    setSaid((all) => ({ ...all, [chosen.name]: [...saidOf(chosen).filter((name) => name !== arm), arm] }))
  }

  const saveChoice = async () => unchanged || (await choice.applyMode())
  async function run() {
    if (await saveChoice()) onSaved()
  }
  const found = (hardware?.presets ?? []).flatMap(
    (detectedPreset) => presets?.find((candidate) => candidate.name === detectedPreset.name)?.mode ?? []
  )
  const chosenMode = choice.robots.find((candidate) => candidate.robot === choice.chosenRobot)

  const lead = !robotDown
    ? ''
    : detected
      ? 'We read the CAN interfaces and pre-selected what we found. Change anything that looks wrong.'
      : detectedSim
        ? 'Nothing answers on the CAN interfaces, so the sim is pre-selected. Pick the robot to stand in it and how you will drive it.'
        : mode
          ? 'Nothing on the CAN interfaces made a robot we ship, so this is the robot and control saved on the robot’s computer. Change it if it looks wrong.'
          : 'Nothing on the CAN interfaces made a robot we ship. Pick the one you have and how you will drive it.'

  const chosen: Chosen | null =
    preset && presets
      ? {
          preset,
          presets,
          found,
          pickVersion: (version) => {
            const picked = pickRobot(choice.robots, chosenMode, { version }, undefined)
            if (picked) choice.setRobot(picked.robot)
          },
        }
      : null

  // One editor wherever it shows, in one order; while the robot is active, all of it greyed alike and out of reach.
  const body = (
    <>
      {!robotDown && <Locked />}
      <ErrorNote error={probeError} />
      <ErrorNote error={loadError} />
      {presets === null && loadError === null && (
        <p className="flex items-center gap-2 text-muted">
          <Spinner className="size-4" />
          Reading the presets…
        </p>
      )}
      {presets !== null && (
        <div inert={!robotDown} className={cn('flex flex-col gap-5', !robotDown && 'opacity-50')}>
          <RobotOptions choice={choice} detected={detected?.robot} detectedSim={detectedSim} />
          {chosen && <YourBuild chosen={chosen} robot={robot} apply={saveChoice} onConverted={onConverted} />}
          {mapped && hardware && (
            <ArmMap
              wire={preset.wire}
              links={links}
              hardware={hardware}
              lives={lives}
              checking={choice.checking}
              said={saidOf(preset)}
              lit={lit}
              onLit={setLit}
              onAssign={(arm, port) => assignArm(preset, arm, port)}
              onReread={onReread}
            />
          )}
          <ProofOfLife choice={choice} robotDown={robotDown} guideLink={guideLink} perArm={!mapped} />
          <ControlOptions choice={choice} />
          <ErrorNote error={apply.error} />
        </div>
      )}
    </>
  )

  return children({
    lead,
    body,
    save: {
      unchanged,
      checking,
      failed,
      silent,
      pending: apply.pending !== null,
      blocked: !preset || checking || choice.held || apply.pending !== null || (!unchanged && !robotDown),
      run: () => void run(),
      apply: saveChoice,
    },
  })
}

/**
 * Why the robot cannot be changed while it is active, and the way to deactivate it from here: while it runs it holds
 * the CAN interfaces and drives the arms this choice describes, so neither can be read or swapped under it.
 */
function Locked() {
  const robot = useRobot()
  const { stop, stopping } = useRobotRun()
  const phase = robot?.phase
  const canStop = phase === 'up' || phase === 'estopped' || phase === 'failed'
  return (
    <div className="flex flex-wrap items-center gap-4 rounded-md border border-warn bg-warn-bg px-4 py-3" role="status">
      <Lock className="size-5 shrink-0 text-warn" />
      <p className="min-w-0 flex-1 text-sm text-ink">
        <b>Locked while the robot is active.</b> A running robot holds the CAN interfaces and drives the arms chosen
        here, so they can&apos;t be read or changed under it. Deactivate it to change anything here.
      </p>
      <Button variant="dark" size="sm" disabled={!canStop || stopping} onClick={stop}>
        {stopping || phase === 'stopping' ? <Spinner /> : <Square className="size-4 fill-current" />}
        Deactivate
      </Button>
    </div>
  )
}

/** The editor's save, worded alike in the command center's dialog and in Settings. */
export function SaveButton({ save, className }: { save: EditorParts['save']; className?: string }) {
  return (
    <Button variant="dark" size="md" className={className} disabled={save.blocked || save.unchanged} onClick={save.run}>
      {save.pending && <Spinner />}
      {save.unchanged ? 'Saved' : save.checking ? 'Checking…' : save.failed || save.silent ? 'Save anyway' : 'Save'}
    </Button>
  )
}
