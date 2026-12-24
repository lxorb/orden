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
import { runnable } from '../../shortcuts/src/api'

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
const MARKS: Record<string, string> = {
  'format.bold': 'B',
  'format.italic': 'I',
  'format.strikethrough': 'S',
  'format.code': '<>',
  'format.clear': '×',
  'paragraph.heading-2': 'H',
  'paragraph.quote': '"',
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
export const barFor = (phone: boolean): string[] => (phone ? PHONE_BAR : SELECTION_BAR).filter(runnable)
export const glyphFor = (id: string): IconNode | null => GLYPHS[id] ?? null
export const markFor = (id: string): string => MARKS[id] ?? ''
export const lowMark = (id: string): boolean => id === 'paragraph.quote'
