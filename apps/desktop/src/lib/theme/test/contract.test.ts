import { providePort } from '@orden/contracts'
import { describe, expect, test } from 'vitest'
import {
  BUILT_INS,
  chrome,
  isBuiltIn,
  paintsOver,
  stamped,
  stampOf,
  theme,
  type ThemeSetting,
  valueOf,
} from '../src/api'
import { settingOf } from '../src/declared'
import { declares, paintOf } from '../src/settings'

describe('the module stands on its own', () => {
  test('loads with no port bound: the five built-in themes are listed and the store answers', () => {
    expect(BUILT_INS.map((one) => one.id)).toEqual(['default', 'contrast', 'graphite', 'glass', 'wallpaper'])
    expect(isBuiltIn('glass')).toBe(true)
    expect(isBuiltIn('rose')).toBe(false)
    expect(theme.offers('system')).toBe(true)
    expect(chrome.on).toBe(false)
    expect(chrome.barOf('tab-1')).toBeUndefined()
  })
  test('a door into the lazy half rejects instead of throwing while no port is bound', async () => {
    const wallpaper = BUILT_INS.find((one) => one.id === 'wallpaper')
    expect(wallpaper?.load).toBeDefined()
    await expect(wallpaper?.load?.()).rejects.toThrow(/theme\.looks/)
  })
  test('the bound port is what the built-in themes load through', async () => {
    const dial: ThemeSetting = {
      id: 'wash',
      label: 'Wash',
      hint: '',
      kind: 'range',
      min: 0,
      max: 1,
      step: 1,
      unit: '',
      initial: 1,
      paint: () => ({}),
    }
    const unbind = providePort('theme.looks', {
      glassSettings: () => Promise.resolve(() => [dial]),
      wallpaperSheet: () => Promise.resolve(':root { --wallpaper: 1 }'),
      wallpaperSettings: () => Promise.resolve(() => []),
      wakeWallpaper: () => Promise.resolve(),
      follow: () => Promise.resolve(),
      landed: () => Promise.resolve(),
    })
    try {
      const glass = BUILT_INS.find((one) => one.id === 'glass')
      const wallpaper = BUILT_INS.find((one) => one.id === 'wallpaper')
      expect((await glass?.own?.())?.()).toEqual([dial])
      expect(await wallpaper?.load?.()).toBe(':root { --wallpaper: 1 }')
    } finally {
      unbind()
    }
  })
})
describe('the stamp an installed theme carries', () => {
  const SHEET = `[data-theme='dark'] { --bg: #000; }`
  const stamp = { id: 'warm-paper', name: 'Warm Paper', author: 'Orden', version: '1.2.0' }
  test('goes on the front and comes back off', () => {
    const file = stamped(stamp, SHEET)
    expect(file.startsWith('/*!')).toBe(true)
    expect(stampOf(file)).toEqual(stamp)
  })
  test('survives a name with a quote in it', () => {
    const odd = { ...stamp, name: `Emil's paper` }
    expect(stampOf(stamped(odd, ''))).toEqual(odd)
  })
  test('cannot be made to close its own comment', () => {
    const evil = {
      id: 'a',
      name: 'A */ html { opacity: 0.02 } /*',
      author: 'B',
      version: '1.0.0 */ .rail { display: none } /*',
    }
    const file = stamped(evil, SHEET)
    const line = file.slice(0, file.indexOf('\n'))
    expect(line.split('*/')).toHaveLength(2)
    expect(line.endsWith('*/')).toBe(true)
    expect(stampOf(file)?.id).toBe('a')
    expect(stampOf(file)?.version).toBe('1.0.0  .rail { display: none } ')
  })
  test('is absent from a theme somebody wrote by hand', () => {
    expect(stampOf(SHEET)).toBeNull()
    expect(stampOf('/* just a comment */')).toBeNull()
    expect(stampOf('/*! orden-theme {not json} */')).toBeNull()
    expect(stampOf('/*! orden-theme {"id":"a"} */')).toBeNull()
  })
  test('is only read from the front of the file', () => {
    expect(stampOf(`${SHEET}\n${stamped(stamp, '')}`)).toBeNull()
  })
})
describe('whether the grammar is wanted at all', () => {
  test('is no for the app’s own tokens and a theme that only states colours, yes for a dial', () => {
    expect(declares('')).toBe(false)
    expect(declares(':root { --bg: #000; --orden-tint: 82%; }')).toBe(false)
    expect(declares(':root { --orden-setting-blur: range "Blur" 0 40 20 px; }')).toBe(true)
  })
})
describe('what a value is worth', () => {
  const blur = settingOf('blur', 'range "Blur" 0 40 18 px')!
  const depth = settingOf('depth', 'choice "Depth" "Flat" flat "Deep" deep')!
  const paper = settingOf('paper', 'switch "Paper" on')!
  test('nothing stored at all is what the theme said it starts as', () => {
    expect(valueOf(blur, undefined)).toBe(18)
    expect(valueOf(depth, undefined)).toBe('flat')
    expect(valueOf(paper, undefined)).toBe(true)
  })
  test('a range is clamped, and a choice gone or a value of the wrong shape falls back', () => {
    expect(valueOf(blur, 400)).toBe(40)
    expect(valueOf(blur, -12)).toBe(0)
    expect(valueOf(depth, 'cavernous')).toBe('flat')
    expect(valueOf(blur, 'thick')).toBe(18)
    expect(valueOf(paper, 'yes')).toBe(true)
    expect(valueOf(depth, 3)).toBe('flat')
    expect(valueOf(blur, Number.NaN)).toBe(18)
  })
  test('a colour row holds two of the reader’s own where it says it can, and only those', () => {
    const swatches = [{ value: 'dawn', name: 'Dawn', dark: '#000000', light: '#ffffff' }]
    const plain: ThemeSetting = {
      id: 'colour',
      label: 'Colour',
      hint: '',
      kind: 'colour',
      options: swatches,
      initial: 'dawn',
      paint: () => ({}),
    }
    const paired: ThemeSetting = {
      ...plain,
      pair: {
        accepts: (held) => /^#[0-9a-f]{6} #[0-9a-f]{6}$/.test(held),
        colours: () => ['#000000', '#ffffff'],
        of: (first, second) => `${first} ${second}`,
      },
    }
    expect(valueOf(plain, '#aabbcc #112233')).toBe('dawn')
    expect(valueOf(paired, '#aabbcc #112233')).toBe('#aabbcc #112233')
    expect(valueOf(paired, '#aabbcc')).toBe('dawn')
  })
})
describe('what goes onto the page', () => {
  const settings = [settingOf('blur', 'range "Blur" 0 40 18 px')!, settingOf('paper', 'switch "Paper" on')!]
  test('is every setting at once, so there is one thing to put on and take off', () => {
    expect(paintOf(settings, { blur: 30, paper: false }, 'dark')).toEqual({
      '--orden-blur': '30px',
      '--orden-paper': '0',
    })
    expect(paintOf(settings, {}, 'dark')).toEqual({ '--orden-blur': '18px', '--orden-paper': '1' })
  })
})
describe('a theme that paints a setting’s tokens itself', () => {
  const accent: ThemeSetting = {
    id: 'accent',
    label: 'Accent',
    hint: '',
    shared: true,
    kind: 'colour',
    initial: 'violet',
    options: [{ value: 'violet', name: 'Violet', dark: '#7c6bf5', light: '#5b4be0' }],
    paint: () => ({ '--accent': '#7c6bf5', '--accent-soft': 'rgb(124 107 245 / 0.15)' }),
  }
  test.each([
    ["[data-theme='dark'] { --accent: #ff0000; }", true],
    ["[data-theme='dark'] { --bg: #000; }", false],
    ['.frame[data-theme] { --accent: inherit; }', false],
    ['.frame { --accent: inherit; --accent-soft: red; }', true],
    [':root { --accent-soft: rgb(0 0 0 / 0.2); }', true],
    [':root { --accents-are-nice: 1; }', false],
  ])('%j paints over it, by stating any one of its colours, not inheriting or a like name: %s', (css, over) => {
    expect(paintsOver(css, accent)).toBe(over)
  })
})
