import { useSyncExternalStore } from 'react'

import { EXTRA_TILES, type TileKind } from '@/health/tiles'

// Where the browser keeps which of the tiles an operator chooses the header shows, for the next visit: a screen of its
// own, the box's or a laptop's, each chooses for itself.
const SHOWN_KEY = 'anvil.tiles.shown'
const DEFAULT: TileKind[] = []

const listeners = new Set<() => void>()
let shown: TileKind[] = read()

function read(): TileKind[] {
  try {
    const kept = localStorage.getItem(SHOWN_KEY)
    if (kept === null) return DEFAULT
    const known = EXTRA_TILES.map(({ kind }) => kind)
    return (JSON.parse(kept) as string[]).filter((kind): kind is TileKind => known.includes(kind as TileKind))
  } catch {
    return DEFAULT
  }
}

/** The chosen tiles the header shows beside the health tiles, as last chosen here. */
export function useShownTiles(): TileKind[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => shown
  )
}

/** Shows `kind`'s tile or hides it, kept for the next visit. */
export function showTile(kind: TileKind, on: boolean): void {
  shown = on ? [...shown.filter((one) => one !== kind), kind] : shown.filter((one) => one !== kind)
  try {
    localStorage.setItem(SHOWN_KEY, JSON.stringify(shown))
  } catch {
    // A browser that keeps nothing shows the choice for this visit only.
  }
  for (const listener of listeners) listener()
}
