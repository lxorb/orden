import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { EditorView } from '@orden/editor'
import { memoryStorage } from '../../../../test/disk'

const said = vi.hoisted(() => ({
  told: [] as string[],
  account: {},
  sent: [] as unknown[],
}))
vi.mock('@orden/editor', async (importOriginal) => {
  const real = await importOriginal<typeof import('@orden/editor')>()
  const setters = Object.keys(real).filter((name) => /^set[A-Z]|^remeasure$/.test(name))
  return {
    ...real,
    ...Object.fromEntries(
      setters.map((name) => [name, (_view: unknown, ...rest: unknown[]) => said.told.push([name, ...rest].join(' '))]),
    ),
    setModes: (_view: unknown, modes: object) => said.told.push(Object.entries(modes).flat().join(' ')),
    setHighlightColour: (colour: { tone: number | null }) => said.told.push(`highlight ${colour.tone}`),
    modeEffects: () => {
      said.told.push('dressed')
      return []
    },
  }
})
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  isDesktop: true,
  platform: () => 'linux',
  currentWindow: async () => ({ setAlwaysOnTop: async (on: boolean) => said.told.push(`on top ${on}`) }),
  invoke: async (command: string, args?: { system?: boolean }) => {
    said.told.push(`${command} ${args?.system}`)
    return args?.system
  },
}))
vi.mock('../../documents/src/api', () => ({
  opening: {
    set source(on: boolean) {
      said.told.push(`opening ${on}`)
    },
  },
}))
vi.mock('../../spelling/src/api', () => ({
  tellEngine: (languages: string[]) => said.told.push(`engine ${languages.join()}`),
  inForceNow: (chosen: string[]) => chosen,
}))
const KEY = 'orden:modes'
type Modes = typeof import('../src/api').modes
const hearing: ((event: { key: string }) => void)[] = []
const heard = (event: { key: string }) => hearing.forEach((one) => one(event))
const settled = async () => {
  for (let at = 0; at < 3; at++) await vi.dynamicImportSettled()
}
async function started(): Promise<Modes> {
  vi.resetModules()
  const { modes } = await import('../src/api')
  modes.restore()
  modes.apply({
    dispatch: () => undefined,
    requestMeasure: () => said.told.push('requestMeasure'),
  } as unknown as EditorView)
  await settled()
  return modes
}
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>
type Settings = typeof import('../src/api').DEFAULTS
interface Tried {
  to: unknown
  wears?: string[]
  views?: string[]
  account?: true
}
const EVERY: Record<keyof Settings, Tried> = {
  source: { to: true, wears: ['opening true'] },
  quietMarks: { to: true, views: ['quietMarks true'], account: true },
  punctuation: { to: true, views: ['punctuation true'] },
  numbers: { to: true, views: ['numbers true'] },
  lineNumbers: { to: true, views: ['lineNumbers true'] },
  rtl: { to: true, views: ['rtl true'] },
  equationNumbers: { to: true, views: ['equationNumbers true'] },
  zoom: { to: 1.25, wears: ['--zoom 1.25'], views: ['remeasure 1.25'] },
  width: { to: 60, views: ['setMeasure 60'] },
  lineHeight: { to: 2, views: ['setLineHeight 2'] },
  spellcheck: { to: false, views: ['spellcheck false dictionary '] },
  spellLanguages: { to: ['de-DE'], wears: ['engine de-DE'], views: ['spellcheck true dictionary de-DE'] },
  alwaysOnTop: { to: true, wears: ['on top true'] },
  closeBrackets: { to: false, views: ['closeBrackets false'] },
  vim: { to: true, views: ['vim true'], account: true },
  pagesPaper: { to: 'letter' },
  frame: { to: 'system', wears: ['frame system', 'set_frame true'] },
  hand: { to: true, wears: ['pointer hand'] },
  headingColours: { to: true, wears: ['data-heading-colours true'] },
  fonts: {
    to: { ui: 'Inter', content: '', mono: '' },
    wears: ['--font-content-chosen ', '--font-mono-chosen ', '--font-ui-chosen "Inter",'],
    views: ['requestMeasure'],
  },
  conflicts: { to: 'newest', account: true },
  keepVersions: { to: 365, account: true },
  remindBefore: { to: 15, account: true },
  opencode: { to: { model: 'one' }, account: true },
  highlightTone: { to: 2, wears: ['highlight 2'], account: true },
  confirmMove: { to: false, account: true },
  confirmCopy: { to: false, account: true },
  confirmDelete: { to: false, account: true },
  confirmArchive: { to: false, account: true },
  confirmRestore: { to: false, account: true },
  tourSeen: { to: true, account: true },
}
beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
  const put = (target: Record<string, string>, name: string, value: string) => {
    said.told.push(`${name} ${value}`)
    return Reflect.set(target, name, value)
  }
  vi.stubGlobal('document', {
    documentElement: {
      style: { setProperty: (name: string, value: string) => said.told.push(`${name} ${value}`) },
      dataset: new Proxy({}, { set: put }),
      toggleAttribute: (name: string, on: boolean) => said.told.push(`${name} ${on}`),
    },
  })
  vi.stubGlobal('fetch', async (_url: string, asked: { body?: string }) => {
    if (asked.body) said.sent.push(JSON.parse(asked.body))
    return new Response(JSON.stringify({ settings: said.account }))
  })
  vi.stubGlobal('window', {
    addEventListener: (_type: string, listener: typeof heard) => void hearing.push(listener),
  })
  hearing.length = 0
  said.account = {}
  said.sent.length = 0
  said.told.length = 0
})
async function during(done: () => unknown): Promise<string[]> {
  said.told.length = 0
  await done()
  await settled()
  return [...said.told].sort()
}
describe('every setting', () => {
  test('is tried here, and is in the entry under its own name', async () => {
    ;(await started()).set('vim', true)
    expect(Object.keys(stored())).toEqual(Object.keys(EVERY))
  })
  test.each(Object.entries(EVERY) as [keyof Settings, Tried][])(
    '%s does the same when it is changed, at a start, and from another window or the account',
    async (name, { to, wears = [], views = [], account }) => {
      const first = await started()
      expect(first[name]).not.toEqual(to)
      expect(await during(() => first.set(name, to as never))).toEqual([...wears, ...views].sort())
      expect(first[name]).toEqual(to)
      const written = stored()
      expect(written[name]).toEqual(to)
      await first.adopt('token' as never)
      expect(said.sent).toEqual(account ? [{ [name]: to }] : [])
      expect(await during(started)).toEqual(expect.arrayContaining(wears))
      expect((await started())[name]).toEqual(to)
      localStorage.clear()
      const second = await started()
      localStorage.setItem(KEY, JSON.stringify(written))
      const elsewhere = await during(() => heard({ key: KEY }))
      expect(elsewhere).toEqual(expect.arrayContaining([...wears, ...views]))
      expect(elsewhere, 'an editor dressed anew loses the lock of a locked note').not.toContain('dressed')
      expect(second[name]).toEqual(to)
      localStorage.clear()
      const third = await started()
      said.account = { [name]: to }
      expect(await during(() => third.adopt('token' as never))).toEqual(account ? [...wears, ...views].sort() : [])
      expect(stored()[name]).toEqual(account ? to : undefined)
    },
  )
})
