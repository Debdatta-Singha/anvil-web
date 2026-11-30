import { useEffect } from 'react'

import { DATA_PARTS } from './dataParts'

/**
 * Settings › Data: everything about what is recorded and where it goes, each part short, under its own heading on one
 * page; `at` is the part the page opens at.
 */
export function Data({ at }: { at: string | null }) {
  useEffect(() => {
    if (at !== null) document.getElementById(`data-${at}`)?.scrollIntoView({ block: 'start' })
  }, [at])
  return (
    <div className="flex flex-col gap-8">
      {DATA_PARTS.map(({ id, label, Part }) => (
        <section
          key={id}
          id={`data-${id}`}
          aria-labelledby={`data-${id}-heading`}
          className="flex scroll-mt-2 flex-col gap-3"
        >
          <h2 id={`data-${id}-heading`} className="px-1 text-lg font-semibold">
            {label}
          </h2>
          <Part />
        </section>
      ))}
    </div>
  )
}
