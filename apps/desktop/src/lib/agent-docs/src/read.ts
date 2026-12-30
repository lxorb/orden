import { type WholeText, wholeText } from '@orden/contracts'
import type { EditorView } from '@orden/editor'
import { rowsOf } from '@orden/markdown/links'
import { blocksOf } from '@orden/markdown/note-blocks'
import { type Property, readProperties } from '@orden/markdown/properties'
import { taskAt } from '@orden/markdown/tasks'
import type { NoteDoc } from '../../documents/src/api'
import { type Anchor, headingAnchor, headingsIn, taskWords } from './anchors'
import { type Desk, type NoteAt, openNote, reachable, TYPING, wordsOf } from './desk'
import { DocError } from './problem'

const INCLUDES = ['text', 'outline', 'properties', 'tasks', 'links', 'backlinks', 'blocks', 'selection'] as const
type Include = (typeof INCLUDES)[number]
const PLAIN: readonly Include[] = ['text', 'outline', 'tasks', 'blocks']
function readIncludes(value: unknown): readonly Include[] {
  if (value === undefined || value === null) return PLAIN
  if (!Array.isArray(value)) throw new DocError('bad_include', value, 'include is a list')
  return value.map((one: unknown) => {
    const found = INCLUDES.find((part) => part === one)
    if (!found) throw new DocError('bad_include', one, `include is some of ${INCLUDES.join(', ')}`)
    return found
  })
}
interface Where {
  from: number
  to: number
  selected: string
  truncated?: true
  caret: { line: number; column: number }
  visible: { from: number; to: number }
}
export type NoteRead = Parts & (WholeText | { text?: never; rev?: never })
interface Parts {
  path: string
  space: string
  open: boolean
  typing: boolean
  outline?: ReturnType<typeof outlineOf>
  tasks?: ReturnType<typeof tasksOf>
  blocks?: ReturnType<typeof blocksIn>
  properties?: Property[]
  meta?: Readonly<Record<string, string>>
  links?: unknown[]
  backlinks?: unknown[]
  selection?: Where | null
}
function outlineOf(text: string) {
  const headings = headingsIn(text)
  return headings.map((one) => {
    return { anchor: headingAnchor(headings, one), level: one.level, title: one.title, line: one.line }
  })
}
interface TaskRow {
  anchor: Extract<Anchor, { task: string }>
  done: boolean
  line: number
}
function tasksOf(text: string): TaskRow[] {
  const named = new Map<string, TaskRow[]>()
  for (const { code, text: words, line } of rowsOf(text)) {
    const task = code ? null : taskWords(words)
    if (task === null) continue
    const same = named.get(task) ?? []
    same.push({ anchor: { task, nth: same.length + 1 }, done: taskAt(words)?.done ?? false, line })
    named.set(task, same)
  }
  const rows = [...named.values()].flatMap((same) =>
    same.length > 1 ? same : same.map((one) => ({ ...one, anchor: { task: one.anchor.task } })),
  )
  return rows.sort((one, other) => one.line - other.line)
}
function blocksIn(text: string) {
  return blocksOf(text).flatMap(({ id, line, text: words }) =>
    id === null ? [] : [{ anchor: { block: id }, line, text: words }],
  )
}
export function whereIn(view: EditorView, longest = Infinity): Where {
  const { state } = view
  const { from, to, head } = state.selection.main
  const caret = state.doc.lineAt(head)
  const shown = view.visibleRanges
  const first = shown[0]?.from ?? 0
  const last = shown.at(-1)?.to ?? state.doc.length
  return {
    from,
    to,
    selected: state.sliceDoc(from, Math.min(to, from + longest)),
    ...(to - from > longest ? { truncated: true } : {}),
    caret: { line: caret.number - 1, column: head - caret.from },
    visible: {
      from: state.doc.lineAt(first).number - 1,
      to: state.doc.lineAt(last).number - 1,
    },
  }
}
function typingIn(open: NoteDoc | null): boolean {
  const last = open?.live?.readerAt ?? null
  return last !== null && performance.now() - last < TYPING
}
export async function readNote(desk: Desk, at: NoteAt, include?: unknown): Promise<NoteRead> {
  const asked = new Set(readIncludes(include))
  const note = reachable(desk, at)
  const text = await wordsOf(desk, note)
  const open = openNote(desk, note)
  const view = open ? desk.frontView(open) : null
  return {
    path: note.relative,
    space: note.space.name,
    open: open !== null,
    typing: typingIn(open),
    ...(asked.has('text') ? wholeText(text) : {}),
    ...(asked.has('outline') ? { outline: outlineOf(text) } : {}),
    ...(asked.has('tasks') ? { tasks: tasksOf(text) } : {}),
    ...(asked.has('blocks') ? { blocks: blocksIn(text) } : {}),
    ...(asked.has('properties') ? { properties: readProperties(text) ?? [], meta: desk.metaOf(note.path) } : {}),
    ...(asked.has('links') ? { links: desk.linksOf(note.path) } : {}),
    ...(asked.has('backlinks') ? { backlinks: desk.backlinksOf(note.path) } : {}),
    ...(asked.has('selection') ? { selection: view ? whereIn(view) : null } : {}),
  }
}
