import { ChangeSet, EditorSelection, EditorState, EditorView } from '@orden/editor'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { elapse } from './settle'

const { workspace } = await import('../../src/lib/workspace/src/api')
const { answeredWithin, callerOf, stopHeard } = await import('../../src/lib/automation/src/api')
await import('../agent-verbs-wired')
const { runAgentVerb } = await import('@orden/contracts')
const { agentMarks } = await import('../../src/lib/workspace/src/api')
const agent = callerOf({
  id: 'claude',
  name: 'Claude',
  scopes: [
    'context',
    'notes.read',
    'notes.write',
    'tree',
    'workspace',
    'workspace.focus',
    'browser',
    'browser.reader',
    'terminal',
  ],
  spaces: 'all',
  mode: 'autonomous',
})
const asks = (verb: string, args: Record<string, unknown>) =>
  answeredWithin(agent, null, (over) => runAgentVerb(verb, args, agent, over))
let view: EditorView | null = null
beforeEach(() => {
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/space' }])
  workspace.activeSpaceId = 's'
})
afterEach(() => {
  view?.destroy()
  view = null
  document.body.replaceChildren()
  vi.useRealTimers()
})
function reading() {
  const words = `${'line\n'.repeat(80)}alpha beta gamma\n${'more\n'.repeat(80)}`
  const tab = workspace.openUnsaved('note', words, undefined, null, true)
  workspace.activate(tab.id)
  const parent = document.createElement('div')
  parent.style.height = '200px'
  document.body.append(parent)
  view = new EditorView({
    state: EditorState.create({ doc: tab.note.live!.text }),
    parent,
  })
  tab.note.live!.join(view)
  const at = words.indexOf('beta')
  view.dispatch({ selection: { anchor: at, head: at + 4 } })
  view.focus()
  view.scrollDOM.scrollTop = 120
  return tab
}
function readerState() {
  const state = view?.state
  const main = state?.selection.main
  return {
    front: workspace.activeTabId,
    keyboard: document.activeElement === view?.contentDOM,
    chosen: main ? view?.state.sliceDoc(main.from, main.to) : null,
    caretAtEnd: main ? main.head === main.to : null,
    scroll: view?.scrollDOM.scrollTop ?? null,
  }
}
test('nothing an agent does moves the reader’s tab, keyboard, selection or scroll', async () => {
  const tab = reading()
  const before = readerState()
  expect(before).toMatchObject({ front: tab.id, keyboard: true, chosen: 'beta', scroll: 120 })
  const runs: [string, Record<string, unknown>][] = [
    ['workspace_tabs', { op: 'new', kind: 'note', content: 'An agent’s note' }],
    ['workspace_tabs', { op: 'new', kind: 'canvas' }],
    ['workspace_tabs', { op: 'new', kind: 'web', url: 'https://docs.example/' }],
    ['workspace_tabs', { op: 'open', url: 'https://docs.example/b' }],
    ['workspace_tabs', { op: 'list' }],
    ['get_context', {}],
    ['edit_note', { tab: tab.id, edits: [{ at: { start: true }, insert_before: 'AGENT\n' }] }],
    ['edit_note', { tab: tab.id, edits: [{ at: { end: true }, insert_after: '\nTHE END' }] }],
    ['read_note', { tab: tab.id }],
  ]
  for (const [verb, args] of runs) {
    const said = await asks(verb, args)
    expect(said, `${verb} ${JSON.stringify(said)}`).not.toMatchObject({ ok: false })
    expect(readerState(), `${verb} ${JSON.stringify(args)}`).toEqual(before)
  }
  const words = view?.state.doc.toString() ?? ''
  expect(words.startsWith('AGENT\n')).toBe(true)
  expect(words.trimEnd().endsWith('THE END')).toBe(true)
  expect(Object.keys(agentMarks.opened).length).toBeGreaterThan(0)
  expect(Object.keys(agentMarks.opened)).not.toContain(tab.id)
})
test('an edit that waits for the reader never begins once they stopped the agent', async () => {
  vi.useFakeTimers()
  const tab = reading()
  const live = tab.note.live!
  const at = live.text.toString().indexOf('beta') + 4
  live.local(
    ChangeSet.of({ from: at, insert: '!' }, live.text.length),
    EditorSelection.single(at + 1),
    null,
    'input.type',
  )
  const words = live.text.toString()
  const edit = asks('edit_note', { tab: tab.id, edits: [{ at: { quote: 'beta!' }, replace: 'delta' }] })
  await elapse(100)
  stopHeard({ kind: 'paused', agent: 'claude' })
  await elapse(30_000)
  expect(await edit).toMatchObject({ code: 'stopped' })
  expect(live.text.toString()).toBe(words)
})
test('only a call that read or wrote the whole note answers the rev that writes over it', async () => {
  const at = { tab: reading().id }
  const partly: [string, Record<string, unknown>][] = [
    ['append_note', { content: '- [ ] Buy milk' }],
    ['edit_note', { edits: [{ at: { quote: 'beta' }, replace: 'delta' }] }],
    ['set_property', { key: 'status', value: 'draft' }],
    ['set_task', { at: { task: 'Buy milk' }, done: true }],
    ['set_task', { at: { task: 'Buy milk' }, done: true }],
    ['read_note', { include: ['outline', 'tasks'] }],
  ]
  for (const [verb, args] of partly) {
    const said = await asks(verb, { ...at, ...args })
    expect(said, verb).toMatchObject({ status: 'ok' })
    expect((said as { result: object }).result, verb).not.toHaveProperty('rev')
  }
  let last = await asks('read_note', { ...at, include: ['text'] })
  for (const content of ['One.', 'Two.']) {
    const { rev } = (last as { result: { rev: string } }).result
    last = await asks('write_note', { ...at, content, if_rev: rev })
    expect(last).toMatchObject({ status: 'ok' })
  }
  expect(view?.state.doc.toString()).toBe('Two.')
})
test('a whole note goes only over the words that stood when it was asked for', async () => {
  const tab = reading()
  const read = await asks('read_note', { tab: tab.id, include: ['text'] })
  const { rev } = (read as { result: { rev: string } }).result
  const said = await Promise.all(
    ['One.', 'Two.'].map((content) => asks('write_note', { tab: tab.id, content, if_rev: rev })),
  )
  expect(said).toMatchObject([{ status: 'ok' }, { code: 'rev_changed' }])
  expect(view?.state.doc.toString()).toBe('One.')
})
