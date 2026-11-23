import * as Tabs from '@radix-ui/react-tabs'
import { Bot, FileCode2, Webhook, type LucideIcon } from 'lucide-react'
import { useSearchParams } from 'react-router'

import { Page } from '@/components/Page'
import { cn } from '@/lib/utils'

import { Agents } from './developer/Agents'

// Each with what it is under its name: the SDK and the web app's API are two different things, and get mixed up.
const SECTIONS: { id: string; label: string; about: string; icon: LucideIcon }[] = [
  {
    id: 'agents',
    label: 'Coding agents',
    about: 'Claude Code, Codex, Gemini and more: write code, or drive the robot',
    icon: Bot,
  },
  { id: 'sdk', label: 'SDK docs', about: 'The anvil Python package your scripts import', icon: FileCode2 },
  {
    id: 'api',
    label: 'Web app API',
    about: 'Not the SDK: the open-source HTTP API of this web app, at /api/v1',
    icon: Webhook,
  },
]
const FIRST = SECTIONS[0]!.id

/**
 * Developer: building on the workcell, a section list down the side. Coding agents first, then the SDK's docs as the box
 * serves them at /sdk-docs/, then the web app's own HTTP API, each filling the rest of the page.
 */
export default function Developer() {
  const [params, setParams] = useSearchParams()
  const asked = params.get('tab')
  const section = SECTIONS.some((candidate) => candidate.id === asked) ? asked! : FIRST

  return (
    <Page title="Developer" className="px-0 pt-0 pb-0">
      <Tabs.Root
        value={section}
        orientation="vertical"
        onValueChange={(next) => setParams(next === FIRST ? {} : { tab: next }, { replace: true })}
        className="flex min-h-0 flex-1"
      >
        <Tabs.List
          aria-label="Developer"
          className="flex w-76 shrink-0 flex-col gap-1.5 border-r border-line bg-card px-4 py-5 max-lg:w-60 max-lg:px-3"
        >
          {SECTIONS.map(({ id, label, about, icon: Icon }) => (
            <Tabs.Trigger
              key={id}
              value={id}
              className={cn(
                'group flex cursor-pointer items-start gap-3 rounded-sm px-3.5 py-3 text-left text-ink-2 hover:bg-surface',
                'data-[state=active]:bg-ink data-[state=active]:text-white'
              )}
            >
              <Icon className="mt-0.5 size-4.5 shrink-0" />
              <span className="flex flex-col gap-0.5">
                <span className="text-base font-medium group-data-[state=active]:font-semibold">{label}</span>
                <span className="text-[13px] leading-snug text-muted group-data-[state=active]:text-white/70">
                  {about}
                </span>
              </span>
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content value="agents" className="min-w-0 flex-1 overflow-y-auto">
          <Agents />
        </Tabs.Content>
        <Tabs.Content value="sdk" className="flex min-w-0 flex-1">
          <iframe src="/sdk-docs/" title="The anvil SDK's documentation" className="size-full border-0" />
        </Tabs.Content>
        <Tabs.Content value="api" className="flex min-w-0 flex-1">
          <iframe src="/docs" title="The web app's HTTP API" className="size-full border-0" />
        </Tabs.Content>
      </Tabs.Root>
    </Page>
  )
}
