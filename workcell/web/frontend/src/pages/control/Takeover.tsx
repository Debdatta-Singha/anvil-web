import { Bot, Hand } from 'lucide-react'

import { call, client, type Schemas } from '@/api/client'
import { ErrorNote } from '@/components/ErrorNote'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { useAction } from '@/lib/useAction'

import type { Glance } from './glance'

/**
 * While a policy drives beside teleop: one big button that takes the arms over from it, to correct it, and hands them
 * back. The arms hold between the two, the Quest driving once its grip closes again, and a recording carries on through
 * it, saying so. Under it, who drives and whether the policy is sending.
 */
export function Takeover({ glance }: { glance: Glance }) {
  const action = useAction()
  const policy = glance.robot?.policy ?? null
  const teleop = policy?.driving === 'teleop'
  const by = teleop ? 'policy' : 'teleop'
  return (
    <div className="flex shrink-0 flex-col gap-1.5" data-testid="takeover">
      <Button
        variant={teleop ? 'quiet' : 'dark'}
        className="h-12 rounded-lg text-[16px]"
        disabled={policy === null || glance.robot?.phase !== 'up' || action.pending !== null}
        onClick={() => void action.run(by, () => call(client.PUT('/api/v1/driving', { body: { by } })))}
      >
        {action.pending !== null ? <Spinner /> : teleop ? <Bot /> : <Hand />}
        {teleop ? 'Hand back to policy' : 'Take over'}
      </Button>
      <span className="px-1 text-center text-[13px] text-muted">{policyLine(policy)}</span>
      <ErrorNote error={action.error} />
    </div>
  )
}

/** Who drives, and whether the policy is sending, in a line; `null` while the robot is not up. */
function policyLine(policy: Schemas['PolicyState'] | null): string {
  if (policy === null) return 'Activate, and the policy drives'
  const last = policy.since_last_sent_s
  const sending = last !== null && last < 1
  if (policy.driving === 'teleop') {
    if (sending) return "You're driving · the policy runs, its commands held back"
    return last === null ? "You're driving · no policy yet" : `You're driving · the policy last sent ${agoText(last)}`
  }
  const name = policy.client ?? 'The policy'
  if (last === null) return `${name} drives · nothing received yet`
  return `${name} drives · ${sending ? 'receiving' : `last command ${agoText(last)}`}`
}

function agoText(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)} s ago`
  return `${Math.round(seconds / 60)} min ago`
}
