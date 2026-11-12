import { describe, expect, it } from 'vitest'

import type { CameraConfig } from '@/api/workcell'

import { camerasFor } from './useModeChoice'

const MODE = { width_px: 640, height_px: 480, fps: 30 }
const camera = (name: string, device: string, link: string | null): CameraConfig => ({
  name,
  device,
  mode: MODE,
  role: 'scene',
  link,
  lens: 'standard',
})

describe('camerasFor', () => {
  it('keeps a camera on a link the new robot lacks on its device alone, and drops a sim one rendered from it', () => {
    const kept = camerasFor(
      [
        camera('wrist', '', 'left_wrist_cam'),
        camera('chest', '', 'chest_cam'),
        camera('front', '/dev/video0', 'chest_cam'),
        camera('stand', '/dev/video2', null),
      ],
      ['left_wrist_cam', 'right_wrist_cam']
    )
    expect(kept.map((one) => [one.name, one.link])).toEqual([
      ['wrist', 'left_wrist_cam'],
      ['front', null],
      ['stand', null],
    ])
  })
})
