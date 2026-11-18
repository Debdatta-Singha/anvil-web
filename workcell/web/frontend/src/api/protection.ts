import type { Schemas } from '@/api/client'

export type ProtectionAction = Schemas['ProtectionAction']
export type ProtectionLimits = Schemas['ProtectionLimits']
export type TemperatureLevel = Schemas['TemperatureLevel']
export type TorqueLevel = Schemas['TorqueLevel']
export type MotorProtection = Schemas['MotorProtection']

/** What each action a level can ask for does, least severe first, as the SDK orders them. */
export const ACTIONS: { value: ProtectionAction; label: string; help: string }[] = [
  { value: 'warn', label: 'Warn', help: 'A warning on every page; the robot goes on as it was.' },
  {
    value: 'hold',
    label: 'Freeze',
    help: 'The arms freeze where they are, as the e-stop does, off whatever they pushed on, until released. They still carry their own weight, so a motor hot from holding stays hot.',
  },
  {
    value: 'park',
    label: 'Park',
    help: 'The arms are taken from teleop or the policy and go back to their park pose, where the motors carry next to nothing.',
  },
  {
    value: 'disable',
    label: 'Park and deactivate',
    help: 'The arms go back to their park pose and the robot is deactivated, which is the only state a motor draws no current in.',
  },
]

/** Whether `action` takes the arms from whatever drives them, so nothing new may drive them while its level holds. */
export function stops(action: ProtectionAction | null | undefined): boolean {
  return action === 'hold' || action === 'park' || action === 'disable'
}
