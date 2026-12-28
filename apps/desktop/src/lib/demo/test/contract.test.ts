import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, test } from 'vitest'
import { builtAt, partsOf, planOf } from '../src/doc'
import { SHAPES, shapeOf } from '../src/bibata'
import { holdDatabases } from '../src/held'
import { keysOf, PAUSE, travel, typedAt, walker } from '../src/motion'

const PREFIX = 'orden-demo:'
const SCRIPT = readFileSync(join(import.meta.dirname, '../../../../public/demo.js'), 'utf8')
class Kept {
  readonly held = new Map<string, string>()
  getItem(key: string) {
    return this.held.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.held.set(key, value)
  }
}
function visitor(search: string, light = false, more: Record<string, unknown> = {}) {
  const real = new Kept()
  real.setItem('orden:theme-scheme', '"light"')
  const opened: string[] = []
  const deleted: string[] = []
  const fetched: string[] = []
  const queries: string[] = []
  const into: Record<string, unknown> = {
    URL,
    URLSearchParams,
    DOMException,
    EventTarget,
    Event,
    queueMicrotask,
    Date,
    Math: Object.create(Math) as Math,
    location: { href: `https://orden.so/${search}`, search },
    navigator: { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' },
    document: { documentElement: { dataset: {} as Record<string, string>, style: { background: '#fff' } } },
    localStorage: real,
    caches: { keys: () => Promise.resolve(['visitor']) },
    indexedDB: {
      open: (name: string) => opened.push(name),
      deleteDatabase: (name: string) => deleted.push(name),
      databases: () =>
        Promise.resolve([
          { name: 'orden', version: 2 },
          { name: `${PREFIX}orden`, version: 2 },
        ]),
      cmp: () => 0,
    },
    BroadcastChannel: class {
      constructor(readonly name: string) {}
      close() {
        return this.name
      }
    },
    WebSocket: class {
      readonly readyState = 1
    },
    fetch: (input: string) => {
      fetched.push(input)
      return Promise.resolve('fetched')
    },
    matchMedia: (query: string) => {
      queries.push(query)
      return { matches: query === 'all' || (light && query.includes('light')) }
    },
  }
  Object.assign(into, more)
  into.window = into
  runInNewContext(SCRIPT, into)
  const root = (
    into.document as { documentElement: { dataset: Record<string, string>; style: { background: string } } }
  ).documentElement
  return { into, real, root, opened, deleted, fetched, queries }
}
describe('the demo starts', () => {
  test('only when the address asks for it, and as a phone when it says so', () => {
    const plain = visitor('?space=1')
    expect(plain.into.localStorage).toBe(plain.real)
    expect(plain.root.dataset.demo).toBe(undefined)
    expect(visitor('?demo').root.dataset.demo).toBe('desktop')
    expect(visitor('?demo=phone').root.dataset.demo).toBe('phone')
  })
})
describe('a visit to the demo leaves the visitor’s own data alone', () => {
  test('its storage is held in memory, already past every first-run question', () => {
    const { into, real } = visitor('?demo')
    const held = into.localStorage as Storage
    expect(held).not.toBe(real)
    for (const key of ['orden:seeded', 'orden:setup', 'orden:renamed', 'orden:first-visit'])
      expect(held.getItem(key)).not.toBe(null)
    expect(held.getItem('orden:theme-scheme')).toBe(null)
    expect(held.getItem('orden:theme')).toBe('default')
    held.setItem('orden:theme-scheme', '"dark"')
    held.removeItem('orden:seeded')
    expect(held.getItem('orden:seeded')).toBe(null)
    expect(real.getItem('orden:theme-scheme')).toBe('"light"')
    expect(real.held.size).toBe(1)
    expect((into.sessionStorage as Storage).length).toBe(0)
  })
  test('it opens no database, cache or file of this browser, and keeps its own in memory', async () => {
    const { into, opened, deleted } = visitor('?demo')
    const databases = into.indexedDB as IDBFactory
    expect(() => databases.open('orden', 2)).toThrow()
    expect(() => databases.deleteDatabase('orden')).toThrow()
    await expect(databases.databases()).rejects.toThrow()
    expect(opened).toEqual([])
    expect(deleted).toEqual([])
    const kept = (into.navigator as { storage: StorageManager }).storage
    await expect(kept.getDirectory()).rejects.toThrow()
    await expect(kept.persist()).rejects.toThrow()
    await expect((into.caches as CacheStorage).keys()).rejects.toThrow()
    holdDatabases(into)
    const held = into.indexedDB as IDBFactory
    const db = await new Promise<IDBDatabase>((done, failed) => {
      const asked = held.open('orden', 1)
      asked.onupgradeneeded = () => asked.result.createObjectStore('files', { keyPath: 'path' })
      asked.onsuccess = () => done(asked.result)
      asked.onerror = () => failed(asked.error ?? new Error('not opened'))
    })
    const read = await new Promise<unknown>((done) => {
      const change = db.transaction('files', 'readwrite')
      change.objectStore('files').put({ path: '/Kestrel/Plan.md', content: 'plan' })
      change.oncomplete = () => {
        const got = db.transaction('files').objectStore('files').get('/Kestrel/Plan.md')
        got.onsuccess = () => done(got.result)
      }
    })
    expect(read).toEqual({ path: '/Kestrel/Plan.md', content: 'plan' })
    expect(opened).toEqual([])
  })
  test('its channels never reach the visitor’s other windows', () => {
    const Channel = visitor('?demo').into.BroadcastChannel as new (name: string) => { name: string }
    expect(new Channel('orden:windows').name).toBe(`${PREFIX}orden:windows`)
  })
  test('it stays off the network, but still reads its own pages and pictures', async () => {
    const { into, fetched } = visitor('?demo')
    const fetching = into.fetch as (input: string) => Promise<unknown>
    await expect(fetching('https://orden.so/v1/account')).rejects.toThrow()
    await expect(fetching('/v2/hub')).rejects.toThrow()
    await expect(fetching('/themes/index.json')).rejects.toThrow()
    await expect(fetching('https://example.com/')).rejects.toThrow()
    await expect(fetching('/demo/bike.svg')).resolves.toBe('fetched')
    expect(fetched).toEqual(['/demo/bike.svg'])
    const Socket = into.WebSocket as new () => { readyState: number }
    expect(new Socket().readyState).toBe(3)
  })
  test('its colours follow the system in the plain default theme, never a stored choice', () => {
    expect(visitor('?demo', true).root.dataset.theme).toBe('light')
    const dark = visitor('?demo').root
    expect(dark.dataset.theme).toBe('dark')
    expect(dark.style.background).toBe('')
  })
  test('as a phone it is touched, not pointed at', () => {
    const { into, queries } = visitor('?demo=phone')
    const media = into.matchMedia as (query: string) => { matches: boolean }
    expect(media('(hover: none) and (pointer: coarse)').matches).toBe(true)
    expect(queries).toContain('all')
    expect((into.navigator as { userAgent: string }).userAgent).toContain('iPhone')
  })
})
describe('a demo framed in a page', () => {
  test('never pulls the page to itself, nor takes its keys', () => {
    const focused: unknown[] = []
    const scrolled: string[] = []
    class Element {
      parentElement: Element | null = null
      getBoundingClientRect() {
        return { top: 0, bottom: 10, left: 0, right: 10 }
      }
      scrollIntoView() {
        scrolled.push('page')
      }
    }
    class HTMLElement extends Element {
      focus(options?: unknown) {
        focused.push(options)
      }
    }
    let has = false
    const { into } = visitor('?demo=flow&loop', false, {
      top: {},
      Element,
      HTMLElement,
      SVGElement: undefined,
    })
    ;(into.document as { hasFocus: () => boolean }).hasFocus = () => has
    const one = new (into.HTMLElement as typeof HTMLElement)()
    one.focus()
    expect(focused).toEqual([])
    has = true
    one.focus({ focusVisible: true })
    expect(focused).toEqual([{ focusVisible: true, preventScroll: true }])
    one.scrollIntoView()
    expect(scrolled).toEqual([])
  })
  test('and as a phone when the page asks for one', () => {
    expect(visitor('?demo=chat&loop&phone').root.dataset.demo).toBe('phone')
  })
})
describe('the demo', () => {
  test('never draws by chance', () => {
    const folder = join(import.meta.dirname, '../src')
    for (const name of readdirSync(folder))
      expect(readFileSync(join(folder, name), 'utf8')).not.toContain('Math.random')
  })
  test('keeps one clock and one chance for every visit', () => {
    const one = visitor('?demo=chat&hold').into
    const two = visitor('?demo=chat&hold').into
    const draws = (into: Record<string, unknown>) => Array.from({ length: 4 }, () => (into.Math as Math).random())
    expect(draws(one)).toEqual(draws(two))
    const Clock = one.Date as DateConstructor
    const now = new Clock()
    expect([now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes()]).toEqual([
      2026, 10, 19, 10, 24,
    ])
    expect(Math.abs(Clock.now() - now.getTime())).toBeLessThan(1000)
    expect(new Clock(0).getTime()).toBe(0)
    expect(now instanceof Date).toBe(true)
    expect(typeof Clock()).toBe('string')
    expect(visitor('?space=1').into.Date).toBe(Date)
  })
})
describe('the demo moves like a person', () => {
  test('types at an uneven pace, slips now and then, and always ends on the words it meant', () => {
    const text = 'Send the kit to three city blogs before the weekend rides start'
    const keys = keysOf(text, 7)
    expect(keysOf(text, 7)).toEqual(keys)
    expect(typedAt(keys, keys.took)).toBe(text)
    expect(typedAt(keys, -1)).toBe('')
    const gaps = keys.times.slice(1).map((one, at) => one - (keys.times[at] ?? 0))
    expect(new Set(gaps.map((one) => Math.round(one / 10))).size).toBeGreaterThan(5)
    const slipped = Array.from({ length: 40 }, (_, seed) => keysOf(text, seed)).some((one) =>
      one.shown.some((shown) => !text.startsWith(shown)),
    )
    expect(slipped).toBe(true)
    expect(keysOf(text, 3, 1, false).shown.every((shown) => text.startsWith(shown))).toBe(true)
  })
  test('goes almost straight, quick at first and slow at the end, and never past its goal', () => {
    for (const [far, widest] of [
      [60, 0],
      [400, 0.02],
      [1200, 0.03],
    ] as const) {
      const way = Array.from({ length: 121 }, (_, step) =>
        travel({ x: 0, y: 0 }, { x: far, y: 0 }, 2000 - (step * 2000) / 120, 2000),
      )
      expect(way[0]).toMatchObject({ x: 0 })
      expect(way.at(-1)).toMatchObject({ x: far })
      expect(Math.max(...way.map(({ y }) => Math.abs(y))) / far).toBeLessThanOrEqual(widest + 1e-9)
      const steps = way.slice(1).map(({ x }, at) => x - (way[at]?.x ?? 0))
      expect(Math.min(...steps)).toBeGreaterThanOrEqual(0)
      const moving = steps.filter((step) => step > far / 1e4)
      expect(moving.indexOf(Math.max(...moving)) / moving.length).toBeLessThan(0.45)
    }
  })
  test('stays where it pressed when that goes away, and presses a moment after it lands', () => {
    let gone = false
    const walk = walker([
      { at: 0, to: () => ({ x: 0, y: 0 }) },
      { at: 1000, to: () => (gone ? null : { x: 300, y: 0 }), press: true },
      { at: 3000, to: () => (gone ? { x: 0, y: 300 } : null) },
    ])
    walk(0)
    expect(walk(1000)).toEqual({ at: { x: 300, y: 0 }, press: 0 })
    gone = true
    expect(walk(1000 + PAUSE)).toEqual({ at: { x: 300, y: 0 }, press: 1 })
    expect(walk(2000).at).toEqual({ x: 300, y: 0 })
    expect(walk(3000).at).toEqual({ x: 0, y: 300 })
  })
  test('waits where it is for a goal that comes late, without a press or a jump', () => {
    let seen = false
    const walk = walker([
      { at: 0, to: () => ({ x: 0, y: 0 }) },
      { at: 1000, to: () => null, press: true },
      { at: 3000, to: () => (seen ? { x: 300, y: 0 } : null) },
    ])
    walk(0)
    expect(walk(1000 + PAUSE)).toEqual({ at: { x: 0, y: 0 }, press: 0 })
    const way = Array.from({ length: 184 }, (_, step) => {
      seen = step >= 143
      return walk(1170 + step * 10).at?.x ?? NaN
    })
    expect(Math.max(...way.slice(1).map((x, at) => x - (way[at] ?? x)))).toBeLessThan(40)
    expect(way.at(-1)).toBe(300)
  })
})
describe('the shared note', () => {
  test('ends as a whole document, with every block closed while it is typed', () => {
    const plan = planOf('https://orden.so')
    const done = builtAt(plan, plan.done, true).text
    for (const { units } of partsOf('https://orden.so'))
      expect(done).toContain([units].flat().join('').split('- [ ]')[0])
    expect(done).toContain('- [x] Book the café')
    expect(builtAt(plan, 0, false).text).toBe('')
    for (let ms = 0; ms < plan.done; ms += 250) {
      const text = builtAt(plan, ms, false).text
      expect((text.match(/\$\$/g) ?? []).length % 2).toBe(0)
      expect((text.match(/```/g) ?? []).length % 2).toBe(0)
    }
  })
})
describe('the drawn pointer', () => {
  test('is Bibata Modern, drawn from the files shipped with its licence', () => {
    const folder = join(import.meta.dirname, '../../../../public/demo/bibata')
    const shipped = (name: string) =>
      [...readFileSync(join(folder, name), 'utf8').matchAll(/ d="([^"]+)"/g)].map((one) => one[1])
    expect(SHAPES.arrow.parts.map((one) => one.d)).toEqual(shipped('left_ptr.svg'))
    expect(SHAPES.hand.parts.map((one) => one.d)).toEqual(shipped('hand2.svg'))
    expect(SHAPES.text.parts.map((one) => one.d)).toEqual(shipped('xterm.svg'))
    expect(readFileSync(join(folder, 'LICENSE'), 'utf8')).toContain('GNU GENERAL PUBLIC LICENSE')
    expect(readFileSync(join(folder, 'CREDITS'), 'utf8')).toContain('Bibata')
  })
  test('takes the shape the page asks for under it', () => {
    expect(shapeOf('pointer', null)).toBe('hand')
    expect(shapeOf('text', null)).toBe('text')
    expect(shapeOf('default', null)).toBe('arrow')
    expect(shapeOf('auto', null)).toBe('arrow')
  })
})
describe('the chat picture', () => {
  test('is Open Peeps art shipped with its CC0 dedication and credit', () => {
    const folder = join(import.meta.dirname, '../../../../public/demo/peeps')
    const art = readFileSync(join(folder, 'boys.svg'), 'utf8')
    expect(art.startsWith('<svg')).toBe(true)
    expect(art).toContain('<rect')
    expect(readFileSync(join(folder, 'LICENSE'), 'utf8')).toContain('CC0 1.0 Universal')
    expect(readFileSync(join(folder, 'CREDITS'), 'utf8')).toContain('Open Peeps by Pablo Stanley')
  })
})
describe('the bike and route pictures', () => {
  test('are CC0 art from a public library, shipped with the dedication and a credit for each', () => {
    const folder = join(import.meta.dirname, '../../../../public/demo')
    const credits = readFileSync(join(folder, 'CREDITS'), 'utf8')
    expect(readFileSync(join(folder, 'LICENSE'), 'utf8')).toContain('CC0 1.0 Universal')
    for (const [name, source] of [
      ['bike.svg', 'File:Bike-next.svg'],
      ['route.svg', 'File:Perkiomen_Trail_Map.svg'],
    ] as const) {
      expect(readFileSync(join(folder, name), 'utf8')).toContain('clip-path')
      expect(credits).toContain(name)
      expect(credits).toContain(source)
    }
  })
})
