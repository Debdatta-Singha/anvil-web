import type { ComponentType } from 'react'

import { Annotations } from './Annotations'
import { Compression } from './Compression'
import { Dagger } from './Dagger'
import { Folders } from './Folders'
import { Foxglove } from './Foxglove'

/**
 * The parts of Settings › Data, in the order the page shows them. Each was a section of its own once, and its `id`
 * as the page's `tab` still opens Data at it.
 */
export const DATA_PARTS: { id: string; label: string; Part: ComponentType }[] = [
  { id: 'annotations', label: 'Annotations', Part: Annotations },
  { id: 'dagger', label: 'DAgger', Part: Dagger },
  { id: 'compression', label: 'Compression', Part: Compression },
  { id: 'folders', label: 'Folders', Part: Folders },
  { id: 'foxglove', label: 'Foxglove', Part: Foxglove },
]
