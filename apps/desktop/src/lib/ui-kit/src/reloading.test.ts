import { memoryStorage } from '../../../../test/storage'
import { afterEach, beforeEach, describe, expect, type Mock, test, vi } from 'vitest'
import { entryOf, verdict } from './reloading.svelte'

function page(entry: string): string {
  return [
    '<!doctype html><html><head>',
    '<script>document.documentElement.dataset.theme = "dark"</script>',
    `<script type="module" crossorigin src="${entry}"></script>`,
    '<link rel="modulepreload" crossorigin href="/assets/shell-9f.js">',
    '</head><body><div id="app"></div></body></html>',
  ].join('\n')
}
describe('the entry a page starts from', () => {
  test('is the module script with a source, whatever comes before it', () => {
    expect(entryOf(page('/assets/index-B2x9.js'))).toBe('/assets/index-B2x9.js')
  })
  test('is read in any attribute order and either quote', () => {
    expect(entryOf(`<script src='/assets/index-a.js' type='module'></script>`)).toBe('/assets/index-a.js')
  })
  test('is nothing on a page with no module script', () => {
    expect(entryOf('<p>Service unavailable</p>')).toBeNull()
  })
})
describe('what a missing piece calls for', () => {
  test.each([
    ['/assets/index-new.js', null, 'reload'],
    ['/assets/index-old.js', null, 'offer'],
    ['/assets/index-new.js', '/assets/index-new.js', 'offer'],
  ])('a page on index-old under %s, having gone for %s, is a %s', (served, went, said) => {
    expect(verdict('/assets/index-old.js', served, went)).toBe(said)
  })
})
const RUNNING = '/assets/index-old.js'
const HANDS_OFF = 3000
let events: EventTarget
let doc: EventTarget & {
  hidden: boolean
  activeElement: Element | null
  documentElement: { dataset: Record<string, string> }
  querySelector: () => unknown
}
let reload: Mock<() => void>
let replace: Mock<(href: string) => void>
let serve: Mock<() => Promise<Response>>
let storage: Map<string, string>
beforeEach(() => {
  vi.useFakeTimers()
  vi.resetModules()
  events = new EventTarget()
  vi.stubGlobal('window', events)
  doc = Object.assign(new EventTarget(), {
    hidden: false,
    activeElement: null,
    documentElement: { dataset: {} },
    querySelector: () => ({ getAttribute: () => RUNNING }),
  })
  vi.stubGlobal('document', doc)
  reload = vi.fn()
  replace = vi.fn()
  vi.stubGlobal('location', { reload, replace, search: '?demo=desktop', href: 'https://app.orden.so/?demo=desktop' })
  serve = vi.fn(() => Promise.resolve(new Response(page('/assets/index-new.js'))))
  vi.stubGlobal('fetch', serve)
  storage = new Map()
  vi.stubGlobal('localStorage', memoryStorage(storage))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
async function after(time: number): Promise<void> {
  await vi.dynamicImportSettled()
  await vi.advanceTimersByTimeAsync(time)
}
async function watching(settled: () => Promise<boolean> = () => Promise.resolve(true)) {
  const { reloading } = await import('./reloading.svelte')
  const { overlays } = await import('./overlays')
  const stop = reloading.watch(settled)
  return { reloading, overlays, stop }
}
function preloadError(payload: unknown): Event {
  const event = Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload })
  events.dispatchEvent(event)
  return event
}
function failedImport() {
  preloadError(new TypeError('Failed to fetch dynamically imported module: /assets/Palette-9f.js'))
}
describe('a piece that did not arrive', () => {
  test('under a newer build, reloads once the hands are off', async () => {
    const { reloading } = await watching()
    failedImport()
    await after(HANDS_OFF - 1)
    expect(reload).not.toHaveBeenCalled()
    await after(1)
    expect(reload).toHaveBeenCalledOnce()
    expect(reloading.offered).toBe(false)
    expect(storage.get('orden:reloaded-for')).toBe('/assets/index-new.js')
  })
  test('asks the site once however many pieces failed', async () => {
    await watching()
    failedImport()
    failedImport()
    failedImport()
    await after(HANDS_OFF)
    expect(serve).toHaveBeenCalledOnce()
    expect(reload).toHaveBeenCalledOnce()
  })
  test('waits for a key, and for the pause after it', async () => {
    await watching()
    failedImport()
    await after(HANDS_OFF - 500)
    events.dispatchEvent(new Event('keydown'))
    await after(HANDS_OFF - 1)
    expect(reload).not.toHaveBeenCalled()
    await after(1)
    expect(reload).toHaveBeenCalledOnce()
  })
  test.each([
    [
      'while a button is held',
      () => {
        failedImport()
        events.dispatchEvent(new Event('pointerdown'))
        return () => events.dispatchEvent(new Event('pointerup'))
      },
    ],
    [
      'from under something open over the note',
      async () => {
        const close = (await import('./overlays')).overlays.show(() => undefined)
        failedImport()
        return close
      },
    ],
    [
      'from under a field being typed in',
      () => {
        const field = {
          closest: () => null,
          matches: (selector: string) => selector.includes('input'),
        }
        doc.activeElement = field as unknown as Element
        failedImport()
        return () => (doc.activeElement = null)
      },
    ],
    [
      'while something holds the page',
      async () => {
        let recording = true
        ;(await import('./reloading.svelte')).reloading.holds(() => recording)
        failedImport()
        return () => (recording = false)
      },
    ],
    [
      'while something holds the page until it lets go',
      async () => {
        const release = (await import('./reloading.svelte')).reloading.holds(() => true)
        failedImport()
        return release
      },
    ],
  ])('never goes %s', async (_, hold) => {
    await watching()
    const release = await hold()
    await after(HANDS_OFF * 5)
    expect(reload).not.toHaveBeenCalled()
    release()
    await after(HANDS_OFF)
    expect(reload).toHaveBeenCalledOnce()
  })
  test.each([
    ['the same build', () => serve.mockImplementation(() => Promise.resolve(new Response(page(RUNNING))))],
    ['a build a reload already went for', () => storage.set('orden:reloaded-for', '/assets/index-new.js')],
  ])('under %s, offers Reload and never reloads by itself', async (_, given) => {
    given()
    const { reloading } = await watching()
    failedImport()
    await after(HANDS_OFF * 5)
    expect(reloading.offered).toBe(true)
    expect(reload).not.toHaveBeenCalled()
  })
  test('goes at once when the page is out of sight', async () => {
    await watching()
    doc.hidden = true
    failedImport()
    await after(0)
    expect(reload).toHaveBeenCalledOnce()
  })
  test('the demo, which holds nothing of a person, goes at once whatever is open (#2586)', async () => {
    doc.documentElement.dataset.demo = 'desktop'
    const settled = vi.fn(() => Promise.resolve(false))
    const { overlays } = await watching(settled)
    const close = overlays.show(() => undefined)
    failedImport()
    await after(0)
    expect(replace).toHaveBeenCalledExactlyOnceWith(
      'https://app.orden.so/?demo=desktop&reloaded=%2Fassets%2Findex-new.js',
    )
    expect(reload).not.toHaveBeenCalled()
    close()
  })
  test('the demo, whose storage is forgotten with every load, goes once by what its address says', async () => {
    doc.documentElement.dataset.demo = 'desktop'
    Object.assign(location, { search: '?demo=desktop&reloaded=%2Fassets%2Findex-new.js' })
    const { reloading } = await watching()
    failedImport()
    await after(HANDS_OFF)
    expect(replace).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
    expect(reloading.offered).toBe(true)
  })
  test('waits for what is owed to the disk', async () => {
    const owed = [false, true]
    const settled = vi.fn(() => Promise.resolve(owed.shift() ?? true))
    await watching(settled)
    failedImport()
    await after(HANDS_OFF)
    expect(reload).not.toHaveBeenCalled()
    await after(HANDS_OFF)
    expect(settled).toHaveBeenCalledTimes(2)
    expect(reload).toHaveBeenCalledOnce()
  })
  test('with the site out of reach, offers nothing and asks again when the network is back', async () => {
    serve.mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')))
    const { reloading } = await watching()
    failedImport()
    await after(HANDS_OFF * 5)
    expect(reloading.offered).toBe(false)
    expect(reload).not.toHaveBeenCalled()
    events.dispatchEvent(new Event('online'))
    await after(HANDS_OFF)
    expect(serve).toHaveBeenCalledTimes(2)
    expect(reload).toHaveBeenCalledOnce()
  })
  test('the network coming back asks nothing when nothing went missing', async () => {
    await watching()
    events.dispatchEvent(new Event('online'))
    await after(HANDS_OFF)
    expect(serve).not.toHaveBeenCalled()
  })
})
describe('an error thrown inside the first step after a piece arrived', () => {
  test.each([
    ['a refusal from the backend', new Error('no such note')],
    ['a refusal said as text', 'no such note'],
    ['a fetch that failed', new TypeError('Failed to fetch')],
    ['a slip in the code', new TypeError("Cannot read properties of undefined (reading 'id')")],
    ['nothing at all', undefined],
  ])('is %s, not a missing piece: nothing is asked, offered or reloaded', async (_, error) => {
    const { reloading } = await watching()
    const event = preloadError(error)
    await after(HANDS_OFF * 5)
    expect(event.defaultPrevented).toBe(false)
    expect(serve).not.toHaveBeenCalled()
    expect(reloading.offered).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })
  test('does not stand in for a missing piece when the network comes back', async () => {
    await watching()
    preloadError(new Error('no such note'))
    events.dispatchEvent(new Event('online'))
    await after(HANDS_OFF * 5)
    expect(serve).not.toHaveBeenCalled()
  })
})
describe('work behind a piece that did not arrive', () => {
  async function offline(answer = () => Promise.resolve(new Response(page(RUNNING)))) {
    serve.mockImplementation(answer)
    const { reloading } = await watching()
    const { onceLoaded, pressLoaded: pressed, arrived } = await import('@orden/contracts')
    const pressLoaded = (load: () => Promise<string>) => pressed(onceLoaded(load))
    const did: string[] = []
    const lost = () => {
      const load = vi.fn((): Promise<string> => {
        const error = new TypeError('Failed to fetch dynamically imported module: /assets/trash-9f.js')
        preloadError(error)
        return Promise.reject(error)
      })
      return { load, arrives: () => load.mockResolvedValue('in') }
    }
    const works = (name: string) => () => void did.push(name)
    return { reloading, pressLoaded, arrived, did, lost, works }
  }
  test('is done once when the network is back', async () => {
    const { arrived, did, lost, works } = await offline()
    const { load, arrives } = lost()
    void arrived(load).then(works('swept'))
    await after(HANDS_OFF)
    expect([load.mock.calls.length, did]).toEqual([2, []])
    arrives()
    events.dispatchEvent(new Event('online'))
    events.dispatchEvent(new Event('online'))
    await after(HANDS_OFF)
    expect([load.mock.calls.length, did]).toEqual([3, ['swept']])
  })
  test.each([
    ['the site answers with the same build', undefined],
    ['the site is out of reach', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('is done by itself when no event says the network is back and %s', async (_, answer) => {
    const { reloading, arrived, did, lost, works } = await offline(answer)
    const { load, arrives } = lost()
    void arrived(load).then(works('swept'))
    await after(HANDS_OFF)
    arrives()
    await after(HANDS_OFF * 30)
    expect([did, reloading.shown]).toEqual([['swept'], false])
  })
  test('hears under a newer build that it is missing only when no reload comes (lxorb/orden-issues#3494)', async () => {
    const { reloading, arrived, lost } = await offline(() =>
      Promise.resolve(new Response(page('/assets/index-new.js'))),
    )
    const told = vi.fn()
    void arrived(lost().load).catch(async (error: unknown) => void told(await reloading.lacks(error)))
    await after(HANDS_OFF * 2)
    expect(reload).toHaveBeenCalledOnce()
    expect(told).not.toHaveBeenCalled()
    await after(20_000)
    expect(told).toHaveBeenCalledExactlyOnceWith(true)
  })
  test('is offered when the piece never ends arriving, and done when it does after all (lxorb/orden-issues#3498)', async () => {
    const { reloading, arrived, did, works } = await offline()
    let come: (part: string) => void = () => undefined
    const load = vi.fn(() => new Promise<string>((resolve) => (come = resolve)))
    void arrived(load).then(works('swept'))
    await after(20_000)
    await after(0)
    expect([did, reloading.shown]).toEqual([[], true])
    come('in')
    load.mockResolvedValue('in')
    await after(0)
    expect([did, reloading.shown]).toEqual([['swept'], false])
  })
  test('is offered no more once a piece its owner gave up on is there (lxorb/orden-issues#3498)', async () => {
    const { reloading } = await offline()
    let come: (part: string) => void = () => undefined
    const given = expect(reloading.own(() => new Promise<string>((resolve) => (come = resolve)))).rejects.toThrow()
    await after(20_000)
    await given
    expect(reloading.shown).toBe(true)
    come('in')
    await after(0)
    expect(reloading.shown).toBe(false)
  })
  test('is offered no more once it is there and fails by itself (lxorb/orden-issues#3498)', async () => {
    const { reloading, arrived, lost } = await offline()
    const { load } = lost()
    const given = expect(arrived(load)).rejects.toThrow('broken')
    await after(HANDS_OFF)
    expect(reloading.shown).toBe(true)
    load.mockRejectedValue(new Error('broken'))
    await after(60_000)
    await given
    expect(reloading.shown).toBe(false)
  })
  test('is told only to who asked for that piece (lxorb/orden-issues#3498)', async () => {
    const { reloading, arrived, lost } = await offline()
    const mine = lost()
    const told = vi.fn()
    const own = (name: string, load: () => Promise<string>) =>
      void reloading
        .own(() => arrived(load))
        .then(
          () => void told(name, 'came'),
          () => void told(name, 'missing'),
        )
    let come: (part: string) => void = () => undefined
    void arrived(lost().load)
    own('slow', () => new Promise((resolve) => (come = resolve)))
    own('gone', mine.load)
    await after(HANDS_OFF)
    expect(told.mock.calls).toEqual([['gone', 'missing']])
    come('in')
    await after(0)
    expect(told).toHaveBeenLastCalledWith('slow', 'came')
  })
  test('is the last thing pressed when Retry is pressed', async () => {
    const { reloading, pressLoaded, did, lost, works } = await offline()
    const { load, arrives } = lost()
    const { busy } = await import('./busy.svelte')
    busy.start('Exporting', () => pressLoaded(load).then(works('first')), 'export')
    await after(HANDS_OFF)
    expect(busy.active).toBe(true)
    void pressLoaded(load).then(works('second'))
    await after(HANDS_OFF)
    expect([busy.active, busy.trouble, reloading.shown]).toEqual([false, null, true])
    arrives()
    reloading.again()
    await after(HANDS_OFF)
    expect([did, reloading.shown]).toEqual([['second'], false])
  })
  test('is not asked about any more once the person pressed again and it worked', async () => {
    const { reloading, pressLoaded, did, lost, works } = await offline()
    const { load, arrives } = lost()
    const first = pressLoaded(load).then(works('first'))
    await after(HANDS_OFF)
    arrives()
    void pressLoaded(load).then(works('second'))
    await expect(first).rejects.toThrow('pressed')
    await after(HANDS_OFF)
    reloading.again()
    await after(HANDS_OFF)
    expect([did, reloading.shown]).toEqual([['second'], false])
  })
  test('stays asked about when an older press is done meanwhile', async () => {
    const { reloading, pressLoaded, did, lost, works } = await offline()
    const [older, newer] = [lost(), lost()]
    void pressLoaded(older.load).then(works('older'))
    await after(HANDS_OFF)
    let come: (part: string) => void = () => undefined
    older.load.mockReturnValue(new Promise((resolve) => (come = resolve)))
    reloading.again()
    void pressLoaded(newer.load).then(works('newer'))
    await after(HANDS_OFF)
    come('in')
    await after(HANDS_OFF)
    expect([did, reloading.shown]).toEqual([['older'], true])
    newer.arrives()
    reloading.again()
    await after(HANDS_OFF)
    expect([did, reloading.shown]).toEqual([['older', 'newer'], false])
  })
  test('is offered again also when the piece it asked for waits for another one', async () => {
    const { reloading, pressLoaded, arrived, did, lost, works } = await offline(() =>
      Promise.reject(new TypeError('Failed to fetch')),
    )
    const { load, arrives } = lost()
    void pressLoaded(() => arrived(load)).then(works('shown'))
    await after(HANDS_OFF)
    expect([did, reloading.shown]).toEqual([[], true])
    arrives()
    reloading.again()
    await after(HANDS_OFF)
    expect([did, reloading.shown]).toEqual([['shown'], false])
  })
  test('is offered again before the page is, however often its door asked (lxorb/orden-issues#3524)', async () => {
    const { reloading, arrived, lost } = await offline()
    const { latched } = await import('./api')
    const { load } = lost()
    void latched(() => arrived(load).then((one) => ({ default: one })), false, false).ask()
    await after(HANDS_OFF)
    expect([reloading.shown, reloading.stuck]).toEqual([true, false])
    reloading.again()
    await after(HANDS_OFF)
    expect([reloading.shown, reloading.stuck]).toEqual([true, true])
  })
  test('is said though it was asked for while a door asked that has what it wanted (lxorb/orden-issues#3524)', async () => {
    const { reloading, arrived, lost } = await offline()
    const { latched } = await import('./api')
    const { load, arrives } = lost()
    void latched(() => arrived(load).then((one) => ({ default: one }))).warm()
    void arrived(lost().load)
    await after(HANDS_OFF)
    arrives()
    await after(70_000)
    expect(reloading.shown).toBe(true)
  })
  test('goes on trying once for its door however often that asks, and never speaks for itself (lxorb/orden-issues#3524)', async () => {
    const { reloading, arrived, lost } = await offline()
    const { latched } = await import('./api')
    const { load } = lost()
    const door = latched(() => arrived(load).then((one) => ({ default: one })), false, false)
    for (let n = 0; n < 5; n++) {
      void door.ask()
      await after(HANDS_OFF)
    }
    const tries = load.mock.calls.length
    await after(70_000)
    expect(load.mock.calls.length - tries).toBe(2)
    expect([reloading.shown, reloading.stuck]).toEqual([true, false])
  })
  test('speaks for itself beside a door that was told already', async () => {
    const { reloading, arrived, lost } = await offline()
    const { latched } = await import('./api')
    const { load } = lost()
    void latched(() => arrived(load).then((one) => ({ default: one })), false, false).ask()
    await after(HANDS_OFF)
    void arrived(lost().load)
    await after(HANDS_OFF)
    expect(reloading.stuck).toBe(true)
  })
  test('speaks for itself no longer once a door that waits is told of it', async () => {
    const { reloading, arrived, lost } = await offline()
    const { latched } = await import('./api')
    void arrived(lost().load)
    await after(HANDS_OFF)
    expect(reloading.stuck).toBe(true)
    void latched(() => new Promise<never>(() => undefined), false, false).ask()
    await after(HANDS_OFF)
    expect(reloading.stuck).toBe(false)
  })
  test('goes on by itself when its own piece was only slow and another one is missing', async () => {
    const { reloading, pressLoaded, arrived, did, lost, works } = await offline(() =>
      Promise.reject(new TypeError('Failed to fetch')),
    )
    void arrived(lost().load).then(works('swept'))
    let come: (part: string) => void = () => undefined
    void pressLoaded(() => arrived(() => new Promise((resolve) => (come = resolve)))).then(works('shown'))
    await after(HANDS_OFF)
    expect(reloading.shown).toBe(true)
    come('in')
    await after(HANDS_OFF)
    expect([did, reloading.shown]).toEqual([['shown'], false])
  })
  test.each([
    ['a click', true],
    ['keydown', false],
  ])('a piece asked for right after %s is offered again: %s', async (last, offered) => {
    const { reloading, arrived, did, lost, works } = await offline(() =>
      Promise.reject(new TypeError('Failed to fetch')),
    )
    vi.stubGlobal('navigator', { userActivation: { isActive: true } })
    events.dispatchEvent(new Event('click'))
    if (!offered) events.dispatchEvent(new Event(last))
    const { load, arrives } = lost()
    void arrived(load).then(works('sent'))
    await after(HANDS_OFF)
    expect([did, reloading.shown]).toEqual([[], offered])
    arrives()
    reloading.again()
    await after(HANDS_OFF)
    expect([did, reloading.shown]).toEqual([['sent'], false])
  })
  test('lets go of what it holds when the piece went with a newer build, so the page can load again', async () => {
    const { reloading, pressLoaded, arrived, did, lost, works } = await offline(() =>
      Promise.resolve(new Response(page('/assets/index-new.js'))),
    )
    const { busy } = await import('./busy.svelte')
    reloading.watch(() => Promise.resolve(!busy.active))
    busy.start('Exporting', () => pressLoaded(lost().load).then(works('exported')))
    busy.start('Closing', () => arrived(lost().load).then(works('closed')))
    await after(HANDS_OFF * 2)
    expect([did, busy.active]).toEqual([[], false])
    expect(reload).toHaveBeenCalled()
  })
  test('fails at once and once when the piece is there and the work itself fails', async () => {
    const { arrived } = await offline()
    const load = vi.fn(() => Promise.reject(new Error('no such note')))
    await expect(arrived(load)).rejects.toThrow('no such note')
    expect(load).toHaveBeenCalledTimes(1)
  })
})
describe('a piece that did not arrive, as each engine says it', () => {
  test.each([
    ['Chromium', new TypeError('Failed to fetch dynamically imported module: /assets/Palette-9f.js')],
    ['Firefox', new TypeError('error loading dynamically imported module: /assets/Palette-9f.js')],
    ['WebKit', new TypeError('Importing a module script failed.')],
    ['a stylesheet', new Error('Unable to preload CSS for /assets/Palette-9f.css')],
  ])('in %s, is a missing piece', async (_, error) => {
    await watching()
    preloadError(error)
    await vi.waitFor(async () => {
      await after(HANDS_OFF)
      expect(reload).toHaveBeenCalledOnce()
    })
    expect(serve).toHaveBeenCalledOnce()
  })
})
describe('a part that did not load in the app itself', () => {
  test.each([
    ['is in the log while the app answers', () => Promise.resolve(new Response('')), 1],
    ['is not once the app no longer answers the page', () => Promise.reject(new TypeError('Failed to fetch')), 0],
  ])('%s', async (_, answers, times) => {
    Object.assign(events, { __TAURI_INTERNALS__: { invoke: () => Promise.resolve() } })
    serve.mockImplementation(answers)
    await watching()
    const { recentLog } = await import('../../platform/src/api')
    failedImport()
    await after(0)
    expect(recentLog().filter((one) => one.includes('did not load'))).toHaveLength(times)
  })
})
