import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type * as Y from 'yjs'
import { TEXT } from '@orden/rooms'
import { settle } from '../../../../test/effects/settle'
import { account } from '../../accounts/src/api'
import { NoteDoc } from '../../documents/src/api'
import { type Windows, windows } from '../../platform/src/api'
import { acrossStarting, workspace } from '../../workspace/src/api'
import { get, MemoryDisk, MemoryStore, runner } from '../src/api'
import { memoryStorage } from './memory-storage'
import { noteOf } from './note-of'
import { owesWords, settled } from './owes'
import { locksOf } from './window-pair'

const { Across } = await acrossStarting()
type Joining = ConstructorParameters<typeof Across>[0]['joined']
interface Following {
  joined: Joining
  follow(shown: { key: string; path: string; note: NoteDoc }[], idAt: () => string): void
  unjoined(): void
  clear(): void
}
interface Given {
  others: readonly [Windows, Windows]
  follower: (line: Windows) => Following
  opening: { open: (account: string) => Promise<unknown> }
  worlds: { made: () => unknown }
  joining: { real: boolean }
}
const PATH = '/s/a.md'
const pages: Page[] = []
const following: Following[] = []
class Page {
  owes = false
  readonly shown: NoteDoc[]
  readonly note: NoteDoc
  readonly across: InstanceType<typeof Across>
  readonly lands: Parameters<InstanceType<typeof Across>['writing']>[2]
  constructor(
    disk: MemoryDisk,
    readonly line: Windows,
    joined: Joining,
    text: string,
    onDisk = text,
  ) {
    const owes = () => (this.owes = true)
    this.note = new NoteDoc({ kind: 'note', path: PATH, name: 'a.md', text: onDisk, dirty: false }, owes)
    if (text !== onDisk) this.note.live.replace(text)
    this.shown = [this.note]
    pages.push(this)
    this.lands = (words, was) => disk.write(PATH, words, was === 'none' ? { kind: 'gone' } : was)
    const [later, now] = [() => Promise.resolve(), () => undefined]
    const kept = () => Promise.resolve(true)
    const asks = { tell: later, loadTree: later, loadSpaces: later, keepVersion: kept, pause: later, follow: now }
    const knows = { joined, gone: () => Promise.resolve(false), owed: owes, draftOf: now, noteSaved: now }
    this.across = new Across({ ...asks, ...knows, look: disk.look.bind(disk), documents: this.shown }, line)
  }
  get text() {
    return this.note.latest
  }
  put(insert: string, from = this.text.length, to = from) {
    this.note.live.edit([{ from, to, insert }])
    return this.text
  }
  async saves(write = this.lands) {
    this.owes = false
    const written = await this.across.writing(this.note, PATH, write)
    if (written) this.note.landedAt(written.revision)
    if (written && this.line === windows) await runner.wrote(PATH)
    else if (written) await owesWords(this.line, 'a', PATH).then(() => settled('a'))
  }
}
const engine = () => runner.engine!
const cleared = async () => {
  for (const page of pages.splice(0)) page.shown.splice(0)
  for (const one of following.splice(0)) one.clear()
  await runner.stop()
}
export function pagesAndTheEngine({ others, follower, opening, worlds, joining }: Given): void {
  beforeEach(() => {
    joining.real = true
    vi.stubGlobal('navigator', { locks: locksOf().manager })
    const page = { addEventListener: () => undefined, removeEventListener: () => undefined }
    vi.stubGlobal('window', page)
    vi.stubGlobal('document', { ...page, hidden: false, visibilityState: 'visible' })
    account.user = { id: 'a', email: 'a@example.com' } as never
  })
  afterEach(async () => {
    await cleared()
    joining.real = false
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.stubGlobal('localStorage', memoryStorage())
  })
  const space = async (words: string) => {
    await cleared()
    const [store, disk] = [new MemoryStore('device-a'), new MemoryDisk()]
    const open = vi.spyOn(workspace, 'openNotes', 'get').mockReturnValue([])
    opening.open = () => Promise.resolve(store.open())
    const [ask, digest] = [() => Promise.resolve(null), (text: string) => Promise.resolve(text)]
    const world = { name: 'here', now: () => 1000, random: Math.random, foldsCase: true, platform: 'other' }
    worlds.made = () => ({ ...world, disk, account: { ask }, digest, join: (...at: string[]) => at.join('/') })
    const synced = async () => {
      await engine().core.commit([...engine().core.addSpace('s1', '/s', 'owner'), ...engine().core.firstDone('s1')])
      return (await engine().created(PATH, false, words)) ?? ''
    }
    await runner.start()
    await disk.typed(PATH, words)
    let id = await synced()
    const settles = async () => {
      for (let round = 0; round < 4; round += 1) {
        for (const page of pages) await page.across.heardSoFar()
        for (const one of following) one.unjoined()
        await settle()
      }
    }
    const shows = async (page: Page) => {
      open.mockReturnValue([{ key: page.note.key, path: PATH, note: page.note }])
      await runner.passNow()
      await settles()
      return page
    }
    const here = (file = disk.files.get(PATH) ?? '', text = file) =>
      shows(new Page(disk, windows, (note) => runner.joinedOf(note), text, file))
    const there = async (line: Windows, text = words, joins = true) => {
      const mirror = follower(line)
      following.push(mirror)
      const page = new Page(disk, line, (note) => mirror.joined(note), text, words)
      if (joins) mirror.follow([{ key: page.note.key, path: PATH, note: page.note }], () => id)
      await settles()
      return page
    }
    const ends = async (kept?: Page) => {
      const file = disk.files.get(PATH) ?? ''
      for (const page of pages) if (page !== kept) page.shown.splice(0)
      for (const one of following) one.clear()
      engine().core.commit = () => Promise.resolve()
      open.mockReturnValue([])
      await runner.stop()
      disk.files.set(PATH, file)
      await runner.start()
    }
    const signsIn = async (page: Page) => {
      opening.open = () => Promise.resolve(new MemoryStore('device-b').open())
      await ends(page)
      id = await synced()
      await shows(page)
    }
    const closes = async (page: Page) => {
      page.shown.splice(0)
      if (page.line === windows) open.mockReturnValue([])
      else for (const one of following) one.follow([], () => id)
      await runner.passNow()
      await settles()
      if (page.owes) await page.saves()
    }
    const agree = async () => {
      for (let round = 0; round < 6; round += 1) {
        await settles()
        for (const page of pages) if (page.owes) await page.saves()
        await runner.passNow()
      }
      expect(engine().core.isHeld(id)).toBe(false)
      const doc = (await noteOf(engine(), id))?.text() ?? ''
      const written = (await engine().core.store.read([get('written', id)]))[0]?.text
      const shown = pages.flatMap((page) => (page.shown.length ? [page.text] : []))
      expect([disk.files.get(PATH), written, ...shown].filter((text) => text !== doc)).toEqual([])
      return doc
    }
    return { disk, id, here, there, shows, settles, ends, signsIn, closes, agree }
  }
  const WAS = 'The plan is to ship on Monday, once the review is done and signed.\n'
  const HERE = 'Nothing ships at all this week, the whole board has said so twice.\n'
  const THERE = 'A note rewritten in the other window, start to end, by its person.\n'
  const asked = async () => {
    const it = await space(WAS)
    const page = await it.here()
    page.put(HERE, 0, page.text.length)
    const other = await it.there(others[0], THERE)
    expect(engine().core.isHeld(it.id)).toBe(true)
    return { it, page, other }
  }
  const askedHere = async () => {
    const it = await space(WAS)
    const doc = await engine().hold(it.id)
    const rewrite = (text: Y.Text) => {
      text.delete(0, WAS.length)
      text.insert(0, HERE)
    }
    doc?.write((live) => live.transact(() => rewrite(live.getText(TEXT)), 'mine'))
    const page = await it.here(WAS, THERE)
    expect(engine().core.isHeld(it.id)).toBe(true)
    return { it, page }
  }
  test('unsaved words asked about in one account stay in the page when another opens', async () => {
    const { it, page } = await askedHere()
    await it.signsIn(page)
    expect(page.text).toBe(THERE)
    expect(await it.agree()).toBe(THERE)
  })
  test('unsaved words asked about stay in the page when the file is deleted', async () => {
    const { it, page } = await askedHere()
    it.disk.files.delete(PATH)
    await engine().removed(PATH)
    await it.settles()
    expect(engine().core.isHeld(it.id)).toBe(false)
    expect(page.text).toBe(THERE)
  })
  test('unsaved words stay in the page when another note is made at its path', async () => {
    for (const next of [WAS, WAS.replace('Monday', 'Tuesday')]) {
      const it = await space(WAS)
      const page = await it.here()
      page.put(LATER)
      await it.settles()
      it.disk.files.delete(PATH)
      await engine().removed(PATH)
      await it.disk.typed(PATH, next)
      const id = await engine().created(PATH, false, next)
      expect(id).not.toBe(it.id)
      await it.shows(page)
      if (page.owes) await page.saves()
      await runner.passNow()
      const doc = (await noteOf(engine(), id ?? ''))?.text()
      expect([page.text, it.disk.files.get(PATH), doc]).toEqual(Array(3).fill(`${next}${LATER}`))
    }
  })
  test('words changed and saved after the question stay whole, as a version, beside the other answer', async () => {
    const { it, page } = await askedHere()
    await page.saves()
    const edited = page.put('middle, by its owner', THERE.indexOf('end, by'), THERE.length - 2)
    await page.saves()
    await engine().held.answer(it.id, 'theirs')
    expect(await it.agree()).toBe(HERE)
    const kept = engine()
      .core.spaces.get('s1')
      ?.outbox.map(({ record }) => record.t === 'keep' && record.keep.text)
    expect(kept).toContain(edited)
  })
  const LATER = '\nA paragraph written while the question waits.\n'
  test('what is typed after a save under the question stays in its place', async () => {
    for (const mine of [true, false]) {
      const { it, page } = await askedHere()
      page.put(LATER)
      await page.saves()
      page.put('CAREFULLY ', page.text.indexOf('written while'))
      const last = page.put('And one more line after it.\n').slice(THERE.length)
      await engine().held.answer(it.id, mine ? 'mine' : 'theirs')
      expect(await it.agree()).toBe(`${mine ? THERE : HERE}${last}`)
    }
  })
  const rewritten = async () => {
    const it = await space(WAS)
    const page = await it.here()
    page.put(HERE, 0, WAS.length)
    await it.disk.typed(PATH, THERE)
    return { it, page }
  }
  const placed = {
    joined: rewritten,
    waiting: askedHere,
    'in another window': async () => {
      const { it, page, other } = await asked()
      await it.closes(page)
      return { it, page: other }
    },
  }
  test.each(Object.entries(placed))('a page %s and closed leaves the answer whole', async (_where, place) => {
    for (const mine of [true, false]) {
      const { it, page } = await place()
      await page.saves()
      expect(engine().core.isHeld(it.id)).toBe(true)
      page.put(LATER)
      await it.closes(page)
      await engine().held.answer(it.id, mine ? 'mine' : 'theirs')
      expect(await it.agree()).toBe(`${mine ? THERE : HERE}${LATER}`)
    }
  })
  test.each(Array.from({ length: 12 }, (_, seed) => seed + 1))('order %s: every word is there once', async (seed) => {
    let state = seed * 48271
    const random = (below: number) => Math.floor((state = (state * 48271) % 2147483647) / 7) % below
    const lines = ['one', 'two', 'three', 'four', 'five', 'six']
    const it = await space(`${lines.join('\n\n')}\n`)
    const typing = [await it.here(), await it.there(others[0]), await it.there(others[1], undefined, false)] as const
    const marks: string[] = []
    const mark = () => marks[marks.push(`w${String(marks.length)}z`) - 1] ?? ''
    let [page] = typing
    for (let step = 0; step < 14; step += 1) {
      const which = random(3)
      const [one, what] = [which ? (typing[which] ?? page) : page, random(20)]
      const line = lines[which * 2 + random(2)] ?? ''
      if (what < 9) one.put(` ${mark()}`, one.text.indexOf(line) + line.length)
      else if (what < 16) await one.saves()
      else if (what < 18) await it.disk.typed(PATH, `${it.disk.files.get(PATH) ?? ''}\n${mark()}\n`)
      else {
        await page.saves()
        page.shown.splice(0)
        page = await it.here()
      }
      if (random(2)) await runner.wrote(PATH)
      if (random(2)) await it.settles()
    }
    await runner.wrote(PATH)
    expect((await it.agree()).match(/w\d+z/g)?.sort()).toEqual(marks.sort())
  })
  test('a save that Orden ends in, or that lands late, leaves its words once beside a change at both ends', async () => {
    const was = 'top\n\none\ntwo\nthree\nfour\nfive\nsix\n\nbottom\n'
    const outside = (text: string) => text.replace('top', 'top by git').replace('bottom', 'bottom by git')
    for (const typed of [was.replace('three\nfour\nfive\n', ''), was.replace('three\n', 'three\ntyped here\n')]) {
      for (const step of ['never', 'late', 'landed', 'told']) {
        const it = await space(was)
        const page = await it.here()
        page.put(typed, 0, was.length)
        let late = () => Promise.resolve<unknown>(null)
        const saving = page.saves(async (text, over) => {
          if (step === 'late') late = () => page.lands(text, over)
          else if (step !== 'never') await page.lands(text, over)
          if (step !== 'told') throw new Error('Orden ended')
        })
        await saving.catch(() => undefined)
        await it.ends()
        await late()
        await it.disk.typed(PATH, outside(it.disk.files.get(PATH) ?? ''))
        await it.here()
        expect(await it.agree()).toBe(outside(typed))
        await it.disk.typed(PATH, was)
        await runner.wrote(PATH)
        expect(await it.agree()).toBe(was)
      }
    }
  })
  test('the window with the engine ends, and what it read from the file is in the others once', async () => {
    const it = await space('a\n\nb\n')
    await it.here()
    const other = await it.there(others[0])
    await it.disk.typed(PATH, 'a\n\nb by git\n')
    await runner.wrote(PATH)
    await it.settles()
    await it.ends(other)
    other.put('typed ', 0)
    expect(await it.agree()).toBe('typed a\n\nb by git\n')
  })
  test.each(['before', 'after', 'and ended'])('saved %s, an answer stands and is waited for', async (saved) => {
    for (const mine of [true, false]) {
      const { it, page, other } = await asked()
      const save = () => page.saves().then(() => other.saves())
      if (saved !== 'after') await save()
      await it.settles()
      if (saved !== 'after') expect([page.owes, other.owes]).toEqual([false, false])
      if (saved === 'and ended') await it.ends().then(() => it.here())
      await engine().held.answer(it.id, mine ? 'mine' : 'theirs')
      if (saved === 'after') await save()
      expect(await it.agree()).toBe(mine ? THERE : HERE)
    }
  })
  test('what is typed in both windows after the question is kept once (lxorb/orden-issues#2345)', async () => {
    const { it, page, other } = await asked()
    const types = (when: string) => [page.put(`${when} here\n`), other.put(`${when} there\n`)]
    types('waiting')
    await other.saves()
    const commit = engine().core.commit.bind(engine().core)
    vi.spyOn(engine().core, 'commit').mockImplementationOnce(async (changes) => {
      types('answering')
      await commit(changes)
      types('answered')
    })
    await engine().held.answer(it.id, 'theirs')
    const typed = ['waiting', 'answering', 'answered'].flatMap((when) => [`${when} here`, `${when} there`])
    expect((await it.agree()).split('\n').sort()).toEqual(['', HERE.trim(), ...typed].sort())
  })
}
