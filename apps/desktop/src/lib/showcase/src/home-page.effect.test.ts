import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import PAGE from '../../../../home.html?raw'
import { elapse } from '../../../../test/effects/settle'
import { DEMO_LOOP_SCENES } from './demo-cue'
import { showHome } from './home-page'

const BODY = /<body>([\s\S]*)<\/body>/.exec(PAGE)?.[1] ?? ''
function media(matching: string[]) {
  return (query: string) =>
    ({
      matches: matching.includes(query),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }) as unknown as MediaQueryList
}
const displays = () => [...document.querySelectorAll<HTMLElement>('.display')]
function placeAt(scrolled: number) {
  displays().forEach((box, index) => {
    const top = index * 1000 - scrolled
    vi.spyOn(box, 'getBoundingClientRect').mockReturnValue({ top, bottom: top + 600 } as DOMRect)
  })
  window.dispatchEvent(new Event('scroll'))
}
function frameIn(index: number) {
  const frame = displays()[index]?.querySelector<HTMLIFrameElement>('iframe.demo') ?? null
  if (!frame?.contentWindow) return null
  return {
    frame,
    inside: frame.contentWindow,
    said: vi.spyOn(frame.contentWindow, 'postMessage').mockImplementation(() => undefined),
  }
}
function live(index: number) {
  const found = frameIn(index)
  if (!found) throw new Error(`no demo in display ${index}`)
  return found
}
function sayReady(source: Window | null, origin = location.origin) {
  window.dispatchEvent(new MessageEvent('message', { data: { orden: 'demo', ready: true }, origin, source }))
}
beforeEach(() => {
  vi.useFakeTimers()
  document.body.innerHTML = BODY
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('offline'))),
  )
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    run(0)
    return 1
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})
describe('the home page', () => {
  test('follows the system theme', () => {
    vi.stubGlobal('matchMedia', media(['(prefers-color-scheme: light)']))
    showHome(window)
    expect(document.documentElement.dataset.theme).toBe('light')
  })
  test('points both Download buttons at the counted short link for this system at once, each saying where it sits, and Try it out at the app', () => {
    vi.stubGlobal('matchMedia', media([]))
    vi.spyOn(Object.getPrototypeOf(navigator) as Navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
    )
    const asked = vi.fn(() => Promise.reject(new Error('offline')))
    vi.stubGlobal('fetch', asked)
    showHome(window)
    const downloads = [...document.querySelectorAll<HTMLAnchorElement>('a[data-download]')]
    expect(downloads.map((link) => link.href)).toEqual([
      `${location.origin}/download/windows-x64?from=hero`,
      `${location.origin}/download/windows-x64?from=footer`,
    ])
    for (const link of downloads) expect(link.querySelector('[data-label]')?.textContent).toBe('Download for Windows')
    expect(asked).not.toHaveBeenCalled()
    const apps = [...document.querySelectorAll<HTMLAnchorElement>('a[data-app]')]
    expect(apps).toHaveLength(2)
    for (const link of apps) expect(link.getAttribute('href')).toBe(`${location.origin}/`)
  })
  test('gives a Mac the build for its chip, and offers the Intel one beside it only while the browser does not say which', async () => {
    vi.stubGlobal('matchMedia', media([]))
    vi.spyOn(Object.getPrototypeOf(navigator) as Navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
    )
    for (const [told, file, offered] of [
      [undefined, 'macos', true],
      ['', 'macos', true],
      ['arm', 'macos-arm64', false],
      ['x86', 'macos-x64', false],
    ] as const) {
      document.body.innerHTML = BODY
      const hints =
        told === undefined ? undefined : { getHighEntropyValues: () => Promise.resolve({ architecture: told }) }
      vi.stubGlobal('navigator', Object.create(navigator, { userAgentData: { value: hints } }))
      showHome(window)
      await elapse(0)
      const [hero] = document.querySelectorAll<HTMLAnchorElement>('a[data-download]')
      expect(hero?.href, told).toBe(`${location.origin}/download/${file}?from=hero`)
      const intel = [...document.querySelectorAll<HTMLAnchorElement>('a[data-intel]')]
      expect(
        intel.map((link) => (link.hidden ? null : link.href)),
        told,
      ).toEqual(
        ['hero', 'footer'].map((from) => (offered ? `${location.origin}/download/macos-x64?from=${from}` : null)),
      )
    }
  })
  test('sends an Android phone to the list of the four apps, each through its own counted short link', () => {
    vi.stubGlobal('matchMedia', media(['(pointer: coarse)']))
    vi.spyOn(Object.getPrototypeOf(navigator) as Navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
    )
    showHome(window)
    const downloads = [...document.querySelectorAll<HTMLAnchorElement>('a[data-download]')]
    expect(downloads.map((link) => link.getAttribute('href'))).toEqual(['#android', '#android'])
    for (const link of downloads) expect(link.querySelector('[data-label]')?.textContent).toBe('Download for Android')
    expect(document.getElementById('android')?.querySelectorAll('li.apk')).toHaveLength(4)
    const apks = [...document.querySelectorAll<HTMLAnchorElement>('a[data-apk]')]
    expect(apks.map((link) => link.getAttribute('href'))).toEqual(
      ['notes', 'todo', 'chat', 'track'].map((app) => `${location.origin}/download/android-${app}?from=apps`),
    )
  })
  test('without its script still sends both buttons through the counted link, hero and footer apart', () => {
    const downloads = [...document.querySelectorAll<HTMLAnchorElement>('a[data-download]')]
    expect(downloads.map((link) => link.getAttribute('href'))).toEqual([
      'https://orden.so/download?from=hero',
      'https://orden.so/download?from=footer',
    ])
  })
  test('says how long ago the latest release came out once it is read, and nothing before', async () => {
    vi.stubGlobal('matchMedia', media([]))
    vi.setSystemTime(new Date('2026-11-24T09:00:00Z'))
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(JSON.stringify({ published_at: '2026-11-21T11:12:54Z', assets: [] })))),
    )
    showHome(window, '/')
    const line = document.querySelector<HTMLElement>('[data-updated]')
    expect(line?.hidden).toBe(true)
    await elapse(1000)
    expect(line?.hidden).toBe(false)
    expect(line?.textContent.replace(/\s+/g, ' ').trim()).toBe('The last update was 2 days ago.')
  })
  test('says plainly that Orden is open source and free, and where its changes and wishes go', () => {
    expect(document.querySelector('.free')?.textContent).toContain('Open source and 100% free.')
    const links = [...document.querySelectorAll<HTMLAnchorElement>('.growing a')].map((one) => one.getAttribute('href'))
    expect(links).toEqual(['https://github.com/lxorb/orden/releases', 'https://github.com/lxorb/orden/issues/new'])
    const platforms = [...document.querySelectorAll('.platforms svg')].map((one) => one.getAttribute('aria-label'))
    expect(platforms).toEqual(['Windows', 'macOS', 'Linux', 'Android'])
  })
  test('ends on its two buttons alone, with a line to call for questions at the very bottom', () => {
    const coda = document.querySelector('.coda')
    expect(coda?.querySelectorAll('a.orden-button')).toHaveLength(2)
    expect(coda?.querySelector('.display, .line')).toBe(null)
    const contact = coda?.querySelector('.contact')
    expect(contact?.textContent.replace(/\s+/g, ' ').trim()).toBe('Questions? +49 177 1696470')
    expect(contact?.querySelector('a')?.getAttribute('href')).toBe('tel:+491771696470')
    expect(coda?.lastElementChild).toBe(contact)
  })
  test('loads no demo until the page has gone idle, then one at a time, nearest first, as phones on a phone', () => {
    vi.stubGlobal('matchMedia', media(['(max-width: 719.98px)']))
    showHome(window, '/')
    placeAt(0)
    expect(document.querySelectorAll('iframe')).toHaveLength(0)
    vi.advanceTimersByTime(1000)
    const sources = () =>
      [...document.querySelectorAll<HTMLIFrameElement>('iframe.demo')].map((one) => one.getAttribute('src'))
    expect(sources()).toEqual([`${location.origin}/?demo=flow&loop&phone`])
    sayReady(live(0).inside)
    expect(sources()).toEqual([
      `${location.origin}/?demo=flow&loop&phone`,
      `${location.origin}/?demo=markdown&loop&phone`,
    ])
    sayReady(live(1).inside)
    expect(sources()).toHaveLength(3)
    sayReady(live(2).inside)
    expect(sources()).toHaveLength(3)
    for (const frame of document.querySelectorAll<HTMLIFrameElement>('iframe.demo')) {
      expect(frame.hasAttribute('inert')).toBe(true)
      expect(frame.tabIndex).toBe(-1)
      expect(frame.getAttribute('aria-hidden')).toBe('true')
    }
  })
  test('starts the displays below before they are seen, pauses them off screen, keeps them warm and lets them go far away', () => {
    vi.stubGlobal('matchMedia', media([]))
    showHome(window, '/')
    placeAt(0)
    vi.advanceTimersByTime(1000)
    const hero = live(0)
    sayReady(hero.inside)
    const next = live(1)
    sayReady(next.inside, 'https://elsewhere.example')
    sayReady(window)
    expect(displays()[1]?.classList.contains('is-ready')).toBe(false)
    sayReady(next.inside)
    expect(displays()[1]?.classList.contains('is-ready')).toBe(true)
    expect(next.said).toHaveBeenLastCalledWith({ orden: 'demo', play: false }, location.origin)
    expect(hero.said).not.toHaveBeenCalled()
    sayReady(live(2).inside)
    placeAt(1000)
    expect(hero.frame.isConnected).toBe(true)
    expect(hero.said).toHaveBeenLastCalledWith({ orden: 'demo', play: false }, location.origin)
    expect(next.said).toHaveBeenLastCalledWith({ orden: 'demo', play: true }, location.origin)
    expect(live(3).frame.getAttribute('src')).toBe(`${location.origin}/?demo=bubbles&loop`)
    placeAt(6000)
    expect(hero.frame.isConnected).toBe(false)
    expect(displays()[0]?.classList.contains('is-ready')).toBe(false)
    expect(document.querySelectorAll('iframe.demo').length).toBeLessThanOrEqual(4)
  })
  test('pauses what plays while the page is hidden', () => {
    vi.stubGlobal('matchMedia', media([]))
    showHome(window, '/')
    placeAt(0)
    vi.advanceTimersByTime(1000)
    const hero = live(0)
    sayReady(hero.inside)
    vi.spyOn(Document.prototype, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(hero.said).toHaveBeenLastCalledWith({ orden: 'demo', play: false }, location.origin)
  })
  test('shows only the posters when motion is reduced, and loads no demo at all', () => {
    vi.stubGlobal('matchMedia', media(['(prefers-reduced-motion: reduce)']))
    showHome(window, '/')
    placeAt(0)
    vi.advanceTimersByTime(1000)
    placeAt(300)
    expect(document.querySelectorAll('iframe')).toHaveLength(0)
  })
  test('shows a display marked poster-only as its poster alone, while the rest still load', () => {
    vi.stubGlobal('matchMedia', media([]))
    showHome(window, '/')
    const ai = displays().findIndex((one) => one.dataset.scene === 'ai')
    expect(displays()[ai]?.hasAttribute('data-poster-only')).toBe(true)
    displays().forEach((box, index) => {
      const top = (index - ai) * 1000
      vi.spyOn(box, 'getBoundingClientRect').mockReturnValue({ top, bottom: top + 600 } as DOMRect)
    })
    window.dispatchEvent(new Event('scroll'))
    vi.advanceTimersByTime(1000)
    expect(displays()[ai]?.querySelector('iframe')).toBe(null)
    const loaded = [...document.querySelectorAll<HTMLIFrameElement>('iframe.demo')]
    expect(loaded.length).toBe(1)
    expect(loaded[0]?.getAttribute('src')).not.toContain('demo=ai')
  })
  test('finds the app beside itself when built under a path', () => {
    vi.stubGlobal('matchMedia', media([]))
    showHome(window, '/preview/')
    placeAt(0)
    vi.advanceTimersByTime(1000)
    expect(live(0).frame.getAttribute('src')).toBe(`${location.origin}/preview/app/?demo=flow&loop`)
  })
  test('shows the hero workflow first and then one display per feature, each under its own line', () => {
    expect(displays().map((one) => one.dataset.scene)).toEqual([...DEMO_LOOP_SCENES])
    expect(document.querySelector('.hero .display')?.getAttribute('data-scene')).toBe('flow')
    const features = [...document.querySelectorAll<HTMLElement>('.feature')]
    expect(features).toHaveLength(DEMO_LOOP_SCENES.length - 1)
    for (const feature of features) {
      expect(feature.querySelector('h2.line')?.textContent.trim()).toBeTruthy()
      expect(feature.querySelectorAll('.display')).toHaveLength(1)
    }
  })
  test('keeps its words few', () => {
    const words = document.body.textContent
      .replace(/Download|Try it out|Orden (?:Notes|Todo|Chat|Track)/g, '')
      .split(/\s+/)
      .filter(Boolean)
    expect(words.length).toBeLessThan(100)
  })
})
