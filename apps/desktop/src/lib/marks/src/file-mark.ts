import type { Component } from 'svelte'
import { type FileMark, surfaceRegistry } from '@orden/contracts'
import {
  isBaseTarget,
  isCanvasTarget,
  isChatTarget,
  isHtmlTarget,
  isTermTarget,
  isImageTarget,
  isPagesTarget,
  isPdfTarget,
  isWebTarget,
} from '@orden/markdown/links'
import type { IconNode } from 'lucide'
import Clock from 'lucide/dist/esm/icons/clock.mjs'
import File from 'lucide/dist/esm/icons/file.mjs'
import FileText from 'lucide/dist/esm/icons/file-text.mjs'
import Folder from 'lucide/dist/esm/icons/folder.mjs'
import Globe from 'lucide/dist/esm/icons/globe.mjs'
import Image from 'lucide/dist/esm/icons/image.mjs'
import MessageSquare from 'lucide/dist/esm/icons/message-square.mjs'
import NotebookPen from 'lucide/dist/esm/icons/notebook-pen.mjs'
import Server from 'lucide/dist/esm/icons/server.mjs'
import Cog from 'lucide/dist/esm/icons/settings.mjs'
import FolderInput from 'lucide/dist/esm/icons/folder-input.mjs'
import History from 'lucide/dist/esm/icons/rotate-ccw-clock.mjs'
import Table from 'lucide/dist/esm/icons/table-2.mjs'
import Terminal from 'lucide/dist/esm/icons/terminal.mjs'
import type { Tab } from '../../documents/src/api'
import { isMarkdownPath } from '../../platform/src/api'
import { ASK_MARK, GRAPH_MARK, held, panelIcon, SCRATCHPAD_MARK, TASKS_MARK } from '../../ui-kit/src/api'

const PLAIN_TEXT = /\.(txt|text)$/i
const Workflow: IconNode = [
  ['rect', { width: '9', height: '9', x: '2', y: '2', rx: '2.25' }],
  ['path', { d: 'M6.5 11v4.25a2.25 2.25 0 0 0 2.25 2.25H13' }],
  ['rect', { width: '9', height: '9', x: '13', y: '13', rx: '2.25' }],
]
const Key: IconNode = [
  ['circle', { cx: '8', cy: '16', r: '6' }],
  ['path', { d: 'm12.25 11.75 9.75-9.75' }],
  ['path', { d: 'm19 5 3 3' }],
  ['path', { d: 'm16 8 2 2' }],
]
const PAGE_TOP: IconNode = [
  [
    'path',
    {
      d: 'M4 11V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v3',
    },
  ],
  ['path', { d: 'M14 2v5a1 1 0 0 0 1 1h5' }],
]
const typeMark = (letters: IconNode): IconNode => [...PAGE_TOP, ...letters]
const Pdf: IconNode = typeMark([
  ['path', { d: 'M3 21v-7h2a2 2 0 0 1 0 4H3' }],
  ['path', { d: 'M10 14v7h1a3 3 0 0 0 3-3v-1a3 3 0 0 0-3-3z' }],
  ['path', { d: 'M21 14h-4v7' }],
  ['path', { d: 'M17 17.5h3' }],
])
export type { FileMark }
export function fileMark(name: string): FileMark {
  if (isWebTarget(name) || isHtmlTarget(name)) return 'web'
  if (isCanvasTarget(name)) return 'canvas'
  if (isPagesTarget(name)) return 'pages'
  if (isPdfTarget(name)) return 'pdf'
  if (isBaseTarget(name)) return 'base'
  if (isChatTarget(name)) return 'chat'
  if (isTermTarget(name)) return 'terminal'
  if (isImageTarget(name)) return 'picture'
  if (isMarkdownPath(name) || PLAIN_TEXT.test(name)) return 'note'
  return 'file'
}
export const MARKS: Record<FileMark, IconNode> = {
  note: FileText,
  folder: Folder,
  canvas: Workflow,
  pages: NotebookPen,
  pdf: Pdf,
  picture: Image,
  file: File,
  web: Globe,
  terminal: Terminal,
  remote: Server,
  base: Table,
  chat: MessageSquare,
  key: Key,
  time: Clock,
  settings: Cog,
  import: FolderInput,
  todos: panelIcon(TASKS_MARK),
  graph: panelIcon(GRAPH_MARK),
  ask: panelIcon(ASK_MARK),
  scratchpad: panelIcon(SCRATCHPAD_MARK),
  history: History,
}
export const faceOf = (mark: FileMark, chosen: boolean): 'mark' | 'letter' =>
  mark === 'note' && !chosen ? 'letter' : 'mark'
const GRAPHEMES = new Intl.Segmenter()
export function initialOf(name: string): string {
  let first: string | null = null
  for (const { segment } of GRAPHEMES.segment(name.trim())) {
    first ??= segment
    if (/[\p{L}\p{N}]/u.test(segment)) return segment.toLocaleUpperCase()
  }
  return first ?? ''
}
type TermTab = Pick<Tab, 'doc' | 'running'> & { id?: string; path?: string | null }
const registry = surfaceRegistry<{
  'import-mark': Component<{ tab: Tab }>
  'terminal-mark': Component<{ tab: TermTab }>
}>()
export const registerMarks = registry.register
export const importMark = held(() => registry.load('import-mark'))
export const terminalMark = held(() => registry.load('terminal-mark'))
