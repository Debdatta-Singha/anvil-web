/** How near the arms stand to a keep-out box or to themselves: clear, near, or within its rule's margin. */
export type Tone = 'clear' | 'near' | 'inside'

export const TONES: Record<Tone, number> = { clear: 0x4f7cac, near: 0xe8a317, inside: 0xd92d20 }

// Nearer than this, meters, the arms show closing, before a rule's margin.
const NEAR_M = 0.05

/** The tone of a gap of `gap_m` against `margin_m`, or no margin for `null`; clear for no gap measured. */
export function toneOf(gap_m: number | undefined, margin_m: number | null): Tone {
  if (gap_m === undefined) return 'clear'
  if (gap_m <= (margin_m ?? 0)) return 'inside'
  return gap_m < NEAR_M ? 'near' : 'clear'
}
