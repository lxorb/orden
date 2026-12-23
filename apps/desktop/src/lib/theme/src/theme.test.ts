import { glassCss } from '@orden/themes/glass'
import { graphiteCss } from '@orden/themes/graphite'
import { wallpaperCss } from '@orden/themes/wallpaper'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import '../../theme-ports'

let kept = memoryStorage()
const media = {
  light: false,
  contrast: false,
  listeners: [] as ((event: { matches: boolean }) => void)[],
}
let dataset: Record<string, string> = {}
let resolves: Record<string, string> = {}
let painted: Record<string, string> = {}
let style: { id: string; textContent: string; remove: () => void } | null = null
let hearing: ((event: { key: string | null }) => void)[] = []
function writtenElsewhere(values: Record<string, string>) {
  for (const [key, value] of Object.entries(values)) kept.setItem(key, value)
  for (const key of Object.keys(values)) for (const heard of hearing) heard({ key })
}
function systemPrefers(light: boolean) {
  media.light = light
  for (const listener of media.listeners) listener({ matches: light })
}
function stubs(storage = memoryStorage()) {
  kept = storage
  media.light = false
  media.contrast = false
  media.listeners = []
  dataset = {}
  resolves = {}
  painted = {}
  style = null
  hearing = []
  vi.stubGlobal('localStorage', kept)
  vi.stubGlobal('window', {
    addEventListener: (name: string, listener: (event: { key: string | null }) => void) => {
      if (name === 'storage') hearing.push(listener)
    },
    matchMedia: (query: string) => ({
      get matches() {
        return query.includes('contrast') ? media.contrast : media.light
      },
      addEventListener: (_name: string, listener: (event: { matches: boolean }) => void) =>
        void media.listeners.push(listener),
    }),
  })
  vi.stubGlobal('getComputedStyle', () => ({
    getPropertyValue: (name: string) => resolves[name] ?? '',
  }))
  vi.stubGlobal('document', {
    documentElement: {
      dataset,
      style: {
        setProperty: (name: string, value: string) => {
          painted[name] = value
        },
        removeProperty: (name: string) => {
          painted = Object.fromEntries(Object.entries(painted).filter(([one]) => one !== name))
        },
      },
    },
    addEventListener: () => undefined,
    querySelector: () => null,
    getElementById: () => null,
    createElement: () => {
      style = { id: '', textContent: '', remove: () => undefined }
      return style
    },
    head: { append: () => undefined, insertBefore: () => undefined },
  })
}
const injected = () => style?.textContent ?? ''
stubs()
const folder = vi.hoisted(() => ({
  files: new Map<string, string>(),
  listing: true,
  reading: true,
  gates: null as (() => void)[] | null,
}))
const host = vi.hoisted(() => ({ platform: 'windows', called: [] as string[] }))
vi.mock('../../platform/src/tauri', () => ({
  isDesktop: true,
  isNative: true,
  platform: () => host.platform,
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    host.called.push(command)
    if (command === 'list_themes') {
      if (!folder.listing) return Promise.reject(new Error('no such folder'))
      return Promise.resolve(
        [...folder.files.keys()].map((id) => ({
          id: `file:${id}`,
          name: id,
          path: `/themes/${id}.css`,
        })),
      )
    }
    if (command === 'write_theme') {
      folder.files.set(String(args.id), String(args.css))
      return Promise.resolve(`/themes/${String(args.id)}.css`)
    }
    if (command === 'read_theme') {
      if (!folder.reading) return Promise.reject(new Error('cannot read'))
      const id = /\/themes\/(.*)\.css$/.exec(String(args.path))?.[1] ?? ''
      const read = () => folder.files.get(id) ?? ''
      const gates = folder.gates
      return gates ? new Promise((done) => gates.push(() => done(read()))) : Promise.resolve(read())
    }
    return Promise.resolve('')
  },
}))
vi.mock('../../ui-kit/src/insets', () => ({ tintSystemBars: () => undefined }))
const shown = vi.hoisted(() => ({
  scheme: null as 'light' | 'dark' | null,
  told: [] as ('light' | 'dark' | null)[],
  heard: [] as ((event: { payload: 'light' | 'dark' }) => void)[],
}))
vi.mock('@tauri-apps/api/app', () => ({
  setTheme: (told: 'light' | 'dark' | null) => {
    shown.told.push(told)
    return Promise.resolve()
  },
}))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    theme: () => Promise.resolve(shown.scheme ?? (media.light ? 'light' : 'dark')),
    onThemeChanged: (heard: (event: { payload: 'light' | 'dark' }) => void) => {
      shown.heard.push(heard)
      return Promise.resolve(() => undefined)
    },
  }),
}))
function systemTurns(scheme: 'light' | 'dark') {
  shown.scheme = scheme
  for (const heard of shown.heard) heard({ payload: scheme })
}
const { chosenFirst } = await import('./theme.svelte')
const { stamped, stampOf } = await import('./stamp')
let theme: typeof import('./theme.svelte').theme
let chrome: typeof import('./chrome.svelte').chrome
let firstLook = { theme: '', accent: '' }
async function freshModules() {
  vi.resetModules()
  ;({ theme, FIRST_LOOK: firstLook } = await import('./theme.svelte'))
  ;({ chrome } = await import('./chrome.svelte'))
  await Promise.all([
    import('../../theme-ports'),
    import('@orden/themes/glass'),
    import('../../theme-looks/src/api'),
    import('../../theme-looks/src/glass/settings'),
    import('../../theme-looks/src/glass/follow.svelte'),
    import('../../theme-looks/src/wallpaper/sheet'),
    import('../../theme-looks/src/wallpaper/settings'),
    import('./declared'),
  ])
}
const PAIR = `[data-theme=light] { --bg: #fff; }\n[data-theme=dark] { --bg: #000; }`
const ONLY_LIGHT = `[data-theme=light] { color-scheme: light; --bg: #fff; }`
const BUILT_IN = ['Classic', 'Contrast', 'Graphite', 'Glass', 'Wallpaper']
function installed(id: string, name: string, css: string, version = '1.0.0') {
  folder.files.set(id, stamped({ id, name, author: 'Orden', version }, css))
}
async function chosen(id: string, name: string, css: string) {
  installed(id, name, css)
  await theme.reload()
  theme.select(`file:${id}`)
}
const ids = () => theme.all.map((one) => one.id)
const settingIds = () => theme.settings.map((one) => one.id)
const ownIds = () => theme.settings.filter((one) => one.own === true).map((one) => one.id)
const offeredOn = (id: string) => theme.all.some((one) => one.id === id)
function relaunch() {
  stubs(kept)
  theme.init()
}
const settled = async (done?: () => boolean) => {
  for (let turn = 0; turn < 400; turn++) {
    await new Promise((next) => setTimeout(next, 1))
    if (!done || done()) return
  }
}
beforeEach(async () => {
  vi.unstubAllGlobals()
  stubs()
  kept.setItem('orden:theme', 'default')
  kept.setItem('orden:theme-moved', 'yes')
  await freshModules()
  folder.files.clear()
  folder.listing = true
  folder.reading = true
  folder.gates = null
  host.platform = 'windows'
  host.called = []
  shown.scheme = null
  shown.told = []
  shown.heard = []
})
describe('what the dropdown offers', () => {
  test('is the five the app ships with, never a Dark or a Light, and then what is installed', async () => {
    await theme.reload()
    expect(ids()).not.toContain('dark')
    expect(ids()).not.toContain('light')
    expect(theme.all).toHaveLength(5)
    installed('rose', 'Rose', PAIR)
    installed('warm-paper', 'Warm Paper', ONLY_LIGHT)
    await theme.reload()
    expect(ids()).toEqual(['default', 'contrast', 'graphite', 'glass', 'wallpaper', 'file:rose', 'file:warm-paper'])
    expect(theme.all.slice(0, 3).map((one) => one.name)).toEqual(BUILT_IN.slice(0, 3))
  })
  test('the built-in contrast theme brings its own palette, and the built-in carries both schemes', () => {
    const found = theme.all.find((one) => one.id === 'contrast')
    expect(found?.path).toBeUndefined()
    expect(found?.css).toContain("[data-theme='light']")
    expect(found?.css).toContain("[data-theme='dark']")
    expect(found?.variants).toEqual(['dark', 'light'])
    expect(found?.css).toMatch(/--accent\s*:/)
    expect(theme.active.variants).toEqual(['dark', 'light'])
    expect(theme.switchable).toBe(true)
  })
  test('and choosing contrast puts its palette on the page with nothing to fetch', () => {
    theme.select('contrast')
    expect(theme.id).toBe('contrast')
    expect(injected()).toContain('--text: #ffffff')
    expect(theme.accentIsTheme).toBe(true)
  })
})
describe('a second window', () => {
  test('is heard over a preview that has ended', () => {
    theme.init()
    const [first, second] = theme.accents.slice(-2).map((one) => one.id)
    writtenElsewhere({ 'orden:theme-settings': JSON.stringify({ '*': { accent: first } }) })
    theme.preview('contrast', theme.kept.scheme, second ?? '')
    theme.preview(theme.kept.id, theme.kept.scheme, theme.kept.accent)
    writtenElsewhere({ 'orden:theme-settings': JSON.stringify({ '*': { accent: second } }) })
    expect(theme.accent).toBe(second)
  })
  test('reads the folder again for a theme it has not listed', async () => {
    theme.init()
    await settled()
    installed('rose', 'Rose', '[data-theme="dark"] { --bg: #200; }')
    writtenElsewhere({ 'orden:theme': 'file:rose' })
    await settled(() => theme.active.id === 'file:rose')
    expect(theme.active.id).toBe('file:rose')
  })
  test('is heard when it changes the theme or the scheme', () => {
    theme.init()
    writtenElsewhere({ 'orden:theme': 'contrast' })
    expect(theme.id).toBe('contrast')
    expect(theme.kept.id).toBe('contrast')
    writtenElsewhere({ 'orden:theme-scheme': 'light' })
    expect(theme.scheme).toBe('light')
  })
  test('keeps a theme setting it chose when this one changes another', () => {
    theme.init()
    const accent = theme.accents.at(-1)?.id ?? ''
    writtenElsewhere({ 'orden:theme-settings': JSON.stringify({ '*': { accent } }) })
    expect(theme.kept.accent).toBe(accent)
    theme.setFor('somewhere', 'dial', 3)
    const written = JSON.parse(kept.getItem('orden:theme-settings') ?? '{}') as Record<string, { accent?: string }>
    expect(written['*']?.accent).toBe(accent)
  })
})
describe('the scheme, which is not a theme', () => {
  test('follows the system until one of the two is asked for, then stops', () => {
    theme.init()
    expect(theme.scheme).toBe('system')
    expect(theme.current).toBe('dark')
    systemPrefers(true)
    expect(theme.current).toBe('light')
    theme.setScheme('dark')
    systemPrefers(true)
    expect(theme.current).toBe('dark')
    expect(kept.getItem('orden:theme')).toBe('default')
    expect(kept.getItem('orden:theme-scheme')).toBe('dark')
  })
  test('is not touched by choosing a theme', async () => {
    theme.init()
    theme.setScheme('light')
    await chosen('rose', 'Rose', PAIR)
    expect(theme.id).toBe('file:rose')
    expect(theme.scheme).toBe('light')
    expect(theme.current).toBe('light')
  })
})
describe('the system turning light or dark while the app runs', () => {
  test.each(['macos', 'windows', 'linux'])(
    'is heard from the window on %s, even when the page is never told',
    async (platform) => {
      host.platform = platform
      shown.scheme = 'light'
      media.light = true
      theme.init()
      await settled(() => shown.heard.length > 0)
      expect(theme.current).toBe('light')
      systemTurns('dark')
      expect(theme.current).toBe('dark')
      expect(dataset.theme).toBe('dark')
      systemTurns('light')
      expect(dataset.theme).toBe('light')
    },
  )
  test.each(['macos', 'windows', 'linux'])(
    'is read from the window once the app starts on %s, when the page said otherwise',
    async (platform) => {
      host.platform = platform
      shown.scheme = 'light'
      theme.init()
      await settled(() => theme.current === 'light')
      expect(dataset.theme).toBe('light')
    },
  )
  test.each(['macos', 'windows', 'linux'])(
    'gives way to what Orden wears on %s, for the whole app, and what the app then says of itself is not taken for the system',
    async (platform) => {
      host.platform = platform
      theme.init()
      theme.setScheme('system')
      await chosen('warm-paper', 'Warm Paper', ONLY_LIGHT)
      await settled(() => shown.told.at(-1) === 'light')
      systemTurns('light')
      systemPrefers(true)
      shown.scheme = 'dark'
      await settled()
      expect(shown.told).toEqual([null, 'light'])
      theme.select('default')
      await settled(() => shown.told.length > 2)
      expect(shown.told).toEqual([null, 'light', null])
      expect(theme.current).toBe('dark')
    },
  )
  test('leaves a chosen scheme alone, and is heard again on going back to the system', async () => {
    host.platform = 'macos'
    theme.init()
    await settled(() => shown.heard.length > 0)
    theme.setScheme('light')
    systemTurns('dark')
    expect(theme.current).toBe('light')
    theme.setScheme('system')
    expect(theme.current).toBe('dark')
    systemTurns('light')
    expect(theme.current).toBe('light')
  })
})
describe('a theme with one scheme', () => {
  test('shows the scheme it has, whatever was asked for, and the control points at it', async () => {
    theme.init()
    theme.setScheme('dark')
    await chosen('warm-paper', 'Warm Paper', ONLY_LIGHT)
    expect(theme.current).toBe('light')
    expect(theme.scheme).toBe('dark')
    expect(theme.shown).toBe('light')
    theme.select('default')
    expect(theme.shown).toBe('dark')
  })
  test('offers neither the other scheme nor the system, refuses it, and the panel foot cannot switch it', async () => {
    await chosen('warm-paper', 'Warm Paper', ONLY_LIGHT)
    expect(theme.offers('light')).toBe(true)
    expect(theme.offers('dark')).toBe(false)
    expect(theme.offers('system')).toBe(false)
    expect(theme.switchable).toBe(false)
    theme.setScheme('dark')
    theme.toggle()
    expect(theme.current).toBe('light')
    expect(theme.id).toBe('file:warm-paper')
  })
})
describe('the switch in the panel foot', () => {
  test('flips the scheme and leaves the theme where it is', async () => {
    theme.init()
    await chosen('rose', 'Rose', PAIR)
    const was = theme.current
    theme.toggle()
    expect(theme.current).not.toBe(was)
    expect(theme.id).toBe('file:rose')
  })
  test('turns following the system into a choice, since that is what a press is', () => {
    theme.init()
    expect(theme.scheme).toBe('system')
    theme.toggle()
    expect(theme.scheme).toBe('light')
  })
})
describe('what an older device wrote down', () => {
  test.each(['dark', 'light', 'system'] as const)(
    'a theme of %s means Default in that scheme, written back in the new spelling',
    (scheme) => {
      kept.setItem('orden:theme', scheme)
      theme.init()
      expect(theme.id).toBe('default')
      expect(theme.scheme).toBe(scheme)
      if (scheme !== 'system') expect(theme.current).toBe(scheme)
      expect(kept.getItem('orden:theme')).toBe('default')
      expect(kept.getItem('orden:theme-scheme')).toBe(scheme)
    },
  )
  test('nothing written down at all is a first launch, and not the built-in', () => {
    kept.removeItem('orden:theme')
    theme.init()
    expect(theme.id).toBe('graphite')
    expect(theme.scheme).toBe('system')
  })
  test('a scheme already written down outranks either of those', () => {
    kept.setItem('orden:theme', 'dark')
    kept.setItem('orden:theme-scheme', 'system')
    theme.init()
    expect(theme.scheme).toBe('system')
  })
})
describe('a folder that will not answer', () => {
  test('leaves the themes already found and the chosen one where they are', async () => {
    installed('rose', 'Rose', PAIR)
    installed('warm-paper', 'Warm Paper', ONLY_LIGHT)
    await theme.reload()
    theme.select('file:rose')
    expect(theme.files).toHaveLength(2)
    folder.listing = false
    await theme.reload()
    expect(theme.files.map((one) => one.name)).toEqual(['Rose', 'Warm Paper'])
    expect(theme.all).toHaveLength(BUILT_IN.length + 2)
    expect(theme.id).toBe('file:rose')
    expect(kept.getItem('orden:theme')).toBe('file:rose')
  })
  test('and a folder that does answer still notices a theme that is gone', async () => {
    await chosen('rose', 'Rose', PAIR)
    folder.files.delete('rose')
    await theme.reload()
    expect(theme.id).toBe('default')
    expect(theme.files).toEqual([])
  })
  test('a file that lists but will not read keeps the name and version it had', async () => {
    installed('rose', 'Rose', PAIR, '2.0.0')
    await theme.reload()
    folder.reading = false
    await theme.reload()
    expect(theme.files[0]?.name).toBe('Rose')
    expect(theme.files[0]?.variants).toEqual(['light', 'dark'])
    expect(theme.installed.get('rose')?.stamp?.version).toBe('2.0.0')
  })
  test('a file that would not read when listed is read when it is worn, once it reads again', async () => {
    folder.files.set('rose', PAIR)
    folder.reading = false
    await theme.reload()
    folder.reading = true
    theme.select('file:rose')
    await settled(() => injected().includes('#000'))
    expect(injected()).toContain('--bg: #000')
  })
})
describe('a theme changed again before its sheet has come', () => {
  test('Glass picked and left for Graphite at once leaves Graphite worn when the Glass sheet comes', async () => {
    theme.select('graphite')
    theme.select('glass')
    theme.select('graphite')
    await settled(() => injected() !== graphiteCss)
    expect(injected()).toBe(graphiteCss)
  })
  test('two unread files picked A, B, A leave A worn, the reads coming back last first', async () => {
    folder.files.set('a', '[data-theme=dark] { --bg: #a00; }')
    folder.files.set('b', '[data-theme=dark] { --bg: #b00; }')
    folder.reading = false
    await theme.reload()
    folder.reading = true
    folder.gates = []
    theme.select('file:a')
    theme.select('file:b')
    theme.select('file:a')
    const gates = folder.gates
    await vi.waitFor(() => expect(gates).toHaveLength(3))
    const reads = gates.splice(0).reverse()
    for (const read of reads) {
      read()
      await settled(() => injected().includes('#b00'))
      expect(injected()).toContain('#a00')
    }
  })
})
describe('a look shown and not kept', () => {
  beforeEach(async () => {
    installed('rose', 'Rose', PAIR)
    await theme.reload()
  })
  test('paints a file theme in the frame it is asked for, with no read in between', () => {
    folder.reading = false
    theme.select('file:rose')
    expect(injected()).toContain('--bg: #000')
  })
  test('is on the page and in the store, and nowhere in the storage, even when the folder is read again', async () => {
    theme.init()
    theme.select('default')
    theme.setScheme('dark')
    theme.setAccent('violet')
    theme.preview('file:rose', 'light', 'teal')
    await theme.reload()
    expect(theme.id).toBe('file:rose')
    expect(dataset.theme).toBe('light')
    expect(injected()).toContain('--bg: #fff')
    expect(kept.getItem('orden:theme-sheet')).toBeNull()
    expect(kept.getItem('orden:theme')).toBe('default')
    expect(kept.getItem('orden:theme-scheme')).toBe('dark')
    expect(theme.accent).toBe('teal')
    expect(kept.getItem('orden:theme-settings')).toBe(JSON.stringify({ '*': { accent: 'violet' } }))
  })
  test('and showing the kept one again is the kept one exactly', () => {
    theme.select('default')
    theme.setScheme('system')
    theme.preview('file:rose', 'dark', 'teal')
    theme.preview('default', 'system', 'violet')
    expect(theme.id).toBe('default')
    expect(theme.scheme).toBe('system')
    expect(theme.accent).toBe('violet')
    expect(dataset.theme).toBe('dark')
  })
  test('the look already on is not put on again', async () => {
    theme.preview('file:rose', 'dark', 'teal')
    await settled(() => injected().includes('--bg: #000'))
    style!.textContent = 'worn once'
    theme.preview('file:rose', 'dark', 'teal')
    await Promise.resolve()
    expect(injected()).toBe('worn once')
  })
})
describe('a look kept with the account', () => {
  test('tells of a pick, and not of a look shown, a dial tried or a fall back', async () => {
    theme.init()
    let told = 0
    const stop = theme.picked(() => told++)
    theme.select('default')
    theme.setScheme('dark')
    theme.setAccent('violet')
    expect(told).toBe(3)
    theme.preview('contrast', 'light', 'teal')
    theme.try('accent', 'teal')
    theme.preview('default', 'dark', 'violet')
    expect(told).toBe(3)
    theme.select('file:gone')
    await theme.reload()
    expect(theme.id).toBe('default')
    expect(told).toBe(4)
    stop()
  })
  test('is the kept look, not one being shown, and carries the sheet of a theme from the folder', async () => {
    theme.init()
    await chosen('rose', 'Rose', PAIR)
    const css = theme.look().css ?? ''
    expect(css).toContain('--bg: #fff')
    expect(stampOf(css)?.name).toBe('Rose')
    theme.select('default')
    theme.setScheme('dark')
    theme.setAccent('violet')
    theme.preview('file:rose', 'light', 'teal')
    const look = theme.look()
    expect(look.theme).toBe('default')
    expect(look.scheme).toBe('dark')
    expect(look.values['*']?.accent).toBe('violet')
    expect(look.css).toBe('')
  })
  test('from another device is worn, the theme it names written where it was missing', async () => {
    theme.init()
    let told = 0
    const stop = theme.picked(() => told++)
    await theme.wearLook({
      theme: 'file:rose',
      scheme: 'light',
      values: { '*': { accent: 'teal' } },
      css: stamped({ id: 'rose', name: 'Rose', author: 'Orden', version: '1' }, PAIR),
    })
    expect(folder.files.has('rose')).toBe(true)
    expect(theme.id).toBe('file:rose')
    expect(dataset.theme).toBe('light')
    expect(theme.accent).toBe('teal')
    expect(kept.getItem('orden:theme')).toBe('file:rose')
    expect(kept.getItem('orden:theme-scheme')).toBe('light')
    await settled(() => injected().includes('--bg: #fff'))
    expect(injected()).toContain('--bg: #fff')
    expect(told).toBe(0)
    stop()
  })
  test('waits for the folder to be read before calling a theme missing', async () => {
    installed('rose', 'Rose', PAIR)
    theme.init()
    await theme.wearLook({ theme: 'file:rose', scheme: 'dark', values: {} })
    expect(theme.id).toBe('file:rose')
    expect(theme.kept.id).toBe('file:rose')
  })
  test('keeps the theme on this device when the one named is nowhere to be had', async () => {
    theme.init()
    theme.select('contrast')
    await theme.wearLook({ theme: 'file:gone', scheme: 'dark', values: {} })
    expect(theme.id).toBe('contrast')
    expect(theme.kept.scheme).toBe('dark')
    expect(folder.files.has('gone')).toBe(false)
  })
  test('shows through a look being tried wherever that one says nothing', async () => {
    theme.init()
    theme.select('graphite')
    theme.preview('graphite', 'system', 'teal')
    await theme.wearLook({ theme: 'default', scheme: 'light', values: { '*': { accent: 'blue' } } })
    expect(theme.kept).toEqual({ id: 'default', scheme: 'light', accent: 'blue' })
    expect([theme.id, theme.scheme, theme.accent]).toEqual(['default', 'light', 'teal'])
    theme.preview('default', 'light', 'blue')
    expect(theme.accent).toBe('blue')
  })
})
describe('an installed theme across a restart', () => {
  test('is in the dropdown, under its own name, still chosen', async () => {
    installed('rose', 'Rose', PAIR, '2.0.0')
    kept.setItem('orden:theme', 'file:rose')
    kept.setItem('orden:theme-scheme', 'light')
    theme.init()
    await theme.reload()
    expect(theme.all.map((one) => one.name)).toEqual([...BUILT_IN, 'Rose'])
    expect(theme.id).toBe('file:rose')
    expect(theme.current).toBe('light')
    expect(theme.installed.has('rose')).toBe(true)
  })
  test('one saved from a browser before is still the Orden theme it was saved as', async () => {
    const css = `[data-theme=dark] { color-scheme: dark; --bg: #1c1b22; --text: #fbfbfe; }`
    folder.files.set('balanced', stamped({ id: 'balanced', name: 'Balanced', author: 'Firefox', version: '1' }, css))
    kept.setItem('orden:theme', 'file:balanced')
    theme.init()
    await theme.reload()
    expect(theme.id).toBe('file:balanced')
    expect(theme.all.find((one) => one.id === 'file:balanced')?.name).toBe('Balanced')
    expect(theme.current).toBe('dark')
    expect(folder.files.get('balanced')).toContain(css)
  })
})
describe('a store copy of the contrast theme', () => {
  test('is not a second card', async () => {
    installed('contrast', 'Contrast', PAIR, '2.0.1')
    installed('rose', 'Rose', PAIR)
    await theme.reload()
    expect(theme.all.map((one) => one.name)).toEqual([...BUILT_IN, 'Rose'])
    expect(theme.installed.has('contrast')).toBe(false)
  })
  test('and a reader who had it chosen is on the built-in after a restart', async () => {
    installed('contrast', 'Contrast', PAIR, '2.0.1')
    kept.setItem('orden:theme', 'file:contrast')
    kept.setItem('orden:theme-scheme', 'light')
    theme.init()
    await theme.reload()
    expect(theme.id).toBe('contrast')
    expect(kept.getItem('orden:theme')).toBe('contrast')
    expect(theme.current).toBe('light')
    expect(injected()).toContain('--text: #000000')
  })
  test('while a hand-made contrast.css is a theme of its own', async () => {
    folder.files.set('contrast', PAIR)
    kept.setItem('orden:theme', 'file:contrast')
    theme.init()
    await theme.reload()
    expect(theme.id).toBe('file:contrast')
    expect(ids()).toContain('file:contrast')
  })
  test.each([
    ['a hand-made contrast.css', 'contrast'],
    ['a theme named like the one shipped', 'Glass'],
  ])('is %s, listed once under a name of its own beside the built-in', async (_what, name) => {
    folder.files.set(name, PAIR)
    folder.files.set('rose', PAIR)
    await theme.reload()
    const names = theme.all.map((one) => one.name.toLowerCase())
    expect(names).toEqual([...new Set(names)])
    expect(theme.all.find((one) => one.id === `file:${name}`)?.name).toBe(`${name} (${name}.css)`)
    expect(theme.all.find((one) => one.id === 'file:rose')?.name).toBe('rose')
  })
})
describe('the store copy of Graphite, from before it was built in', () => {
  const copy = () => stamped({ id: 'graphite', name: 'Graphite', author: 'Orden', version: '2.0.0' }, PAIR)
  test('chosen on this device, is the built-in after the update', async () => {
    folder.files.set('graphite', copy())
    kept.setItem('orden:theme', 'file:graphite')
    kept.setItem('orden:theme-scheme', 'light')
    theme.init()
    await theme.reload()
    expect(theme.id).toBe('graphite')
    expect(kept.getItem('orden:theme')).toBe('graphite')
    expect(theme.all.filter((one) => one.name === 'Graphite')).toHaveLength(1)
    expect(injected()).toBe(graphiteCss)
  })
  test('chosen, and the folder read while the picker tries another, is the built-in the picker goes back to', async () => {
    folder.files.set('graphite', copy())
    kept.setItem('orden:theme', 'file:graphite')
    theme.init()
    theme.preview('glass', 'system', 'green')
    await theme.reload()
    expect(theme.id).toBe('glass')
    expect(theme.kept.id).toBe('graphite')
    expect(kept.getItem('orden:theme')).toBe('graphite')
  })
  test('named by the account, is worn as the built-in and not written to the folder', async () => {
    theme.init()
    await theme.wearLook({ theme: 'file:graphite', scheme: 'dark', values: {}, css: copy() })
    expect(theme.id).toBe('graphite')
    expect(kept.getItem('orden:theme')).toBe('graphite')
    expect(folder.files.has('graphite')).toBe(false)
    expect(injected()).toBe(graphiteCss)
  })
})
describe('answering a system that asks for more contrast', () => {
  test('is made once to a fresh install whose system asks, with the theme chosen, written down and not painted as contrast', () => {
    media.contrast = true
    theme.init()
    expect(theme.offerContrast).toBe(true)
    expect(kept.getItem('orden:contrast-offered')).toBe('yes')
    expect(theme.id).toBe('contrast')
    expect(kept.getItem('orden:theme')).toBe('contrast')
    expect(injected()).toContain('--text: #ffffff')
    expect(dataset.theme).toBe('dark')
    expect('contrast' in dataset).toBe(false)
    theme.offerContrast = false
    theme.init()
    expect(theme.offerContrast).toBe(false)
  })
  test('and to nobody whose system is not asking', () => {
    theme.init()
    expect(theme.offerContrast).toBe(false)
    expect(kept.getItem('orden:contrast-offered')).toBe(null)
  })
  test('and never over a theme the reader had already chosen for themselves', async () => {
    await chosen('rose', 'Rose', PAIR)
    media.contrast = true
    theme.init()
    expect(theme.offerContrast).toBe(false)
    expect(theme.id).toBe('file:rose')
  })
})
describe('a first launch', () => {
  beforeEach(() => kept.removeItem('orden:theme'))
  test('is graphite, in green, following the system, writing the accent down and not the theme', () => {
    theme.init()
    expect(kept.getItem('orden:theme')).toBe(null)
    expect(kept.getItem('orden:theme-settings')).toBe(JSON.stringify({ '*': { accent: 'green' } }))
    expect(kept.getItem('orden:accent-given')).toBe('green')
    expect(theme.id).toBe('graphite')
    expect(theme.scheme).toBe('system')
    expect(theme.accent).toBe('green')
    expect(injected()).toBe(graphiteCss)
    expect(painted['--accent']).toBe('#3fcf8e')
    theme.init()
    expect(theme.id).toBe('graphite')
    expect(theme.accent).toBe('green')
  })
  test('keeps the green on any theme chosen after it, since the accent is the reader’s', () => {
    theme.init()
    theme.select('default')
    theme.init()
    expect(theme.id).toBe('default')
    expect(theme.accent).toBe('green')
  })
  test('and an accent chosen on it outlives the next launch', () => {
    theme.init()
    theme.setAccent('teal')
    theme.init()
    expect(theme.id).toBe('graphite')
    expect(theme.accent).toBe('teal')
    expect(kept.getItem('orden:accent-given')).toBe('')
  })
  test('nor over an accent an older device kept under a key of its own', () => {
    kept.setItem('orden:accent', 'green')
    theme.init()
    expect(theme.accent).toBe('green')
  })
  test('still offers the contrast theme to a system that asks for it, then or later', () => {
    theme.init()
    expect(theme.offerContrast).toBe(false)
    media.contrast = true
    theme.init()
    expect(theme.offerContrast).toBe(true)
    expect(theme.id).toBe('contrast')
  })
})
describe('a look nobody picked', () => {
  beforeEach(() => kept.removeItem('orden:theme'))
  test('is given on a first launch and follows the first look when the app changes it', async () => {
    theme.init()
    expect(theme.given()).toBe(true)
    Object.assign(firstLook, { theme: 'contrast', accent: 'teal' })
    theme.init()
    expect(theme.given()).toBe(true)
    expect(theme.kept).toEqual({ id: 'contrast', scheme: 'system', accent: 'teal' })
  })
  test.each<[string, () => unknown]>([
    ['the first theme chosen by name', () => theme.select('graphite')],
    ['the first accent chosen by name', () => theme.setAccent('green')],
    ['a scheme', () => theme.setScheme('dark')],
    ['a setting of a theme', () => theme.setFor('glass', 'tint', 40)],
    ['a look worn from the account', () => theme.wearLook({ theme: 'glass', scheme: 'system', values: {} })],
  ])('is no longer given once %s is on it, then or after a relaunch', async (_name, pick) => {
    theme.init()
    await pick()
    expect(theme.given()).toBe(false)
    theme.init()
    expect(theme.given()).toBe(false)
  })
  test('is not the contrast theme answered to a system that asks for more contrast, which goes to the account like a pick', () => {
    media.contrast = true
    theme.init()
    expect(theme.id).toBe('contrast')
    expect(theme.given()).toBe(false)
  })
  test('is given again when the device goes back to the first look for the next account', async () => {
    theme.init()
    theme.select('contrast')
    theme.setAccent('teal')
    await theme.wearFirst()
    expect(theme.given()).toBe(true)
    expect(theme.kept).toEqual({ id: 'graphite', scheme: 'system', accent: 'green' })
    theme.init()
    expect(theme.given()).toBe(true)
  })
})
describe('an install on the built-in', () => {
  beforeEach(() => kept.removeItem('orden:theme-moved'))
  test('moves to graphite once, in green where no accent was ever chosen', () => {
    theme.init()
    expect(theme.id).toBe('graphite')
    expect(theme.accent).toBe('green')
    expect(kept.getItem('orden:theme')).toBe(null)
    expect(kept.getItem('orden:theme-moved')).toBe('yes')
  })
  test('drops a setting the app no longer has with the next change, and keeps the rest', () => {
    kept.setItem(
      'orden:theme-settings',
      JSON.stringify({ '*': { accent: 'green', corners: 'square' }, glass: { warmth: 30 } }),
    )
    theme.init()
    theme.setAccent('teal')
    expect(JSON.parse(kept.getItem('orden:theme-settings') ?? '{}')).toEqual({
      '*': { accent: 'teal' },
      glass: { warmth: 30 },
    })
  })
  test('keeps the accent and the scheme it chose', () => {
    kept.setItem('orden:theme-settings', JSON.stringify({ '*': { accent: 'teal' } }))
    kept.setItem('orden:theme-scheme', 'light')
    theme.init()
    expect(theme.id).toBe('graphite')
    expect(theme.accent).toBe('teal')
    expect(theme.scheme).toBe('light')
  })
  test('the old spellings of the built-in move too', () => {
    kept.setItem('orden:theme', 'dark')
    theme.init()
    expect(theme.id).toBe('graphite')
    expect(theme.scheme).toBe('dark')
  })
  test.each([true, false])('and one who picks the built-in again afterwards keeps it (new install: %s)', (fresh) => {
    if (fresh) kept.removeItem('orden:theme')
    theme.init()
    theme.select('default')
    theme.init()
    theme.init()
    expect(theme.id).toBe('default')
  })
  test('any other theme stays where it is', () => {
    kept.setItem('orden:theme', 'contrast')
    theme.init()
    expect(theme.id).toBe('contrast')
    expect(theme.accent).toBe('violet')
  })
})
describe('an accent the first look gave', () => {
  beforeEach(() => kept.removeItem('orden:theme'))
  const given = (accent: string) => kept.setItem('orden:theme-settings', JSON.stringify({ '*': { accent } }))
  test('the day’s yellow, on an install still on the first look, turns green once', () => {
    given('yellow')
    theme.init()
    expect(theme.id).toBe('graphite')
    expect(theme.accent).toBe('green')
    expect(kept.getItem('orden:accent-given')).toBe('green')
    theme.setAccent('yellow')
    theme.init()
    expect(theme.accent).toBe('yellow')
  })
  test('but not once a theme was chosen, which is somebody in Appearance', () => {
    kept.setItem('orden:theme', 'glass')
    given('yellow')
    theme.init()
    expect(theme.id).toBe('glass')
    expect(theme.accent).toBe('yellow')
    expect(kept.getItem('orden:accent-given')).toBe('')
  })
  test.each([
    ['an older device kept its yellow under the old key', 'orden:accent', 'yellow'],
    ['an install from before the marker holds another accent', 'orden:theme-settings', 'teal'],
  ])('nor where %s', (_, key, accent) => {
    if (key === 'orden:accent') kept.setItem(key, accent)
    else given(accent)
    theme.init()
    expect(theme.accent).toBe(accent)
  })
  test('follows whatever the first look gives now, on any theme, until one is picked', () => {
    kept.setItem('orden:theme', 'wallpaper')
    kept.setItem('orden:accent-given', 'teal')
    given('teal')
    theme.init()
    expect(theme.accent).toBe('green')
    theme.select('default')
    theme.setAccent('green')
    expect(kept.getItem('orden:accent-given')).toBe('')
  })
})
const DIALLED = `:root { --orden-setting-warmth: range "Warmth" 0 100 40 %; }`
const WARMTH = { '--orden-setting-warmth': 'range "Warmth" 0 100 40 %' }
async function warmChosen(css = DIALLED, dials: Record<string, string> = WARMTH) {
  folder.files.clear()
  installed('warm', 'Warm', css)
  resolves = dials
  await theme.reload()
  theme.select('file:warm')
  await settled(() => (css === DIALLED ? theme.settings.length > 1 : theme.settings.length === 1))
}
describe('the settings a theme offers', () => {
  test('are the app’s own on a theme that brings no palette, one choice painting every token on it', () => {
    theme.init()
    expect(settingIds()).toEqual(['accent'])
    expect(theme.accentIsTheme).toBe(false)
    theme.setAccent('teal')
    expect(theme.accent).toBe('teal')
    expect(painted['--accent']).toBe('#33c7ba')
    expect(Object.keys(painted).sort()).toEqual([
      '--accent',
      '--accent-hover',
      '--accent-inverse',
      '--accent-line',
      '--accent-press',
      '--accent-soft',
      '--selection',
    ])
  })
  test('are withdrawn where the theme paints their tokens itself, and come back on the colour chosen', async () => {
    theme.init()
    theme.setAccent('teal')
    theme.select('contrast')
    await settled()
    expect(settingIds()).toEqual([])
    expect(theme.accentIsTheme).toBe(true)
    expect(painted).toEqual({})
    theme.select('default')
    await settled()
    expect(theme.accent).toBe('teal')
    expect(painted['--accent']).toBe('#33c7ba')
  })
  test('leave the inverse accent to a theme that brings an accent of its own, or states the inverse itself', async () => {
    theme.init()
    theme.setAccent('teal')
    await chosen('red', 'Red', `${PAIR}\n:root { --accent: #c01c28; }`)
    await settled()
    expect(theme.accentIsTheme).toBe(true)
    expect(painted['--accent-inverse']).toBeUndefined()
    await chosen('quiet', 'Quiet', `${PAIR}\n:root { --accent-inverse: #444444; }`)
    await settled()
    expect(theme.accentIsTheme).toBe(true)
    expect(painted['--accent-inverse']).toBeUndefined()
  })
  test('follow the reader from one theme to the next, because the accent is the app’s', async () => {
    installed('rose', 'Rose', PAIR)
    await theme.reload()
    theme.init()
    theme.setAccent('pink')
    theme.select('file:rose')
    await settled()
    expect(settingIds()).toEqual(['accent'])
    expect(theme.accent).toBe('pink')
  })
  test('include whatever the theme declared, kept when it is switched away from and found again', async () => {
    await warmChosen()
    expect(settingIds()).toEqual(['accent', 'warmth'])
    expect(theme.values.warmth).toBe(40)
    expect(painted['--orden-warmth']).toBe('40%')
    theme.set('warmth', 75)
    theme.select('default')
    await settled()
    expect(painted['--orden-warmth']).toBeUndefined()
    theme.select('file:warm')
    await settled(() => theme.settings.length > 1)
    expect(theme.values.warmth).toBe(75)
    expect(painted['--orden-warmth']).toBe('75%')
  })
  test('and a setting the theme has stopped offering is simply not read', async () => {
    await warmChosen()
    theme.set('warmth', 75)
    await warmChosen(':root { --bg: #201510; }', {})
    expect(settingIds()).toEqual(['accent'])
    expect(painted['--orden-warmth']).toBeUndefined()
    await warmChosen()
    expect(theme.values.warmth).toBe(75)
  })
  test('read the accent an older device wrote under a key of its own, until this one writes', () => {
    kept.setItem('orden:accent', 'orange')
    theme.init()
    expect(theme.accent).toBe('orange')
    expect(painted['--accent']).toBe('#f08437')
    theme.setAccent('green')
    theme.init()
    expect(theme.accent).toBe('green')
  })
})
describe('the glass theme', () => {
  beforeEach(() => {
    vi.resetModules()
  })
  test('is fetched rather than carried, offered on every platform, and still worn by its id', async () => {
    const found = theme.all.find((one) => one.id === 'glass')
    expect(found?.path).toBeUndefined()
    expect(typeof found?.load).toBe('function')
    for (const platform of ['windows', 'macos', 'linux']) {
      host.platform = platform
      theme.files = [...theme.files]
      expect(offeredOn('glass'), platform).toBe(true)
    }
    theme.select('glass')
    await settled(() => injected().includes('--glass-chrome'))
    expect(theme.id).toBe('glass')
  })
  test('puts its sheet on the page and keeps the reader’s accent beside it, its own dials in a card', async () => {
    theme.init()
    theme.select('glass')
    await settled(() => injected().includes('--glass-chrome'))
    expect(injected()).toBe(glassCss)
    expect(glassCss).not.toMatch(/--accent\s*:(?!\s*inherit)/)
    expect(theme.accentIsTheme).toBe(false)
    await settled(() => settingIds().includes('follow'))
    expect(ownIds()).toEqual(['follow', 'tint', 'pair', 'tab'])
  })
  test('tells the pages it follows when the system turns the app light or dark, since the pages turn with it', async () => {
    theme.init()
    theme.select('glass')
    await settled(() => injected().includes('--glass-chrome'))
    let told = 0
    chrome.turned(() => told++)
    systemPrefers(!media.light)
    expect(told).toBe(1)
    theme.setScheme(theme.current)
    expect(told).toBe(1)
    systemPrefers(!media.light)
    expect(told).toBe(1)
    theme.setScheme('system')
    await settled(() => told > 1)
    expect(told).toBe(2)
  })
  test('passes over the material, opacity and content an older build kept for it (#2162)', async () => {
    kept.setItem(
      'orden:theme-settings',
      JSON.stringify({ glass: { material: 'acrylic', opacity: 20, content: 'clear', tint: 40 } }),
    )
    kept.setItem('orden:material', 'acrylic')
    kept.setItem('orden:ground', 'rgba(0, 0, 0, 0)')
    theme.init()
    theme.select('glass')
    await settled(() => settingIds().includes('follow'))
    expect(ownIds()).toEqual(['follow', 'tint', 'pair', 'tab'])
    expect(theme.keptFor('glass', 'tint')).toBe(40)
    expect(dataset.translucent).toBeUndefined()
    expect(host.called).not.toContain('set_translucency')
  })
  test('is shown as glass by the picker, and pointing away gives the window back', async () => {
    theme.init()
    await theme.reload()
    theme.preview('glass', 'dark', 'violet')
    await settled(() => injected() === glassCss)
    theme.preview('default', 'dark', 'violet')
    await settled(() => injected() === '')
    expect(kept.getItem('orden:theme')).not.toBe('glass')
  })
  test('opens a launch in the sheet it wore last time, before its own chunk is in', async () => {
    theme.init()
    theme.select('glass')
    await settled(() => injected() === glassCss)
    relaunch()
    expect(injected()).toBe(glassCss)
  })
  test('hands its sheet to the picker, which draws its card from it', async () => {
    theme.warm()
    await settled(() => theme.all.find((one) => one.id === 'glass')?.css !== undefined)
    expect(theme.all.find((one) => one.id === 'glass')?.css).toBe(glassCss)
  })
})
describe('a dial being dragged', () => {
  test('is shown and kept nowhere, and letting go keeps it', async () => {
    theme.init()
    theme.select('wallpaper')
    await settled(() => settingIds().includes('dim'))
    const before = kept.getItem('orden:theme-settings')
    theme.try('dim', 55)
    expect(painted['--orden-dim']).toBe('55%')
    expect(theme.values.dim).toBe(55)
    expect(theme.previewing).toBe(true)
    expect(kept.getItem('orden:theme-settings')).toBe(before)
    theme.set('dim', 55)
    expect(theme.previewing).toBe(false)
    expect(theme.keptFor('wallpaper', 'dim')).toBe(55)
  })
})
describe('the wallpaper theme', () => {
  const DIALS = ['blur', 'dim', 'saturation', 'ground', 'grain', 'empty']
  const HELD = {
    picture: 'data:image/png;base64,iVBORw0KGgo=',
    blur: 28,
    dark: { floor: 0.52, ground: '#202630' },
    light: { floor: 0.61, ground: '#e9ecf2' },
  }
  const pictured = () => injected().includes('--wallpaper-picture:')
  async function worn(held: boolean) {
    if (held) kept.setItem('orden:wallpaper', JSON.stringify(HELD))
    theme.init()
    theme.select('wallpaper')
    await settled(held ? pictured : () => settingIds().includes('dim'))
  }
  beforeEach(() => theme.rewear('wallpaper'))
  test('is offered everywhere, since the page draws it rather than the platform', () => {
    for (const platform of ['windows', 'macos', 'linux', 'android', 'ios']) {
      host.platform = platform
      theme.files = [...theme.files]
      expect(offeredOn('wallpaper'), platform).toBe(true)
    }
  })
  test('is fetched rather than carried, and with nothing chosen is its sheet and dials', async () => {
    const found = theme.all.find((one) => one.id === 'wallpaper')
    expect(found?.path).toBeUndefined()
    expect(typeof found?.load).toBe('function')
    theme.init()
    theme.select('wallpaper')
    await settled(() => injected().startsWith(wallpaperCss))
    expect(injected()).not.toContain('--wallpaper-picture:')
    expect(injected()).toContain('--orden-dim: 10%;')
    expect(wallpaperCss).not.toMatch(/--accent\s*:/)
    expect(theme.accentIsTheme).toBe(false)
  })
  test('says the picture written down after its own sheet, with both floors, and opens a launch on it', async () => {
    await worn(true)
    expect(injected().startsWith(wallpaperCss)).toBe(true)
    expect(injected()).toContain(`--wallpaper-picture: url("${HELD.picture}");`)
    expect(injected()).toContain('--wallpaper-floor-dark: 52%;')
    expect(injected()).toContain('--wallpaper-floor-light: 61%;')
    relaunch()
    expect(injected()).toContain(`url("${HELD.picture}")`)
  })
  test('wears a new picture when it is read again, and keeps its dials meanwhile', async () => {
    await worn(false)
    kept.setItem('orden:wallpaper', JSON.stringify(HELD))
    theme.rewear('wallpaper')
    expect(settingIds()).toContain('blur')
    await settled(pictured)
    expect(settingIds()).toEqual(['accent', ...DIALS])
  })
  test('keeps an older build’s Content choice for the Tint to read, and shows no Content or Fit (lxorb/orden-issues#1937)', async () => {
    kept.setItem(
      'orden:theme-settings',
      JSON.stringify({ wallpaper: { content: 'opaque', fit: 'tile', tint: 0, 'tint-colour': 'accent', blur: 9 } }),
    )
    await worn(false)
    expect(theme.keptFor('wallpaper', 'content')).toBe('opaque')
    expect(theme.values.blur).toBe(9)
    for (const gone of ['content', 'fit', 'tint', 'tint-colour']) expect(settingIds()).not.toContain(gone)
    expect(settingIds()).toContain('ground')
  })
  test('is shown by the picker as it would be, and pointing away keeps nothing', async () => {
    kept.setItem('orden:wallpaper', JSON.stringify(HELD))
    theme.init()
    theme.preview('wallpaper', 'dark', 'violet')
    await settled(pictured)
    theme.preview('default', 'dark', 'violet')
    await settled(() => injected() === '')
    expect(kept.getItem('orden:theme')).not.toBe('wallpaper')
  })
  test('says its dials in code, which Appearance draws in a card of its own', async () => {
    await worn(false)
    expect(settingIds()).toEqual(['accent', ...DIALS])
    expect(ownIds()).toEqual(DIALS)
    theme.set('dim', 35)
    expect(painted['--orden-dim']).toBe('35%')
    expect(theme.keptFor('wallpaper', 'dim')).toBe(35)
  })
})
describe('a theme’s own faces', () => {
  test.each([
    [
      ':root {\n  --font-content: Georgia, serif;\n}',
      ':root {\n  --font-content: var(--font-content-chosen,) Georgia, serif;\n}',
    ],
    [
      ':root { --font-ui: Inter; --font-mono: Iosevka; }',
      ':root { --font-ui: var(--font-ui-chosen,) Inter; --font-mono: var(--font-mono-chosen,) Iosevka; }',
    ],
    [
      '#write p {\n  font-family: Palatino;\n}\n#write pre code {\n  font-family: Menlo;\n}',
      '#write p {\n  font-family: var(--font-content-chosen,) Palatino;\n}\n' +
        '#write pre code {\n  font-family: var(--font-mono-chosen,) Menlo;\n}',
    ],
    [':root { --font-content: var(--font-ui); }', ':root { --font-content: var(--font-ui); }'],
    [
      ':root { --bg: #fff; --text: #111; }\n#write h1 { color: red; }',
      ':root { --bg: #fff; --text: #111; }\n#write h1 { color: red; }',
    ],
  ])('keep the reader’s in front of a stack the theme states, and touch nothing else: %s', (css, out) => {
    expect(chosenFirst(css)).toBe(out)
    expect(chosenFirst(out)).toBe(out)
  })
})
describe('another window of the app', () => {
  const accented = (accent: string) => JSON.stringify({ '*': { accent } })
  test('quick add wears the look the app chose and follows each change, keeping nothing', async () => {
    writtenElsewhere({
      'orden:theme': 'contrast',
      'orden:theme-scheme': 'light',
      'orden:theme-settings': accented('red'),
    })
    theme.init(false)
    await vi.waitFor(() => expect(injected()).toContain('--text: #'))
    expect(theme.id).toBe('contrast')
    expect(dataset.theme).toBe('light')
    writtenElsewhere({
      'orden:theme': 'default',
      'orden:theme-scheme': 'dark',
      'orden:theme-settings': accented('teal'),
    })
    await vi.waitFor(() => expect(dataset.theme).toBe('dark'))
    expect(theme.id).toBe('default')
    expect(theme.accent).toBe('teal')
    expect(painted['--accent']).toBe('#33c7ba')
    expect(kept.getItem('orden:theme')).toBe('default')
    expect(kept.getItem('orden:theme-settings')).toBe(accented('teal'))
    expect(kept.getItem('orden:theme-sheet')).toBeNull()
  })
  test('a second window of notes follows a scheme and accent chosen in the first', async () => {
    theme.init()
    writtenElsewhere({ 'orden:theme-scheme': 'light', 'orden:theme-settings': accented('orange') })
    await vi.waitFor(() => expect(painted['--accent']).toBe('#c44500'))
    expect(theme.scheme).toBe('light')
    expect(dataset.theme).toBe('light')
    expect(theme.accent).toBe('orange')
  })
})
