import { CircleAlert, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router'

import { call, client } from '@/api/client'
import { canStateLabel, isLive } from '@/api/motors'
import { PHASE_LABELS } from '@/api/phases'
import { stream } from '@/api/stream'
import { episodeLabel } from '@/api/teleop'
import type { CameraConfig } from '@/api/workcell'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Dialog, DialogContent } from '@/components/ui/Dialog'
import { useAction } from '@/lib/useAction'
import { cn } from '@/lib/utils'
import { episodeNow, type Glance } from '@/pages/control/glance'
import { armLabel } from '@/pages/robot-info/data'
import { QuestControllers } from '@/pages/control/QuestControllers'
import { HeadsetHealth } from '@/quest/QuestHealth'

import { WINDOW_TEXT, type Problem } from './categories'
import { useHealth } from './context'
import { MotorGrid } from './MotorGrid'

/** One category's details over the page, opened from its tile or from a notification: what is wrong, then the rest. */
export function HealthModal() {
  const { opened, open, categories, glance, canDrops } = useHealth()
  const navigate = useNavigate()
  const leaders = opened === 'leaders'
  const category = categories.find((candidate) => candidate.id === (leaders ? 'motors' : opened))
  const deepDive = (to: string) => {
    open(null)
    void navigate(to)
  }

  return (
    <Dialog open={category !== undefined} onOpenChange={(next) => !next && open(null)}>
      {category && (
        <DialogContent
          title={leaders ? 'Leaders' : category.label}
          description={
            leaders ? leadersText(glance) : category.problems.length === 0 ? 'Everything is working.' : undefined
          }
          className="max-w-200"
        >
          <Problems problems={category.problems} />
          {category.id === 'control' && <ControlDetails glance={glance} />}
          {category.id === 'can' && <CanDetails glance={glance} canDrops={canDrops} />}
          {category.id === 'motors' && (
            <MotorGrid glance={glance} onJoint={(actuator) => deepDive(`/info?joint=${actuator}`)} />
          )}
          {(category.id === 'quest' || leaders) && glance.driver?.kind === 'float' && (
            <FloatHolds teleop={leaders ? 'leader arms' : 'Quest'} onOpen={() => deepDive(FLOAT_SETTINGS)} />
          )}
          {category.id === 'quest' && <QuestDetails glance={glance} />}
          {category.id === 'cameras' && <CameraDetails glance={glance} />}
          {category.id === 'episode' && <EpisodeDetails glance={glance} />}
          <div className="flex justify-end">
            <Button variant="quiet" size="sm" onClick={() => deepDive('/info?view=errors')}>
              Everything on Robot
            </Button>
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}

// Where the Float switch is.
const FLOAT_SETTINGS = '/settings?tab=tuning'

/** How to hand the arms back to `teleop` from the Float setting holding them, and the way to its switch. */
function FloatHolds({ teleop, onOpen }: { teleop: string; onOpen: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm">
        Switch Float off, in Settings › Gains &amp; speeds, to hand the arms back to the {teleop}.
      </p>
      <Button variant="dark" size="sm" onClick={onOpen}>
        Open Float in Settings
      </Button>
    </div>
  )
}

/** Whether the leader arms drive the followers now, and if not, why. */
function leadersText(glance: Glance): string {
  if (glance.driver?.kind === 'leader_follower') return 'Connected: each follower follows its leader.'
  if (glance.driver?.kind === 'float') return 'Floating: the followers do not follow the leaders now.'
  if (isLive(glance.robot)) return 'Not attached: the followers do not follow the leaders now.'
  return 'Not connected: Activate brings the leaders up with the followers.'
}

function Problems({ problems }: { problems: Problem[] }) {
  if (problems.length === 0) return null
  return (
    <ul className="flex flex-col gap-1.5">
      {problems.map((problem) => (
        <li
          key={problem.key}
          className={cn(
            'flex items-start gap-2.5 rounded-sm px-3 py-2 text-[15px]',
            problem.tone === 'bad' ? 'bg-bad-bg text-bad-ink' : 'bg-warn-bg text-warn'
          )}
        >
          {problem.tone === 'bad' ? (
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
          ) : (
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          )}
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="font-medium">{problem.text}</span>
            {problem.detail && <span className="text-sm break-words">{problem.detail}</span>}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Label and value rows, two columns. */
function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted">{label}</dt>
          <dd className="font-mono">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function ControlDetails({ glance }: { glance: Glance }) {
  const { robot, state } = glance
  if (robot === undefined)
    return <p className="text-sm text-muted">The page is not connected to the robot&apos;s computer.</p>
  return (
    <Facts
      rows={[
        [
          'Phase',
          `${PHASE_LABELS[robot.phase]}${robot.phase === 'up' ? (robot.homed ? ', homed' : ', not homed') : ''}`,
        ],
        ['Controller', robot.active ?? state?.active ?? '—'],
        ['Loop', robot.achieved_hz ? `${Math.round(robot.achieved_hz)} of ${robot.rate_hz} Hz` : '—'],
        ['Late ticks', robot.late_us == null ? '—' : `${robot.late_us} µs late, at most ${robot.most_late_us ?? 0} µs`],
        ['Active since', robot.up_since ? new Date(robot.up_since).toLocaleTimeString() : '—'],
        ['In the sim', robot.sim ? 'yes' : 'no'],
      ]}
    />
  )
}

/** How many frames got through, as a share over the window it is counted in, or why there is none yet: counted per
 * episode only while one records. */
function pctText(shares: Glance['shares'], pct: number | null | undefined): string {
  const window = shares?.window ?? 'episode'
  if (pct !== null && pct !== undefined) return `${pct.toFixed(1)}% ${WINDOW_TEXT[window].replace(/^in /, '')}`
  return window === 'episode' ? 'Shown while recording' : 'Not measured yet'
}

function CanDetails({ glance, canDrops }: { glance: Glance; canDrops: number | null }) {
  if (glance.robot?.sim === true) {
    return <p className="text-sm text-muted">The sim has no CAN interfaces: the arms answer the loop directly.</p>
  }
  const report = glance.hardware.report
  const links = report?.links ?? []
  const card = glance.canCard
  const cardRow: [string, ReactNode][] = card
    ? [['PCIe CAN card', `${card.address} · ${card.lost === null ? 'answering' : 'lost'}`]]
    : []
  const answered: [string, ReactNode] = ['Motor messages received', pctText(glance.shares, glance.shares?.can_good_pct)]
  if (links.length === 0) {
    return (
      <>
        <Facts rows={[answered, ...cardRow]} />
        <p className="text-sm text-muted">No CAN interfaces to show while the robot is inactive.</p>
      </>
    )
  }
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-[13px] text-muted">
            <tr>
              {['Arm', 'Interface', 'State', 'Error counters (rx / tx)', 'Dropped', 'Packets (rx / tx)'].map((head) => (
                <th key={head} className="py-1.5 pr-3 font-semibold">
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {links.map((link) => (
              <tr key={link.interface} className="border-t border-line font-mono">
                <td className="py-2 pr-3 font-sans font-semibold">
                  {link.arm ? armLabel(glance.saved, link.arm) : '—'}
                </td>
                <td className="py-2 pr-3">{link.interface}</td>
                <td className="py-2 pr-3">{link.state === null ? '—' : canStateLabel(link.state)}</td>
                <td className="py-2 pr-3">
                  {link.rx_error_counter ?? '—'} / {link.tx_error_counter ?? '—'}
                </td>
                <td className="py-2 pr-3">{(link.rx_dropped ?? 0) + (link.tx_dropped ?? 0)}</td>
                <td className="py-2 pr-3">
                  {link.rx_packets ?? '—'} / {link.tx_packets ?? '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Facts
        rows={[
          answered,
          ...cardRow,
          ['Dropped since Activate', canDrops ?? '—'],
          ['Interfaces standing in', (report?.aliased ?? []).join(', ') || 'none: every arm on its own interface'],
        ]}
      />
    </>
  )
}

function QuestDetails({ glance }: { glance: Glance }) {
  const { driver } = glance
  if (driver?.kind !== 'quest') {
    return (
      <>
        <QuestControllers />
        {driver?.kind !== 'float' && (
          <p className="text-sm text-muted">Quest teleop is not on: Activate turns it on.</p>
        )}
        <HeadsetHealth />
      </>
    )
  }
  const status = driver.status
  return (
    <>
      <QuestControllers />
      <Facts
        rows={[
          ['Headset', status.connected ? 'tracking' : status.ready ? 'ready, no poses yet' : 'checking'],
          ['Pose rate', status.frame_hz === null ? '—' : `${Math.round(status.frame_hz)} Hz`],
          ['Paused', status.paused ? 'yes' : 'no'],
          ...status.arms.map((arm): [string, ReactNode] => [armLabel(glance.saved, arm.name), arm.state ?? '—']),
        ]}
      />
      <HeadsetHealth />
    </>
  )
}

function CameraDetails({ glance }: { glance: Glance }) {
  const action = useAction()
  const wanted = (glance.saved?.cameras ?? []) as CameraConfig[]
  if (wanted.length === 0) {
    return <p className="text-sm text-muted">The workcell names no camera; add them in Settings.</p>
  }
  const notDelivering = wanted.some(
    (camera) => glance.cameras.find((open) => open.name === camera.name)?.error !== null
  )
  const recording = glance.recording?.recording === true
  return (
    <div className="flex flex-col gap-3">
      <Facts rows={[['Frames received, worst camera', pctText(glance.shares, glance.shares?.frames_good_pct)]]} />
      <Facts
        rows={wanted.map((camera): [string, ReactNode] => {
          const status = glance.cameras.find((open) => open.name === camera.name)
          const size = `${camera.mode.width_px}×${camera.mode.height_px}`
          if (status === undefined) return [camera.name, `Not open · ${size}`]
          if (status.error !== null) return [camera.name, status.error]
          const fps = status.achieved_fps === null ? null : Math.round(status.achieved_fps)
          const rate = fps === null ? 'Starting' : fps < status.fps ? `${fps} of ${status.fps} fps` : `${fps} fps`
          const dropped = status.frames_dropped
          const drops = dropped === 0 ? 'no frames dropped' : `${dropped} ${dropped === 1 ? 'frame' : 'frames'} dropped`
          return [camera.name, `${rate} · ${drops} · ${size}`]
        })}
      />
      {isLive(glance.robot) && notDelivering && (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="sm"
            disabled={recording || action.pending !== null}
            onClick={() =>
              action.run('cameras', async () => {
                await call(client.POST('/api/v1/cameras'))
                await stream.flush()
              })
            }
          >
            Open them again
          </Button>
          <span className="text-sm text-muted">
            {recording
              ? 'Once the recording ends: the episode keeps the cameras it started with.'
              : 'Plug a camera back in first; the arms do not move.'}
          </span>
          <ErrorNote error={action.error} className="w-full" />
        </div>
      )}
    </div>
  )
}

function EpisodeDetails({ glance }: { glance: Glance }) {
  const { episode, last } = episodeNow(glance)
  const recording = glance.recording
  return (
    <Facts
      rows={[
        ['Session', glance.sessions.pinned?.name ?? '—'],
        [recording?.recording ? 'Recording' : 'Next', episode === null ? '—' : episodeLabel(episode)],
        ['Last saved', last > 0 ? episodeLabel(last) : '—'],
      ]}
    />
  )
}
