import { flushSync } from 'svelte'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../../test/effects/settle'

const faked = vi.hoisted(() => ({
  blurs: [] as number[],
  named: undefined as string | null | undefined,
  sources: new Map<string, unknown>(),
  full: false,
  kept: new Map<string, unknown>(),
  theme: null as null | {
    id: string
    current: 'light' | 'dark'
    values: Record<string, unknown>
    settings: { id: string }[]
    accent: string
    previewing: boolean
    rewear: () => void
    select: (id: string) => void
    keptFor: (owner: string, id: string) => unknown
  },
}))
vi.mock('../../../theme/src/api', async () => {
  const { reactive } = await import('../../../../../test/effects/runes.svelte')
  const current: 'dark' | 'light' = 'dark'
  faked.theme = reactive({
    id: 'wallpaper',
    current,
    values: { blur: 0 },
    settings: [{ id: 'blur' }],
    accent: '#336699',
    previewing: false,
    rewear: () => undefined,
    select: (id: string) => {
      if (faked.theme) faked.theme.id = id
    },
    keptFor: (owner: string, id: string) => (owner === 'wallpaper' ? faked.kept.get(id) : undefined),
  })
  return { theme: faked.theme, accentColour: (colour: string) => colour }
})
vi.mock('./render', () => ({
  decode: async () => ({ image: {}, width: 800, height: 600 }),
  copyOf: async () => new Blob(['copy']),
  made: (_source: unknown, blur: number) => {
    faked.blurs.push(blur)
    return { picture: 'data:image/png;base64,OURS', blur, tone: 'tone' }
  },
  sharp: async () => ({
    picture: new Blob(['sharp']),
    span: { least: [0, 0, 0], most: [1, 1, 1] },
    mean: '#000000',
  }),
  toneKey: () => 'tone',
}))
vi.mock('./kept', () => ({
  keepSource: async (picture: Blob, name: string) => {
    await settle()
    if (faked.full) throw new Error('full')
    faked.named = localStorage.getItem('orden:wallpaper')
    faked.sources.set(name, picture)
  },
  keptSource: async (name: string) => faked.sources.get(name) ?? null,
  forgetSource: async (name: string) => void faked.sources.delete(name),
  forgetOthers: async (named: (string | null)[]) => {
    for (const name of faked.sources.keys()) if (!named.includes(name)) faked.sources.delete(name)
  },
}))
vi.mock('./settings', () => ({
  toneOf: () => ({ saturation: 1 }),
}))
vi.mock('./sheet', () => ({ showPicture: () => undefined }))
let made = 0
URL.createObjectURL = () => `blob:sharp-${++made}`
URL.revokeObjectURL = () => undefined
const side = { floor: 0, ground: '#000000' }
const before = {
  picture: 'data:image/png;base64,OURS',
  source: 'before',
  blur: 0,
  focus: [0, 0],
  dark: side,
  light: side,
}
localStorage.setItem('orden:wallpaper', JSON.stringify(before))
faked.sources.set('before', new Blob(['before']))
const { wallpaper } = await import('./wallpaper.svelte')
const { settleUp, written } = await import('../../../parting/src/api')
beforeEach(() => {
  faked.blurs = []
  faked.kept.clear()
  faked.full = false
  localStorage.removeItem('orden:wallpaper')
  if (!faked.theme) return
  Object.assign(faked.theme, {
    id: 'wallpaper',
    current: 'dark',
    values: { blur: 0 },
    accent: '#336699',
    previewing: false,
    rewear: () => undefined,
  })
  flushSync()
})
const sharpCopy = () => document.documentElement.style.getPropertyValue('--wallpaper-sharp')
describe('the wallpaper sharp copy', () => {
  test('comes back after leaving the wallpaper theme and returning in the same scheme', async () => {
    const theme = faked.theme
    if (!theme) throw new Error('no theme')
    expect(await wallpaper.take(new Blob(['picture']), 'dark')).toBe(true)
    flushSync()
    expect(sharpCopy()).toContain('blob:')
    theme.id = 'default'
    flushSync()
    expect(sharpCopy()).toBe('')
    theme.id = 'wallpaper'
    flushSync()
    await settle()
    expect(sharpCopy()).toContain('blob:')
  })
})
describe('a picture used as wallpaper from another theme', () => {
  test('is made at the wallpaper’s own blur, not the default', async () => {
    const theme = faked.theme
    if (!theme) throw new Error('no theme')
    theme.id = 'glass'
    theme.values = {}
    faked.kept.set('blur', 60)
    flushSync()
    faked.blurs = []
    expect(await wallpaper.take(new Blob(['picture']), 'light')).toBe(true)
    flushSync()
    await settle()
    expect(faked.blurs[0]).toBe(60)
  })
})
test('a picture is kept before anything names it, and one cleared meanwhile stays away', async () => {
  const taken = wallpaper.take(new Blob(['picture']), 'light')
  wallpaper.clear('light')
  expect(await taken).toBe(true)
  await settle()
  expect(faked.named).toBeNull()
  expect(wallpaper.held.main).toBeNull()
  expect(localStorage.getItem('orden:wallpaper')).toBeNull()
})
test('what names a picture always names its own original, whichever window or failure comes between', async () => {
  const worn = () => JSON.parse(localStorage.getItem('orden:wallpaper') ?? '{}') as { source: string }
  expect(await wallpaper.take(new Blob(['one']), 'light')).toBe(true)
  const first = worn().source
  faked.full = true
  expect(await wallpaper.take(new Blob(['two']), 'light')).toBe(false)
  expect([worn().source, faked.sources.has(first)]).toEqual([first, true])
  faked.full = false
  expect(await wallpaper.take(new Blob(['three']), 'light')).toBe(true)
  expect([faked.sources.has(first), faked.sources.has(worn().source)]).toEqual([true, true])
  await wallpaper.wake()
  await settle()
  expect(['before', first, worn().source].map((name) => faked.sources.has(name))).toEqual([true, false, true])
  const theirs = JSON.stringify({ ...worn(), source: 'theirs' })
  localStorage.setItem('orden:wallpaper', theirs)
  wallpaper.place('light', 1, 1, true)
  expect(localStorage.getItem('orden:wallpaper')).toBe(theirs)
})
describe('a blur changed just before the app goes', () => {
  test('is written down as it goes', async () => {
    const theme = faked.theme
    if (!theme) throw new Error('no theme')
    expect(await wallpaper.take(new Blob(['picture']), 'light')).toBe(true)
    theme.values = { blur: 40 }
    await wallpaper.redial()
    settleUp()
    await written()
    expect(JSON.parse(localStorage.getItem('orden:wallpaper') ?? '{}')).toMatchObject({ blur: 40 })
  })
})
describe('a picture another window chose', () => {
  test('is the one this window wears, not the one it had', () => {
    const theme = faked.theme
    if (!theme) throw new Error('no theme')
    let rewore = 0
    theme.rewear = () => {
      rewore++
    }
    theme.id = 'wallpaper'
    flushSync()
    const theirs = {
      picture: 'data:image/png;base64,THEIRS',
      blur: 12,
      focus: [0.5, 0.5],
      span: { least: [0, 0, 0], most: [255, 255, 255] },
    }
    localStorage.setItem('orden:wallpaper', JSON.stringify(theirs))
    window.dispatchEvent(new StorageEvent('storage', { key: 'orden:wallpaper' }))
    expect(wallpaper.held.main?.picture).toBe(theirs.picture)
    expect(rewore).toBe(1)
  })
})
