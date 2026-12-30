import type { KeyOverrides } from '@orden/editor'
import { isRecord } from '../../platform/src/api'
import type { Platform } from '../../ui-kit/src/api'

interface Preset {
  id: 'default' | 'notion' | 'obsidian' | 'vscode'
  label: () => string
  keys?: KeyOverrides
  mac?: KeyOverrides
}
export type PresetId = Preset['id'] | 'custom'
const OBSIDIAN: KeyOverrides = {
  'app.palette.alt': 'Mod-o',
  'app.palette.open': null,
  'app.commands.alt': 'Mod-p',
  'app.print': null,
  'pane.split-right': 'Mod-\\',
  'pane.split-down': 'Mod-Shift-\\',
  'format.clear': null,
  'app.graph': 'Mod-g',
  'edit.find-next': null,
  'edit.follow-link': 'Alt-Enter',
  'app.back': 'Mod-Alt-ArrowLeft',
  'app.forward': 'Mod-Alt-ArrowRight',
  'edit.delete-line': 'Mod-d',
  'app.deselect-tab': null,
  'edit.indent': 'Mod-]',
  'edit.outdent': 'Mod-[',
}
for (let index = 1; index <= 9; index++) OBSIDIAN[`app.note-${index}`] = `Mod-${index}`
for (let level = 1; level <= 6; level++) OBSIDIAN[`paragraph.heading-${level}`] = null
OBSIDIAN['canvas.frame'] = null
const OBSIDIAN_MAC: KeyOverrides = { 'app.files': 'Mod-Shift-e', 'app.chats': 'Mod-Shift-u' }
const NOTION: KeyOverrides = {
  'app.palette.alt': 'Mod-p',
  'app.print': null,
  'app.sidebar': 'Mod-\\',
  'format.clear': null,
  'format.code': 'Mod-e',
  'app.reading': null,
  'format.strikethrough': 'Mod-Shift-s',
  'space.switcher.alt': null,
  'paragraph.heading-1': 'Mod-Shift-1',
  'paragraph.heading-2': 'Mod-Shift-2',
  'paragraph.heading-3': 'Mod-Shift-3',
  'paragraph.task-list': 'Mod-Shift-4',
  'paragraph.bullet-list': 'Mod-Shift-5',
  'paragraph.ordered-list': 'Mod-Shift-6',
  'paragraph.code-block': 'Mod-Shift-8',
  'edit.duplicate-block': 'Mod-d',
  'app.deselect-tab': null,
  'edit.move-block-up': 'Mod-Shift-ArrowUp',
  'edit.move-block-down': 'Mod-Shift-ArrowDown',
}
const NOTION_MAC: KeyOverrides = {
  'space.switcher': 'Mod-Ctrl-s',
  'paragraph.heading-1': 'Mod-Alt-1',
  'paragraph.heading-2': 'Mod-Alt-2',
  'paragraph.heading-3': 'Mod-Alt-3',
  'paragraph.task-list': 'Mod-Alt-4',
  'paragraph.bullet-list': 'Mod-Alt-5',
  'paragraph.ordered-list': 'Mod-Alt-6',
  'paragraph.heading-4': null,
  'paragraph.heading-5': null,
  'paragraph.heading-6': null,
  'paragraph.code-block': 'Mod-Alt-8',
}
const VSCODE: KeyOverrides = {
  'app.palette': 'Mod-p',
  'app.palette.alt': 'Mod-k',
  'app.print': null,
  'edit.goto-line': 'Ctrl-g',
  'edit.find-next': null,
  'edit.select-word': 'Mod-d',
  'app.deselect-tab': null,
  'edit.delete-line': 'Mod-Shift-k',
  'paragraph.code-block': null,
  'edit.select-all-occurrences': 'Mod-Shift-l',
  'app.sidebar': null,
  'app.right-sidebar.alt': 'Mod-Alt-b',
  'pane.split-right': 'Mod-\\',
  'format.clear': null,
  'edit.indent': 'Mod-]',
  'edit.outdent': 'Mod-[',
}
export const PRESETS: Preset[] = [
  { id: 'default', label: () => 'Default' },
  { id: 'notion', label: () => 'Notion', keys: NOTION, mac: NOTION_MAC },
  { id: 'obsidian', label: () => 'Obsidian', keys: OBSIDIAN, mac: OBSIDIAN_MAC },
  { id: 'vscode', label: () => 'VS Code', keys: VSCODE },
]
export function presetKeys(id: unknown, platform: Platform): KeyOverrides {
  const { keys, mac } = PRESETS.find((one) => one.id === id) ?? {}
  return { ...keys, ...(platform === 'mac' ? mac : {}) }
}
export const MOST_OVERRIDES = 200
export const APP_KEY = 'default'
export interface Keyboard {
  set: Preset['id']
  own: KeyOverrides
}
interface Sent {
  preset?: unknown
  shortcuts?: unknown
  ownShortcuts?: unknown
}
export const keyboardName = ({ set, own }: Keyboard) => (Object.keys(own).length ? `custom-${set}` : set)
export function keysOf({ set, own }: Keyboard, platform: Platform): KeyOverrides {
  const all = Object.entries({ ...presetKeys(set, platform), ...own })
  return Object.fromEntries(all.filter(([, key]) => key !== APP_KEY))
}
export function keyboardOf({ preset, shortcuts, ownShortcuts }: Sent, platform: Platform): Keyboard {
  const name = preset === 'vim' ? 'default' : preset
  for (const { id } of PRESETS) {
    if (name === id) return { set: id, own: {} }
    if (name === `custom-${id}`) return { set: id, own: usable(ownShortcuts) }
  }
  return nearest(usable(shortcuts), platform)
}
function nearest(whole: KeyOverrides, platform: Platform): Keyboard {
  const tries = PRESETS.flatMap(({ id }) =>
    [platform, 'mac' as const, 'win' as const].map((from) => {
      const keys = presetKeys(id, from)
      const unset = Object.fromEntries(Object.keys(keys).map((one) => [one, APP_KEY]))
      const own = Object.entries({ ...unset, ...whole }).filter(([one, key]) => keys[one] !== key)
      return { set: id, own: Object.fromEntries(own) }
    }),
  )
  const count = (one: Keyboard) => Object.keys(one.own).length
  return tries.reduce((best, one) => (count(one) < count(best) ? one : best))
}
function usable(value: unknown): KeyOverrides {
  const all = Object.entries(isRecord(value) ? value : {})
  const fits = all.filter((one): one is [string, string | null] => {
    const key = one[1]
    return key === null || (typeof key === 'string' && key.length > 0 && key.length <= 40)
  })
  return Object.fromEntries(fits.slice(0, MOST_OVERRIDES))
}
