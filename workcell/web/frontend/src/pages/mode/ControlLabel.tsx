import { controlLabel, type Mode } from '@/api/workcell'

/** A mode's control by name, as `controlLabel` says it; `fallback` for no mode. */
export function ControlLabel({ mode, fallback = '—' }: { mode: Mode | null | undefined; fallback?: string }) {
  if (mode === null || mode === undefined) return fallback
  return <span className="truncate">{controlLabel(mode)}</span>
}
