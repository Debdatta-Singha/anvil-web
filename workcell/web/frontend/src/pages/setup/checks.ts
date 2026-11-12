import { errorText, type Schemas } from '@/api/client'
import { isProblem } from '@/api/findings'
import type { WorkcellWire } from '@/api/workcell'
import { jointShort } from '@/pages/control/glance'
import { armLabel } from '@/pages/robot-info/data'

type HardwareReport = Schemas['HardwareReport']
type Finding = Schemas['Finding']

/** What the operator sees of a check: green for nothing to do, red for something to fix, or not answered yet. */
export type CheckState = 'pass' | 'fail' | 'running' | 'skipped'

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
const plugIn = (label: string) => `Plug the ${label.toLowerCase()}’s CAN in, power the box off, then on again.`
const NO_MOTORS = 'No motor answered'
const POWER_ON =
  'Check the arm is powered on and its CAN cable is in at both ends, then re-run the checks. If it still fails, power ' +
  'the box off, then on again.'
const RESEAT =
  'Turn the robot off at its red switch, reseat the CAN cable at each motor named above and the arm’s cable at the ' +
  'Devbox, turn the robot back on, then re-run the checks.'

// A warning does not hold a run up, so it leaves nothing for the operator to do: only a problem is red.
function worst(findings: Finding[]): CheckState {
  return findings.some((finding) => isProblem(finding.severity)) ? 'fail' : 'pass'
}

function line(finding: Finding): string {
  return `${finding.subject}: ${finding.detail}`
}

/** Each arm of the saved workcell by its readiness findings, then the rest of the workcell's problems. */
export function canRows(hardware: HardwareReport, wire: WorkcellWire | null): CheckRow[] {
  const report = hardware.report
  if (!report || !wire) {
    const result = 'No workcell saved: choose one in Your system'
    return [{ id: 'workcell', kind: 'arm', label: 'Arms', call: 'check_readiness', state: 'fail', result, lines: [] }]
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
    if (state === 'fail' && joints.size === 0)
      return { ...row, state, result: NO_CAN, lines: [], help: plugIn(row.label) }
    const failing = [...joints.values()].filter((own) => worst(own) === 'fail').length
    if (failing > 0 && failing === joints.size) {
      return { ...row, state, result: NO_MOTORS, lines: [], help: POWER_ON }
    }
    return {
      ...row,
      state,
      result:
        failing === 0
          ? `${joints.size}/${joints.size} motors answering`
          : `${joints.size - failing}/${joints.size} motors pass`,
      chips: [...joints].map(([joint, own]): Chip => ({ label: jointShort(joint), state: worst(own) })),
      lines: mine.filter((finding) => isProblem(finding.severity)).map(line),
      help: failing > 0 ? RESEAT : undefined,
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
      state: 'fail',
      result: `${restShown.length} ${restShown.length === 1 ? 'finding' : 'findings'}`,
      lines: restShown.map(line),
    })
  }
  return rows
}

/** The headset's row, as `GET /quest` last gave it while the step watches it; its stages are drawn under it. */
export function headsetRow(status: Schemas['HeadsetStatus'] | undefined, error: unknown): CheckRow {
  const row = { id: 'quest', kind: 'quest' as const, label: 'Meta Quest', call: 'GET /quest', lines: [] }
  if (error !== null) return { ...row, state: 'fail', result: 'Not checked', lines: [errorText(error)] }
  const checks = status?.checks ?? []
  if (checks.length === 0) return { ...row, state: 'running', result: 'Starting…' }
  const failed = checks.find((check) => check.outcome === 'failed')
  if (failed) return { ...row, state: 'fail', result: `${failed.name} failed`, help: HEADSET_RETRIES }
  const working = checks.find((check) => check.outcome === 'in_progress')
  if (working) return { ...row, state: 'running', result: working.message }
  if (!status?.ready) return { ...row, state: 'running', result: 'Checking…' }
  const low = checks.some((check) => check.outcome === 'warned')
  return { ...row, state: 'pass', result: low ? 'Ready, a battery is low' : 'Ready' }
}

/** How a row set reads in the guide's corner: still checking, or how many passed. */
export function summaryOf(rows: CheckRow[]): { done: boolean; text: string; anyFail: boolean } {
  const counted = rows.filter((row) => row.state !== 'skipped')
  const running = counted.filter((row) => row.state === 'running').length
  const passed = counted.filter((row) => row.state === 'pass').length
  const anyFail = counted.some((row) => row.state === 'fail')
  if (counted.length === 0) return { done: true, text: 'Nothing checked', anyFail }
  if (running > 0)
    return { done: false, text: `Checking ${counted.length - running + 1} of ${counted.length}…`, anyFail }
  return {
    done: true,
    text: anyFail ? `${passed} of ${counted.length} passed` : `All ${counted.length} passed`,
    anyFail,
  }
}
