/** What each readiness severity is called on the page. */
const SEVERITY_LABELS: Record<string, string> = { pass: 'Passed', warn: 'Warning', missing: 'Missing', fail: 'Failed' }

export function severityLabel(severity: string): string {
  return SEVERITY_LABELS[severity] ?? severity
}

/** Whether a finding shows as a problem rather than a warning: a part that did not answer, or one that is wrong. */
export function isProblem(severity: string): boolean {
  return severity === 'fail' || severity === 'missing'
}

// The most lines a summary of findings runs to; past it, the rest are counted.
const SUMMARY_LINES = 3

/**
 * `findings` as a few lines rather than one each: those that say the same thing gathered on one line, their subjects
 * named together, the longest groups first, and past a few lines how many more there are.
 */
export function summarize(findings: { subject: string; detail: string }[]): string[] {
  const groups = new Map<string, string[]>()
  for (const { subject, detail } of findings) groups.set(detail, [...(groups.get(detail) ?? []), subject])
  const lines = [...groups]
    .sort(([, a], [, b]) => b.length - a.length)
    .map(([detail, subjects]) => `${subjects.join(', ')}: ${detail}`)
  if (lines.length <= SUMMARY_LINES) return lines
  const rest = lines.length - (SUMMARY_LINES - 1)
  return [...lines.slice(0, SUMMARY_LINES - 1), `and ${rest} more`]
}
