import { LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { call, client, type RobotStatus, type Schemas } from '@/api/client'
import { presetControl, type Control, type Mode, type Preset, type WorkcellWire } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'

import { AssignArms } from './AssignArms'
import { armLinks, assign, confirmAssigned, needsAssigning, placedArms, savedEdits, setByHand } from './armLinks'
import { ModeOptions } from './ModePicker'
import { ProofOfLife } from './ProofOfLife'
import { armsAlive } from './armsAlive'
import { pickRobot } from './robotChoice'
import { sharedPresets, useModeChoice } from './useModeChoice'

type HardwareReport = Schemas['HardwareReport']

/** What the survey of the CAN ports came to: the report, and the robot and control it points at, if any. */
interface Probe {
  hardware: HardwareReport | null
  detected: { robot: string; control: Control } | null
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

/** What a host lays out around the editor: what to say first, the editor itself, the robot chosen, and its save as the
 * host words it. */
export interface EditorParts {
  lead: string
  body: ReactNode
  chosen: Chosen | null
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
 * `children` lays it out: the setup guide as a step, Settings as a card, the command center as a dialog.
 */
export function RobotEditor({
  robot,
  saved,
  mode,
  guideLink,
  onSaved,
  children,
}: {
  robot: RobotStatus | undefined
  saved: WorkcellWire | null
  mode: Mode | null
  guideLink: boolean
  onSaved: () => void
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
            'Not connected to the box: its CAN ports are read once it is back.'
          ) : (
            <>
              <LoaderCircle className="size-4 animate-spin" />
              Reading the CAN ports…
            </>
          )}
        </p>
      ),
      chosen: null,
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
      robotDown={robotDown}
      currentSim={robot?.sim === true}
      saved={saved}
      mode={mode}
      guideLink={guideLink}
      onSaved={onSaved}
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
    return { robot: saved.robot, control: saved.control, remote: saved.remote }
  }
  const first = found[0]
  return first ? { robot: first.mode.robot, control: first.mode.control } : null
}

function Choice({
  probe: { hardware, detected },
  probeError,
  robotDown,
  currentSim,
  saved,
  mode,
  guideLink,
  onSaved,
  onReread,
  children,
}: {
  probe: Probe
  probeError: unknown
  robotDown: boolean
  currentSim: boolean
  saved: WorkcellWire | null
  mode: Mode | null
  guideLink: boolean
  onSaved: () => void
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
  // The arms someone has said are on their ports, by preset, where the drives do not say; and the port lit up. An arm
  // the saved workcell set on a port by hand is said already.
  const [confirmed, setConfirmed] = useState<Record<string, string[]>>({})
  const [lit, setLit] = useState<string | null>(null)
  const confirmedOf = (preset: Preset) =>
    confirmed[preset.name] ?? (saved && hardware && isSaved(preset) ? setByHand(saved, hardware) : [])
  const assigningOf = (preset: Preset) =>
    hardware?.source === 'probe' && needsAssigning(armLinks(preset.name, preset.wire, hardware, {}))
  const answering = (hardware?.interfaces ?? []).filter((port) => port.motors.length > 0).length
  const saidOf = (preset: Preset) => {
    const said = confirmedOf(preset)
    return preset.wire.robot.arms.every((arm) => said.includes(arm.name))
  }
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
    // Held for someone to say where each arm is, unless too few ports answer for that, when the check says which.
    heldFor: (preset) =>
      assigningOf(preset) && answering >= preset.wire.robot.arms.length && (!saidOf(preset) || lit !== null),
  })
  const { presets, loadError, preset, unchanged, checking, failed, result, apply } = choice
  const links = preset ? linksOf(preset) : []
  const assigning = preset !== undefined && assigningOf(preset)
  const silent =
    !choice.sim &&
    preset !== undefined &&
    result !== undefined &&
    'report' in result &&
    armsAlive(preset.wire, result.report.findings).some((life) => life.silent.length > 0)

  /** Puts `arm` on `link`, said by someone; whether every arm is said now. */
  function assignSide(chosen: Preset, arm: string, link: string): boolean {
    if (!hardware) return false
    const nextEdits = assign(links, editsOf(chosen), arm, link)
    const next = armLinks(chosen.name, chosen.wire, hardware, nextEdits)
    const said = confirmAssigned(confirmedOf(chosen), links, next, arm)
    setEdits((all) => ({ ...all, [chosen.name]: nextEdits }))
    setConfirmed((all) => ({ ...all, [chosen.name]: said }))
    return chosen.wire.robot.arms.every((found) => said.includes(found.name))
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
    ? 'The robot is active, so the CAN ports were not read and its mode cannot change. Deactivate it on the command center to change it.'
    : detected
      ? 'We read the CAN ports and pre-selected what we found. Change anything that looks wrong.'
      : detectedSim
        ? 'Nothing answers on the CAN ports, so the sim is pre-selected. Pick the robot to stand in it and how you will drive it.'
        : mode
          ? 'Nothing on the CAN ports made a robot we ship, so this is the mode saved on the box. Change it if it looks wrong.'
          : 'Nothing on the CAN ports made a robot we ship. Pick the one you have and how you will drive it.'

  const body = (
    <>
      <ErrorNote error={probeError} />
      <ErrorNote error={loadError} />
      {presets === null && loadError === null && (
        <p className="flex items-center gap-2 text-muted">
          <LoaderCircle className="size-4 animate-spin" />
          Reading the presets…
        </p>
      )}
      {presets !== null && (
        <>
          <ModeOptions
            choice={choice}
            detected={detected?.robot}
            detectedSim={detectedSim}
            disabled={!robotDown}
            found={found}
          />
          {preset && hardware?.source === 'probe' && assigning && !choice.sim && (
            <AssignArms
              wire={preset.wire}
              links={links}
              hardware={hardware}
              confirmed={confirmedOf(preset)}
              lit={lit}
              onLit={setLit}
              onAssign={(arm, link) => assignSide(preset, arm, link)}
              onLooksRight={() =>
                setConfirmed((all) => ({ ...all, [preset.name]: preset.wire.robot.arms.map((arm) => arm.name) }))
              }
              onReread={onReread}
            />
          )}
          <ProofOfLife choice={choice} robotDown={robotDown} guideLink={guideLink} />
          <p className="text-[13px] text-muted">
            Saving makes the <span className="font-mono">{preset?.name ?? '—'}</span> preset the workcell, keeping its
            cameras and any external gripper. Tuning saved into the workcell and a swap of the arms&apos; ports go back
            to the preset&apos;s.
          </p>
          <ErrorNote error={apply.error} />
        </>
      )}
    </>
  )

  return children({
    lead,
    body,
    chosen:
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
        : null,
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
