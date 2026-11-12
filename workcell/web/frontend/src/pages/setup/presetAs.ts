import type { Preset } from '@/api/workcell'

/** The preset of `family` built as `version`, standing `followers` arms with leaders or without, if one ships. */
export function presetAs(
  presets: Preset[],
  family: string,
  version: number,
  followers: number,
  leaders: boolean
): Preset | undefined {
  return presets.find(
    (preset) =>
      preset.mode.family === family &&
      preset.mode.version === version &&
      preset.mode.followers === followers &&
      preset.shape.leaders === leaders
  )
}
