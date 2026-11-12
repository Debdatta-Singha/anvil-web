import { CONTROLS, type Control } from '@/api/workcell'

/** A control's name; `fallback` for none. */
export function ControlLabel({ control, fallback = '—' }: { control: Control | undefined; fallback?: string }) {
  const option = CONTROLS.find((candidate) => candidate.id === control)
  if (option === undefined) return fallback
  return <span className="truncate">{option.label}</span>
}
