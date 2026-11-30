import AppWindow from 'lucide/dist/esm/icons/app-window.mjs'
import ArrowLeft from 'lucide/dist/esm/icons/arrow-left.mjs'
import ArrowRight from 'lucide/dist/esm/icons/arrow-right.mjs'
import CircleOff from 'lucide/dist/esm/icons/circle-off.mjs'
import CopyPlus from 'lucide/dist/esm/icons/copy-plus.mjs'
import EyeOff from 'lucide/dist/esm/icons/eye-off.mjs'
import FolderInput from 'lucide/dist/esm/icons/folder-input.mjs'
import Kanban from 'lucide/dist/esm/icons/kanban.mjs'
import Link from 'lucide/dist/esm/icons/link.mjs'
import Merge from 'lucide/dist/esm/icons/merge.mjs'
import Palette from 'lucide/dist/esm/icons/palette.mjs'
import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import Plus from 'lucide/dist/esm/icons/plus.mjs'
import SquareArrowOutUpRight from 'lucide/dist/esm/icons/square-arrow-out-up-right.mjs'
import Tag from 'lucide/dist/esm/icons/tag.mjs'
import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
import { type Base, type Group, groupName, type Row, type SelectOption, type Value } from '@orden/bases'
import { copyText } from '../../ui-controls/src/api'
import { DIVIDER, type MenuEntry } from '../../ui-kit/src/api'
import { workspace } from '../../workspace/src/api'
import { asOneUndo, deleteTask, duplicateTask, linkToTask, writeEach } from './act'
import { toneColour } from './chips'
import { grouped } from './column-menu'
import { bare } from './columns'
import { forgottenGroup, renamedGroup, setHidden, setProperty } from './edit'
import { notePath, type Kit } from './kit'
import { clearedInBase, optionsAt, renamedInBase } from './options'

const TONES: readonly { tone: string; label: () => string }[] = [
  { tone: '1', label: () => 'Red' },
  { tone: '2', label: () => 'Orange' },
  { tone: '3', label: () => 'Yellow' },
  { tone: '4', label: () => 'Green' },
  { tone: '5', label: () => 'Teal' },
  { tone: '6', label: () => 'Violet' },
]
function writeOptions(kit: Kit, property: string, next: SelectOption[]) {
  kit.change((base) => setProperty(base, bare(property), { options: next.length ? next : undefined }))
}
export function renameOption(kit: Kit, property: string, from: string, to: string): boolean {
  const base = kit.live.base
  const value = to.trim()
  if (!base || !value || value === from) return false
  const options = optionsAt(base, property)
  if (options.some((one) => one.value === value)) return false
  const next = options.map((one) => (one.value === from ? { ...one, value } : one))
  const listed = next.some((one) => one.value === value)
  const notes = renamedInBase(base, kit.live.rows, kit.live.context, property, from, value)
  void asOneUndo([
    () =>
      kit.changed((one) =>
        renamedGroup(listed ? setProperty(one, bare(property), { options: next }) : one, property, from, value),
      ),
    () => writeEach(notes),
  ])
  return true
}
function toneOption(kit: Kit, property: string, value: string, tone: string | null) {
  const base = kit.live.base
  if (!base) return
  writeOptions(
    kit,
    property,
    optionsAt(base, property).map((one) => {
      if (one.value !== value) return one
      const next: SelectOption = { ...one }
      if (tone === null) delete next.tone
      else next.tone = tone
      return next
    }),
  )
}
function addAsOption(kit: Kit, property: string, value: string) {
  const base = kit.live.base
  if (!base) return
  const options = optionsAt(base, property)
  if (options.some((one) => one.value === value)) return
  writeOptions(kit, property, [...options, { value, tone: String((options.length % 6) + 1) }])
}
function mergeInto(kit: Kit, property: string, from: string, to: string) {
  const base = kit.live.base
  if (!base || from === to) return
  const notes = renamedInBase(base, kit.live.rows, kit.live.context, property, from, to)
  void asOneUndo([() => kit.changed((one) => renamedGroup(one, property, from, to, true)), () => writeEach(notes)])
}
function deleteOption(kit: Kit, property: string, value: string) {
  const base = kit.live.base
  if (!base) return
  const next = optionsAt(base, property).filter((one) => one.value !== value)
  const notes = clearedInBase(base, kit.live.rows, kit.live.context, property, value)
  void asOneUndo([
    () =>
      kit.changed((one) =>
        setProperty(forgottenGroup(one, property, value), bare(property), {
          options: next.length ? next : undefined,
        }),
      ),
    () => writeEach(notes),
  ])
}
export interface ColumnAsk {
  kit: Kit
  event: MouseEvent
  property: string
  group: Group
  name: string
  option: SelectOption | undefined
  unlisted: boolean
  names: readonly string[]
  rename: () => void
  move: (step: -1 | 1) => void
  extra?: MenuEntry[]
}
export function columnEntries(ask: ColumnAsk): MenuEntry[] {
  const { kit, event, property, group, option, unlisted, names } = ask
  const name = groupName(group.key)
  const base = kit.live.base
  const options = base ? optionsAt(base, property) : []
  const at = names.indexOf(name)
  const valued = group.key !== null && name !== ''
  return [
    ...(ask.extra ?? []),
    ...(option || unlisted ? [{ label: 'Rename', icon: Pencil, run: ask.rename }] : []),
    ...(option
      ? [
          grouped(event, 'Colour', Palette, () =>
            Promise.resolve([
              {
                label: 'None',
                icon: CircleOff,
                checked: option.tone === undefined,
                run: () => toneOption(kit, property, name, null),
              },
              ...TONES.map((one) => ({
                label: one.label(),
                dot: toneColour(one.tone) ?? 'currentColor',
                checked: option.tone === one.tone,
                run: () => toneOption(kit, property, name, one.tone),
              })),
            ]),
          ),
        ]
      : []),
    ...(unlisted && valued
      ? [
          { label: 'Add as option', icon: Plus, run: () => addAsOption(kit, property, name) },
          ...(options.length
            ? [
                grouped(event, 'Merge into', Merge, () =>
                  Promise.resolve(
                    options.map((one) => ({
                      label: one.value,
                      icon: Tag,
                      run: () => mergeInto(kit, property, name, one.value),
                    })),
                  ),
                ),
              ]
            : []),
        ]
      : []),
    {
      label: 'Hide',
      icon: EyeOff,
      run: () => kit.change((one, view) => setHidden(one, view, name, true)),
    },
    DIVIDER,
    { label: 'Move left', icon: ArrowLeft, disabled: at <= 0, run: () => ask.move(-1) },
    {
      label: 'Move right',
      icon: ArrowRight,
      disabled: at === -1 || at >= names.length - 1,
      run: () => ask.move(1),
    },
    ...(option
      ? [
          DIVIDER,
          {
            label: 'Delete option',
            icon: Trash2,
            danger: true,
            run: () => deleteOption(kit, property, name),
          },
        ]
      : []),
  ]
}
export interface CardAsk {
  kit: Kit
  event: MouseEvent
  row: Row
  targets: readonly { key: Value; name: string; here: boolean }[]
  move: (key: Value) => void
}
function noteLink(row: Row): string {
  return `[[${row.path.replace(/\.md$/i, '')}]]`
}
export function cardEntries(ask: CardAsk): MenuEntry[] {
  const { kit, event, row, targets } = ask
  const path = notePath(row)
  return [
    { label: 'Open', icon: SquareArrowOutUpRight, run: () => kit.choose(row) },
    { label: 'Open in new tab', icon: AppWindow, run: () => kit.open(row, 'tab') },
    DIVIDER,
    ...(targets.length
      ? [
          grouped(event, 'Move to', FolderInput, () =>
            Promise.resolve(
              targets.map((one) => ({
                label: one.name,
                icon: Kanban,
                checked: one.here,
                disabled: one.here,
                run: () => ask.move(one.key),
              })),
            ),
          ),
        ]
      : []),
    {
      label: 'Duplicate',
      icon: CopyPlus,
      run: () => {
        if (row.task) void duplicateTask(row)
        else if (path) void workspace.duplicate(path)
      },
    },
    {
      label: 'Copy link',
      icon: Link,
      run: () => {
        if (row.task) void linkToTask(row).then((link) => (link ? copyText(link) : undefined))
        else void copyText(noteLink(row))
      },
    },
    DIVIDER,
    {
      label: 'Delete',
      icon: Trash2,
      danger: true,
      run: () => {
        if (row.task) void deleteTask(row)
        else if (path) void workspace.remove(path, false)
      },
    },
  ]
}
export function optionFor(base: Base | null, property: string, value: Value): SelectOption | undefined {
  if (!base || typeof value !== 'string') return undefined
  return optionsAt(base, property).find((one) => one.value === value)
}
