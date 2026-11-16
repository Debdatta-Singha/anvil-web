import { Box, Move3d, Plus, Scaling, Trash2, X } from 'lucide-react'
import { lazy, Suspense, useState, type ReactNode } from 'react'

import {
  ACTIONS,
  BOX_COLORS,
  groupsOf,
  useCollisions,
  withBox,
  type CollisionAction,
  type CollisionBox,
  type CollisionRule,
  type Collisions as CollisionSettings,
} from '@/api/collisions'
import { ErrorNote } from '@/components/ErrorNote'
import { Loading } from '@/components/Loading'
import { Button } from '@/components/ui/Button'
import { Card, CardLabel } from '@/components/ui/Card'
import { useHealth } from '@/health/context'
import { cn } from '@/lib/utils'

import { useArmLabels } from '../robot-info/data'
import type { EditMode } from '../robot-info/keepOutScene'
import { useKeepOut } from '../robot-info/useKeepOut'
import { NumberField } from './NumberField'

// three.js and the URDF loader are most of the page's weight; only the box editor needs them here.
const RobotScene = lazy(() => import('../robot-info/RobotScene'))

// Where a new box stands in the robot's frame, meters: ahead of the base, at a working height, for the operator to drag.
const NEW_BOX = {
  center_m: [0.45, 0, 0.15] as [number, number, number],
  size_m: [0.15, 0.15, 0.15] as [number, number, number],
}
// The editor draws the robot and its boxes alone: none of the robot view's overlays or cameras.
const NO_OVERLAYS = { tint: 'off', clampFlash: false, targetGhost: false, gripperTrails: false } as const
const SELECT = 'h-9 rounded-sm border border-line-strong bg-card px-2 text-sm'
const TEXT =
  'h-9 min-w-0 rounded-sm border border-line-strong bg-card px-2.5 text-sm outline-none focus-visible:border-ink'

/**
 * Collisions: what happens as the arms close on themselves and on each keep-out box — hold, warn or nothing — and how
 * near, every box with its own color and group. The boxes are placed in a 3D view of the robot, opened with Configure.
 * Every change is saved a moment after it is made, and a robot up takes it from the collision stop's next look.
 */
export function Collisions() {
  const { collisions, edit, error } = useCollisions({ follow: false })
  const { glance } = useHealth()
  const [configuring, setConfiguring] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)

  if (glance.saved === null) {
    return (
      <Card className="items-center gap-2 py-10 text-center">
        <span className="text-xl font-semibold">No workcell chosen yet</span>
        <span className="max-w-110 text-[15px] text-muted">Pick the robot and how you drive it under Arms.</span>
      </Card>
    )
  }
  if (collisions === undefined) {
    return error === null ? (
      <p className="px-1 text-muted">Reading the collision settings…</p>
    ) : (
      <ErrorNote error={error} />
    )
  }

  const add = () => {
    const taken = new Set(collisions.boxes.map((box) => box.name))
    let number = collisions.boxes.length + 1
    while (taken.has(`Box ${number}`)) number += 1
    const name = `Box ${number}`
    const rule: CollisionRule = {
      action: 'hold',
      margin_m: collisions.self_collision.margin_m,
      color: BOX_COLORS[collisions.boxes.length % BOX_COLORS.length] ?? BOX_COLORS[0]!,
      group: '',
    }
    edit({ ...collisions, boxes: [...collisions.boxes, { name, ...NEW_BOX, rule }] })
    setSelected(name)
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-3">
        <div className="flex flex-col gap-1">
          <CardLabel>The robot itself</CardLabel>
          <p className="max-w-150 text-sm leading-5 text-muted">
            Every pair of the robot&rsquo;s parts that can touch, checked on the outlines of their meshes. The margin is
            how near two parts may close before the action is taken.
          </p>
        </div>
        <span className="text-sm font-semibold">An arm on the other arm or the torso</span>
        <RuleFields
          label="the other arm or the torso"
          rule={collisions.self_collision}
          onChange={(self_collision) => edit({ ...collisions, self_collision })}
        />
        <span className="text-sm font-semibold">An arm on itself</span>
        <RuleFields
          label="its own links"
          rule={collisions.within_arm_collision}
          onChange={(within_arm_collision) => edit({ ...collisions, within_arm_collision })}
        />
      </Card>
      <Card className="gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <CardLabel>Keep-out boxes</CardLabel>
            <p className="max-w-150 text-sm leading-5 text-muted">
              Space the arms stay out of: a table, a wall, a fixture. Each box has its own action and margin, a color it
              is drawn in, and a group to list it under. Configure opens the robot to place them.
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant={configuring ? 'dark' : 'quiet'} size="sm" onClick={() => setConfiguring(!configuring)}>
              {configuring ? <X className="size-4" /> : <Box className="size-4" />}
              {configuring ? 'Close the editor' : 'Configure'}
            </Button>
            <Button variant="primary" size="sm" onClick={add}>
              <Plus className="size-4" />
              Add box
            </Button>
          </div>
        </div>
        {configuring && <BoxEditor collisions={collisions} edit={edit} selected={selected} onSelect={setSelected} />}
        {collisions.boxes.length === 0 && (
          <p className="text-sm text-muted">No boxes yet: Add box puts one ahead of the robot.</p>
        )}
        <datalist id="collision-groups">
          {groupsOf(collisions.boxes)
            .filter(({ group }) => group !== '')
            .map(({ group }) => (
              <option key={group} value={group} />
            ))}
        </datalist>
        {groupsOf(collisions.boxes).map(({ group, boxes }) => (
          <div key={group} className="flex flex-col gap-1 border-t border-line pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-muted">
                {group === '' ? 'In no group' : group} · {boxes.length} {boxes.length === 1 ? 'box' : 'boxes'}
              </span>
              <label className="flex items-center gap-2 text-[13px] text-muted">
                Set all to
                <select
                  aria-label={`Set every box ${group === '' ? 'in no group' : `in ${group}`} to`}
                  className={SELECT}
                  value=""
                  onChange={(event) => {
                    const action = event.target.value as CollisionAction
                    const named = new Set(boxes.map((box) => box.name))
                    edit({
                      ...collisions,
                      boxes: collisions.boxes.map((box) =>
                        named.has(box.name) ? { ...box, rule: { ...box.rule, action } } : box
                      ),
                    })
                  }}
                >
                  <option value="" disabled>
                    —
                  </option>
                  {ACTIONS.map((action) => (
                    <option key={action.value} value={action.value}>
                      {action.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {boxes.map((box) => (
              <BoxRow
                key={box.name}
                box={box}
                taken={collisions.boxes.map((other) => other.name)}
                selected={configuring && box.name === selected}
                onSelect={configuring ? () => setSelected(box.name === selected ? null : box.name) : undefined}
                onChange={(next) => {
                  if (next.name !== box.name && selected === box.name) setSelected(next.name)
                  edit(withBox(collisions, box.name, () => next))
                }}
                onDelete={() => edit({ ...collisions, boxes: collisions.boxes.filter((other) => other !== box) })}
              />
            ))}
          </div>
        ))}
        <ErrorNote error={error} />
      </Card>
    </div>
  )
}

/** One rule's action and margin, the margin in millimeters, with what the action chosen does. */
function RuleFields({
  label,
  rule,
  onChange,
}: {
  label: string
  rule: CollisionRule
  onChange: (rule: CollisionRule) => void
}) {
  const help = ACTIONS.find((action) => action.value === rule.action)?.help
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <ActionSelect label={label} action={rule.action} onChange={(action) => onChange({ ...rule, action })} />
      <MarginField label={label} rule={rule} onChange={onChange} />
      <span className="min-w-0 flex-1 text-[13px] text-muted">{help}</span>
    </div>
  )
}

function ActionSelect({
  label,
  action,
  onChange,
}: {
  label: string
  action: CollisionAction
  onChange: (action: CollisionAction) => void
}) {
  return (
    <select
      aria-label={`What closing on ${label} does`}
      className={SELECT}
      value={action}
      onChange={(event) => onChange(event.target.value as CollisionAction)}
    >
      {ACTIONS.map((offered) => (
        <option key={offered.value} value={offered.value}>
          {offered.label}
        </option>
      ))}
    </select>
  )
}

function MarginField({
  label,
  rule,
  onChange,
}: {
  label: string
  rule: CollisionRule
  onChange: (rule: CollisionRule) => void
}) {
  return (
    <label
      className="flex items-center gap-2 text-sm text-muted"
      title="How near the arms may close before the action is taken"
    >
      within
      <NumberField
        label={`${label} margin in millimeters`}
        className="w-18"
        value={Math.round(rule.margin_m * 10000) / 10}
        disabled={rule.action === 'off'}
        onCommit={(mm) => onChange({ ...rule, margin_m: mm / 1000 })}
      />
      mm
    </label>
  )
}

/** One box: its color, name, action and margin, its group, and, in the editor, picking it to drag. */
function BoxRow({
  box,
  taken,
  selected,
  onSelect,
  onChange,
  onDelete,
}: {
  box: CollisionBox
  taken: string[]
  selected: boolean
  onSelect: (() => void) | undefined
  onChange: (box: CollisionBox) => void
  onDelete: () => void
}) {
  const rule = box.rule
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-sm px-1 py-1.5',
        selected && 'bg-surface outline outline-1 outline-accent'
      )}
    >
      <input
        type="color"
        aria-label={`${box.name} color`}
        className="size-8 shrink-0 cursor-pointer rounded-sm border border-line-strong bg-card p-0.5"
        value={rule.color}
        onChange={(event) => onChange({ ...box, rule: { ...rule, color: event.target.value } })}
      />
      <NameField name={box.name} taken={taken} onRename={(name) => onChange({ ...box, name })} />
      <ActionSelect
        label={box.name}
        action={rule.action}
        onChange={(action) => onChange({ ...box, rule: { ...rule, action } })}
      />
      <MarginField label={box.name} rule={rule} onChange={(next) => onChange({ ...box, rule: next })} />
      <input
        aria-label={`${box.name} group`}
        placeholder="Group"
        list="collision-groups"
        className={cn(TEXT, 'w-32')}
        defaultValue={rule.group}
        key={rule.group}
        onBlur={(event) => {
          const group = event.target.value.trim()
          if (group !== rule.group) onChange({ ...box, rule: { ...rule, group } })
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
      />
      <span className="ml-auto flex items-center gap-1">
        {onSelect && (
          <IconButton
            label={selected ? `Stop dragging ${box.name}` : `Drag ${box.name} in the view`}
            onClick={onSelect}
          >
            <Move3d className="size-4" />
          </IconButton>
        )}
        <IconButton label={`Delete ${box.name}`} onClick={onDelete} bad>
          <Trash2 className="size-4" />
        </IconButton>
      </span>
    </div>
  )
}

/** A box's name, taken on Enter or on leaving the field; an empty one, or one another box has, goes back. */
function NameField({ name, taken, onRename }: { name: string; taken: string[]; onRename: (name: string) => void }) {
  return (
    <input
      aria-label={`${name} name`}
      className={cn(TEXT, 'w-36 font-medium')}
      defaultValue={name}
      key={name}
      onBlur={(event) => {
        const next = event.target.value.trim()
        if (next === name) return
        if (next === '' || taken.includes(next)) {
          event.target.value = name
          return
        }
        onRename(next)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') {
          event.currentTarget.value = name
          event.currentTarget.blur()
        }
      }}
    />
  )
}

function IconButton({
  label,
  onClick,
  bad,
  children,
}: {
  label: string
  onClick: () => void
  bad?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        'flex size-9 cursor-pointer items-center justify-center rounded-sm text-muted hover:bg-surface',
        bad ? 'hover:text-bad-ink' : 'hover:text-ink'
      )}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

/** The robot as it stands, the boxes around it in their colors, and the selected one with handles to drag it. */
function BoxEditor({
  collisions,
  edit,
  selected,
  onSelect,
}: {
  collisions: CollisionSettings
  edit: (next: CollisionSettings) => void
  selected: string | null
  onSelect: (name: string | null) => void
}) {
  const { glance, joints, urdf, preferences } = useHealth()
  const [mode, setMode] = useState<EditMode>('translate')
  const labels = useArmLabels(glance.saved, glance.motors)
  const { keepOut } = useKeepOut(collisions.boxes, glance.robot)
  return (
    <div className="flex flex-col gap-2">
      <div className="relative h-[28rem] overflow-hidden rounded-md bg-[#f7f7f5]">
        {urdf.error !== null && <ErrorNote error={urdf.error} className="m-10" />}
        {urdf.value !== undefined && joints !== undefined && (
          <Suspense fallback={<Loading label="Loading the 3D view…" className="absolute inset-0" />}>
            <RobotScene
              urdf={urdf.value}
              joints={joints}
              labels={labels}
              state={glance.state}
              overlays={NO_OVERLAYS}
              tcpLinks={undefined}
              cameras={[]}
              health={glance.health}
              selected={null}
              onSelect={() => undefined}
              keepOut={keepOut}
              editing={{
                selectedBox: selected,
                mode,
                onSelectBox: onSelect,
                onMoveBox: (moved) =>
                  edit(
                    withBox(collisions, moved.name, (box) => ({
                      ...box,
                      center_m: moved.center_m,
                      size_m: moved.size_m,
                    }))
                  ),
              }}
              operator={false}
              reach={preferences?.view_reach_envelope ?? false}
            />
          </Suspense>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant={mode === 'translate' ? 'dark' : 'quiet'}
          size="sm"
          aria-pressed={mode === 'translate'}
          onClick={() => setMode('translate')}
        >
          <Move3d className="size-4" /> Move
        </Button>
        <Button
          variant={mode === 'scale' ? 'dark' : 'quiet'}
          size="sm"
          aria-pressed={mode === 'scale'}
          onClick={() => setMode('scale')}
        >
          <Scaling className="size-4" /> Resize
        </Button>
        <span className="text-[13px] text-muted">
          {selected === null ? 'Tap a box in the view to pick it, then drag its handles.' : `Dragging ${selected}.`}
        </span>
      </div>
    </div>
  )
}
