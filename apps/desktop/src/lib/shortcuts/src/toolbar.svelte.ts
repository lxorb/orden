import Highlighter from 'lucide/dist/esm/icons/highlighter.mjs'
import IndentDecrease from 'lucide/dist/esm/icons/list-indent-decrease.mjs'
import IndentIncrease from 'lucide/dist/esm/icons/list-indent-increase.mjs'
import Link from 'lucide/dist/esm/icons/link.mjs'
import List from 'lucide/dist/esm/icons/list.mjs'
import ListTodo from 'lucide/dist/esm/icons/list-todo.mjs'
import PenLine from 'lucide/dist/esm/icons/pen-line.mjs'
import Redo2 from 'lucide/dist/esm/icons/redo-2.mjs'
import Undo2 from 'lucide/dist/esm/icons/undo-2.mjs'
import type { IconNode } from 'lucide'
import { BY_ID, runnable } from './registry'

const SELECTION_BAR: readonly string[] = [
  'format.bold',
  'format.italic',
  'format.strikethrough',
  'format.highlight',
  'format.code',
  'paragraph.heading-2',
  'paragraph.quote',
  'format.link',
  'format.clear',
]
const PHONE_BAR: readonly string[] = [
  'edit.undo',
  'edit.redo',
  'paragraph.task-list',
  'paragraph.bullet-list',
  'paragraph.heading-2',
  'format.bold',
  'format.italic',
  'edit.outdent',
  'edit.indent',
  'app.handwriting',
]
export const barFor = (phone: boolean): string[] => (phone ? PHONE_BAR : SELECTION_BAR).filter(runnable)
const MARKS: Record<string, string> = {
  'format.bold': 'B',
  'format.italic': 'I',
  'format.strikethrough': 'S',
  'format.underline': 'U',
  'format.code': '<>',
  'format.clear': '×',
  'format.comment': '//',
  'paragraph.body': '¶',
  'paragraph.heading-1': 'H1',
  'paragraph.heading-2': 'H',
  'paragraph.heading-3': 'H3',
  'paragraph.heading-4': 'H4',
  'paragraph.heading-5': 'H5',
  'paragraph.heading-6': 'H6',
  'paragraph.heading-up': 'H+',
  'paragraph.heading-down': 'H-',
  'paragraph.quote': '"',
  'paragraph.bullet-list': '•',
  'paragraph.ordered-list': '1.',
  'paragraph.task-list': '☐',
  'paragraph.task': '☑',
  'paragraph.math-block': '∑',
  'paragraph.toc': '≡',
  'paragraph.rule': '––',
}
const GLYPHS: Record<string, IconNode> = {
  'edit.undo': Undo2,
  'edit.redo': Redo2,
  'format.highlight': Highlighter,
  'format.link': Link,
  'paragraph.task-list': ListTodo,
  'paragraph.bullet-list': List,
  'edit.indent': IndentIncrease,
  'edit.outdent': IndentDecrease,
  'app.handwriting': PenLine,
}
const HIGH = new Set(['paragraph.quote'])
export function glyphFor(id: string): IconNode | null {
  return GLYPHS[id] ?? null
}
export function lowMark(id: string): boolean {
  return HIGH.has(id)
}
export function markFor(id: string): string {
  const mark = MARKS[id]
  if (mark) return mark
  const label = BY_ID.get(id)?.label() ?? id
  const first = new Intl.Segmenter().segment(label)[Symbol.iterator]().next().value?.segment
  return first?.toLocaleUpperCase() ?? '?'
}
export function nameFor(id: string): string {
  return BY_ID.get(id)?.label() ?? id
}
