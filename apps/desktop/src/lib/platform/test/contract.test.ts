import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { afterEach, beforeEach, describe, expect, expectTypeOf, test, vi } from 'vitest'
import {
  assetType,
  copyName,
  coveredBy,
  dayOf,
  endingOf,
  fetchInTime,
  filledIn,
  folderOf,
  fromBase64,
  heardLinks,
  hiddenUnder,
  invoke,
  invokeArriving,
  imagePath,
  imageUrl,
  insideOnly,
  isNative,
  isReserved,
  isString,
  keepJson,
  Kept,
  type KeptBySpace,
  type Folded,
  meet,
  mimeOfPath,
  nameFault,
  nameFromContent,
  nameOf,
  nameToWrite,
  normalise,
  parseDataUri,
  passing,
  platform,
  pollDelay,
  recordOf,
  roomDelay,
  safeName,
  samePath,
  secrets,
  sha256,
  Shared,
  SharedBySpace,
  shownName,
  spaceOf,
  stands,
  stored,
  storedText,
  stringList,
  toBase64,
  tokensOut,
  under,
  waited,
  within,
  withinSpace,
  without,
  withOrWithout,
  wordsHash,
  WRITES,
} from '../src/api'
import { assetRoute, assetStorePath } from '../src/asset-route'
import { answeredCase } from '../src/space-paths'
import { afterQuiet, LATE, sentQuiet } from '../src/timing'
import { ELSEWHERE } from './elsewhere'
import { needPort, providePort, type WriteGate, WriteRefused } from '@orden/contracts'

vi.unmock('../src/invariant')
const SRC = join(import.meta.dirname, '../src')
describe('the module stands on its own', () => {
  test('nothing under src reaches past it by path but the crate and parting, and the backends come through ports', () => {
    const reaching = readdirSync(SRC)
      .filter((name) => !name.includes('.test.'))
      .flatMap((name) => {
        const text = readFileSync(join(SRC, name), 'utf8')
        return [...text.matchAll(/'(\.\.\/[^']*)'/g)].map((found) => `${name}: ${found[1]}`)
      })
    expect(reaching).toEqual([
      'tauri.ts: ../../crate/src/api',
      'tauri.ts: ../../crate/src/api',
      'timing.ts: ../../parting/src/api',
    ])
  })
  test('loads outside the app as the web build: no native host, no platform name', () => {
    expect(isNative).toBe(false)
    expect(platform()).toBe('')
  })
  test('guards no secret outside the app', async () => {
    expect((await secrets()).secretsGuarded()).toBe(false)
  })
})
describe('paths on disk', () => {
  afterEach(() => answeredCase('/s', null))
  test('two spellings are one path only where the file system folds case', () => {
    expect(samePath('/s/Notes/A.md', '/s/Notes/A.md')).toBe(true)
    expect(samePath('/s/Notes/A.md', '/s/notes/a.md')).toBe(false)
    answeredCase('/s', true)
    expect(samePath('/s/Notes/A.md', '/s/notes/a.md')).toBe(true)
    expect(samePath('/s/Notes/A.md', '/s/notes/b.md')).toBe(false)
  })
  test('a path inside a folder is told by its rest, outside by nothing', () => {
    expect(within('/s/Notes', '/s/Notes/deep/a.md')).toBe('deep/a.md')
    expect(within('/s/Notes', '/s/Notes')).toBe('')
    expect(within('/s/Notes', '/s/Other/a.md')).toBeNull()
    expect(within('/s/Notes', '/s/Notes2/a.md')).toBeNull()
    expect(withinSpace('/s', '/s/a/../b.md')).toBeNull()
    expect(withinSpace('/s', '/s/a/b.md')).toBe('a/b.md')
  })
  test('names and folders come off either separator', () => {
    expect(nameOf('C:\\Notes\\a.md')).toBe('a.md')
    expect(folderOf('/s/Notes/a.md')).toBe('/s/Notes')
  })
  test('a relative path typed by a caller stays inside the space', () => {
    expect(insideOnly('notes/./a.md')).toBe('notes/a.md')
    expect(insideOnly('../a.md')).toBeNull()
    expect(insideOnly('/etc/passwd')).toBeNull()
    expect(insideOnly('C:/x')).toBeNull()
    expect(insideOnly('con/a.md')).toBeNull()
    expect(insideOnly('a\u0000b')).toBeNull()
  })
})
describe('paths in the web store', () => {
  test('normalise folds separators, dots and doubled slashes', () => {
    expect(normalise('a//b/./c/../d\\e')).toBe('/a/b/d/e')
    expect(normalise('')).toBe('/')
  })
  test('under, hiddenUnder and spaceOf read the normalised path', () => {
    expect(under('/s', '/s/a.md')).toBe(true)
    expect(under('/s', '/sa/a.md')).toBe(false)
    expect(under('/', '/anything')).toBe(true)
    expect(hiddenUnder('/s', '/s/.git/x')).toBe(true)
    expect(hiddenUnder('/.s', '/.s/x')).toBe(false)
    expect(spaceOf('/s/a/b')).toBe('/s')
  })
  test('a safe name drops what a file system refuses', () => {
    expect(safeName(' a:b?c ')).toBe('a b c')
    expect(safeName('...')).toBeNull()
    expect(safeName('x'.repeat(80))?.length).toBe(64)
  })
  test('an asset route goes there and back, and a foreign address is nobody’s', () => {
    expect(assetStorePath(assetRoute('/s/ü b.png'))).toBe('/s/ü b.png')
    expect(assetStorePath('https://example.com/asset/s/a.png')).toBe('/s/a.png')
    expect(assetStorePath('https://example.com/other/a.png')).toBeNull()
    expect(assetType('a.PNG')).toBe('image/png')
    expect(assetType('a.bin', 'text/plain')).toBe('text/plain')
    expect(assetType('a.bin')).toBe('application/octet-stream')
    expect(mimeOfPath('a.jpeg?x=1')).toBe('image/jpeg')
    expect(mimeOfPath('a.xyz')).toBeNull()
  })
})
describe('note names', () => {
  test('a title becomes a name, keeping all but a separator or a control character', () => {
    expect(nameFromContent('# Hello: world?\nbody')).toBe('Hello: world?')
    expect(nameFromContent('\n\n- first words')).toBe('first words')
    expect(nameFromContent('# con')).toBe('con')
    expect(nameFromContent('')).toBeNull()
  })
  test('endings, shown names and copies', () => {
    expect(endingOf('a.tar.gz')).toBe('.gz')
    expect(endingOf('a.pages')).toBe('.pages')
    expect(endingOf('no ending')).toBeNull()
    expect(shownName('n.canvas')).toBe('n')
    expect(shownName('.md')).toBe('.md')
    expect(copyName('a.md')).toBe('a copy.md')
    expect(copyName('.md')).toBe('copy.md')
    expect(isReserved('LPT1.txt')).toBe(true)
    expect(isReserved('report.md')).toBe(false)
  })
  test('a typed name is refused for one reason at a time', () => {
    const naming = { extension: '.md', taken: ['Taken.md', 'Deck.pages.pdf'] }
    expect(nameFault({ ...naming, typed: '  ' })).toBe('empty')
    expect(nameFault({ ...naming, typed: 'a/b' })).toBe('separator')
    expect(nameFault({ ...naming, typed: 'a\u0001b' })).toBe('control')
    expect(nameFault({ ...naming, typed: '..' })).toBe('dots')
    expect(nameFault({ ...naming, typed: 'a?b' })).toBeNull()
    expect(nameFault({ ...naming, typed: 'AGENTS' })).toBeNull()
    expect(nameFault({ ...naming, typed: 'taken' })).toBe('taken')
    expect(nameFault({ ...naming, typed: 'Deck', extension: '.pages' })).toBe('taken')
    expect(nameFault({ ...naming, typed: 'free' })).toBeNull()
    expect(nameToWrite('a.MD', '.md')).toBe('a.md')
    expect(nameToWrite('a', '')).toBe('a')
  })
})
describe('a day', () => {
  test('is written as YYYY-MM-DD in local time, with its month and date padded', () => {
    expect(dayOf(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
    expect(dayOf(new Date(2026, 10, 27).getTime())).toBe('2026-11-27')
  })
})
describe('bytes', () => {
  test('base64 goes there and back, in chunks past 32k', async () => {
    const bytes = new Uint8Array(70_000).map((_, at) => at % 251)
    expect(fromBase64(toBase64(bytes))).toEqual(bytes)
    expect(parseDataUri('data:text/plain;base64,aGk=')).toEqual({
      mime: 'text/plain',
      bytes: new TextEncoder().encode('hi'),
    })
    expect(parseDataUri('data:,a%20b')?.mime).toBe('application/octet-stream')
    expect(parseDataUri('nope')).toBeNull()
    expect(await sha256('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  })
  test('a log line keeps no token', () => {
    expect(tokensOut('Bearer abcdefghijkl and ghp_abcdefghijklmnop')).toBe('Bearer <token> and <token>')
  })
})
describe('waiting', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  test('backoff grows and is capped; only a server that may recover is retried', () => {
    expect(pollDelay(0, false)).toBe(20_000)
    expect(pollDelay(10, false)).toBe(120_000)
    expect(pollDelay(10, true)).toBe(600_000)
    expect(roomDelay(1, 0.5)).toBe(400)
    expect(roomDelay(20, 0.5)).toBe(20_000)
    expect([408, 429, 500, 503].every(passing)).toBe(true)
    expect([400, 401, 404].some(passing)).toBe(false)
  })
  test.each([
    ['afterQuiet', afterQuiet],
    ['sentQuiet', sentQuiet],
  ])('%s runs once the calls stop, and by five waits however they go on', (_name, put) => {
    const ran = vi.fn()
    const later = put(ran, 100)
    for (let at = 0; at < 12; at++) {
      later()
      vi.advanceTimersByTime(50)
    }
    expect(ran).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(100)
    expect(ran).toHaveBeenCalledTimes(2)
    later()
    later.cancel()
    vi.advanceTimersByTime(1_000)
    expect(ran).toHaveBeenCalledTimes(2)
  })
  test('waited settles after its time', async () => {
    const done = vi.fn()
    void waited(30).then(done)
    await vi.advanceTimersByTimeAsync(29)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toHaveBeenCalled()
  })
})
describe('what this machine keeps', () => {
  const memory = new Map<string, string>()
  const fake = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => void memory.set(key, value),
    removeItem: (key: string) => void memory.delete(key),
  }
  beforeEach(() => {
    memory.clear()
    vi.stubGlobal('localStorage', fake)
  })
  afterEach(() => vi.unstubAllGlobals())
  test('json goes in and comes out, and what is not json is null', () => {
    expect(keepJson('k', { a: 1 })).toBe(true)
    expect(stored('k')).toEqual({ a: 1 })
    memory.set('k', '{')
    expect(stored('k')).toBeNull()
    expect(storedText('missing')).toBeNull()
  })
  test('a shared value is read again only when its text changed', () => {
    const read = vi.fn((value: unknown) => (typeof value === 'number' ? value : 0))
    const shared = new Shared('n', read)
    expect(shared.get()).toBe(0)
    expect(shared.get()).toBe(0)
    expect(read).toHaveBeenCalledTimes(1)
    memory.set('n', '7')
    expect(shared.get()).toBe(7)
    shared.set(9, '9')
    expect(memory.get('n')).toBe('9')
    expect(shared.get()).toBe(9)
    expect(read).toHaveBeenCalledTimes(2)
  })
  test('a kept value hears what another window writes, and its own writes keep it', () => {
    vi.stubGlobal('window', new EventTarget())
    const elsewhere = (key: string, value: unknown) => {
      memory.set(key, JSON.stringify(value))
      window.dispatchEvent(Object.assign(new Event('storage'), { key }))
    }
    const heard = vi.fn()
    const spaces = new Kept('spaces', (saved) => recordOf(saved, isString), heard)
    const list = new Kept('list', (saved) => stringList(saved) ?? [])
    spaces.change(() => ({ a: 'mine', gone: 'soon' }))
    list.change(() => ['mine'])
    expect(heard).not.toHaveBeenCalled()
    elsewhere('spaces', { a: 'mine', gone: 'soon', b: 'theirs' })
    expect(heard).toHaveBeenCalledTimes(1)
    expect(spaces.value).toEqual({ a: 'mine', gone: 'soon', b: 'theirs' })
    elsewhere('other', 1)
    expect(heard).toHaveBeenCalledTimes(1)
    memory.set('spaces', JSON.stringify({ a: 'mine', gone: 'soon', b: 'theirs', c: 'unheard' }))
    memory.set('list', JSON.stringify(['mine', 'theirs']))
    spaces.change((held) => ({ ...without(held, 'gone'), a: 'changed' }))
    expect(stored('spaces')).toEqual({ a: 'changed', b: 'theirs', c: 'unheard' })
    list.change((held) => [...held, 'more'])
    expect(stored('list')).toEqual(['mine', 'theirs', 'more'])
    expect(list.value).toEqual(['mine', 'theirs', 'more'])
  })
  test('a change that waits, or that storage refused, is made again on what storage holds by then', async () => {
    const settled = new Kept('settled', (saved) => stringList(saved) ?? [], undefined, 1)
    settled.change((held) => [...held, 'mine'])
    expect(settled.value).toEqual(['mine'])
    expect(memory.has('settled')).toBe(false)
    memory.set('settled', '["theirs"]')
    await vi.waitFor(() => expect(stored('settled')).toEqual(['theirs', 'mine']))
    const refused = vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {
      throw new Error('full')
    })
    const list = new Kept('list', (saved) => stringList(saved) ?? [])
    list.change((held) => [...held, 'refused'])
    expect(refused).toHaveBeenCalledTimes(1)
    expect(memory.has('list')).toBe(false)
    list.change((held) => [...held, 'taken'])
    expect(stored('list')).toEqual(['refused', 'taken'])
    refused.mockImplementationOnce(() => {
      throw new Error('full')
    })
    list.change((held) => [...held, 'late'])
    memory.set('list', '["theirs"]')
    list.change((held) => [...held, 'mine'])
    expect(stored('list')).toEqual(['theirs', 'late', 'mine'])
  })
  test('a change is the only way to write one, and a store by space shows no map of them', () => {
    expectTypeOf<keyof Kept<string[]>>().toEqualTypeOf<'value' | 'reread' | 'change'>()
    expectTypeOf<Pick<Kept<number>, 'value'>>().toEqualTypeOf<{ readonly value: number }>()
    expectTypeOf<keyof KeptBySpace<Folded>>().toEqualTypeOf<'spaceMoved' | 'forget'>()
    expectTypeOf<keyof SharedBySpace<object>>().toEqualTypeOf<'spaceMoved' | 'forget'>()
  })
  test('what a write takes up from another window is heard once, and a change inside a change is refused', () => {
    const heard = vi.fn()
    const list = new Kept('list', (saved) => stringList(saved) ?? [], heard)
    memory.set('list', '["theirs"]')
    list.change((held) => [...held, 'mine'])
    list.reread()
    expect(list.value).toEqual(['theirs', 'mine'])
    expect(heard).toHaveBeenCalledTimes(1)
    const inside = () =>
      list.change((held) => {
        list.change((now) => [...now, 'inner'])
        return [...held, 'outer']
      })
    expect(inside).toThrow('list was changed inside a change of it')
    expect(stored('list')).toEqual(['theirs', 'mine', 'inner'])
  })
  test('a store by space makes each change on the space storage holds, and tells what changed', async () => {
    const pushed: string[] = []
    const changed = vi.fn()
    class Names extends SharedBySpace<{ names: string[] }> {
      constructor() {
        super(
          'names',
          (one) => ({ names: stringList(one.names) ?? [] }),
          { names: [] },
          {
            fold: (theirs, mine) => ({ names: [...theirs.names, ...mine.names] }),
            same: (one, other) => one.names.join() === other.names.join(),
          },
          { changed },
        )
      }
      of = (root: string) => this.held(root).names
      add = (root: string, name: string) => this.mine(root, ({ names }) => ({ names: [...new Set([...names, name])] }))
      adopt = (root: string, names: string[], account: string) => this.meets(root, { names }, account)
      sent = (root: string, names: string[]) => this.landed(root, { names })
      protected push(root: string) {
        pushed.push(root)
        return Promise.resolve()
      }
    }
    const [here, there] = [new Names(), new Names()]
    here.add('/a', 'one')
    there.add('/a', 'two')
    expect(stored('names')).toEqual({ '/a': { names: ['one', 'two'], account: null, sent: false } })
    expect([pushed, changed.mock.calls.length]).toEqual([['/a', '/a'], 3])
    there.add('/a', 'two')
    expect([pushed.length, changed.mock.calls.length]).toEqual([2, 3])
    expect(here.adopt('/a', ['three'], 'me')).toBe(true)
    expect(here.of('/a')).toEqual(['three', 'one', 'two'])
    here.sent('/a', ['three'])
    expect(stored('names')).toEqual({ '/a': { names: ['three', 'one', 'two'], account: 'me', sent: false } })
    here.sent('/a', ['three', 'one', 'two'])
    expect(there.adopt('/a', ['four'], 'me')).toBe(false)
    expect(there.of('/a')).toEqual(['four'])
    here.spaceMoved('/a', '/b')
    there.add('/b', 'five')
    expect(stored('names')).toEqual({ '/b': { names: ['four', 'five'], account: 'me', sent: false } })
    here.forget('/b')
    expect(stored('names')).toEqual({})
  })
  test('without storage nothing is kept and nothing throws', () => {
    vi.stubGlobal('localStorage', undefined)
    expect(keepJson('k', 1)).toBe(false)
    expect(stored('k')).toBeNull()
  })
  test('records fold with and without a key, and fill in what is missing', () => {
    expect(withOrWithout({ a: 1 }, 'b', 2)).toEqual({ a: 1, b: 2 })
    expect(withOrWithout({ a: 1, b: 2 }, 'b', null)).toEqual({ a: 1 })
    expect(filledIn({ a: 1 }, { a: 5, b: 2 })).toEqual({ a: 1, b: 2 })
    expect(filledIn({ a: 1 }, { a: 5 })).toBeNull()
  })
  test('meeting a server value: ours is folded in and told, theirs is taken as is', () => {
    const folding = { fold: (theirs: number, mine: number) => theirs + mine, same: Object.is }
    expect(meet(undefined, 'u', 1, 2, folding)).toEqual({ value: 3, tell: true })
    expect(meet({ account: 'u' }, 'u', 1, 2, folding)).toEqual({ value: 2, tell: false })
    expect(meet({ account: 'u' }, 'u', 2, 2, folding)).toBeNull()
    expect(meet({ account: 'other' }, 'u', 1, 2, folding)).toEqual({ value: 3, tell: true })
  })
})
describe('a request in time', () => {
  test('gives up in time with the words the sheets show, and an abort from the caller stays its own', async () => {
    const never: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const why: unknown = init.signal?.reason
          reject(why instanceof Error ? why : new Error('aborted'))
        })
      })
    const was = globalThis.fetch
    globalThis.fetch = never
    try {
      await expect(fetchInTime('https://example.org', {}, 5)).rejects.toThrow(LATE)
      const own = new AbortController()
      const asked = fetchInTime('https://example.org', { signal: own.signal }, 1000)
      own.abort(new Error('went away'))
      await expect(asked).rejects.toThrow('went away')
    } finally {
      globalThis.fetch = was
    }
  })
})
describe('a picture the account keeps', () => {
  const HASH = 'ab'.repeat(32)
  test('is fetched from the account in every form a note has written it', () => {
    const note = '/s/Plan.md'
    expect(imageUrl(`https://orden.so/i/${HASH}.png`, note)).toBe(`https://orden.so/i/${HASH}.png`)
    expect(imageUrl(`https://orden.so/i/${HASH}`, note)).toBe(`https://orden.so/i/${HASH}`)
    expect(imageUrl(`https://nibeditor.com/i/${HASH}`, note)).toBe(`https://orden.so/i/${HASH}`)
    expect(imageUrl(`https%3A//orden.so/i/${HASH}.png`, note)).toBe(`https://orden.so/i/${HASH}.png`)
    expect(imagePath(`https%3A//orden.so/i/${HASH}.png`, note)).toBeNull()
  })
  test('and a picture elsewhere is fetched where it is', () => {
    const note = '/s/Plan.md'
    expect(imageUrl(`https://example.com/i/${HASH}`, note)).toBe(`https://example.com/i/${HASH}`)
    expect(imageUrl('https%3A//example.com/pic.png', note)).toBe('https://example.com/pic.png')
    expect(imageUrl('data:image/png;base64,AA', note)).toBe('data:image/png;base64,AA')
  })
})
describe('a folder that covers a path', () => {
  test('is the nearest kept folder above it, or the path itself', () => {
    const keys = new Set(['Old', 'Old/2019'])
    expect(coveredBy(keys, 'Old/2019/Taxes.md')).toBe('Old/2019')
    expect(coveredBy(keys, 'Old/2020')).toBe('Old')
    expect(coveredBy(keys, 'Older')).toBeNull()
    expect(coveredBy(new Set(), 'Plan.md')).toBeNull()
  })
})
describe('an invariant, stated by its name alone', () => {
  type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })
  async function released(os: string | null, invoke: Invoke, dev = false) {
    vi.stubEnv('DEV', dev)
    vi.stubGlobal(
      'window',
      os === null ? {} : { __TAURI_INTERNALS__: { invoke }, __TAURI_OS_PLUGIN_INTERNALS__: { platform: os } },
    )
    vi.resetModules()
    return import('../src/api')
  }
  const reported = (invoke: ReturnType<typeof vi.fn<Invoke>>) =>
    invoke.mock.calls.filter(([command]) => command === 'crash_report_invariant').map(([, args]) => args)
  const logged = (lines: readonly string[]) => lines.filter((line) => line.includes('invariant broken'))
  test('one that holds answers true and says nothing, under test and released', async () => {
    expect(stands(true, 'a pane holds its tab')).toBe(true)
    for (const os of [null, 'macos', 'ios']) {
      const invoke = vi.fn<Invoke>(() => Promise.resolve())
      const app = await released(os, invoke)
      expect(app.stands(true, 'a pane holds its tab')).toBe(true)
      expect(invoke).not.toHaveBeenCalled()
      expect(logged(app.recentLog())).toEqual([])
    }
  })
  test('takes only a literal as its name, so no data can be put into a report', () => {
    expectTypeOf<Parameters<typeof stands<'a pane holds its tab'>>[1]>().toEqualTypeOf<'a pane holds its tab'>()
    expectTypeOf<Parameters<typeof stands<'a pane holds its tab' | 'a tab has one owner'>>[1]>().toEqualTypeOf<
      'a pane holds its tab' | 'a tab has one owner'
    >()
    expectTypeOf<Parameters<typeof stands<string>>[1]>().toBeNever()
    expectTypeOf<Parameters<typeof stands<`tab ${string}`>>[1]>().toBeNever()
    expectTypeOf<Parameters<typeof stands<`${number}`>>[1]>().toBeNever()
  })
  test('a broken one throws with its name under test and in development', () => {
    expect(() => stands(false, 'a pane holds its tab')).toThrow('a pane holds its tab')
  })
  test('a broken one in development is reported before it throws, so a catch around it does not hide it', async () => {
    for (const os of [null, 'linux']) {
      const invoke = vi.fn<Invoke>(() => Promise.resolve())
      const app = await released(os, invoke, true)
      expect(() => app.stands(false, 'a pane holds its tab')).toThrow('a pane holds its tab')
      await Promise.resolve()
        .then(() => app.stands(false, 'a tab has one owner'))
        .catch(() => undefined)
      const said = () =>
        os === null
          ? logged(app.recentLog()).map((line) => line.split('invariant broken: ')[1])
          : reported(invoke).map((args) => args?.name)
      await vi.waitFor(() => expect(said()).toEqual(['a pane holds its tab', 'a tab has one owner']))
    }
  })
  test('a broken one in a desktop release answers false and is reported by its name, once per name and run', async () => {
    const invoke = vi.fn<Invoke>(() => Promise.resolve())
    const app = await released('macos', invoke)
    expect(app.stands(false, 'a pane holds its tab')).toBe(false)
    expect(app.stands(false, 'a pane holds its tab')).toBe(false)
    expect(app.stands(false, 'a tab has one owner')).toBe(false)
    expect(app.stands(false, 'a tab has one owner')).toBe(false)
    await vi.waitFor(() =>
      expect(reported(invoke)).toEqual([{ name: 'a pane holds its tab' }, { name: 'a tab has one owner' }]),
    )
    expect(logged(app.recentLog())).toEqual([])
  })
  test('a report the desktop refuses throws nothing, then or later, and the answer is still false', async () => {
    const invoke = vi.fn<Invoke>(() => Promise.reject(new Error('no such command')))
    const app = await released('windows', invoke)
    expect(app.stands(false, 'a pane holds its tab')).toBe(false)
    await vi.waitFor(() => expect(reported(invoke)).toHaveLength(1))
  })
  test('without crash reports, in the browser and on a phone, a broken one goes to the error log once', async () => {
    for (const os of [null, 'ios', 'android']) {
      const invoke = vi.fn<Invoke>(() => Promise.resolve())
      const app = await released(os, invoke)
      expect(app.stands(false, 'a pane holds its tab')).toBe(false)
      expect(app.stands(false, 'a pane holds its tab')).toBe(false)
      expect(logged(app.recentLog())).toEqual([expect.stringMatching(/ error invariant broken: a pane holds its tab$/)])
      expect(reported(invoke)).toEqual([])
    }
  })
})
describe('a look at a note', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })
  test('hands on the token the backend answered as it came, with words brought in or without words', async () => {
    const picture = `${'c3'.repeat(32)}.png`
    const answers: Record<string, unknown> = {
      '/s/a.md': { kind: 'text', text: `![](assets/${picture})`, token: 'one' },
      '/s/b.md': { kind: 'unread', token: 'two' },
      '/s/c.md': { kind: 'unread' },
      '/s/d.md': { kind: 'gone' },
    }
    const invoke = (command: string, args: { path: string }) =>
      Promise.resolve(command === 'look_note' ? answers[args.path] : true)
    vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke }, __TAURI_OS_PLUGIN_INTERNALS__: { platform: 'linux' } })
    vi.resetModules()
    const app = await import('../src/api')
    expect(await app.look('/s/a.md')).toEqual({
      kind: 'text',
      text: expect.stringMatching(`/i/${picture}\\)$`),
      token: 'one',
    })
    for (const path of ['/s/b.md', '/s/c.md', '/s/d.md']) expect(await app.look(path)).toEqual(answers[path])
  })
})
describe('links the phone opens the app with', () => {
  test('are not heard in the web build, and stopping hearing them is harmless', () => {
    const heard: string[] = []
    const stop = heardLinks((link) => heard.push(link))
    stop()
    stop()
    expect(heard).toEqual([])
  })
})
describe('a start on a machine an older version kept', () => {
  afterEach(() => vi.unstubAllGlobals())
  test('carries what was kept under the old name as the platform loads, and lets the old language go', async () => {
    const memory = new Map([
      ['nib:theme-scheme', 'dark'],
      ['nib:workspace', '{"tabs":[]}'],
      ['orden:language', 'de'],
      ['other', 'x'],
    ])
    vi.stubGlobal('localStorage', {
      get length() {
        return memory.size
      },
      key: (at: number) => [...memory.keys()][at] ?? null,
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => void memory.set(key, value),
      removeItem: (key: string) => void memory.delete(key),
      clear: () => memory.clear(),
    })
    vi.resetModules()
    await import('../src/api')
    expect(Object.fromEntries(memory)).toEqual({
      other: 'x',
      'orden:theme-scheme': 'dark',
      'orden:workspace': '{"tabs":[]}',
    })
  })
})
test('words hash the same whatever their line endings', () => {
  expect(wordsHash('one\r\ntwo\r\n')).toBe(wordsHash('one\ntwo\n'))
  expect(wordsHash('one')).not.toBe(wordsHash('two'))
})
const APP = join(import.meta.dirname, '../../../..')
function handlersIn(rust: string): string[] {
  const lists = [...rust.matchAll(/(?:generate_handler|commands)!\[([^\]]*)\]/g)].map((one) => one[1] ?? '')
  return lists.flatMap((list) => {
    const items = list
      .split(',')
      .map((one) => one.trim())
      .filter((one) => one && !one.startsWith('$'))
    const names = items.flatMap((one) => /^(?:[a-z_0-9]+::)*([a-z_0-9]+)$/.exec(one)?.[1] ?? [])
    expect(names).toHaveLength(items.length)
    return names
  })
}
const commandsOfTheApp = () => handlersIn(readFileSync(join(APP, 'src-tauri/src/lib.rs'), 'utf8'))
function commandsOfTheBrowser(): string[] {
  const web = readFileSync(join(APP, 'src/lib/web-backend/src/web/commands.ts'), 'utf8')
  const block = (name: string) => {
    const start = web.indexOf('= {', web.indexOf(`const ${name}`)) + 3
    let depth = 1
    let at = start
    while (depth > 0) {
      if (web[at] === '{') depth += 1
      else if (web[at] === '}') depth -= 1
      at += 1
    }
    return web.slice(start, at - 1)
  }
  return [
    ...[...block('COMMANDS').matchAll(/^ {2}(?:async )?([a-z_0-9]+)(?=\(|:|,)/gm)].map((one) => one[1] ?? ''),
    ...[...block('UNSUPPORTED').matchAll(/^ {2}([a-z_0-9]+)(?=:)/gm)].map((one) => one[1] ?? ''),
  ]
}
async function written(
  gate: WriteGate | null,
  run: () => Promise<unknown>,
): Promise<{ sent: string[]; said: unknown }> {
  const backend = needPort('backend.web')
  const sent: string[] = []
  const away = providePort('backend.web', {
    invoke: <T>(command: string, args?: Record<string, unknown>) => {
      sent.push(`${command} ${JSON.stringify(args ?? {})}`)
      return Promise.resolve(undefined as T)
    },
  })
  const held = providePort('writes.gate', gate ?? OPEN)
  if (!gate) held()
  try {
    const said = await run().then(
      () => null,
      (error: unknown) => error,
    )
    return { sent, said }
  } finally {
    away()
    providePort('backend.web', backend)
    providePort('writes.gate', OPEN)
  }
}
function sources(folder: string): string[] {
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((one) => /\.(ts|svelte|js|mjs)$/.test(one) && !/\.test\.(ts|js|mjs)$/.test(one))
    .map((one) => join(folder, one))
}
const LIB = join(APP, 'src/lib')
const lazy = (text: string) => text.replace('IMPORT', 'import')
const DOORS = ['@tauri-apps/api/core', '__TAURI_INTERNALS__', '__TAURI__']
const TAURI_ROOT = /@tauri-apps\/api['"`]/
const CRATE = /crate\/src\/(?:api|native)/g
const QUIET =
  /(import|export)(\s+type)?\s*\{([^}]*)\}\s*from\s*['"`][^'"`]*crate\/src\/(?:api|native)[^'"`]*['"`]|const\s*\{([^}]*)\}\s*=\s*await\s+import\(\s*['"`][^'"`]*crate\/src\/(?:api|native)[^'"`]*['"`]\s*\)/g
function pastTheGate(text: string): boolean {
  if (DOORS.some((one) => text.includes(one)) || TAURI_ROOT.test(text)) return true
  const mentions = [...text.matchAll(CRATE)].length
  const quiet = [...text.matchAll(QUIET)].filter(
    (one) => one[2] !== undefined || !/\binvoke\b/.test(one[3] ?? one[4] ?? ''),
  ).length
  return mentions > quiet
}
const REPO = join(APP, '../..')
function underSources(): string[] {
  const packages = readdirSync(join(REPO, 'packages')).map((one) => join(REPO, 'packages', one, 'src'))
  return [join(APP, 'src'), ...packages.filter((one) => existsSync(one))]
    .flatMap(sources)
    .filter((file) => !file.includes(`${sep}test${sep}`))
}
const SYNC = ['sync-client/src', 'sync-mirror/src'].map((one) => join(LIB, one))
const LANE = /\b(invokeArriving|writeArrivedOver|removedOver)\b/
const GATED_WRITERS =
  /import\s*\{[^}]*\b(invoke|writeTaking|writeInTurn|writeNoteOver|removeTaking|writeNoteNew|writeFile|writeBytes|writeIfAbsent|writeNewNote|writeFresh|saveAsset|copyPath|writeHighlights)\b[^}]*\}\s*from\s*'[./]*(platform|file-writes)\/src\/api'/
const OPEN: WriteGate = { refuses: () => null, holdsSpaceAt: () => false }
const READ_ONLY: WriteGate = {
  refuses: (path) => (path.startsWith('/Shared/') ? 'read' : null),
  holdsSpaceAt: (path) => path === '/Shared',
}
describe('a picture or file put beside a note', () => {
  test('goes through the one function that chooses where, so no other code can', () => {
    const having = (said: RegExp) =>
      underSources()
        .filter((file) => !file.endsWith('.test.ts') && said.test(readFileSync(file, 'utf8')))
        .map((file) => file.slice(LIB.length + 1).replaceAll(sep, '/'))
        .sort()
    expect(having(/\bsaveAsset\b/)).toEqual(['file-writes/src/api.ts', 'workspace/src/assets.ts'])
    expect(having(/\binvoke\w*(<[^>]*>)?\(\s*'save_asset'/)).toEqual(['file-writes/src/api.ts'])
  })
})
describe('a write into a space asks the one gate first', () => {
  test('the commands of the app are read off every handler list, whether its last one ends with a comma or not', () => {
    expect(handlersIn('commands![a::b]')).toEqual(['b'])
    expect(handlersIn('generate_handler![\n  a::b,\n  c::d::e\n]\ncommands![f::g, $($desktop)*]')).toEqual([
      'b',
      'e',
      'g',
    ])
  })
  test('every command of the app and of the browser is named once: a write and how its paths are found, or one that writes into no space', () => {
    const named = new Map<string, number>()
    for (const one of [...Object.keys(WRITES), ...ELSEWHERE]) named.set(one, (named.get(one) ?? 0) + 1)
    const commands = [...new Set([...commandsOfTheApp(), ...commandsOfTheBrowser()])]
    expect(commands.length).toBeGreaterThan(300)
    expect(commands.filter((one) => !named.has(one))).toEqual([])
    expect([...named].filter(([, times]) => times > 1).map(([one]) => one)).toEqual([])
    expect([...named.keys()].filter((one) => !commands.includes(one))).toEqual([])
  })
  test('a write the gate refuses never reaches the disk, and says which path and why', async () => {
    const { sent, said } = await written(READ_ONLY, () =>
      invoke('write_note', { path: '/Shared/Plan.md', content: 'x' }),
    )
    expect(sent).toEqual([])
    expect(said).toBeInstanceOf(WriteRefused)
    expect([(said as WriteRefused).path, (said as WriteRefused).why]).toEqual(['/Shared/Plan.md', 'read'])
  })
  test('a write the gate lets through, and a read anywhere, reach the disk as asked', async () => {
    const { sent, said } = await written(READ_ONLY, async () => {
      await invoke('write_note', { path: '/Mine/Plan.md', content: 'x' })
      await invoke('read_note', { path: '/Shared/Plan.md' })
    })
    expect(said).toBeNull()
    expect(sent).toEqual(['write_note {"path":"/Mine/Plan.md","content":"x"}', 'read_note {"path":"/Shared/Plan.md"}'])
  })
  test('while no gate is set every write is refused, so nothing can write before the gate is there', async () => {
    const { sent, said } = await written(null, () => invoke('create_folder', { path: '/Mine/New' }))
    expect(sent).toEqual([])
    expect((said as WriteRefused).why).toBe('unguarded')
  })
  test('a rename, a move or a trash out of a space shared to read is refused; a copy out of it, and letting the whole space go from this machine, are let through', async () => {
    const refused = [
      () => invoke('rename_note', { from: '/Shared/a.md', to: '/Mine/a.md' }),
      () => invoke('rename_note', { from: '/Mine/a.md', to: '/Shared/a.md' }),
      () => invoke('explorer_transfer', { sources: ['/Shared/a.md'], folder: '/Mine', how: 'move' }),
      () => invoke('explorer_put', { pairs: [{ from: '/Shared/a.md', to: '/Mine/a.md' }], how: 'move' }),
      () => invoke('explorer_trash', { paths: ['/Mine/b.md', '/Shared/a.md'] }),
      () => invoke('trash_item', { path: '/Shared/a.md', kind: 'note' }),
      () => invoke('explorer_untrash', { tickets: [{ path: '/Shared/a.md', back: 'x', at: 1 }] }),
      () => invoke('save_asset', { notePath: '/Shared/a.md', folder: 'pictures', name: 'p.png' }),
      () => invoke('trash_item', { path: '/Shared/a.md', kind: 'space' }),
    ]
    for (const run of refused) expect((await written(READ_ONLY, run)).said).toBeInstanceOf(WriteRefused)
    const copied = [
      () => invoke('explorer_transfer', { sources: ['/Shared/a.md'], folder: '/Mine', how: 'copy' }),
      () => invoke('explorer_put', { pairs: [{ from: '/Shared/a.md', to: '/Mine/a.md' }], how: 'copy' }),
      () => invoke('copy_path', { from: '/Shared/a.md', to: '/Mine/a.md' }),
      () => invoke('trash_item', { path: '/Shared', kind: 'space' }),
    ]
    for (const run of copied) expect((await written(READ_ONLY, run)).said).toBeNull()
  })
  test('a restore from the trash is judged by where the trash says the item goes back, never by what the call says', async () => {
    const backend = needPort('backend.web')
    const sent: string[] = []
    providePort('backend.web', {
      invoke: <T>(command: string) => {
        sent.push(command)
        if (command === 'list_trash')
          return Promise.resolve([
            { id: 'theirs', from: 'Shared/a.md' },
            { id: 'mine', from: '/spaces/Mine/b.md' },
          ] as T)
        if (command === 'spaces_root') return Promise.resolve('/spaces' as T)
        return Promise.resolve(undefined as T)
      },
    })
    providePort('writes.gate', {
      refuses: (path) => (path.startsWith('/spaces/Shared/') ? 'read' : null),
      holdsSpaceAt: () => false,
    })
    try {
      const said = (id: string, also: Record<string, unknown> = {}) =>
        invoke('restore_trash', { id, ...also }).then(
          () => null,
          (error: unknown) => (error as WriteRefused).why,
        )
      expect(await said('theirs', { place: '/spaces/Mine/a.md' })).toBe('read')
      expect(await said('nowhere')).toBe('unclear')
      expect(await said('mine')).toBeNull()
      expect(sent.filter((one) => one === 'restore_trash')).toHaveLength(1)
    } finally {
      providePort('backend.web', backend)
      providePort('writes.gate', OPEN)
    }
  })
  test('a write whose place is not plain, or not named at all, is refused', async () => {
    const unclear = [
      () => invoke('write_note', { path: '/Mine/../Shared/a.md', content: 'x' }),
      () => invoke('write_note', { path: '/Mine/./a.md', content: 'x' }),
      () => invoke('write_note', { path: 'C:\\Mine\\..\\Shared\\a.md', content: 'x' }),
      () => invoke('write_note', { path: '', content: 'x' }),
      () => invoke('rename_note', { from: 7, to: '/Mine/a.md' }),
      () => invoke('explorer_untrash', { tickets: [{ back: 'x', at: 1 }] }),
      () => invoke('explorer_trash', { paths: [] }),
    ]
    for (const run of unclear) {
      const { sent, said } = await written(READ_ONLY, run)
      expect(sent).toEqual([])
      expect((said as WriteRefused).why).toBe('unclear')
    }
    const plain = await written(READ_ONLY, () => invoke('write_note', { path: '/Mine/.orden/a..b.md', content: 'x' }))
    expect(plain.said).toBeNull()
  })
  test('a gate that fails to answer refuses the write as a failed promise, never a throw', async () => {
    const broken: WriteGate = {
      refuses: () => {
        throw new Error('no answer')
      },
      holdsSpaceAt: () => false,
    }
    let thrown: unknown = null
    let asked: Promise<unknown> = Promise.resolve()
    const { sent } = await written(broken, () => {
      try {
        asked = invoke('write_note', { path: '/Mine/a.md', content: 'x' })
      } catch (error: unknown) {
        thrown = error
      }
      return asked
    })
    expect(thrown).toBeNull()
    await expect(asked).rejects.toThrow('no answer')
    expect(sent).toEqual([])
  })
  test('only sync takes the arriving lane past the gate, and sync takes no other way to the disk', () => {
    const lanes = [join(LIB, 'platform/src'), join(LIB, 'sync-base-ports.ts'), ...SYNC]
    const taking = sources(join(APP, 'src'))
      .filter((file) => LANE.test(readFileSync(file, 'utf8')))
      .filter((file) => !lanes.some((lane) => file === lane || file.startsWith(`${lane}/`)))
    expect(taking).toEqual([])
    const gated = SYNC.flatMap(sources).filter((file) => GATED_WRITERS.test(readFileSync(file, 'utf8')))
    expect(gated).toEqual([])
    const sending = SYNC.flatMap(sources).filter((file) =>
      /write_note|delete_note|trash_item/.test(readFileSync(file, 'utf8')),
    )
    expect(sending).toEqual([])
  })
  test('the app is reached past the gate only by the files named here, each for its reason, and those that write into no space send no write command that way', () => {
    const past: Record<string, { why: string; writes: boolean }> = {
      'apps/desktop/src/early.ts': {
        why: 'asks two things the app has read before the app itself loads',
        writes: false,
      },
      'apps/desktop/src/lib/platform/src/tauri.ts': {
        why: 'the gate’s own way to the app, behind writes.ts; also asks whether it runs in the app and how files are shown',
        writes: true,
      },
      'apps/desktop/src/lib/web-backend/src/web/store.ts': { why: 'asks whether it runs in the app', writes: false },
      'apps/desktop/src/lib/web-backend/src/internal/route.ts': {
        why: 'the internal backend, reached only behind the gated invoke',
        writes: true,
      },
      'apps/desktop/src/lib/web-backend/src/internal/bytes.ts': {
        why: 'the internal backend’s own store, behind the gated invoke',
        writes: true,
      },
      'apps/desktop/src/lib/web-backend/src/internal/work.ts': {
        why: 'the working copies of kept spaces, which the start of the app makes (keepWorking from start.ts) and the internal backend uses behind the gated invoke',
        writes: true,
      },
      'apps/desktop/src/lib/web-backend/src/internal/spaces.ts': {
        why: 'makes, renames and lets go of whole spaces',
        writes: true,
      },
      'apps/desktop/src/lib/web-backend/src/internal/convert.ts': {
        why: 'carries a space between engines and keeps its backup in Orden’s own folder',
        writes: true,
      },
      'apps/desktop/src/lib/web-backend/src/internal/export.ts': {
        why: 'reads the space it exports; writes through the gated invoke',
        writes: false,
      },
      'apps/desktop/src/lib/quick-add/src/shortcuts.ts': {
        why: 'keeps its marker in Orden’s own folder',
        writes: true,
      },
      'apps/desktop/src/lib/sync-client/src/native-sync-store.ts': {
        why: 'sync’s own store, not the files',
        writes: false,
      },
      'apps/desktop/src/lib/dictation/src/listening.ts': { why: 'dictation, which writes no file', writes: false },
    }
    const crate = join(LIB, 'crate', 'src')
    const passing = underSources().filter(
      (file) => !file.startsWith(`${crate}${sep}`) && pastTheGate(readFileSync(file, 'utf8')),
    )
    const named = (file: string) => relative(REPO, file).split(sep).join('/')
    expect(passing.map(named).sort()).toEqual(Object.keys(past).sort())
    const commands = Object.keys(WRITES).join('|')
    const sending = passing.filter((file) => {
      const text = readFileSync(file, 'utf8')
      const alias = /\binvoke\s+as\s+(\w+)/.exec(text)?.[1] ?? 'invoke'
      return !past[named(file)]?.writes && new RegExp(`\\b${alias}(?:<[^>]*>)?\\(\\s*'(${commands})'`).test(text)
    })
    expect(sending).toEqual([])
    expect(
      underSources()
        .filter((file) => readFileSync(file, 'utf8').includes('@tauri-apps/api/core'))
        .map(named),
    ).toEqual(['apps/desktop/src/lib/crate/src/native.ts'])
  })
  test('a file passes the gate whenever it could reach the app’s own invoke, however it is written', () => {
    const doors = [
      "import { invoke } from '@tauri-apps/api/core'",
      "import { core } from '@tauri-apps/api'\ncore.invoke('write_note', {})",
      'const app = (window as never as { __TAURI_INTERNALS__: { invoke: () => void } }).__TAURI_INTERNALS__',
      "window.__TAURI__.core.invoke('write_note', {})",
      "import * as door from '../../crate/src/api'\ndoor.invoke('write_note', {})",
      lazy("await (await IMPORT('../../crate/src/api')).invoke('write_note', {})"),
      lazy('await (await IMPORT(`../../crate/src/api`)).invoke("write_note", {})'),
      "import { invoke } from '../../crate/src/api.ts'",
      "export { invoke } from '../../crate/src/api'",
      "import { Channel, invoke as crate } from '../../crate/src/native'",
    ]
    for (const door of doors) expect([door, pastTheGate(door)]).toEqual([door, true])
    const quiet = [
      "import { Channel } from '../../crate/src/api'",
      "export { Channel } from '../../crate/src/api'",
      "import type { Listed } from '../../crate/src/api'",
      lazy("const { Channel } = await IMPORT('../../crate/src/api')"),
      "import { listen } from '@tauri-apps/api/event'",
    ]
    for (const one of quiet) expect([one, pastTheGate(one)]).toEqual([one, false])
  })
  test('inside this module a write command is sent only through the gate or the arriving lane, never past both', () => {
    const named = new RegExp(`'(${Object.keys(WRITES).join('|')})'`)
    const raw = sources(SRC)
      .filter((file) => !file.endsWith('/writes.ts') && named.test(readFileSync(file, 'utf8')))
      .filter((file) => /import\s*\{[^}]*\binvoke\b[^}]*\}\s*from\s*'\.\/tauri'/.test(readFileSync(file, 'utf8')))
    expect(raw.map((file) => file.slice(SRC.length + 1))).toEqual([])
  })
  test('what sync brings in goes by the arriving lane, past the gate, so a space shared to read still receives', async () => {
    const { sent, said } = await written(READ_ONLY, () =>
      invokeArriving('write_note', { path: '/Shared/Plan.md', content: 'theirs', arrived: true }),
    )
    expect(said).toBeNull()
    expect(sent).toEqual(['write_note {"path":"/Shared/Plan.md","content":"theirs","arrived":true}'])
  })
})
