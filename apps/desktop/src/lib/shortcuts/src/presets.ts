import type { KeyOverrides } from '@orden/editor'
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
export function knownPreset(value: unknown): PresetId | null {
  if (typeof value !== 'string' || !value) return null
  return PRESETS.find((one) => one.id === (value === 'vim' ? 'default' : value))?.id ?? 'custom'
}
export function presetKeys(id: PresetId | null, platform: Platform): KeyOverrides | null {
  const { keys, mac } = PRESETS.find((one) => one.id === id) ?? {}
  return keys ? { ...keys, ...(platform === 'mac' ? mac : {}) } : null
}
