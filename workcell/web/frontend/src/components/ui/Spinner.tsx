import spinnerUrl from '@/assets/animations/anvil-spinner-brand-black.json?url'
import { Animation } from '@/components/Animation'
import { cn } from '@/lib/utils'

/** The Anvil mark turning, in the color of the text around it: what a control shows while what it asked for runs. */
export function Spinner({ className }: { className?: string }) {
  return <Animation src={spinnerUrl} className={cn('size-5 shrink-0 [&_path]:fill-current', className)} />
}
