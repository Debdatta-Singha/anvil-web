import { errorText, type Schemas } from '@/api/client'
import { isProblem, summarize } from '@/api/findings'
import { drivenGripperOf, type WorkcellWire } from '@/api/workcell'
import { jointShort } from '@/pages/control/glance'
import { sentence } from '@/lib/utils'
import { armLabel } from '@/pages/robot-info/data'

type HardwareReport = Schemas['HardwareReport']
type Finding = Schemas['Finding']

/** What the operator sees of a check: green for nothing to do, amber for something to look at, or not answered yet.
 * Nothing here is red: a part missing while setting up is a reminder, never a wall. */
export type CheckState = 'pass' | 'warn' | 'running' | 'skipped'

/** What a check looked at, which its card draws an icon for. */
export type CheckKind = 'can' | 'arm' | 'rest' | 'cameras' | 'quest'

/** One thing a check found in its turn, a bus, a motor, a camera or a headset check, drawn as a chip. */
export interface Chip {
  label: string
  detail?: string
  state: CheckState
}

/**
 * One automatic check as the guide lists it: what was asked, what came back, each thing it looked at, the problems in
 * words and what to do when it failed.
 */
export interface CheckRow {
  id: string
  kind: CheckKind
  label: string
  call: string
  state: CheckState
  result: string
  chips?: Chip[]
  lines: string[]
  help?: string
}

// The headset's manager retries a failed startup check every 5 s (`QuestDeviceConfig.retry`) while it is held.
const HEADSET_RETRIES = 'Fix what the failed check says; the headset’s checks retry by themselves every few seconds.'

// What to do about an arm, by how much of it answered: its link not there or not opening, which also covers the CAN
// adapter itself missing, then no motor answering on it, then some motors not answering, which the chips name.
const NO_CAN = 'No CAN detected'
const plugIn = (label: string) =>
  `Plug the ${label.toLowerCase()}’s CAN in, power the robot’s computer off, then on again.`
const NO_MOTORS = 'No motor answered'
const POWER_ON =
  'Check the arm is powered on and its CAN cable is in at both ends, then re-run the checks. If it still fails, power ' +
  'the robot’s computer off, then on again.'
const GRIPPER = 'Check the gripper’s cable and that it is seated, then re-run the checks. The arm runs without it.'
const RESEAT =
  'Turn the robot off at its red switch, reseat the CAN cable at each motor named above and the arm’s cable at the ' +
  'robot’s computer, turn the robot back on, then re-run the checks.'

// A warning does not hold a run up, so it leaves nothing for the operator to do: only a problem is shown.
function worst(findings: Finding[]): CheckState {
  return findings.some((finding) => isProblem(finding.severity)) ? 'warn' : 'pass'
}

/** Each arm of the saved workcell by its readiness findings, then the rest of the workcell's problems. */
export function canRows(hardware: HardwareReport, wire: WorkcellWire | null): CheckRow[] {
  const report = hardware.report
  if (!report || !wire) {
    const result = 'No workcell saved: choose the robot and its control first, in Robot & control'
    return [{ id: 'workcell', kind: 'arm', label: 'Arms', call: 'check_readiness', state: 'warn', result, lines: [] }]
  }
  const claimed = new Set<Finding>()
  const rows = wire.robot.arms.map((arm): CheckRow => {
    const mine = report.findings.filter((finding) => finding.arm === arm.name)
    for (const finding of mine) claimed.add(finding)
    const row = {
      id: `arm:${arm.name}`,
      kind: 'arm' as const,
      label: armLabel(wire, arm.name),
      call: 'check_readiness',
    }
    const joints = new Map<string, Finding[]>()
    for (const finding of mine) {
      if (finding.joint !== null) joints.set(finding.joint, [...(joints.get(finding.joint) ?? []), finding])
    }
    const state = worst(mine)
    const silent = [...joints].filter(([, own]) => worst(own) === 'warn').map(([joint]) => joint)
    // An arm none of whose motors answered is one finding for its bus: with its link up, the motors are unpowered.
    const linkUp = mine.some((finding) => finding.joint === null && !isProblem(finding.severity))
    if (state === 'warn' && joints.size === 0 && !linkUp)
      return { ...row, state, result: NO_CAN, lines: [], help: plugIn(row.label) }
    if (state === 'warn' && silent.length === joints.size) {
      return { ...row, state, result: NO_MOTORS, lines: [], help: POWER_ON }
    }
    const gripper = drivenGripperOf(arm)?.joint.name
    const onlyGripper = silent.length > 0 && silent.every((joint) => joint === gripper)
    return {
      ...row,
      state,
      result:
        silent.length === 0
          ? `${joints.size}/${joints.size} motors answering`
          : onlyGripper
            ? 'No gripper answering'
            : `${joints.size - silent.length}/${joints.size} motors answering`,
      chips: [...joints].map(([joint, own]): Chip => ({ label: jointShort(joint), state: worst(own) })),
      // The chips say which motors did not answer; the lines only what else is wrong, gathered.
      lines: summarize(
        mine.filter(
          (finding) => isProblem(finding.severity) && !(finding.joint !== null && finding.severity === 'missing')
        )
      ),
      help: silent.length === 0 ? undefined : onlyGripper ? GRIPPER : RESEAT,
    }
  })
  // Warnings are the backend's to log, not the operator's to read: only what needs fixing is said.
  const restShown = report.findings.filter((finding) => !claimed.has(finding) && isProblem(finding.severity))
  if (restShown.length > 0) {
    rows.push({
      id: 'rest',
      kind: 'rest',
      label: 'The rest of the workcell',
      call: 'check_readiness',
      state: 'warn',
      result: `${restShown.length} ${restShown.length === 1 ? 'thing' : 'things'} to look at`,
      lines: summarize(restShown),
    })
  }
  return rows
}

/** The headset's row, as `GET /quest` last gave it while the step watches it; its stages are drawn under it. */
export function headsetRow(status: Schemas['HeadsetStatus'] | undefined, error: unknown): CheckRow {
  const row = { id: 'quest', kind: 'quest' as const, label: 'Meta Quest', call: 'GET /quest', lines: [] }
  if (error !== null) return { ...row, state: 'warn', result: 'Not checked', lines: [errorText(error)] }
  const checks = status?.checks ?? []
  if (checks.length === 0) return { ...row, state: 'running', result: 'Starting…' }
  const failed = checks.find((check) => check.outcome === 'failed')
  if (failed) return { ...row, state: 'warn', result: sentence(failed.message), help: HEADSET_RETRIES }
  const working = checks.find((check) => check.outcome === 'in_progress')
  if (working) return { ...row, state: 'running', result: working.message }
  if (!status?.ready) return { ...row, state: 'running', result: 'Checking…' }
  const low = checks.some((check) => check.outcome === 'warned')
  return { ...row, state: 'pass', result: low ? 'Ready, a battery is low' : 'Ready' }
}

/** How a row set reads in the guide's corner: still checking, all passed, or passed with reminders. */
export function summaryOf(rows: CheckRow[]): { done: boolean; text: string; anyWarn: boolean } {
  const counted = rows.filter((row) => row.state !== 'skipped')
  const running = counted.filter((row) => row.state === 'running').length
  const warned = counted.filter((row) => row.state === 'warn').length
  if (counted.length === 0) return { done: true, text: 'Nothing checked', anyWarn: false }
  if (running > 0) {
    return { done: false, text: `Checking ${counted.length - running + 1} of ${counted.length}…`, anyWarn: warned > 0 }
  }
  if (warned === 0) {
    return { done: true, text: counted.length === 1 ? 'Passed' : `All ${counted.length} passed`, anyWarn: false }
  }
  return { done: true, text: `${warned} ${warned === 1 ? 'reminder' : 'reminders'}`, anyWarn: true }
}
