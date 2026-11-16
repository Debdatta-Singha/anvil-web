import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'

import { episodeLabel } from '@/api/teleop'
import { Page } from '@/components/Page'
import { buttonVariants } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { useHealth } from '@/health/context'
import { cn } from '@/lib/utils'

import { Inspect } from './control/Inspect'
import { inspectPath, neighborsOf } from './control/inspection'

/**
 * Inspect at `/data/<session>/<index>`, an episode filling a page of its own: the session it is in a tap back to Data,
 * and the episodes either side of it a tap away.
 */
export default function InspectPage() {
  const params = useParams()
  const navigate = useNavigate()
  const { glance } = useHealth()
  const { sessions } = glance
  const session = params.session ?? ''
  const index = Number(params.index)
  const episode = sessions.episodes.find((one) => one.session === session && one.index === index && one.finished)
  const { previous, next } = neighborsOf(sessions.episodes, { session, index })
  const back = `/data?session=${encodeURIComponent(session)}`
  const step = (to: typeof previous, label: string, Icon: typeof ChevronLeft) =>
    to ? (
      <Link to={inspectPath(to)} aria-label={`${label} episode`} className={buttonVariants({ size: 'icon' })}>
        <Icon />
      </Link>
    ) : (
      <span aria-hidden className={cn(buttonVariants({ size: 'icon' }), 'cursor-default opacity-30')}>
        <Icon />
      </span>
    )

  return (
    <Page
      title={`Episode ${episodeLabel(index)}`}
      header={
        <>
          <Link to={back} className="truncate px-2 text-sm font-medium text-muted underline hover:text-ink">
            {session}
          </Link>
          {step(previous, 'Previous', ChevronLeft)}
          {step(next, 'Next', ChevronRight)}
        </>
      }
    >
      {episode ? (
        <Inspect
          key={`${episode.session}/${episode.index}`}
          episode={episode}
          saved={glance.saved}
          sessions={sessions}
          recording={glance.recording}
          onDeleted={() => {
            sessions.reload()
            void navigate(back)
          }}
        />
      ) : sessions.sessions === null ? (
        <p className="flex items-center gap-2 text-muted">
          <Spinner className="size-4" />
          Reading the episodes…
        </p>
      ) : (
        <p className="text-muted">
          No finished episode {episodeLabel(index)} in {session}: it may have been deleted.{' '}
          <Link to={back} className="font-medium underline">
            Back to the session
          </Link>
        </p>
      )}
    </Page>
  )
}
