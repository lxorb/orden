import { NEVER_OVER } from '@orden/contracts'
import { SpaceRoles } from '../../../../test/roles'
import { memoryStorage } from '../../../../test/disk'
// @vitest-environment jsdom
import { EditorState, EditorView } from '@orden/editor'
import { select } from '@orden/editor/agent-hands'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { callerOf } from '../../automation/src/api'
vi.stubGlobal('localStorage', memoryStorage())
const theirs = new SpaceRoles()

interface FakeTab {
  id: string
  kind: string
  paneId: string
  path: string | null
  note: { path: string | null; shared: string | null }
}
const tabs: FakeTab[] = [
  {
    id: 'n1',
    kind: 'note',
    paneId: 'p1',
    path: '/s/Work/Plan.md',
    note: { path: '/s/Work/Plan.md', shared: null },
  },
  {
    id: 'n2',
    kind: 'note',
    paneId: 'p1',
    path: '/s/Work/Other.md',
    note: { path: '/s/Work/Other.md', shared: null },
  },
]
const showing: Record<string, string> = { p1: 'n1' }
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    spaces: [{ id: 'work', name: 'Work', root: '/s/Work' }],
    get tabs() {
      return tabs
    },
    showing: (pane: string) => tabs.find((one) => one.id === showing[pane]) ?? null,
  },
}))
const locked = new Set<string>()
vi.mock('../../protect/src/api', () => ({
  protection: { agentsMay: (path: string) => !locked.has(path) },
}))
const views = {
  held: new Map<string, EditorView>(),
  onPut: null as ((pane: string, view: EditorView) => void) | null,
  of(pane: string) {
    return this.held.get(pane)
  },
  put(pane: string, view: EditorView) {
    this.held.set(pane, view)
    this.onPut?.(pane, view)
  },
}
vi.mock('../../panes/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../panes/src/api')>()),
  views,
}))
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  reachedAt: (reach: (path: string) => boolean, path: string) => Promise.resolve(reach(path) ? path : null),
}))
vi.mock('../../agent-verbs/src/api', async (original) => ({
  ...(await original<typeof import('../../agent-verbs/src/api')>()),
  namedTab: (call: { args: { tab?: unknown } }) => {
    const tab = tabs.find((one) => one.id === call.args.tab)
    if (!tab) throw new Error('no tab')
    return { tab, relative: tab.note.path }
  },
}))
const { noteEditor, keepMarksOf } = await import('./editor')
const open: EditorView[] = []
function editorFor(pane: string, doc: string): EditorView {
  const view = new EditorView({ state: EditorState.create({ doc }), parent: document.body })
  open.push(view)
  views.put(pane, view)
  return view
}
function call(args: Record<string, unknown>, scopes = ['editor']) {
  return {
    verb: 'note_editor',
    args,
    caller: callerOf({ id: 'claude', name: 'Claude', scopes, mode: 'unsupervised', spaces: 'all' }),
    over: NEVER_OVER,
  }
}
const asReader = (args: Record<string, unknown>) => ({
  verb: 'note_editor',
  args,
  caller: { agent: null },
  over: NEVER_OVER,
})
beforeEach(() => {
  showing.p1 = 'n1'
  editorFor('p1', 'teh plan\nsecond line\n')
})
afterEach(() => {
  keepMarksOf(new Set())
  for (const view of open.splice(0)) view.destroy()
  views.held.clear()
})
describe('a note’s editor', () => {
  test('a protected note the reader has not let agents read shows an agent nothing of itself', async () => {
    locked.add('/s/Work/Plan.md')
    try {
      for (const args of [
        { op: 'selection' },
        { op: 'select', selections: [{ anchor: { line: 1, ch: 0 }, head: { line: 2, ch: 0 } }] },
        { op: 'fold', line: 1 },
        { op: 'reveal', line: 2 },
        { op: 'mark', marks: [{ from: { line: 1 }, to: { line: 1 }, message: 'x' }] },
      ]) {
        await expect(noteEditor(call({ tab: 'n1', ...args }, ['editor', 'workspace.focus']))).rejects.toThrow(
          /protected/,
        )
      }
    } finally {
      locked.clear()
    }
  })
  test('its selections are read by an agent, and set only by the reader', async () => {
    expect(await noteEditor(call({ tab: 'n1', op: 'selection' }))).toMatchObject({
      result: { selections: [{ anchor: { line: 1, ch: 0 }, head: { line: 1, ch: 0 } }] },
    })
    const select = {
      tab: 'n1',
      op: 'select',
      selections: [{ anchor: { line: 2, ch: 0 }, head: { line: 2, ch: 6 } }],
    }
    await expect(noteEditor(call(select, ['editor', 'workspace.focus']))).rejects.toThrow(/the reader's to do/)
    expect(await noteEditor(asReader(select))).toMatchObject({
      result: { selections: [{ text: 'second' }] },
    })
  })
  test('the selections of a note others write in are read as data', async () => {
    const select = {
      tab: 'n1',
      op: 'select',
      selections: [{ anchor: { line: 2, ch: 0 }, head: { line: 2, ch: 6 } }],
    }
    expect(await noteEditor(call({ tab: 'n1', op: 'selection' }))).not.toHaveProperty('untrusted')
    theirs.share('/s/Work')
    try {
      expect(await noteEditor(call({ tab: 'n1', op: 'selection' }))).toMatchObject({
        untrusted: 'shared space Work',
      })
      expect(await noteEditor(asReader(select))).toMatchObject({
        result: { selections: [{ text: 'second' }] },
        untrusted: 'shared space Work',
      })
    } finally {
      theirs.clear()
    }
  })
  test('at most 500 selections are set or read, with at most 20000 characters of their words', async () => {
    const view = new EditorView({
      state: EditorState.create({
        doc: `${'word '.repeat(6000)}\n${'x\n'.repeat(700)}`,
        extensions: EditorState.allowMultipleSelections.of(true),
      }),
      parent: document.body,
    })
    open.push(view)
    views.put('p1', view)
    const place = (line: number) => ({ line, ch: 0 })
    const many = (count: number) =>
      Array.from({ length: count }, (_, at) => ({ anchor: place(at + 2), head: place(at + 2) }))
    await expect(noteEditor(asReader({ tab: 'n1', op: 'select', selections: many(501) }))).rejects.toThrow(
      /at most 500 selections/,
    )
    expect(view.state.selection.ranges).toHaveLength(1)
    select(view, [{ anchor: place(1), head: { line: 1, ch: 30_000 } }, ...many(599)])
    const read = (await noteEditor(call({ tab: 'n1', op: 'selection' }))) as {
      result: { selections: { text: string; truncated?: true }[]; more?: number }
    }
    expect(read.result.selections).toHaveLength(500)
    expect(read.result.more).toBe(100)
    expect(read.result.selections[0]?.text).toHaveLength(20_000)
    expect(read.result.selections[0]?.truncated).toBe(true)
  })
  test('at most 500 marks, each saying at most 2000 characters', async () => {
    const mark = (message: string) => ({
      from: { line: 1, ch: 0 },
      to: { line: 1, ch: 3 },
      message,
    })
    await expect(
      noteEditor(call({ tab: 'n1', op: 'mark', marks: Array.from({ length: 501 }, () => mark('x')) })),
    ).rejects.toThrow(/at most 500 marks/)
    await expect(noteEditor(call({ tab: 'n1', op: 'mark', marks: [mark('x'.repeat(2001))] }))).rejects.toThrow(
      /at most 2000 characters/,
    )
    expect(document.querySelector('.cm-agent-mark')).toBeNull()
  })
  test('marks are drawn, kept for the note and drawn again in an editor built later', async () => {
    await noteEditor(
      call({
        tab: 'n1',
        op: 'mark',
        marks: [
          {
            from: { line: 1, ch: 0 },
            to: { line: 1, ch: 3 },
            message: 'the?',
            severity: 'warning',
          },
        ],
      }),
    )
    expect(document.querySelector('.cm-agent-mark-warning')?.getAttribute('title')).toBe('the?')
    for (const view of open.splice(0)) view.destroy()
    editorFor('p1', 'teh plan\nsecond line\n')
    expect(document.querySelector('.cm-agent-mark-warning')?.getAttribute('title')).toBe('the?')
    await noteEditor(call({ tab: 'n1', op: 'clear_marks' }))
    expect(document.querySelector('.cm-agent-mark')).toBeNull()
  })
  test('marks go with an agent that goes', async () => {
    await noteEditor(
      call({
        tab: 'n1',
        op: 'mark',
        marks: [{ from: { line: 1, ch: 0 }, to: { line: 1, ch: 3 }, message: 'x' }],
      }),
    )
    keepMarksOf(new Set(['codex']))
    expect(document.querySelector('.cm-agent-mark')).toBeNull()
  })
  test('a note not on screen has no editor but keeps its marks for when it is', async () => {
    await expect(noteEditor(call({ tab: 'n2', op: 'selection' }))).rejects.toThrow(/not on screen/)
    expect(
      await noteEditor(
        call({
          tab: 'n2',
          op: 'mark',
          marks: [{ from: { line: 1, ch: 0 }, to: { line: 1, ch: 2 }, message: 'later' }],
        }),
      ),
    ).toMatchObject({ result: { marks: 1 } })
  })
  test('a line is revealed and a line folded only by the reader, never by an agent', async () => {
    for (const args of [
      { op: 'reveal', line: 2 },
      { op: 'fold', line: 1 },
    ]) {
      await expect(noteEditor(call({ tab: 'n1', ...args }, ['editor', 'workspace.focus']))).rejects.toThrow(
        /the reader's to do/,
      )
    }
    expect(await noteEditor(asReader({ tab: 'n1', op: 'reveal', line: 2 }))).toMatchObject({ result: { line: 2 } })
  })
})
