import { Bot, Cable, Code2, FolderPlus, Laptop, Monitor, TriangleAlert, Wifi as WifiIcon } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'

import { readNetwork, wifiOf, type Wifi } from '@/api/network'
import { loadSoftware } from '@/api/software'
import claudeSvg from '@/assets/agents/claude.svg?raw'
import geminiSvg from '@/assets/agents/gemini.svg?raw'
import openaiSvg from '@/assets/agents/openai.svg?raw'
import opencodeSvg from '@/assets/agents/opencode.svg?raw'
import piSvg from '@/assets/agents/pi.svg?raw'
import { CopyLine } from '@/components/CopyLine'
import { Card } from '@/components/ui/Card'
import { cn } from '@/lib/utils'

import { useLoaded } from '../robot-info/data'

const MCP_PATH = '/mcp'
// The same SVG objects every render: React 19 sets the inner HTML again for a new one. `add` puts the box's anvil server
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
  {
    name: 'Gemini CLI',
    logo: { __html: geminiSvg },
    tint: 'text-ink',
    add: 'gemini mcp add --scope user --transport http anvil',
    prompt: 'gemini -i',
  },
  { name: 'pi', logo: { __html: piSvg }, tint: 'text-ink', add: 'pi mcp add anvil --url', prompt: 'pi' },
] as const
type AgentName = (typeof AGENTS)[number]['name']
// Which agent the page shows the commands for, kept for the next visit.
const AGENT_KEY = 'anvil.developer.agent'
const CODE_PROMPT =
  'Then, using the anvil MCP server, write a script that brings the arm up in the sim, homes it, and prints where its gripper is, and run it.'
const CONTROL_PROMPT =
  'Using the anvil MCP server, bring the robot up in the sim, home it, take the arms, raise each gripper 5 cm, and show me what the cameras see.'
const PROJECT_NAME = /^[a-z]([a-z0-9_-]{0,62}[a-z0-9])?$/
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
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1 rounded-md bg-surface-2 p-1">
      {options.map(({ id, icon, name, detail, disabled }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          disabled={disabled}
          onClick={() => onChange(id)}
          className={cn(
            'flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-2.5 py-1.5 rounded-sm px-3.5 text-sm text-ink-2 disabled:cursor-not-allowed disabled:opacity-40',
            // Side by side while each fits, a row each in a narrow column: a name over its detail needs the most room.
            detail === undefined ? 'min-w-28' : 'min-w-52',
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

/**
 * The command that starts `agent` writing code in a project of its own: a uv project depending on the SDK, `sdk` its
 * release on this machine, the sim with it, made in a new folder `name` where one is named, else wherever the agent is
 * started. The agent makes the project, so it is made on the computer the agent runs on.
 */
function codeStart(agent: string, name: string, sdk: string | undefined): string {
  const dependency = `anvil-robotics[sim]${sdk === undefined ? '' : `==${sdk}`}`
  const project = `Make this folder a uv project that depends on ${dependency}, unless it already is one.`
  return `${name === '' ? '' : `mkdir -p ${name} && cd ${name} && `}${agent} "${project} ${CODE_PROMPT}"`
}

/** The Developer page's first tab: a coding agent set up against this machine once, where it runs and the anvil server
 * added to it, then the two things it does with that server side by side, each started on its own prompt: write code on
 * the SDK, in a project the prompt has it make, and control the robot the web app holds. */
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
  const [projectName, setProjectName] = useState('')
  const sdk = useLoaded(loadSoftware).value?.sdk
  const away = where === 'wifi'

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-8 py-8">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-[-0.03em]">Build with a coding agent</h1>
        <p className="max-w-3xl text-base leading-6 text-muted">
          Point Claude Code, Codex, Gemini CLI or another coding agent at this robot. The robot&apos;s computer serves
          an MCP server, <code className="font-mono text-ink">anvil</code>, that hands the agent the Python SDK&apos;s
          documentation for exactly the release installed here, and the tools to run the robot: bring it up, move the
          arms, look through the cameras. Add it once, then have the agent write your code or drive the robot itself.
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
                name: 'The robot’s computer',
                detail: `localhost:${port}`,
              },
              {
                id: 'wifi',
                icon: <Laptop className="size-4.5 shrink-0" />,
                name: 'Another computer',
                detail:
                  network === null ? (
                    'The robot’s computer is on no network'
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
          {away && (
            <p className="text-sm text-muted">
              The computer has to be on the same network as the robot&apos;s computer to reach it.
            </p>
          )}
        </Step>

        <Step n={2} title="Add the anvil MCP server">
          <Segmented
            label="Your coding agent"
            value={agent.name}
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
          <CopyLine
            text={`${agent.add} ${origin}${MCP_PATH}`}
            label={`${agent.name}'s command adding the anvil server`}
          />
        </Step>

        <Step n={3} title={`Start ${agent.name} on what you want`}>
          <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-2">
            <Path
              icon={<Code2 className="size-5" />}
              title="Write code"
              about="A Python project of your own on the SDK. The agent sets it up with anvil-robotics and its sim, then writes your script and runs it."
              note={
                away
                  ? 'It runs in the sim on that computer, Linux or an Apple-silicon Mac; the real arms need the robot’s computer.'
                  : 'For the real arms, Deactivate here first: the script brings them up itself.'
              }
              start={codeStart(agent.prompt, PROJECT_NAME.test(projectName) ? projectName : '', sdk)}
              label={`${agent.name}'s first prompt, to write code`}
            >
              <label className="flex flex-col gap-1.5 text-sm text-muted">
                New folder, optional
                <span className="flex items-center gap-2 rounded-sm border border-line-strong bg-card px-3.5 focus-within:border-ink">
                  <FolderPlus className="size-4 shrink-0 text-muted" />
                  <input
                    className="min-w-0 flex-1 bg-transparent py-2.5 font-mono text-[15px] text-ink outline-none"
                    value={projectName}
                    onChange={(event) => setProjectName(event.target.value.toLowerCase())}
                    placeholder="pick-and-place"
                    aria-label="Project name"
                    aria-invalid={projectName !== '' && !PROJECT_NAME.test(projectName)}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </span>
                {projectName !== '' && !PROJECT_NAME.test(projectName) && (
                  <span className="text-warn">Start with a letter, then letters, digits, dashes or underscores.</span>
                )}
              </label>
            </Path>
            <Path
              icon={<Bot className="size-5" />}
              title="Control the robot"
              about="Nothing to install. The agent brings the robot up, moves the arms and looks through the cameras, and you watch it all on this page."
              note={
                away ? 'The scripts it writes run on that computer, and reach the robot over the network.' : undefined
              }
              start={`${agent.prompt} "${CONTROL_PROMPT}"`}
              label={`${agent.name}'s first prompt, to control the robot`}
            >
              <p className="flex items-center gap-2 rounded-sm bg-warn-bg px-3 py-2 text-sm text-warn">
                <TriangleAlert className="size-4 shrink-0" />
                On the hardware, the agent moves the real arms. Be careful, and keep clear of them.
              </p>
            </Path>
          </div>
        </Step>
      </Card>

      <p className="px-1 text-sm text-muted">
        No MCP in your agent, or working in a chat? Give it the SDK&apos;s docs as text:{' '}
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

/** One of the two things the agent does with the server: what it is, what else it needs, and the prompt starting it. */
function Path({
  icon,
  title,
  about,
  note,
  start,
  label,
  children,
}: {
  icon: ReactNode
  title: string
  about: string
  note?: string
  start: string
  label: string
  children?: ReactNode
}) {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-md border border-line bg-surface/40 p-4">
      <h3 className="flex items-center gap-2 text-[17px] font-semibold">
        {icon}
        {title}
      </h3>
      <p className="text-sm text-muted">{about}</p>
      {note !== undefined && <p className="text-sm text-muted">{note}</p>}
      {children}
      <div className="mt-auto">
        <CopyLine text={start} label={label} />
      </div>
    </section>
  )
}
