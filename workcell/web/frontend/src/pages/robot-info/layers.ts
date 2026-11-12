import { Axis3d, Ghost, Orbit, Spline, Tag, Zap, type LucideIcon } from 'lucide-react'

import { call, client, type Schemas } from '@/api/client'
import type { CameraConfig, WorkcellWire } from '@/api/workcell'

import type { ViewFrames } from './frames'
import type { Tint } from './tint'

/** A thing the 3D view draws over the robot, on or off by a preference of its own. */
export type Overlay = 'view_target_ghost' | 'view_clamp_flash' | 'view_gripper_trails' | 'view_reach_envelope'

/**
 * Each overlay as the page names it: its icon on the color it is drawn in, as the view's legend shows it, and what it
 * shows, in a line.
 */
export const OVERLAYS = [
  {
    key: 'view_target_ghost',
    label: 'Target pose',
    icon: Ghost,
    swatch: 'bg-[#4f7cac]/15 text-[#3b6390]',
    blurb: 'A see-through copy where the arms are told to go',
  },
  {
    key: 'view_clamp_flash',
    label: 'Clamp flashes',
    icon: Zap,
    swatch: 'bg-[#ff8a00]/15 text-[#b85f00]',
    blurb: 'A joint glows orange while a limit holds it back',
  },
  {
    key: 'view_gripper_trails',
    label: 'Gripper trails',
    icon: Spline,
    swatch: 'bg-[#2f6fdf]/12 text-[#2f6fdf]',
    blurb: 'A fading line where each gripper went, 3 s long',
  },
  {
    key: 'view_reach_envelope',
    label: 'Reach envelope',
    icon: Orbit,
    swatch: 'bg-[#7a5af8]/15 text-[#5b3fd6]',
    blurb: 'Dots on the edge of where each gripper can reach',
  },
] as const satisfies {
  key: Overlay & keyof Schemas['Preferences']
  label: string
  icon: LucideIcon
  swatch: string
  blurb: string
}[]

/** Each kind of coordinate frame the 3D views draw, red x, green y, blue z, and their names, as the page names them. */
export const FRAMES = [
  { key: 'world', label: 'World frame', icon: Axis3d, blurb: 'What every target and gap is measured in' },
  { key: 'units', label: 'Unit bases', icon: Axis3d, blurb: 'Where each unit stands, as Placement mounts it' },
  { key: 'arms', label: 'Arm bases', icon: Axis3d, blurb: 'The link each arm’s first joint turns on' },
  { key: 'links', label: 'Every link', icon: Axis3d, blurb: 'Each link’s own frame, small' },
  { key: 'names', label: 'Frame names', icon: Tag, blurb: 'The link each drawn frame belongs to' },
] as const satisfies { key: keyof ViewFrames; label: string; icon: LucideIcon; blurb: string }[]

/**
 * Turns one kind of frame on or off alone, a merge-patch of it, so a switch flipped before the last one is read back is
 * not undone by it.
 */
export const patchFrame = (key: keyof ViewFrames, next: boolean) =>
  call(client.PATCH('/api/v1/preferences', { body: { view_frames: { [key]: next } } }))

/** Each tint's name where four sit side by side. */
export const TINT_SHORT: Record<Tint, string> = { off: 'Off', torque: 'Torque', temperature: 'Temp', limits: 'Limits' }

/** What each tint reddens a link by, in a line. */
export const TINT_BLURBS: Record<Tint, string> = {
  off: 'Every link keeps its own color',
  torque: 'Redder as its motor pushes toward its rated torque',
  temperature: 'Redder as its motor heats toward its cutoff',
  limits: 'Redder over the last 15% of its travel',
}

/** The cameras whose view the 3D view can draw: the workcell's that ride on a robot link. */
export function frustumCameras(saved: WorkcellWire | null | undefined): string[] {
  return ((saved?.cameras ?? []) as CameraConfig[])
    .filter((camera) => camera.link !== null)
    .map((camera) => camera.name)
}
