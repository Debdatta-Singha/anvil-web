import { TriangleAlert } from 'lucide-react'

import { ApiError, errorText } from '@/api/client'
import { summarize } from '@/api/findings'
import { cn } from '@/lib/utils'

/** Why a call did not go through: the backend's words, or, where the readiness check held it up, what did, findings
 * that say the same thing on one line and its warnings folded away beneath. Amber where all that held it up is a part
 * that did not answer, which leaves nothing broken; red for the rest. */
export function ErrorNote({ error, className }: { error: unknown; className?: string }) {
  if (error === null || error === undefined) return null
  const findings = error instanceof ApiError ? error.findings.filter((finding) => finding.severity !== 'pass') : []
  const blocking = findings.filter((finding) => finding.holds_up)
  const warnings = findings.filter((finding) => !finding.holds_up)
  const missingOnly = blocking.length > 0 && blocking.every((finding) => finding.severity === 'missing')
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col gap-1.5 rounded-md border px-4 py-3 text-sm',
        missingOnly ? 'border-warn/30 bg-warn-bg text-warn' : 'border-bad-line bg-bad-bg text-bad-ink',
        className
      )}
    >
      <p className="flex items-start gap-2 font-medium">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" />
        {blocking.length > 0
          ? `Not ready: ${missingOnly ? 'some parts did not answer' : `${count(blocking.length, 'problem')} to fix`}`
          : errorText(error)}
      </p>
      <Lines lines={summarize(blocking)} />
      {warnings.length > 0 && (
        <details className="pl-6">
          <summary className="cursor-pointer">{count(warnings.length, 'warning')}</summary>
          <Lines lines={summarize(warnings)} className="pt-1 pl-4" />
        </details>
      )}
    </div>
  )
}

function Lines({ lines, className }: { lines: string[]; className?: string }) {
  if (lines.length === 0) return null
  return (
    <ul className={cn('flex flex-col gap-1 pl-6', className)}>
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  )
}

function count(n: number, what: string): string {
  return `${n} ${what}${n === 1 ? '' : 's'}`
}
