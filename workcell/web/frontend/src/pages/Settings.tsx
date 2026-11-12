import * as Tabs from '@radix-ui/react-tabs'
import {
  Activity,
  Bot,
  Box,
  Boxes,
  Camera,
  Crosshair,
  Download,
  EyeOff,
  FileArchive,
  Flame,
  FlaskConical,
  FolderOpen,
  Gamepad2,
  Grab,
  Hand,
  Keyboard as KeyboardIcon,
  ListChecks,
  Move3d,
  PanelLeftClose,
  PanelLeftOpen,
  Power,
  Radio,
  ShieldAlert,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'

import { useAlphaPreferences, type AlphaFeature } from '@/api/alpha'
import { useRobot } from '@/api/robot'
import { savedWorkcell } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { Page } from '@/components/Page'
import { AlphaBadge } from '@/components/ui/AlphaBadge'
import { cn } from '@/lib/utils'

import { useLoaded } from './robot-info/data'
import { Alpha } from './settings/Alpha'
import { Arms } from './settings/Arms'
import { BurnIn } from './settings/BurnIn'
import { CameraPrivacy } from './settings/CameraPrivacy'
import { Cameras } from './settings/Cameras'
import { Checks } from './settings/Checks'
import { Compression } from './settings/Compression'
import { Gloves } from './settings/Gloves'
import { Folders } from './settings/Folders'
import { Foxglove } from './settings/Foxglove'
import { ForceFeedback } from './settings/ForceFeedback'
import { HealthWindow } from './settings/HealthWindow'
import { Keyboard } from './settings/Keyboard'
import { Placement } from './settings/Placement'
import { Quest } from './settings/Quest'
import { Collisions } from './settings/Collisions'
import { Safety } from './settings/Safety'
import { Software } from './settings/Software'
import { Startup } from './settings/Startup'
import { Tuning } from './settings/Tuning'
import { View3d } from './settings/View3d'
import { Zeroing } from './settings/Zeroing'

interface Section {
  id: string
  label: string
  icon: LucideIcon
  /** Shown only with this alpha feature on. */
  alpha?: AlphaFeature
}

// The sections, in groups: what the robot is, how it is driven, what looks at it, what it records, and the page.
const GROUPS: { label: string; sections: Section[] }[] = [
  {
    label: 'Robot',
    sections: [
      { id: 'arms', label: 'Arms', icon: Bot },
      { id: 'placement', label: 'Placement', icon: Move3d },
      { id: 'tuning', label: 'Tuning', icon: SlidersHorizontal },
      { id: 'startup', label: 'Startup', icon: Power },
      { id: 'safety', label: 'Safety', icon: ShieldAlert },
      { id: 'collisions', label: 'Collisions', icon: Boxes, alpha: 'collision_avoidance' },
      { id: 'checks', label: 'Hardware checks', icon: ListChecks },
      { id: 'zeroing', label: 'Zeroing', icon: Crosshair },
      { id: 'burn-in', label: 'Burn-in', icon: Flame },
    ],
  },
  {
    label: 'Teleop',
    sections: [
      { id: 'quest', label: 'Quest', icon: Gamepad2 },
      { id: 'leader-follower', label: 'Leader–follower', icon: Hand },
      { id: 'keyboard', label: 'Keyboard & mouse', icon: KeyboardIcon },
      { id: 'gloves', label: 'Gloves', icon: Grab, alpha: 'udcap_gloves' },
    ],
  },
  {
    label: 'Cameras',
    sections: [
      { id: 'cameras', label: 'Cameras', icon: Camera },
      { id: 'camera-privacy', label: 'Privacy', icon: EyeOff },
    ],
  },
  {
    label: 'Recording',
    sections: [
      { id: 'compression', label: 'Compression', icon: FileArchive },
      { id: 'foxglove', label: 'Foxglove', icon: Radio },
      { id: 'health', label: 'Health window', icon: Activity },
    ],
  },
  {
    label: 'General',
    sections: [
      { id: 'software', label: 'Software', icon: Download },
      { id: 'folders', label: 'Folders', icon: FolderOpen },
      { id: 'view', label: '3D view', icon: Box },
      { id: 'alpha', label: 'Alpha features', icon: FlaskConical },
    ],
  },
]
const SECTIONS = GROUPS.flatMap((group) => group.sections)
const FIRST = SECTIONS[0]!.id

// Whether the section list is folded to its icons, kept for the next visit.
const COLLAPSED_KEY = 'anvil.settings.collapsed'

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === 'yes'
  } catch {
    return false
  }
}

function keepCollapsed(collapsed: boolean): void {
  try {
    if (collapsed) localStorage.setItem(COLLAPSED_KEY, 'yes')
    else localStorage.removeItem(COLLAPSED_KEY)
  } catch {
    // A browser that keeps nothing folds it for this visit only.
  }
}

/** Settings: a section list down the side, foldable to icons, and the section chosen beside it. */
export default function Settings() {
  const robot = useRobot()
  const saved = useLoaded(savedWorkcell)
  const [params, setParams] = useSearchParams()
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const alpha = useAlphaPreferences()
  const shown = (sections: Section[]) =>
    sections.filter((candidate) => candidate.alpha === undefined || alpha[candidate.alpha])
  const asked = params.get('tab')
  const section = shown(SECTIONS).some((candidate) => candidate.id === asked) ? asked! : FIRST

  const fold = (next: boolean) => {
    setCollapsed(next)
    keepCollapsed(next)
  }

  return (
    <Page title="Settings" className="px-0 pt-0 pb-0">
      <Tabs.Root
        value={section}
        orientation="vertical"
        onValueChange={(next) => setParams(next === FIRST ? {} : { tab: next }, { replace: true })}
        className="flex min-h-0 flex-1"
      >
        <nav
          className={cn(
            'flex shrink-0 flex-col gap-4 overflow-y-auto border-r border-line bg-card py-4',
            collapsed ? 'w-16 items-center px-2' : 'w-56 px-3'
          )}
        >
          <Tabs.List aria-label="Settings" className="flex flex-col gap-4">
            {GROUPS.map((group) => (
              <div key={group.label} className="flex flex-col gap-1">
                {!collapsed && (
                  <span className="px-3 text-xs font-semibold tracking-wide text-muted uppercase">{group.label}</span>
                )}
                {shown(group.sections).map(({ id, label, icon: Icon, alpha }) => (
                  <Tabs.Trigger
                    key={id}
                    value={id}
                    title={collapsed ? `${label}${alpha ? ' (alpha)' : ''}` : undefined}
                    aria-label={label}
                    className={cn(
                      'relative flex h-11 cursor-pointer items-center gap-3 rounded-sm text-[15px] font-medium whitespace-nowrap text-ink-2 hover:bg-surface',
                      'data-[state=active]:bg-ink data-[state=active]:font-semibold data-[state=active]:text-white',
                      collapsed ? 'w-11 justify-center' : 'px-3'
                    )}
                  >
                    <Icon className="size-4.5 shrink-0" />
                    {!collapsed && label}
                    {alpha &&
                      (collapsed ? (
                        <span aria-hidden className="absolute top-1.5 right-1.5 size-2 rounded-full bg-warn" />
                      ) : (
                        <AlphaBadge className="ml-auto" />
                      ))}
                  </Tabs.Trigger>
                ))}
              </div>
            ))}
          </Tabs.List>
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => fold(!collapsed)}
            aria-label={collapsed ? 'Show the section names' : 'Fold the sections to icons'}
            title={collapsed ? 'Show the section names' : 'Fold the sections to icons'}
            className={cn(
              'flex h-11 cursor-pointer items-center gap-3 rounded-sm text-sm text-muted hover:bg-surface',
              collapsed ? 'w-11 justify-center' : 'px-3'
            )}
          >
            {collapsed ? <PanelLeftOpen className="size-4.5" /> : <PanelLeftClose className="size-4.5" />}
            {!collapsed && 'Hide'}
          </button>
        </nav>
        <div className="flex min-w-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pt-5 pb-4">
          <ErrorNote error={saved.error} />
          <Tabs.Content value="arms">
            <Arms robot={robot} saved={saved.value} onSaved={saved.reload} />
          </Tabs.Content>
          <Tabs.Content value="placement">
            <Placement />
          </Tabs.Content>
          <Tabs.Content value="tuning">
            <Tuning robot={robot} saved={saved.value} onSaved={saved.reload} />
          </Tabs.Content>
          <Tabs.Content value="startup">
            <Startup />
          </Tabs.Content>
          <Tabs.Content value="safety">
            <Safety robot={robot} />
          </Tabs.Content>
          <Tabs.Content value="collisions">
            <Collisions />
          </Tabs.Content>
          <Tabs.Content value="checks">
            <Checks robot={robot} saved={saved.value} />
          </Tabs.Content>
          <Tabs.Content value="zeroing">
            <Zeroing />
          </Tabs.Content>
          <Tabs.Content value="burn-in">
            <BurnIn />
          </Tabs.Content>
          <Tabs.Content value="quest">
            <Quest saved={saved.value} />
          </Tabs.Content>
          <Tabs.Content value="leader-follower">
            <ForceFeedback robot={robot} />
          </Tabs.Content>
          <Tabs.Content value="software">
            <Software />
          </Tabs.Content>
          <Tabs.Content value="folders">
            <Folders />
          </Tabs.Content>
          <Tabs.Content value="keyboard">
            <Keyboard />
          </Tabs.Content>
          <Tabs.Content value="gloves">
            <Gloves robot={robot} />
          </Tabs.Content>
          <Tabs.Content value="cameras">
            <Cameras saved={saved.value} onSaved={saved.reload} />
          </Tabs.Content>
          <Tabs.Content value="camera-privacy">
            <CameraPrivacy />
          </Tabs.Content>
          <Tabs.Content value="compression">
            <Compression />
          </Tabs.Content>
          <Tabs.Content value="foxglove">
            <Foxglove />
          </Tabs.Content>
          <Tabs.Content value="health">
            <HealthWindow />
          </Tabs.Content>
          <Tabs.Content value="view">
            <View3d />
          </Tabs.Content>
          <Tabs.Content value="alpha">
            <Alpha />
          </Tabs.Content>
        </div>
      </Tabs.Root>
    </Page>
  )
}
