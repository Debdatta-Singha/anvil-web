import type { Phase } from './client'

/** What a phase is called on the page. */
export const PHASE_LABELS: Record<Phase, string> = {
  down: 'Off',
  starting: 'Starting…',
  up: 'On',
  homing: 'Moving…',
  burning_in: 'Burn-in…',
  stopping: 'Stopping…',
  estopped: 'E-stopped',
  failed: 'Fault',
}
