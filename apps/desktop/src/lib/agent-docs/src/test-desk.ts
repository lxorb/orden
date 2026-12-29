import {
  agentsOf,
  documentOf,
  EditorState,
  type EditorView,
  inWords,
  type InWords,
  remoteCarets,
  sharing,
  undoEdit,
} from '@orden/editor'
import type { Change } from '@orden/scan/search/replace'
import { NoteDoc } from '../../documents/src/api'
import type { Keeping } from '../../workspace/src/api'
import { type Desk, located, type NoteAt, type Space } from './desk'
import { putBackAt, undoSomeAt } from './edit'
import type { Agent } from './presence'

export async function undoAgent(desk: Desk, agent: Agent, at: NoteAt): Promise<{ undone: number }> {
  return { undone: (await undoSomeAt(desk, agent, located(desk, at), null)).length }
}
export const undoSome = (desk: Desk, agent: Agent, at: NoteAt, ids: ReadonlySet<string> | null, token?: string) =>
  undoSomeAt(desk, agent, located(desk, at), ids, token)
export const putBack = (desk: Desk, agent: Agent, at: NoteAt, token: string) =>
  putBackAt(desk, agent, located(desk, at), token)
const SPACE: Space = { id: 's1', name: 'Space', root: '/space' }
function noted(path: string | null, name: string, text: string): InWords<NoteDoc> {
  const note = new NoteDoc({ kind: 'note', path, name, text, dirty: false }, () => undefined)
  if (!inWords(note)) throw new Error('a note holds words')
  return note
}
export class Pane {
  state: EditorState
  constructor(
    readonly note: InWords<NoteDoc>,
    caret = 0,
  ) {
    this.state = EditorState.create({
      doc: note.live.text,
      selection: { anchor: caret },
      extensions: [remoteCarets(), sharing()],
    })
    note.live.join(this)
  }
  dispatch(spec: Parameters<EditorState['update']>[0]) {
    this.state = this.state.update(spec).state
  }
  get text(): string {
    return this.state.doc.toString()
  }
  get caret(): number {
    return this.state.selection.main.head
  }
  type(at: number, insert: string) {
    this.change({ from: at, insert }, at + insert.length)
  }
  erase(from: number, to: number) {
    this.change({ from, to }, from)
  }
  select(from: number, to: number) {
    this.state = this.state.update({ selection: { anchor: from, head: to } }).state
  }
  undo(): boolean {
    return undoEdit(this as unknown as EditorView)
  }
  get agents() {
    return agentsOf(this.state)
  }
  private change(changes: { from: number; to?: number; insert?: string }, caret: number) {
    const made = this.state.update({ changes, selection: { anchor: caret } })
    this.state = made.state
    documentOf(this)?.local(made.changes, made.state.selection, this)
  }
}
export function deskWith(notes: Record<string, string>, open: readonly string[] = []) {
  const disk = new Map(Object.entries(notes).map(([path, text]) => [`${SPACE.root}/${path}`, text]))
  const documents = new Map<string, NoteDoc>()
  const drafts = new Map<string, NoteDoc>()
  const written: { changes: readonly Change[]; keeping: Keeping | undefined }[] = []
  const kept: { path: string; content: string }[] = []
  let front: Pane | null = null
  const refusing = { next: false }
  const shut = new Set<string>()
  const opened = (path: string, caret = 0): Pane => {
    const at = `${SPACE.root}/${path}`
    const note = noted(at, path, disk.get(at) ?? '')
    documents.set(at, note)
    return new Pane(note, caret)
  }
  const panes = Object.fromEntries(open.map((path) => [path, opened(path)]))
  const desk: Desk = {
    spaces: [SPACE],
    activeSpace: SPACE,
    documentAt: (path) => documents.get(path) ?? null,
    noteText: (path) => {
      const note = documents.get(path)
      if (note) return Promise.resolve(note.text)
      return Promise.resolve(disk.get(path) ?? null)
    },
    replaceInNotes: (changes, keeping) => {
      if (refusing.next) {
        refusing.next = false
        return Promise.resolve(0)
      }
      written.push({ changes, keeping })
      for (const change of changes) disk.set(change.path, change.after)
      return Promise.resolve(changes.length)
    },
    frontView: (note) => (front?.note === note ? (front as unknown as EditorView) : null),
    linksOf: () => [],
    backlinksOf: () => [],
    metaOf: () => ({}),
    snapshot: (path, content) => {
      kept.push({ path, content })
      return Promise.resolve(true)
    },
    scheme: () => 'dark',
    tabsShowing: () => ['front'],
    agentsMay: (path) => !shut.has(path),
    draftIn: (tab) => drafts.get(tab) ?? null,
  }
  return {
    desk,
    panes,
    disk,
    written,
    kept,
    refusing,
    shut: (path: string) => shut.add(`${SPACE.root}/${path}`),
    open: opened,
    draft: (tab: string, text: string): Pane => {
      const note = noted(null, 'Untitled', text)
      drafts.set(tab, note)
      return new Pane(note, 0)
    },
    close: (path: string) => {
      const at = `${SPACE.root}/${path}`
      const note = documents.get(at)
      if (note) disk.set(at, note.text)
      documents.delete(at)
    },
    inFront: (pane: Pane | null) => {
      front = pane
    },
    fileOf: (path: string) => disk.get(`${SPACE.root}/${path}`),
  }
}
export function deskOpen(path: string, text: string) {
  const at = deskWith({ [path]: text }, [path])
  const pane = at.panes[path]
  if (!pane) throw new Error('open')
  return { ...at, pane }
}
