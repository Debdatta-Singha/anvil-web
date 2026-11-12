import { TriangleAlert } from 'lucide-react'

import { ApiError, errorText, type Finding } from '@/api/client'
import { severityLabel } from '@/api/findings'
import { cn } from '@/lib/utils'

/** Why a call did not go through: the backend's words, or, where the readiness check held it up, each finding that
 * did, its warnings folded away beneath them. */
export function ErrorNote({ error, className }: { error: unknown; className?: string }) {
  if (error === null || error === undefined) return null
  const findings = error instanceof ApiError ? error.findings.filter((finding) => finding.severity !== 'pass') : []
  const blocking = findings.filter((finding) => finding.holds_up)
  const warnings = findings.filter((finding) => !finding.holds_up)
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col gap-1.5 rounded-md border border-bad-line bg-bad-bg px-4 py-3 text-sm text-bad-ink',
        className
      )}
    >
      <p className="flex items-start gap-2 font-medium">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" />
        {blocking.length > 0 ? `Not ready: ${count(blocking.length, 'problem')} to fix` : errorText(error)}
      </p>
      <FindingList findings={blocking} />
      {warnings.length > 0 && (
        <details className="pl-6">
          <summary className="cursor-pointer">{count(warnings.length, 'warning')}</summary>
          <FindingList findings={warnings} className="pt-1 pl-4" />
        </details>
      )}
    </div>
  )
}

function FindingList({ findings, className }: { findings: Finding[]; className?: string }) {
  if (findings.length === 0) return null
  return (
    <ul className={cn('flex flex-col gap-1 pl-6', className)}>
      {findings.map((finding) => (
        <li key={`${finding.subject}:${finding.detail}`}>
          <span className="font-semibold">{severityLabel(finding.severity)}</span> · {finding.subject}: {finding.detail}
        </li>
      ))}
    </ul>
  )
}

function count(n: number, what: string): string {
  return `${n} ${what}${n === 1 ? '' : 's'}`
}
