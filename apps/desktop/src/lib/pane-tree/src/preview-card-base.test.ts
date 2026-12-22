// @vitest-environment jsdom
import '../../sync-ports'
import { providePort } from '@orden/contracts'
import { EditorView } from '@orden/editor'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { firstStart } from '../../../../test/window-lives'

const share = vi.hoisted(() => ({ readOnly: false }))
vi.mock('../../sharing/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../sharing/src/api')>()),
  canWriteAt: () => !share.readOnly,
}))
const { Disk, memoryStorage } = await import('../../../../test/disk')
const { fakeLocks } = await import('../../../../test/fake-locks')
const d = new Disk()
const held = { refuse: 0, trash: false, air: null as Promise<void> | null, read: null as Promise<void> | null }
const trashed: { path: string; content: string }[] = []
providePort('backend.web', {
  invoke: async <T>(command: string, args?: Record<string, unknown>) => {
    if (command === 'trash_words') {
      if (held.trash) {
        held.trash = false
        throw new Error('no space left on device')
      }
      trashed.push(args as { path: string; content: string })
      return { id: `t${String(trashed.length)}` } as T
    }
    if (command === 'write_note' && held.refuse > 0) {
      held.refuse -= 1
      throw new Error('no space left on device')
    }
    if (command === 'write_note' && held.air) await held.air
    if (held.read && args?.path === LINKED) {
      const slow = held.read
      held.read = null
      await slow
    }
    return (await d.invoke(command, args)) as T
  },
})
const store = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(store))
Object.defineProperty(navigator, 'locks', { value: fakeLocks(), configurable: true })
Range.prototype.getClientRects = () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect = () => new DOMRect()
const { acrossStarting, workspace } = await import('../../workspace/src/api')
const across = await (await acrossStarting()).startAcross()
await firstStart(workspace)
const { sync } = await import('../../sync-store/src/api')
const { loadWritten, readSession } = await import('../../session/src/api')
const { mountPreview } = await import('./preview-card')
const ROOT = '/spaces/One'
const OTHER = '/spaces/Two'
const LINKED = `${ROOT}/b.md`
const words = () => d.files.get(LINKED)
const writes = () => d.sent.filter((one) => one.startsWith('write_note'))
const cards = new Set<() => void>()
beforeEach(async () => {
  for (const release of cards) release()
  held.refuse = 0
  held.air = null
  share.readOnly = false
  await workspace.writesSettled()
  await across.heardSoFar()
  d.reset()
  trashed.length = 0
  for (const root of [ROOT, OTHER]) {
    d.folders.add(root)
    d.files.set(`${root}/a.md`, '# a\n')
    d.files.set(`${root}/b.md`, '# b\n')
  }
  workspace.tabs = []
  workspace.closed.stack = []
  workspace.changeSpaces(() => [
    { id: 'one', name: 'One', root: ROOT },
    { id: 'two', name: 'Two', root: OTHER },
  ])
  workspace.activeSpaceId = 'one'
  await workspace.loadTree()
  await workspace.open(`${ROOT}/a.md`)
})
async function card({ from = `${ROOT}/a.md`, readOnly = false } = {}) {
  const host = document.createElement('div')
  document.body.append(host)
  const letGo = await mountPreview(host, { path: 'b.md', text: '# b\n', at: 0, readOnly }, from)
  const view = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor') ?? host)
  if (!letGo || !view) throw new Error('no card')
  const release = () => {
    if (cards.delete(release)) letGo()
  }
  cards.add(release)
  const type = (insert: string, at = view.state.doc.length) =>
    view.dispatch({ changes: { from: at, insert }, userEvent: 'input.type' })
  return { release, view, type }
}
const closedInSession = async () =>
  (readSession(await (await loadWritten()).keptSession('orden:workspace'))?.closed ?? []).map(({ draft }) => [
    draft.path,
    draft.doc,
    draft.dirty,
  ])
describe('the card over a link', () => {
  test('writes what is typed in it, in the space of the note the link stands in', async () => {
    const { release, type } = await card({ from: `${OTHER}/a.md` })
    type('more')
    release()
    await workspace.writesSettled()
    expect(d.files.get(`${OTHER}/b.md`)).toBe('# b\nmore')
    expect(words()).toBe('# b\n')
  })
  test('opened and closed without typing writes nothing, and leaves no note behind', async () => {
    const { release } = await card()
    expect(workspace.documentAt(LINKED)).not.toBeNull()
    release()
    await workspace.writesSettled()
    workspace.persist()
    expect(writes()).toEqual([])
    expect(workspace.documentAt(LINKED)).toBeNull()
    expect(await closedInSession()).toEqual([])
  })
  test.each([
    ['in a space shared to be read', true, false],
    ['over a note that is itself read-only', false, true],
  ])('is read-only %s', async (_name, shared, readOnly) => {
    share.readOnly = shared
    const { release, view } = await card({ readOnly })
    expect(view.state.readOnly).toBe(true)
    view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, cancelable: true }))
    expect(view.state.doc.toString()).toBe('# b\n')
    release()
    expect(writes()).toEqual([])
  })
})
describe('words typed in the card', () => {
  test('are in the file once a write the disk refused is tried again', async () => {
    const { release, type } = await card()
    held.refuse = 1
    type('first ')
    await vi.waitFor(() => expect(held.refuse).toBe(0), 5000)
    type('second')
    release()
    await workspace.writesSettled()
    expect(words()).toBe('# b\nfirst second')
  })
  test('are kept and told of when the disk refuses them as the card closes, and written when it takes them', async () => {
    const { release, type } = await card()
    held.refuse = 1000
    type('only here')
    release()
    await workspace.writesSettled()
    expect(words()).toBe('# b\n')
    expect(workspace.documentAt(LINKED)?.latest).toBe('# b\nonly here')
    await vi.waitFor(async () => {
      await workspace.writesSettled()
      expect([sync.status, sync.lastError]).toEqual(['error', 'b could not be written.'])
    })
    held.refuse = 0
    await workspace.writesSettled()
    expect(words()).toBe('# b\nonly here')
    await vi.waitFor(() => expect(sync.lastError).toBeNull())
    expect(workspace.documentAt(LINKED)).toBeNull()
  })
  test('are in the tab the note is opened in while they wait to be written', async () => {
    const { release, type } = await card()
    held.refuse = 1000
    type('only here')
    release()
    await workspace.writesSettled()
    await workspace.open(LINKED)
    expect(workspace.active?.path).toBe(LINKED)
    expect(workspace.active?.note.latest).toBe('# b\nonly here')
  })
  test('are in the session while they wait, so they outlive the app', async () => {
    const { release, type } = await card()
    held.refuse = 1000
    type('only here')
    workspace.persist()
    expect(await closedInSession()).toEqual([[LINKED, '# b\nonly here', true]])
    held.refuse = 0
    await workspace.writesSettled()
    release()
    workspace.persist()
    expect(await closedInSession()).toEqual([])
  })
  test('are in the session as they are now, also those typed after a tab of the note closed', async () => {
    await workspace.open(LINKED)
    const { type } = await card()
    held.refuse = 1000
    type('before ')
    workspace.close(workspace.active!.id)
    type('after')
    workspace.persist()
    expect(await closedInSession()).toEqual([[LINKED, '# b\nbefore after', true]])
  })
  test('are written once when the card closes during a slow write', async () => {
    let land: () => void = () => undefined
    held.air = new Promise((done) => (land = done))
    const { release, type } = await card()
    type('once ')
    await vi.waitFor(() => expect(workspace.writing).toBe(true))
    type('twice')
    release()
    held.air = null
    land()
    await workspace.writesSettled()
    expect(words()).toBe('# b\nonce twice')
  })
  test('stand beside what is typed in a tab of the same note meanwhile', async () => {
    const { release, type, view } = await card()
    await workspace.open(LINKED)
    const note = workspace.active!.note
    note.live.edit([{ from: 4, to: 4, insert: 'pane ' }])
    expect(view.state.doc.toString()).toBe('# b\npane ')
    type('card')
    expect(note.latest).toBe('# b\npane card')
    release()
    await workspace.writesSettled()
    expect(words()).toBe('# b\npane card')
  })
  test('stand beside what another program wrote to the file meanwhile', async () => {
    const { release, type } = await card()
    d.files.set(LINKED, '# b\nfrom them\n')
    type('mine\n', 0)
    release()
    await workspace.writesSettled()
    expect(words()).toBe('mine\n# b\nfrom them\n')
  })
  test('reach Recently deleted when the file went meanwhile', async () => {
    const { release, type } = await card()
    type('only here')
    await workspace.fileOps.tell({ op: 'removed', path: LINKED, kind: 'file', root: ROOT, heard: true })
    d.files.delete(LINKED)
    release()
    await vi.waitFor(() => expect(trashed).toHaveLength(1))
    await workspace.writesSettled()
    expect(trashed[0]?.content).toBe('# b\nonly here')
    expect(words()).toBeUndefined()
  })
  test('are a closed tab, in the session too, when the file went and Recently deleted refuses them', async () => {
    const { release, type } = await card()
    type('only here')
    await workspace.fileOps.tell({ op: 'removed', path: LINKED, kind: 'file', root: ROOT, heard: true })
    d.files.delete(LINKED)
    held.trash = true
    release()
    await vi.waitFor(() => expect(held.trash).toBe(false))
    await workspace.writesSettled()
    expect(trashed).toEqual([])
    expect(await closedInSession()).toEqual([[null, '# b\nonly here', true]])
    await workspace.reopenClosed()
    expect(workspace.active?.note.latest).toBe('# b\nonly here')
  })
})
describe('a card over a note', () => {
  test('shows the file as it is now, where the words the link was read from are old', async () => {
    d.files.set(LINKED, '# b\nnewer\n')
    const { release, view } = await card()
    expect(view.state.doc.toString()).toBe('# b\nnewer\n')
    release()
    expect(writes()).toEqual([])
  })
  test('is none where the file will not read, so its words are drawn and not edited', async () => {
    d.unreadable.add(LINKED)
    expect(await mountPreview(document.body, { path: 'b.md', text: '# b\n', at: 0, readOnly: false }, null)).toBeNull()
    expect(workspace.documentAt(LINKED)).toBeNull()
  })
  test.each(['tab', 'card'])('and a tab asked for at the same time hold the one note, the %s first', async (first) => {
    await workspace.open(`${OTHER}/a.md`, { preview: true })
    let read: () => void = () => undefined
    held.read = new Promise((done) => (read = done))
    const early = first === 'tab' ? workspace.open(LINKED, { preview: true }) : null
    const coming = card()
    const tab = early ?? workspace.open(LINKED, { preview: true })
    await workspace.loadTree()
    read()
    await tab
    const { type } = await coming
    type('typed')
    const open = workspace.documents.filter((one) => one.path === LINKED)
    expect(open).toEqual([workspace.active?.note])
    expect(open[0]?.latest).toBe('# b\ntyped')
  })
  test('leaves the note to open as any other: a tab, and among the recent', async () => {
    const { release } = await card()
    await workspace.open(LINKED)
    release()
    expect(workspace.active?.path).toBe(LINKED)
    expect(workspace.active?.trail).toEqual([LINKED])
    expect(workspace.recent[0]).toBe(LINKED)
    expect(workspace.documentAt(LINKED)).toBe(workspace.active?.note)
  })
  test('keeps showing it when the preview tab it is in turns to another', async () => {
    await workspace.open(LINKED, { preview: true })
    const { release, view } = await card()
    await workspace.open(`${OTHER}/a.md`, { preview: true })
    expect(view.state.doc.toString()).toBe('# b\n')
    release()
  })
})
