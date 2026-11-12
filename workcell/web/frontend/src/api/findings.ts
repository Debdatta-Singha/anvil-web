/** What each readiness severity is called on the page. */
const SEVERITY_LABELS: Record<string, string> = { pass: 'Passed', warn: 'Warning', missing: 'Missing', fail: 'Failed' }

export function severityLabel(severity: string): string {
  return SEVERITY_LABELS[severity] ?? severity
}

/** Whether a finding shows as a problem rather than a warning: a part that did not answer, or one that is wrong. */
export function isProblem(severity: string): boolean {
  return severity === 'fail' || severity === 'missing'
}
