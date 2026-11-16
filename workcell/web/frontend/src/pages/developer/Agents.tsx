import { Cable, FolderPlus, Laptop, Monitor, Wifi as WifiIcon } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'

import { call, client } from '@/api/client'
import { readNetwork, wifiOf, type Wifi } from '@/api/network'
import claudeSvg from '@/assets/agents/claude.svg?raw'
import openaiSvg from '@/assets/agents/openai.svg?raw'
import opencodeSvg from '@/assets/agents/opencode.svg?raw'
import piSvg from '@/assets/agents/pi.svg?raw'
import { CopyLine } from '@/components/CopyLine'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'

import { useLoaded } from '../robot-info/data'

const MCP_PATH = '/mcp'
const loadPreferences = () => call(client.GET('/api/v1/preferences'))
// The same SVG objects every render: React 19 sets the inner HTML again for a new one. `add` puts the box's docs server
// in the agent's own config for every directory; `prompt` starts its interactive session on a first message:
// opencode's bare argument is a project to open instead.
const AGENTS = [
  {
    name: 'Claude Code',
    logo: { __html: claudeSvg },
    tint: 'text-[#d97757]',
    add: 'claude mcp add --transport http --scope user anvil',
    prompt: 'claude',
  },
  {
    name: 'Codex',
    logo: { __html: openaiSvg },
    tint: 'text-ink',
    add: 'codex mcp add anvil --url',
    prompt: 'codex',
  },
  {
    name: 'opencode',
    logo: { __html: opencodeSvg },
    tint: 'text-ink',
    add: 'opencode mcp add anvil --global --url',
    prompt: 'opencode --prompt',
  },
  { name: 'pi', logo: { __html: piSvg }, tint: 'text-ink', add: 'pi mcp add anvil --url', prompt: 'pi' },
] as const
type AgentName = (typeof AGENTS)[number]['name']
// Which agent the page shows the commands for, kept for the next visit.
const AGENT_KEY = 'anvil.developer.agent'
const STARTER_PROMPT =
  'Using the anvil docs server, write a script that brings the arm up in the sim, homes it, and prints where its gripper is.'
const PROJECT_NAME = /^[a-z][a-z0-9_-]{0,63}$/
const FOOT_LINK = 'text-ink underline underline-offset-3'

type Where = 'box' | 'wifi'

/** One choice of a few, side by side, the chosen one raised: where the agent runs, and which agent it is. */
function Segmented<Id extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: { id: Id; icon: ReactNode; name: string; detail?: ReactNode; disabled?: boolean }[]
  value: Id
  onChange: (next: Id) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-md bg-surface-2 p-1">
      {options.map(({ id, icon, name, detail, disabled }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          disabled={disabled}
          onClick={() => onChange(id)}
          className={cn(
            'flex min-h-12 min-w-0 flex-1 cursor-pointer items-center justify-center gap-2.5 py-1.5 rounded-sm px-3.5 text-sm text-ink-2 disabled:cursor-not-allowed disabled:opacity-40',
            value === id ? 'bg-card font-semibold text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)]' : 'hover:bg-surface'
          )}
        >
          {icon}
          {detail === undefined ? (
            <span className="truncate">{name}</span>
          ) : (
            <span className="flex min-w-0 flex-col items-start leading-tight">
              <span className="truncate">{name}</span>
              <span className="max-w-full truncate text-xs font-normal text-muted">{detail}</span>
            </span>
          )}
        </button>
      ))}
    </div>
  )
}

/** A numbered step of the setup, its title and what it asks for. */
function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="flex gap-4 border-t border-line py-6 first:border-t-0 first:pt-0 last:pb-0">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-ink text-sm font-semibold text-white">
        {n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <h2 className="pt-0.5 text-[17px] font-semibold tracking-[-0.01em]">{title}</h2>
        {children}
      </div>
    </section>
  )
}

/** The agent chosen last time, kept for the next visit. */
function readAgent(): AgentName {
  try {
    const kept = localStorage.getItem(AGENT_KEY)
    return AGENTS.find((agent) => agent.name === kept)?.name ?? AGENTS[0]!.name
  } catch {
    return AGENTS[0]!.name
  }
}

function keepAgent(name: AgentName): void {
  try {
    localStorage.setItem(AGENT_KEY, name)
  } catch {
    // A browser that keeps nothing asks again next visit.
  }
}

/** An optional uv project on the box, with anvil, an AGENTS.md and the docs server, for the agent to start in. */
function NewProject({ onCreated }: { onCreated: (path: string) => void }) {
  const [name, setName] = useState('')
  const projectsRoot = useLoaded(loadPreferences).value?.projects_root
  const { pending, error, run } = useAction()
  const valid = PROJECT_NAME.test(name)

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted">
        Optionally, a new project on this machine: a uv project in{' '}
        <Link to="/settings?tab=folders" className="font-mono underline">
          {projectsRoot ?? 'the projects folder'}
        </Link>{' '}
        with <code>anvil</code> installed, an <code>AGENTS.md</code>, and the docs server in <code>.mcp.json</code>.
      </p>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (!valid) return
          void run('create', async () => {
            const project = await call(client.POST('/api/v1/projects', { body: { name } }))
            onCreated(project.path)
          })
        }}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2 rounded-sm border border-line-strong bg-card px-3.5 focus-within:border-ink">
          <FolderPlus className="size-4 shrink-0 text-muted" />
          <input
            className="min-w-0 flex-1 bg-transparent py-2.5 font-mono text-[15px] outline-none"
            value={name}
            onChange={(event) => setName(event.target.value.toLowerCase())}
            placeholder="pick-and-place"
            aria-label="Project name"
            autoComplete="off"
            spellCheck={false}
          />
        </span>
        <Button type="submit" variant="quiet" size="sm" disabled={!valid || pending !== null}>
          {pending !== null ? 'Creating…' : 'Create project'}
        </Button>
      </form>
      <ErrorNote error={error} />
    </div>
  )
}

/** The Developer page's first tab: a coding agent set up against this machine's SDK, in three steps. */
export function Agents() {
  // Where another computer reaches the machine, over Wi-Fi or Ethernet, as the header's "Open from another computer".
  const [network, setNetwork] = useState<{ host: string; wifi: Wifi | null } | null>(null)
  useEffect(() => {
    readNetwork().then(
      (status) => {
        const url = status.page_urls[0]
        setNetwork(url === undefined ? null : { host: new URL(url).hostname, wifi: wifiOf(status) })
      },
      () => setNetwork(null)
    )
  }, [])
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(window.location.hostname)
  const [chosenWhere, setWhere] = useState<Where | null>(null)
  const where = chosenWhere ?? (local || network === null ? 'box' : 'wifi')
  const port = window.location.port || '80'
  const origin = `http://${where === 'wifi' && network !== null ? network.host : 'localhost'}:${port}`
  const networkLabel = network?.wifi ? (network.wifi.ssid ?? 'Wi-Fi') : 'Ethernet'
  const [agentName, setAgentName] = useState(readAgent)
  const agent = AGENTS.find((candidate) => candidate.name === agentName)!
  const [project, setProject] = useState<string | null>(null)

  const install = `${agent.add} ${origin}${MCP_PATH}`
  const start = `${project === null ? '' : `cd ${project} && `}${agent.prompt} "${STARTER_PROMPT}"`

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-8">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-[-0.03em]">Build with a coding agent</h1>
        <p className="text-[15px] text-muted">
          The <code className="font-mono text-ink">anvil</code> MCP server teaches an agent the Python SDK: how a script
          brings the arms up, moves them and records them, and the reference for the version installed on this machine,
          served by the machine itself.
        </p>
      </div>

      <Card className="gap-0 p-6">
        <Step n={1} title="Where does your agent run?">
          <Segmented
            label="Where your agent runs"
            value={where}
            onChange={setWhere}
            options={[
              {
                id: 'box',
                icon: <Monitor className="size-4.5 shrink-0" />,
                name: 'This machine',
                detail: `localhost:${port}`,
              },
              {
                id: 'wifi',
                icon: <Laptop className="size-4.5 shrink-0" />,
                name: 'Another computer',
                detail:
                  network === null ? (
                    'This machine is on no network'
                  ) : (
                    <span className="flex items-center gap-1">
                      on{' '}
                      {network.wifi ? <WifiIcon className="size-3 shrink-0" /> : <Cable className="size-3 shrink-0" />}{' '}
                      <span className="font-mono">{networkLabel}</span>
                    </span>
                  ),
                disabled: network === null,
              },
            ]}
          />
          {where === 'wifi' && (
            <p className="text-sm text-muted">
              The computer has to be on the same network as this machine to reach it. The SDK runs on this machine only:
              an agent there writes the code, and you run it here.
            </p>
          )}
        </Step>

        <Step n={2} title="Add the anvil docs server">
          <Segmented
            label="Your coding agent"
            value={agentName}
            onChange={(next) => {
              setAgentName(next)
              keepAgent(next)
            }}
            options={AGENTS.map((candidate) => ({
              id: candidate.name,
              name: candidate.name,
              icon: (
                <span
                  aria-hidden
                  className={cn('shrink-0 [&>svg]:size-4.5', candidate.tint)}
                  dangerouslySetInnerHTML={candidate.logo}
                />
              ),
            }))}
          />
          <CopyLine text={install} label={`${agent.name}'s command adding the docs server`} />
        </Step>

        <Step n={3} title={`Start ${agent.name}`}>
          {where === 'box' && project === null && <NewProject onCreated={setProject} />}
          <CopyLine text={start} label={`${agent.name}'s first prompt`} />
        </Step>
      </Card>

      <p className="px-1 text-sm text-muted">
        An agent without MCP, or a chat? Point it at{' '}
        <a className={FOOT_LINK} href="/sdk-docs/llms.txt" target="_blank" rel="noreferrer">
          <code className="font-mono">llms.txt</code>
        </a>{' '}
        or{' '}
        <a className={FOOT_LINK} href="/sdk-docs/llms-full.txt" target="_blank" rel="noreferrer">
          <code className="font-mono">llms-full.txt</code>
        </a>
        .
      </p>
    </div>
  )
}
