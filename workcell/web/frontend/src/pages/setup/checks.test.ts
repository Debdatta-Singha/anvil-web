import { describe, expect, it } from 'vitest'

import type { Schemas } from '@/api/client'
import type { WorkcellWire } from '@/api/workcell'

import { canRows, headsetRow, type CheckRow } from './checks'

type SurveyedInterface = Schemas['SurveyedInterface']

function probed(name: string, family: string | null, role: 'leader' | 'follower' | null): SurveyedInterface {
  const motor = { slave: 1, master: 17, firmware: null, record: null, mode: null, timeout_ms: null }
  const state = { status: null, position_deg: null, temp_mos_c: null, temp_rotor_c: null }
  return {
    interface: name,
    named_for: null,
    error: null,
    can_state: null,
    bit_rate_bps: null,
    rx_errors: 0,
    tx_errors: 0,
    motors: family ? [{ ...motor, ...state }] : [],
    identified: family ? { candidates: [], family, side: null, role } : null,
  }
}

const finding = (severity: string, subject: string, arm: string | null = null, joint: string | null = null) => ({
  severity,
  holds_up: severity === 'fail',
  subject,
  detail: 'x',
  arm,
  joint,
  interface: null,
  camera: null,
})

describe('canRows', () => {
  it('fails an arm whose motor did not answer, keeps a similarly named arm’s findings its own, and says no warning', () => {
    const arm = (name: string, side: 'left' | 'right') => ({
      name,
      bus: `follower_${side[0]}`,
      role: 'follower' as const,
      side,
      description: { family: 'openarm', version: 2, joints: [], gripper: { external: {} } },
    })
    const wire = {
      robot: { arms: [arm('left', 'left'), arm('left_2', 'right')] },
      cameras: [],
    } as unknown as WorkcellWire
    const hardware = {
      source: 'probe' as const,
      interfaces: [probed('can0', 'openarm', null)],
      report: {
        ok: false,
        summary: '',
        text: '',
        findings: [
          finding('pass', 'left (follower_l -> can0)', 'left'),
          finding('pass', 'left j1', 'left', 'j1'),
          { ...finding('warn', 'left j1', 'left', 'j1'), detail: 'taken as declared rather than measured' },
          { ...finding('missing', 'left j2', 'left', 'j2'), detail: 'DM4340 (slave 0x02) did not answer' },
          finding('pass', 'left_2 j1', 'left_2', 'j1'),
          { ...finding('warn', 'can3'), detail: 'nothing answered on it' },
        ],
        hardware: [],
      },
    }
    const rows = canRows(hardware, wire)
    const [left, right] = rows as [CheckRow, CheckRow]
    expect(left).toMatchObject({ state: 'warn', result: '1/2 motors answering' })
    expect(left.chips?.map((chip) => [chip.label, chip.state])).toEqual([
      ['j1', 'pass'],
      ['j2', 'warn'],
    ])
    // Its chip says which motor did not answer, so no line repeats it.
    expect(left.lines).toEqual([])
    expect(left.help).toBeDefined()
    expect(right).toMatchObject({ state: 'pass', result: '1/1 motors answering' })
    expect(rows).toHaveLength(2)
  })

  it('says an arm whose CAN is not there to plug it in, and one whose motors are all silent to power it', () => {
    const arm = (side: 'left' | 'right') => ({
      name: side,
      bus: `follower_${side[0]}`,
      role: 'follower' as const,
      side,
      description: { family: 'openarm', version: 2, joints: [], gripper: { external: {} } },
    })
    const wire = { robot: { arms: [arm('left'), arm('right')] }, cameras: [] } as unknown as WorkcellWire
    const hardware = {
      source: 'probe' as const,
      interfaces: [],
      report: {
        ok: false,
        summary: '',
        text: '',
        findings: [
          { ...finding('fail', 'left (follower_l)', 'left'), detail: 'there is no link can0' },
          finding('pass', 'right (follower_r)', 'right'),
          finding('fail', 'right (follower_r)', 'right'),
        ],
        hardware: [],
      },
    }
    const [left, right] = canRows(hardware, wire) as [CheckRow, CheckRow]
    expect(left).toMatchObject({ state: 'warn', result: 'No CAN detected', lines: [] })
    expect(left.help).toContain('left arm’s CAN')
    expect(right).toMatchObject({ state: 'warn', result: 'No motor answered', lines: [] })
  })
})

describe('headsetRow', () => {
  it('reminds of the first check that ran and failed, in its own words', () => {
    const row = headsetRow(
      {
        watched: true,
        prepared: false,
        driving: false,
        ready: false,
        checks: [
          { name: 'USB', stage: 'Connected', outcome: 'passed', message: 'one device' },
          { name: 'Authorized', stage: 'Connected', outcome: 'failed', message: 'allow USB debugging on the headset' },
        ],
        batteries: null,
        about: null,
      },
      null
    )
    expect(row).toMatchObject({ state: 'warn', result: 'Allow USB debugging on the headset' })
    expect(row.help).toBeDefined()
  })
})
