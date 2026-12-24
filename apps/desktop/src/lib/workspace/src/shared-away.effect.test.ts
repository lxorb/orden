import { beforeEach, expect, test, vi } from 'vitest'
import { readingFrame, receive, syncStep1, TEXT } from '@orden/rooms'
import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { Disk } from '../../../../test/disk'
import { endLife, firstStart, nothingKept } from '../../../../test/window-lives'

class Line {
  static readonly OPEN = 1
  static last: Line | null = null
  readyState = 0
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: ((event: { code: number; reason: string }) => void) | null = null
  hears: (message: Uint8Array) => void = () => undefined
  constructor() {
    Line.last = this
  }
  send(message: unknown) {
    if (message instanceof Uint8Array) this.hears(message)
  }
  close() {
    this.readyState = 3
  }
  say(message: Uint8Array) {
    this.onmessage?.({ data: message.slice().buffer })
  }
  cut() {
    this.close()
    this.onclose?.({ code: 1006, reason: '' })
  }
}
vi.stubGlobal('WebSocket', Line)
const disk = new Disk()
vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')))
const ITEM = { id: 'shared-plan', name: 'Plan', path: '/Team/Plan.md' }
const TYPED = '# Plan\n\ntyped alone\n'
const GUEST = { guest: { id: 'g1', name: 'Windows wren' } }
const person = (id: string) => ({ user: { id, email: `${id}@example.com`, name: null, syncVersion: 2 } })
let alive: Window | null = null
async function ended() {
  alive?.rooms.clear()
  if (alive) await endLife(alive.workspace)
  alive = null
}
beforeEach(async () => {
  await ended()
  disk.reset()
  disk.folders.add('/spaces/Work')
  nothingKept()
})
async function launch() {
  await ended()
  await vi.dynamicImportSettled()
  vi.resetModules()
  const { providePort } = await import('@orden/contracts')
  providePort('backend.web', {
    invoke: async <T>(command: string, args?: Record<string, unknown>) =>
      (command === 'list_spaces' ? [{ name: 'Work', path: '/spaces/Work' }] : await disk.invoke(command, args)) as T,
  })
  const { startup } = await import('../../launch/src/api')
  const turn = startup.turn.bind(startup)
  startup.turn = (stage) => (stage === 'doors' ? new Promise(() => undefined) : turn(stage))
  const { workspace } = await import('./api')
  const { account } = await import('../../accounts/src/api')
  const { inRooms, rooms } = await import('../../collab/src/api')
  workspace.changeSpaces(() => [{ id: 'work', name: 'Work', root: '/spaces/Work' }])
  void account.restore()
  const showing = () => workspace.tabs.filter((one) => one.note.shared === ITEM.id).map((one) => one.note)
  const type = (words: string) => showing()[0]?.live.replace(words)
  const follow = () => rooms.follow(inRooms(workspace.openNotes, null))
  const window = { workspace, account, showing, type, follow, rooms }
  alive = window
  return window
}
const latest = () => Line.last
async function answered({ rooms, follow }: Window, doc: Y.Doc, reads = false) {
  await rooms.reach()
  Line.last = null
  follow()
  const line = latest()
  if (!line) throw new Error('no room was asked for')
  const people = new Awareness(doc)
  line.hears = (message) => {
    const back = receive(message, doc, people, 'line')
    if (back) line.say(back)
  }
  line.readyState = Line.OPEN
  line.onopen?.()
  if (reads) line.say(readingFrame())
  line.say(syncStep1(doc))
  if (reads) return line
  await vi.waitFor(() => expect(rooms.carries(ITEM.id)).toBe(true))
  return line
}
function room(words: string): Y.Doc {
  const doc = new Y.Doc()
  doc.getText(TEXT).insert(0, words)
  return doc
}
async function typedBy(who: Parameters<Window['account']['arrive']>[2]) {
  const window = await launch()
  await firstStart(window.workspace)
  await window.account.arrive(window.account.question(), 'first', who)
  window.workspace.openShared(ITEM, '# Plan\n')
  window.type(TYPED)
  return window
}
async function again() {
  const next = await launch()
  await next.workspace.restore()
  return next
}
type Window = Awaited<ReturnType<typeof launch>>
async function hidden({ workspace, showing }: Window) {
  expect(showing()).toEqual([])
  expect(workspace.closed.any).toBe(false)
  workspace.openShared(ITEM, 'as it is now')
  expect(showing().filter(({ text }) => text !== 'as it is now')).toEqual([])
  for (const tab of workspace.tabs.filter((one) => one.note.shared === ITEM.id)) workspace.close(tab.id, false)
  expect(workspace.openNotes.filter(({ note }) => note.shared !== null)).toEqual([])
  workspace.persist()
  expect(await workspace.persisted).toBe(true)
}
test('words typed in an account wait for it, and the next one here neither sees nor sends them', async () => {
  const who = person('ada')
  const first = await typedBy(who)
  const left = first.account.signOut()
  await hidden(first)
  await left
  await first.account.arrive(first.account.question(), 'second', person('bob'))
  await hidden(first)
  const second = await again()
  await hidden(second)
  await second.account.signOut()
  await second.account.arrive(second.account.question(), 'third', who)
  await vi.waitFor(() => expect(second.showing().map((one) => one.text)).toEqual([TYPED]))
  expect(await second.workspace.persisted).toBe(true)
  const third = await again()
  expect(third.showing().map((one) => [one.text, one.dirty])).toEqual([[TYPED, true]])
})
test.each(['before the room answered', 'after the line was lost', 'before the app was started again'])(
  'words typed %s are in the room once their person is back',
  async (when) => {
    let window = await typedBy(person('ada'))
    const doc = room('# Plan\n')
    if (when === 'after the line was lost') {
      window.type('# Plan\n')
      const line = await answered(window, doc)
      line.cut()
      window.type(TYPED)
    }
    if (when === 'before the app was started again') {
      window.workspace.persist()
      expect(await window.workspace.persisted).toBe(true)
      window = await again()
    } else {
      await window.account.signOut()
      window.follow()
      await window.account.arrive(window.account.question(), 'second', person('ada'))
      await vi.waitFor(() => expect(window.showing()).toHaveLength(1))
    }
    doc.getText(TEXT).insert(doc.getText(TEXT).length, 'theirs\n')
    await answered(window, doc)
    expect(doc.getText(TEXT).toJSON()).toContain('typed alone\n')
    expect(doc.getText(TEXT).toJSON()).toContain('theirs\n')
    expect(window.showing().map((one) => one.text)).toEqual([doc.getText(TEXT).toJSON()])
  },
)
test('a note that is no longer shared keeps what was typed and not sent as an unsaved note, and takes a new name', async () => {
  const { workspace } = await typedBy(person('ada'))
  const tabs = () => workspace.tabs.map(({ note }) => [note.name, note.text, note.dirty, note.shared])
  workspace.sharedAs(ITEM.id, 'Renamed')
  expect(tabs()).toEqual([['Renamed', TYPED, true, ITEM.id]])
  workspace.sharedAs(ITEM.id, null)
  expect(tabs()).toEqual([['Renamed', TYPED, true, null]])
})
test.each([false, true])(
  'words typed in a note that may only be read by now are an unsaved note, joined before: %s (lxorb/orden-issues#2732)',
  async (joined) => {
    const window = await typedBy(person('ada'))
    const doc = room('# Plan\n')
    if (joined) {
      window.type('# Plan\n')
      const line = await answered(window, doc)
      line.cut()
      window.rooms.clear()
      window.type(TYPED)
    }
    await answered(window, doc, true)
    const tabs = () => window.workspace.tabs.map(({ note }) => [note.text, note.dirty, note.shared])
    await vi.waitFor(() => expect(tabs()).toEqual([[TYPED, true, null]]))
    expect(doc.getText(TEXT).toJSON()).toBe('# Plan\n')
  },
)
test('words the room took are no unsaved note when the right goes before it said that it kept them', async () => {
  const window = await typedBy(person('ada'))
  const doc = room('# Plan\n')
  window.type('# Plan\n')
  const line = await answered(window, doc)
  window.type(TYPED)
  await vi.waitFor(() => expect(doc.getText(TEXT).toJSON()).toBe(TYPED))
  line.cut()
  window.rooms.clear()
  await answered(window, doc, true)
  await vi.waitFor(() => expect(window.rooms.carries(ITEM.id)).toBe(true))
  expect(window.workspace.tabs.map(({ note }) => [note.text, note.dirty, note.shared])).toEqual([
    [TYPED, false, ITEM.id],
  ])
})
test('two versions of one shared note are both kept when the closed one comes back', async () => {
  const { workspace, type } = await typedBy(person('ada'))
  workspace.closeShared(ITEM.id)
  workspace.openShared(ITEM, '# Plan\n')
  type('# Plan\n\nanother\n')
  await workspace.reopenClosed()
  const words = workspace.tabs.map(({ note }) => note.text).join('\n')
  expect(words).toContain('typed alone')
  expect(words).toContain('another')
})
test('a guest who signs out leaves the words as an unsaved note, which the next person does not send', async () => {
  const { workspace, account, showing } = await typedBy(GUEST)
  await account.signOut()
  const words = () => workspace.tabs.map(({ note }) => [note.text, note.dirty, note.shared])
  await vi.waitFor(() => expect(words()).toEqual([[TYPED, true, null]]))
  await account.arrive(account.question(), 'second', person('bob'))
  expect(words()).toEqual([[TYPED, true, null]])
  expect(showing()).toEqual([])
  expect(workspace.openNotes).toEqual([])
})
test('a guest who makes an account keeps what was typed and closed as a guest', async () => {
  const { workspace, account, showing } = await typedBy(GUEST)
  workspace.closeShared(ITEM.id)
  await account.arrive(account.question(), 'second', person('ada'), { was: 'guest:g1' })
  expect(workspace.closed.any).toBe(true)
  await account.signOut()
  expect(workspace.closed.any).toBe(false)
  await account.arrive(account.question(), 'third', person('ada'))
  await vi.waitFor(() => expect(workspace.closed.any).toBe(true))
  expect(showing()).toEqual([])
  await workspace.reopenClosed()
  expect(showing().map((one) => one.text)).toEqual([TYPED])
})
test('an account that is deleted leaves none of its words here, nor in a window that was not open', async () => {
  const { workspace, account } = await typedBy(person('ada'))
  workspace.persist()
  expect(await workspace.persisted).toBe(true)
  const elsewhere = localStorage.getItem('orden:workspace') ?? ''
  expect(elsewhere).toContain('ada')
  await account.signOut('deleted')
  await ended()
  localStorage.setItem('orden:workspace', elsewhere)
  const next = await again()
  await next.workspace.sharedFor()
  expect(await next.workspace.persisted).toBe(true)
  expect(localStorage.getItem('orden:workspace')).not.toContain('ada')
  await next.account.arrive(next.account.question(), 'second', person('ada'))
  await next.workspace.sharedFor()
  expect(next.showing()).toEqual([])
})
test('words an earlier version kept without saying whose they are stay as an unsaved note, and are never sent', async () => {
  const old = (doc: string, dirty: boolean) => ({ kind: 'note', path: null, name: 'Plan', doc, dirty, shared: ITEM.id })
  const tabs = [old(TYPED, true), old('only read', false)]
  const pane = { id: 'one', tabs, active: 0, linked: false }
  const closed = [{ draft: old('typed, then closed', true), paneId: 'one', at: 0 }]
  localStorage.setItem('orden:seeded', 'yes')
  const kept = { layout: { frame: { kind: 'pane', pane }, focused: 'one', panel: null }, closed }
  localStorage.setItem('orden:workspace', JSON.stringify(kept))
  const words = ({ workspace }: Window) => workspace.tabs.map(({ note }) => [note.text, note.dirty, note.shared])
  const first = await again()
  await first.account.arrive(first.account.question(), 'second', person('ada'))
  expect(words(first)).toEqual([[TYPED, true, null]])
  await first.workspace.reopenClosed()
  expect(words(first)).toContainEqual(['typed, then closed', true, null])
  expect(first.workspace.openNotes).toEqual([])
  first.workspace.persist()
  expect(await first.workspace.persisted).toBe(true)
  expect(words(await again())).toHaveLength(2)
})
