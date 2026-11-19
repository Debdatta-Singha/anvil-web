import { useQuestEnabled } from '@/api/teleop'
import { ErrorNote } from '@/components/ErrorNote'
import { Switch } from '@/components/ui/Switch'

const HANDS = [
  { hand: 'left', label: 'Left controller' },
  { hand: 'right', label: 'Right controller' },
] as const

/** Which Quest controllers may drive: off, one drives nothing however far its grip is squeezed, as a controller
 *  strapped to a glove needs, its mount holding the grip down. Shown before Activate too, so a controller can be
 *  switched off before it could ever take an arm. */
export function QuestControllers() {
  const { enabled, put, action } = useQuestEnabled()
  if (enabled === null) return null

  return (
    <div className="flex shrink-0 flex-col gap-1.5" data-testid="quest-controllers">
      {HANDS.map(({ hand, label }) => (
        <label key={hand} className="flex items-center justify-between gap-3 px-1 text-sm font-medium">
          {label}
          <Switch
            checked={enabled[hand]}
            disabled={action.pending !== null}
            onCheckedChange={(on) => put({ ...enabled, [hand]: on })}
            aria-label={`${label} may drive`}
          />
        </label>
      ))}
      <span className="px-1 text-center text-[13px] text-muted">
        Off, a controller drives nothing however hard its grip is squeezed. On again with the grip held, it takes its
        arm from where it stands.
      </span>
      <ErrorNote error={action.error} />
    </div>
  )
}
