import { IDBFactory } from 'fake-indexeddb'
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'
import { onlyNames } from '../../../../test/window-lives'
import type { Share } from '../../platform/src/api'
import { type Draft, loadSessionsLeft, loadWritten, readSession, type Session } from '../src/api'

const waiting = vi.hoisted(() => new Map<() => void, number>())
vi.mock('../../platform/src/api', () => ({
  whenQuiet: (run: () => void, ms: number) =>
    Object.assign(() => void waiting.set(run, ms), { cancel: () => void waiting.delete(run), flush: run }),
}))
const disk = vi.hoisted(() => ({ late: false, answers: [] as (() => Promise<unknown>)[] }))
vi.mock('../../storage/src/api', async (original) => {
  const real = await original<typeof import('../../storage/src/api')>()
  const recorded = () =>
    disk.late
      ? new Promise((resolve) => {
          disk.answers.push(() => {
            const said = real.recorded()
            resolve(said)
            return said
          })
        })
      : real.recorded()
  return { ...real, recorded }
})
async function fiveSecondsGo() {
  await vi.waitFor(() => expect([...waiting.values()]).toEqual([5_000]))
  const [run] = waiting.keys()
  waiting.clear()
  run!()
}
const ROOM = 5_000_000
const KEY = 'orden:workspace'
const OTHER = 'orden:workspace:1'
let { goesDown, ownSession, writeSession } = await loadWritten()
async function startAgain() {
  vi.resetModules()
  ;({ goesDown, ownSession, writeSession } = await loadWritten())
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
  share: share as Share,
  ...more,
})
const session = (tabs: Draft[], ...stack: Draft[]): Session => ({
  spaces: [],
  activeSpace: null,
  panel: null,
  layout: { focused: 'p', panel: null, frame: { kind: 'pane', pane: { id: 'p', tabs, active: 0, linked: false } } },
  closed: stack.map((one) => ({ draft: one, paneId: 'p', at: 0 })),
})
async function writeApart(key: Parameters<typeof writeSession>[0], state: Session) {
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
  const asked = run(db.transaction('drafts').objectStore('drafts'))
  const said = await new Promise<Result>((resolve) => (asked.onsuccess = () => resolve(asked.result)))
  db.close()
  return said
}
const rows = async () =>
  (await inStore((store) => store.getAllKeys())).map((key) => (key as string[])[1]).filter(Boolean)
async function takenAsDrafts(asked: LockManager | null = locks): Promise<Draft[]> {
  const { takeSessionsLeft } = await loadSessionsLeft()
  const taken: Draft[] = []
  await takeSessionsLeft(0, (drafts) => Promise.resolve(void taken.push(...drafts)), true, asked ?? undefined)
  return taken
}
const refusing = () =>
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError')
  })
const refusedOf = (broken: ReturnType<typeof refusing>) =>
  broken.mock.contexts.filter((store) => (store as IDBObjectStore).transaction.db.name === 'orden-unwritten')
const transaction = Object.getOwnPropertyDescriptor(IDBDatabase.prototype, 'transaction')!
  .value as IDBDatabase['transaction']
const silent = () =>
  vi.spyOn(IDBDatabase.prototype, 'transaction').mockReturnValue({
    objectStore: () => ({ get: () => ({}), put: () => ({}) }),
    abort: () => undefined,
  } as unknown as IDBTransaction)
function answeredOnce(silence: ReturnType<typeof silent>) {
  const quiet = silence.getMockImplementation()!
  silence.mockImplementation(function (this: IDBDatabase, ...asked) {
    if (this.name !== 'orden-unwritten') return quiet.apply(this, asked)
    silence.mockImplementation(quiet)
    return transaction.apply(this, asked)
  })
}
beforeEach(async () => {
  vi.stubGlobal('localStorage', memoryStorage(undefined, ROOM))
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('navigator', { locks })
  await startAgain()
})
afterEach(() => {
  disk.late = false
  disk.answers.length = 0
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
  test.each([0, 1, 2, 3, 4, 5, 6, 7])('are the last that landed, once, beside a session %i writes old', async (at) => {
    const olds: string[] = []
    const last = draft('a', '123', { path: '/s/b.md', name: 'b.md' })
    for (const tabs of [[], [draft('a', '')], [draft('a', '12')], [last]]) {
      void writeSession(KEY, session(tabs))
      olds.unshift(localStorage.getItem(KEY)!)
      await onlyNames()
      olds.unshift(localStorage.getItem(KEY)!)
    }
    const back: Draft[] = []
    for (let starts = 0; starts < 2; starts++) {
      localStorage.setItem(KEY, olds[at]!)
      await startAgain()
      const found = await wordsBack()
      back.push(...(await takenAsDrafts()))
      expect([...found, ...back]).toEqual([last])
    }
  })
  test.each([0, 1, 2, 3])('that are done with do not come back beside a session %i writes old', async (at) => {
    const words = [draft('a', '1'), draft('n', '1', { path: null })]
    const more = words.map((one) => ({ ...one, doc: '12' }))
    const olds: string[] = []
    for (const tabs of [[draft('a', '')], words, more, [draft('a', '')]]) {
      void writeSession(KEY, session(tabs))
      await onlyNames()
      olds.unshift(localStorage.getItem(KEY)!)
    }
    for (let starts = 0; starts < 2; starts++) {
      localStorage.setItem(KEY, olds[at]!)
      await startAgain()
      expect((await wordsBack()).filter((one) => one.dirty || one.doc)).toEqual([])
      expect(await takenAsDrafts()).toEqual([])
    }
  })
  test('of a start that could not read their store are not taken for older ones', async () => {
    void writeSession(KEY, session([draft('a', '1')]))
    const old = localStorage.getItem(KEY)!
    for (const doc of ['12', '123']) {
      void writeSession(KEY, session([draft('a', doc)]))
      await onlyNames()
    }
    localStorage.setItem(KEY, old)
    await startAgain()
    const broken = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => {
      throw new DOMException('not now', 'UnknownError')
    })
    await wordsBack()
    expect(await writeSession(KEY, session([draft('a', 'typed since')]))).toBe(true)
    await startAgain()
    broken.mockRestore()
    expect((await wordsBack()).map((one) => one.doc)).toEqual(['typed since'])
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
  test.each<[Parameters<typeof writeSession>[0], string | null]>([
    [KEY, '{}'],
    [KEY, null],
    [OTHER, '{}'],
    [OTHER, null],
  ])('come back as drafts, once, where %s lost their names to an older version or to %s', async (key, lost) => {
    const lent = { id: 'note-1', to: 'ada' }
    const kept = [
      draft('a', 'typed', { base: 'on the disk' }),
      draft('l', 'shared', { path: null, lent, unsent: { read: 'read' } }),
      draft('n', 'DRAFT', { path: null, space: 's1' }),
    ]
    await writeApart(key, session(kept))
    if (lost === null) localStorage.removeItem(key)
    else localStorage.setItem(key, lost)
    await startAgain()
    expect(await wordsBack()).toEqual([])
    expect(await takenAsDrafts()).toEqual(kept)
    await startAgain()
    expect(await wordsBack()).toEqual([])
    expect(await takenAsDrafts()).toEqual([])
    expect(await rows()).toEqual([])
  })
  describe('leave the store once a session without them is on the disk', () => {
    const b = draft('b', 'still typed')
    const wrote = async (words: string) => {
      await writeApart(KEY, session([draft('a', words), b]))
      await goesDown(KEY, { ...b, share: b.share! })
      return rows()
    }
    test.each([1, 100_001])('%i letters', async (long) => {
      expect(await wrote('x'.repeat(long))).toEqual(['a', 'b'])
      await wrote('')
      await vi.waitFor(async () => expect(await rows()).toEqual(['b']))
    })
    test.each([
      ['are typed again', ['again']],
      ['are typed and written again', ['again', '']],
    ])('but not where they %s before the disk has answered, which nothing waits for', async (_, since) => {
      await wrote('typed')
      disk.late = true
      for (const words of ['', ...since]) expect(await wrote(words)).toEqual(['a', 'b'])
      await disk.answers[0]!()
      await goesDown(KEY, { ...b, share: b.share! })
      expect(await rows()).toEqual(['a', 'b'])
    })
  })
  test('go once they are written or given up, and others typed since are still there', async () => {
    await writeApart(KEY, session([draft('a', 'typed')]))
    const before = localStorage.getItem(KEY)!
    await writeApart(KEY, session([draft('a', '')]))
    await writeSession(KEY, session([draft('b', 'since')]))
    await onlyNames()
    localStorage.setItem(KEY, before)
    await startAgain()
    expect((await wordsBack()).map((one) => one.doc)).toEqual([''])
    expect((await takenAsDrafts()).map((one) => one.doc)).toEqual(['since'])
    await writeSession(KEY, session([]))
    await startAgain()
    expect(await wordsBack()).toEqual([])
    expect(await takenAsDrafts()).toEqual([])
    expect(await rows()).toEqual([])
  })
  describe('of a long text with a file', () => {
    const long = (doc: string) => session([draft('a', doc + 'x'.repeat(100_001), { base: 'on the disk' })])
    const written = session([draft('a', '')])
    const back = async () => (await wordsBack()).map(({ doc, dirty }) => [doc.slice(0, 5), dirty])
    test('are never in the session, and a page that dies before they land leaves the file as it was', async () => {
      await writeApart(KEY, session([draft('b', 'short')]))
      const put = vi.spyOn(localStorage, 'setItem')
      const silence = silent()
      void writeSession(KEY, long('FIRST'))
      await vi.waitFor(() => expect(silence).toHaveBeenCalled())
      await startAgain()
      silence.mockRestore()
      expect(await back()).toEqual([['', false]])
      expect(await writeSession(KEY, long('FIRST'))).toBe(true)
      await startAgain()
      expect(await back()).toEqual([['FIRST', true]])
      expect(put.mock.calls.filter(([, text]) => text.length > 100_000)).toEqual([])
    })
    test('that the file has are not given back, though they landed after it was written', async () => {
      await writeApart(KEY, long('FIRST'))
      const silence = silent().mockImplementationOnce(function (this: IDBDatabase, ...asked) {
        void writeSession(KEY, written)
        return transaction.apply(this, asked)
      })
      void writeSession(KEY, long('SAVED'))
      await vi.waitFor(() =>
        expect(silence.mock.contexts.filter((one) => (one as IDBDatabase).name === 'orden-unwritten')).toHaveLength(2),
      )
      void writeSession(KEY, long('AFTER'))
      await startAgain()
      answeredOnce(silence)
      await wordsBack()
      void writeSession(KEY, long('AGAIN'))
      await startAgain()
      silence.mockRestore()
      expect(await back()).toEqual([['', false]])
      expect(await takenAsDrafts()).toEqual([])
    })
  })
  test('that the file has are not given back at a later start, though nothing was written in between', async () => {
    const long = (doc: string) => session([draft('a', doc + 'x'.repeat(100_001), { base: 'on the disk' })])
    await writeApart(KEY, long('SAVED'))
    const silence = silent()
    void writeSession(KEY, session([draft('a', '')]))
    await startAgain()
    answeredOnce(silence)
    await wordsBack()
    void writeSession(KEY, long('AGAIN'))
    await startAgain()
    silence.mockRestore()
    expect((await wordsBack()).map(({ doc, dirty }) => [doc, dirty])).toEqual([['', false]])
  })
  test('of the first form of the store are read as they were', async () => {
    const request = indexedDB.open('orden-unwritten', 1)
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('words')
      store.put({ doc: 'typed', base: 'on the disk' }, 'a')
      store.put({ doc: 'of another window' }, 'b')
      store.put({ a: 1 }, '')
    }
    await new Promise((resolve) => (request.onsuccess = resolve))
    request.result.close()
    localStorage.setItem(KEY, JSON.stringify(session([{ ...draft('a', 'typed'), doc: undefined as never }])))
    expect(await wordsBack()).toEqual([draft('a', 'typed', { base: 'on the disk' })])
    expect((await takenAsDrafts()).map((one) => one.doc)).toEqual(['of another window'])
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
  test('gives back at the next start what the session says, and none that it no longer names', async () => {
    await writeApart(KEY, session([draft('was', 'OLD', { path: null })]))
    const broken = refusing()
    await writeSession(KEY, session([draft('was', 'EDITED', { path: null })]))
    await vi.waitFor(() => expect(refusedOf(broken)).toHaveLength(1))
    await writeSession(KEY, session([draft('now', 'EDITED', { path: null })]))
    await vi.waitFor(() => expect(refusedOf(broken)).toHaveLength(2))
    broken.mockRestore()
    await startAgain()
    expect([...(await wordsBack()), ...(await takenAsDrafts())].map((one) => one.doc)).toEqual(['EDITED'])
  })
  test('gives back words that were done with once and are owed again, though the session could not say so', async () => {
    await writeApart(KEY, session([draft('a', 'WORDS', { path: null })]))
    const put = localStorage.setItem.bind(localStorage)
    const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    full.mockImplementationOnce(put).mockImplementationOnce(put)
    await writeSession(KEY, session([]))
    await vi.waitFor(() => expect(full).toHaveBeenCalledTimes(3))
    expect(await writeSession(KEY, session([draft('a', 'WORDS', { path: null })]))).toBe(true)
    full.mockRestore()
    await startAgain()
    expect([...(await wordsBack()), ...(await takenAsDrafts())].map((one) => one.doc)).toEqual(['WORDS'])
  })
  test('has words that landed at the next start, though the session could not say so', async () => {
    const broken = refusing()
    await writeSession(KEY, session([draft('a', 'OLD', { path: null })]))
    await vi.waitFor(() => expect(broken).toHaveBeenCalled())
    broken.mockRestore()
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    expect(await writeSession(KEY, session([draft('a', 'NEW', { path: null })]))).toBe(true)
    await startAgain()
    expect((await wordsBack()).map((one) => one.doc)).toEqual(['NEW'])
  })
  test('says that words are not kept while the next start would take them for done with', async () => {
    const words = session([draft('a', 'WORDS', { path: null })])
    await writeApart(KEY, words)
    const broken = refusing()
    await writeSession(KEY, session([]))
    await vi.waitFor(() => expect(broken).toHaveBeenCalled())
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    expect(await writeSession(KEY, words)).toBe(false)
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
describe('a session v0.23.4 wrote after this version ran', () => {
  const wrote = (state: Session) => localStorage.setItem(KEY, JSON.stringify({ version: 2, ...state }))
  const note = (share: string, doc: string) => draft(share, doc, { path: null, space: 's1' })
  const docs = (all: Draft[]) => all.map((one) => one.doc)
  test('gives all its words, and those it says otherwise come back as drafts', async () => {
    await writeApart(KEY, session([note('new', ''), note('both', 'HERE'), note('same', 'SAME'), note('gone', 'GONE')]))
    wrote(session([note('new', 'NEW'), note('both', 'THERE'), note('same', 'SAME')], draft('shut', 'SHUT')))
    await startAgain()
    const back = await wordsBack()
    expect(docs(back)).toEqual(['NEW', 'THERE', 'SAME', 'SHUT'])
    expect(back.every((one) => one.dirty)).toBe(true)
    expect(docs(await takenAsDrafts()).sort()).toEqual(['GONE', 'HERE'])
    await writeApart(KEY, session(back))
    await startAgain()
    expect(docs(await wordsBack())).toEqual(['NEW', 'THERE', 'SAME', 'SHUT'])
    expect(await takenAsDrafts()).toEqual([])
  })
  test('is older than what goes down after it was read, until that version writes it again', async () => {
    wrote(session([note('a', 'READ'), note('b', 'STILL')]))
    await startAgain()
    await wordsBack()
    await goesDown(KEY, note('a', 'SINCE') as Parameters<typeof goesDown>[1])
    await startAgain()
    expect(docs(await wordsBack())).toEqual(['SINCE', 'STILL'])
    wrote(session([note('a', 'BACK'), note('b', 'STILL')]))
    await startAgain()
    expect(docs(await wordsBack())).toEqual(['BACK', 'STILL'])
  })
  test('keeps its words where the store cannot be read, and what is typed then too', async () => {
    for (let starts = 0; starts < 3; starts++) {
      await writeApart(KEY, session([note('a', 'HERE')]))
      await wordsBack()
    }
    wrote(session([note('a', 'THERE')]))
    await startAgain()
    const broken = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => {
      throw new DOMException('not now', 'UnknownError')
    })
    expect(docs(await wordsBack())).toEqual(['THERE'])
    expect(await writeSession(KEY, session([note('a', 'SINCE')]))).toBe(true)
    await startAgain()
    broken.mockRestore()
    expect(docs(await wordsBack())).toEqual(['SINCE'])
    expect(docs(await takenAsDrafts())).toEqual(['HERE'])
  })
  test('holds a long text until the store has it', async () => {
    wrote(session([draft('a', 'x'.repeat(100_001), { base: 'on the disk' })]))
    const back = await wordsBack()
    const never = vi.fn(() => ({ objectStore: () => ({ get: () => ({}), put: () => ({}) }), abort: () => undefined }))
    const silence = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
      this: IDBDatabase,
      ...asked
    ) {
      return this.name === 'orden-unwritten' ? (never() as unknown as IDBTransaction) : transaction.apply(this, asked)
    })
    void writeSession(KEY, session(back))
    await vi.waitFor(() => expect(never).toHaveBeenCalled())
    await startAgain()
    silence.mockRestore()
    expect((await wordsBack()).map(wholeOf)).toEqual(back.map(wholeOf))
    expect(back[0]?.doc).toHaveLength(100_001)
    await writeApart(KEY, session(back))
  })
})
test('words another window left are there once, when the storage is full while they are taken over', async () => {
  await writeApart(OTHER, session([draft('b', 'LEFT', { path: null })]))
  await startAgain()
  await wordsBack()
  const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError')
  })
  const { takeSessionsLeft } = await loadSessionsLeft()
  const taking = async (drafts: Draft[]) => {
    if (!(await writeSession(KEY, session(drafts)))) throw new Error('no room')
  }
  await takeSessionsLeft(0, taking, true, locks)
  full.mockRestore()
  await startAgain()
  expect([...(await wordsBack()), ...(await takenAsDrafts())].map((one) => one.doc)).toEqual(['LEFT'])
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
  expect((await wordsBack()).map((one) => one.doc)).toEqual(['TYPED SINCE'])
  expect((await takenAsDrafts(asked)).map((one) => one.doc).sort()).toEqual(['CLOSED', 'DRAFT', 'WORDS'])
  expect((await wordsBack()).map((one) => one.doc)).toEqual(['TYPED SINCE'])
})
