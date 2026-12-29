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
import type { Base, Row, SelectOption, Value } from '@orden/bases'
import { copyText } from '../../ui-controls/src/api'
import { DIVIDER, type MenuEntry } from '../../ui-kit/src/api'
import { workspace } from '../../workspace/src/api'
import { asOneUndo, deleteTask, duplicateTask, linkToTask, notePath, writeEach } from './act'
import { toneColour } from './chips'
import { grouped, menuOf } from './column-menu'
import { optionAt, optionsAt } from './columns'
import { addOption, forgottenGroup, removeOption, renamedGroup, setHidden, setOption } from './edit'
import type { Kit } from './kit'
import { replacedInBase } from './options'

const TONES = ['Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Violet'].map((label, at) => ({
  tone: String(at + 1),
  label,
}))
function regrouped(kit: Kit, property: string, from: string, to: string | null, change: (base: Base) => Base) {
  const { base, rows, context } = kit.live
  if (!base) return
  const notes = replacedInBase(base, rows, context, property, from, to)
  void asOneUndo([() => kit.changed(change), () => writeEach(notes)])
}
export function renameOption(kit: Kit, property: string, from: string, to: string): boolean {
  const base = kit.live.base
  const value = to.trim()
  if (!base || !value || value === from) return false
  if (optionAt(base, property, value)) return false
  regrouped(kit, property, from, value, (now) =>
    renamedGroup(setOption(now, property, from, { value }), property, from, value),
  )
  return true
}
const toneOption = (kit: Kit, property: string, value: string, tone: string | undefined) =>
  kit.changeBase(setOption, property, value, { tone })
export interface ColumnAsk {
  kit: Kit
  event: MouseEvent
  property: string
  name: string
  option: SelectOption | undefined
  unlisted: boolean
  names: readonly string[]
  rename: () => void
  move: (step: -1 | 1) => void
}
export function columnEntries(ask: ColumnAsk): MenuEntry[] {
  const { kit, event, property, name, option, unlisted, names } = ask
  const base = kit.live.base
  const options = base ? optionsAt(base, property) : []
  const at = names.indexOf(name)
  return menuOf(
    (option !== undefined || unlisted) && { label: 'Rename', icon: Pencil, run: ask.rename },
    option &&
      grouped(event, 'Colour', Palette, () => [
        {
          label: 'None',
          icon: CircleOff,
          checked: option.tone === undefined,
          run: () => toneOption(kit, property, name, undefined),
        },
        ...TONES.map((one) => ({
          label: one.label,
          dot: toneColour(one.tone) ?? 'currentColor',
          checked: option.tone === one.tone,
          run: () => toneOption(kit, property, name, one.tone),
        })),
      ]),
    unlisted && { label: 'Add as option', icon: Plus, run: () => kit.changeBase(addOption, property, name) },
    unlisted &&
      options.length > 0 &&
      grouped(event, 'Merge into', Merge, () =>
        options.map((one) => ({
          label: one.value,
          icon: Tag,
          run: () =>
            regrouped(kit, property, name, one.value, (now) => renamedGroup(now, property, name, one.value, true)),
        })),
      ),
    {
      label: 'Hide',
      icon: EyeOff,
      run: () => kit.change(setHidden, name, true),
    },
    DIVIDER,
    { label: 'Move left', icon: ArrowLeft, disabled: at <= 0, run: () => ask.move(-1) },
    {
      label: 'Move right',
      icon: ArrowRight,
      disabled: at === -1 || at >= names.length - 1,
      run: () => ask.move(1),
    },
    DIVIDER,
    option && {
      label: 'Delete option',
      icon: Trash2,
      danger: true,
      run: () =>
        regrouped(kit, property, name, null, (now) =>
          removeOption(forgottenGroup(now, property, name), property, name),
        ),
    },
  )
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
  return menuOf(
    { label: 'Open', icon: SquareArrowOutUpRight, run: () => kit.open(row) },
    { label: 'Open in new tab', icon: AppWindow, run: () => kit.open(row, true) },
    DIVIDER,
    targets.length > 0 &&
      grouped(event, 'Move to', FolderInput, () =>
        targets.map((one) => ({
          label: one.name,
          icon: Kanban,
          checked: one.here,
          disabled: one.here,
          run: () => ask.move(one.key),
        })),
      ),
    {
      label: 'Duplicate',
      icon: CopyPlus,
      run: () => {
        if (row.task) void duplicateTask(row)
        else void workspace.duplicateMany([path])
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
        else void workspace.remove(path, false)
      },
    },
  )
}
