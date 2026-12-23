import { IDBFactory } from 'fake-indexeddb'
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import { onlyNames } from '../../../../test/window-lives'
import { type Draft, loadSessionsLeft, loadWritten, readSession, type Session } from '../src/api'

const waiting = vi.hoisted(() => new Map<() => void, number>())
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  whenQuiet: (run: () => void, ms: number) =>
    Object.assign(() => void waiting.set(run, ms), { cancel: () => void waiting.delete(run), flush: run }),
}))
async function fiveSecondsGo() {
  await vi.waitFor(() => expect([...waiting.values()]).toEqual([5_000]))
  const [run] = waiting.keys()
  waiting.clear()
  run!()
}
const ROOM = 5_000_000
const KEY = 'orden:workspace'
const OTHER = 'orden:workspace:1'
const DAY = 86_400_000
let { ownSession, writeSession } = await loadWritten()
async function startAgain() {
  vi.resetModules()
  ;({ ownSession, writeSession } = await loadWritten())
}
const locks = {
  request: (_name: string, _options: unknown, run: (lock: unknown) => unknown) => Promise.resolve(run({})),
} as unknown as LockManager
const draft = (share: string, doc: string, more: Partial<Draft> = {}): Draft => ({
  kind: 'note',
  path: `/s/${share}.md`,
  name: `${share}.md`,
  doc,
  dirty: doc !== '',
  cursor: 0,
  scroll: 0,
  share,
  ...more,
})
const session = (tabs: Draft[], ...stack: Draft[]): Session => ({
  spaces: [],
  activeSpace: null,
  panel: null,
  layout: { focused: 'p', panel: null, frame: { kind: 'pane', pane: { id: 'p', tabs, active: 0, linked: false } } },
  closed: stack.map((one) => ({ draft: one, paneId: 'p', at: 0 })),
})
async function writeApart(key: string, state: Session) {
  await writeSession(key, state)
  await onlyNames(key)
}
function draftsIn(value: unknown): Draft[] {
  const read = readSession(value)
  const frame = read?.layout?.frame
  return [...(frame?.kind === 'pane' ? frame.pane.tabs : []), ...(read?.closed ?? []).map((one) => one.draft)]
}
const wordsBack = async (key = KEY) => draftsIn(await ownSession(key))
const wholeOf = ({ path, doc, dirty, base }: Draft) => ({ doc, dirty, base: path === null ? undefined : base })
async function inStore<Result>(run: (store: IDBObjectStore) => IDBRequest<Result>): Promise<Result> {
  const request = indexedDB.open('orden-unwritten')
  const db = await new Promise<IDBDatabase>((resolve) => (request.onsuccess = () => resolve(request.result)))
  const asked = run(db.transaction('words').objectStore('words'))
  const said = await new Promise<Result>((resolve) => (asked.onsuccess = () => resolve(asked.result)))
  db.close()
  return said
}
const rows = async () => (await inStore((store) => store.getAllKeys())).filter((key) => key !== '')
const refusing = () =>
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError')
  })
const silent = () =>
  vi.spyOn(IDBDatabase.prototype, 'transaction').mockReturnValue({
    objectStore: () => ({ put: () => ({}) }),
    abort: () => undefined,
  } as unknown as IDBTransaction)
beforeEach(async () => {
  vi.stubGlobal('localStorage', memoryStorage(undefined, ROOM))
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('navigator', { locks })
  await startAgain()
})
afterEach(() => {
  waiting.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
describe('words no file has yet', () => {
  test('are in the session until they are apart, so a page that ends at once has them', async () => {
    await writeApart(KEY, session([draft('a', 'typed')]))
    const gone = vi.spyOn(IDBObjectStore.prototype, 'put')
    for (const doc of ['typed on', 'typed']) {
      expect(await writeSession(KEY, session([draft('a', doc)], draft('b', 'closed')))).toBe(true)
      expect(gone).not.toHaveBeenCalled()
      const [open, closed] = draftsIn(JSON.parse(localStorage.getItem(KEY)!))
      expect(closed?.doc).toBe('closed')
      expect(open?.doc ?? doc).toBe(doc)
    }
    void writeSession(KEY, session([draft('a', 'typed')], draft('b', 'closed')))
    await onlyNames()
    expect((await wordsBack()).map((one) => one.doc)).toEqual(['typed', 'closed'])
  })
  test('of a shared note are kept together with what of them is unsent, however long that is', async () => {
    vi.stubGlobal('localStorage', memoryStorage(undefined, 10_000))
    const lent = { id: 'note-1', to: 'ada' }
    const unsent = { update: 'x'.repeat(20_000), kept: 'AA==' }
    for (const doc of ['typed', '']) {
      const shared = draft('a', doc, { path: null, dirty: true, lent, unsent })
      expect(await writeSession(KEY, session([shared]))).toBe(true)
      await startAgain()
      expect(await wordsBack()).toEqual([shared])
    }
  })
  test('outlast any run of typing, starts and kills', async () => {
    vi.stubGlobal('localStorage', memoryStorage(undefined, 150_000))
    const long = 'x'.repeat(100_001)
    for (let seed = 1; seed <= 8; seed++) {
      let state = seed
      const pick = (n: number) => (state = (state * 1103515245 + 12345) % 2147483648) % n
      const said = new Map<string, string[]>()
      let made = 0
      const typed = (one: Draft, doc: string): Draft => {
        said.set(one.share!, [...(said.get(one.share!) ?? []), doc])
        return { ...one, doc, dirty: true, base: one.base ?? 'on the disk' }
      }
      const fresh = () => draft(`${String(seed)}-${String(made++)}`, '')
      let open = [typed(fresh(), 'first'), typed(fresh(), long), fresh()]
      await writeApart(KEY, session(open))
      let onDisk = { text: localStorage.getItem(KEY)!, from: new Map<string, number>() }
      for (let step = 0; step < 20; step++) {
        const at = pick(open.length)
        const one = open[at]!
        const next = [() => typed(one, `${one.doc}typed `), () => typed(one, '😀'), fresh, () => typed(fresh(), long)][
          pick(4)
        ]!()
        open = open.map((tab, place) => (place === at ? next : tab))
        const wrote = writeSession(KEY, session(open))
        if (pick(2) === 0) await wrote
        if (pick(4) === 0) {
          await wrote
          onDisk = {
            text: localStorage.getItem(KEY)!,
            from: new Map([...said].map(([share, docs]) => [share, docs.length - 1])),
          }
        }
        if (pick(4) > 0) continue
        await onlyNames()
        const killed = pick(2) === 0
        if (killed) localStorage.setItem(KEY, onDisk.text)
        const back = await wordsBack()
        if (killed) {
          for (const { share, doc, dirty } of back) {
            if (dirty) expect(said.get(share!)!.slice(onDisk.from.get(share!) ?? 0)).toContain(doc)
          }
          expect(back.filter((one) => one.dirty).length).toBe((onDisk.text.match(/"dirty":true/g) ?? []).length)
        } else expect(back.map(wholeOf)).toEqual(open.map(wholeOf))
        open = back.map((tab) => (tab.dirty ? typed({ ...tab, share: fresh().share }, tab.doc) : fresh()))
        await writeApart(KEY, session(open))
      }
      await onlyNames()
    }
  })
  test('stay in their store while any start of the last day named them, and go after it', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(DAY)
    await writeApart(KEY, session([draft('named', 'words')]))
    localStorage.setItem(OTHER, JSON.stringify(session([draft('theirs', 'theirs')])))
    const before = localStorage.getItem(KEY)!
    for (const later of [5 * DAY, 5 * DAY + 1]) {
      now.mockReturnValue(later)
      await startAgain()
      await ownSession(KEY)
      await writeApart(KEY, session([draft(`at ${String(later)}`, 'words')]))
      await vi.waitFor(async () => expect(await rows()).toContain('named'))
    }
    localStorage.setItem(KEY, before)
    expect((await wordsBack()).map((one) => one.doc)).toEqual(['words'])
    localStorage.setItem(KEY, '{}')
    for (const later of [7 * DAY, 9 * DAY]) {
      now.mockReturnValue(later)
      await startAgain()
      await ownSession(KEY)
    }
    await vi.waitFor(async () => expect(await rows()).toEqual([]))
  })
  test('stay where nothing tells which windows are open', async () => {
    vi.stubGlobal('navigator', {})
    await writeApart(KEY, session([draft('a', 'ANOTHER WINDOW')]))
    localStorage.setItem(KEY, '{}')
    const now = Date.now()
    for (const later of [2, 4]) {
      vi.spyOn(Date, 'now').mockReturnValue(now + later * DAY)
      await startAgain()
      await ownSession(KEY)
      await vi.dynamicImportSettled()
    }
    expect(await rows()).toEqual(['a'])
  })
})
describe('a store that will not take them', () => {
  test('leaves them in the session, and has them again as soon as it takes them', async () => {
    const broken = refusing()
    expect(await writeSession(KEY, session([draft('a', 'typed')]))).toBe(true)
    await vi.waitFor(() => expect(broken).toHaveBeenCalled())
    expect(draftsIn(JSON.parse(localStorage.getItem(KEY)!)).map((one) => one.doc)).toEqual(['typed'])
    broken.mockRestore()
    expect(await writeSession(KEY, session([draft('a', 'x'.repeat(ROOM))]))).toBe(true)
    expect((await wordsBack())[0]?.doc).toHaveLength(ROOM)
  })
  test('costs only the longest words where not all fit, and says so', async () => {
    refusing()
    const tabs = [draft('long', 'x'.repeat(ROOM)), draft('short', 'SHORT'), draft('none', 'DRAFT', { path: null })]
    expect(await writeSession(KEY, session(tabs))).toBe(false)
    await startAgain()
    expect((await wordsBack()).map(({ doc, dirty }) => [doc, dirty])).toEqual([
      ['', false],
      ['SHORT', true],
      ['DRAFT', true],
    ])
  })
  test('never costs a draft with no file: the session before stays', async () => {
    await writeApart(KEY, session([draft('a', 'typed')]))
    refusing()
    expect(await writeSession(KEY, session([draft('b', 'x'.repeat(ROOM), { path: null })]))).toBe(false)
    expect((await wordsBack()).map((one) => one.doc)).toEqual(['typed'])
  })
  test('that never answers holds up no words typed without a pause beside a text too long', async () => {
    await writeApart(KEY, session([draft('a', 'before')]))
    silent()
    const long = draft('long', 'x'.repeat(ROOM))
    const type = (typed: number) => void writeSession(KEY, session([long, draft('a', 'x'.repeat(typed))]))
    for (const typed of [2, 4, 6]) {
      type(typed)
      await vi.waitFor(() => expect(waiting.size).toBe(1))
      type(typed + 1)
      await fiveSecondsGo()
      await vi.waitFor(() => expect(localStorage.getItem(KEY)).toContain(`"doc":"${'x'.repeat(typed + 1)}"`))
    }
    await vi.waitFor(() => expect(waiting.size).toBe(1))
  })
})
test.each([
  ['', locks],
  [', without Web Locks too', null],
])('a store that cannot be read holds up no start, and gives its words at the next%s', async (_, asked) => {
  if (!asked) vi.stubGlobal('navigator', {})
  await writeApart(KEY, session([draft('a', 'WORDS'), draft('n', 'DRAFT', { path: null })], draft('c', 'CLOSED')))
  await startAgain()
  const store = vi.spyOn(indexedDB, 'open').mockReturnValue({} as IDBOpenDBRequest)
  const back = ownSession(KEY)
  await fiveSecondsGo()
  expect(draftsIn(await back).map(({ name, dirty }) => [name, dirty])).toEqual([
    ['a.md', false],
    ['n.md', false],
    ['c.md', false],
  ])
  store.mockRestore()
  await writeApart(KEY, session([draft('new', 'TYPED SINCE')]))
  await startAgain()
  const { takeSessionsLeft } = await loadSessionsLeft()
  const taken: string[] = []
  await takeSessionsLeft(
    0,
    (drafts) => Promise.resolve(void taken.push(...drafts.map((one) => one.doc))),
    asked ?? undefined,
  )
  expect(taken).toEqual(['WORDS', 'DRAFT', 'CLOSED'])
  expect((await wordsBack()).map((one) => one.doc)).toEqual(['TYPED SINCE'])
})
