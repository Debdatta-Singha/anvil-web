import { TriangleAlert } from 'lucide-react'
import { useState } from 'react'

import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/Dialog'
import { cn } from '@/lib/utils'

import { MECH_ROBOTS, mechOf } from './assembly'
import { NextButton, StepLayout } from './StepLayout'

/**
 * Step 3: how each robot goes together, yours first, with the photos docs.anvil.bot's setup guides show. An OpenYAM's
 * base orientation is the step before's, with the robot.
 */
export function Mechanical({
  yourRobot,
  onBack,
  onNext,
}: {
  yourRobot: string | null
  onBack: () => void
  onNext: () => void
}) {
  const yours = mechOf(yourRobot)
  // The operator's own pick, else theirs once the saved mode has been read, which may be after this step first shows.
  const [picked, setShown] = useState<(typeof MECH_ROBOTS)[number] | null>(null)
  const mech = picked ?? yours ?? MECH_ROBOTS[0]!
  return (
    <StepLayout
      title="Mechanical setup"
      lead={
        yours
          ? 'Showing the steps for your system. Tap another robot to see its steps.'
          : 'Pick your robot to see its steps.'
      }
      onBack={onBack}
      actions={<NextButton onClick={onNext} />}
    >
      <div role="group" aria-label="Robot" className="grid grid-cols-3 gap-1 rounded-md bg-surface p-1">
        {MECH_ROBOTS.map((candidate) => (
          <button
            key={candidate.label}
            type="button"
            aria-pressed={candidate === mech}
            onClick={() => setShown(candidate)}
            className={cn(
              'flex h-12 cursor-pointer items-center justify-center gap-2 rounded-[11px] text-[15px] whitespace-nowrap',
              candidate === mech ? 'bg-ink font-semibold text-white' : 'font-medium hover:bg-surface-2'
            )}
          >
            {candidate.label}
            {candidate === yours && (
              <span
                className={cn(
                  'rounded-[5px] px-1.5 py-0.5 text-[11px] font-semibold text-ink',
                  candidate === mech ? 'bg-accent' : 'bg-line'
                )}
              >
                Your system
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="flex flex-col rounded-lg border border-line px-5 pb-5">
        {mech.steps.map((step, index) => (
          <section key={step.title} className="flex flex-col gap-3.5 border-b border-line pt-5 pb-6">
            {step.photo && (
              <Dialog>
                <DialogTrigger aria-label={`Enlarge: ${step.photo.alt}`} className="block w-full cursor-zoom-in">
                  <img
                    src={step.photo.src}
                    alt={step.photo.alt}
                    loading="lazy"
                    className="h-72 w-full rounded-md bg-[#f7f7f5] object-contain"
                  />
                </DialogTrigger>
                <DialogContent title={step.title} description={step.photo.alt} className="max-w-6xl">
                  <img
                    src={step.photo.src}
                    alt={step.photo.alt}
                    className="max-h-[calc(100dvh-160px)] w-full rounded-md bg-[#f7f7f5] object-contain"
                  />
                </DialogContent>
              </Dialog>
            )}
            <div className="flex gap-4">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-ink text-[15px] font-bold text-white">
                {index + 1}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <h3 className="text-xl leading-8 font-semibold">{step.title}</h3>
                <p className="text-base leading-6 text-ink-2">{step.body}</p>
                {step.parts && (
                  <div className="flex flex-wrap gap-1.5">
                    {step.parts.map((part) => (
                      <span key={part} className="rounded-[6px] bg-surface px-2 py-1 font-mono text-xs">
                        {part}
                      </span>
                    ))}
                  </div>
                )}
                {step.warn && (
                  <div className="flex items-start gap-2.5 rounded-[10px] bg-[#fff1ea] px-3 py-2.5 text-sm leading-5">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0 text-accent" />
                    <span>{step.warn}</span>
                  </div>
                )}
              </div>
            </div>
          </section>
        ))}
        <p className="mt-4 text-[13px] leading-[19px] text-muted">
          Handy tools: C-clamps, a hex key set and a stripped-screw extractor.
        </p>
      </div>
    </StepLayout>
  )
}
