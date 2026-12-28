import { beforeEach, describe, expect, test, vi } from 'vitest'

const meta = new Map<string, Record<string, string>>()
const archived = new Set<string>()
const sent: { id: string; kind: string }[] = []
let writable = true
let answer = true
const asked: string[] = []
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    keepsArchived: (path: string) => archived.has(path),
    itemMeta: {
      valueOf: (path: string, key: string) => meta.get(path)?.[key] ?? null,
      set: (path: string, patch: Record<string, string | null>) => {
        const next = { ...meta.get(path) }
        for (const [key, value] of Object.entries(patch)) {
          if (value === null) Reflect.deleteProperty(next, key)
          else next[key] = value
        }
        meta.set(path, next)
      },
    },
  },
}))
vi.mock('../../sharing/src/api', () => ({
  canWriteAt: () => writable,
  canWriteIn: () => writable,
}))
vi.mock('../../accounts/src/api', () => ({
  account: { me: 'token' },
  api: {
    tellNoteActivity: (_token: string, id: string, kind: string) => {
      sent.push({ id, kind })
      return Promise.resolve({ ok: true })
    },
  },
}))
vi.mock('../../sync-store/src/api', () => ({ sync: { tracked: (path: string) => ({ id: `id:${path}` }) } }))
vi.mock('../../ui-kit/src/api', () => ({
  prompt: {
    confirm: (_: unknown, options: { title: string }) => {
      asked.push(options.title)
      return Promise.resolve(answer)
    },
  },
}))
const { providePort } = await import('@orden/contracts')
const unarchived: string[] = []
providePort('archive', {
  archive: () => Promise.resolve(),
  unarchive: (path: string) => {
    unarchived.push(path)
    archived.delete(path)
    return Promise.resolve()
  },
  show: () => Promise.resolve(),
})
const { pageLock, LOCKED_KEY } = await import('./api')
const note = (path: string | null) => ({ path, shared: null })
beforeEach(() => {
  meta.clear()
  archived.clear()
  sent.length = 0
  asked.length = 0
  unarchived.length = 0
  writable = true
  answer = true
})
describe('a page locked', () => {
  test('is a note, notebook, canvas or web page, kept as locked in its synced meta, and told to the account', () => {
    for (const path of ['/s/Plan.md', '/s/Deck.pages', '/s/Board.canvas', '/s/Site.url']) {
      expect(pageLock.lockable(path)).toBe(true)
      pageLock.lock(path)
      expect(pageLock.state(path)).toBe('locked')
      expect(meta.get(path)?.[LOCKED_KEY]).toBe('true')
      expect(pageLock.editable(note(path))).toBe(false)
    }
    expect(sent.map((one) => one.kind)).toEqual(['locked', 'locked', 'locked', 'locked'])
    expect(pageLock.lockable('/s/photo.png')).toBe(false)
    expect(pageLock.state('/s/photo.png')).toBeNull()
  })
  test('is unlocked at once from a menu, and after a question from the page, which a no leaves locked', async () => {
    pageLock.lock('/s/Plan.md')
    answer = false
    expect(await pageLock.unlock('/s/Plan.md', { ask: true })).toBe(false)
    expect(asked).toEqual(['Unlock this note?'])
    expect(pageLock.state('/s/Plan.md')).toBe('locked')
    answer = true
    expect(await pageLock.unlock('/s/Board.canvas')).toBe(true)
    expect(await pageLock.unlock('/s/Plan.md', { ask: true })).toBe(true)
    expect(pageLock.state('/s/Plan.md')).toBeNull()
    expect(pageLock.editable(note('/s/Plan.md'))).toBe(true)
    expect(sent.at(-1)).toEqual({ id: 'id:/s/Plan.md', kind: 'unlocked' })
  })
  test('cannot be locked by someone who may only read it, and reads as not editable then anyway', () => {
    writable = false
    expect(pageLock.lockable('/s/Plan.md')).toBe(false)
    pageLock.lock('/s/Plan.md')
    expect(pageLock.state('/s/Plan.md')).toBeNull()
    expect(pageLock.editable(note('/s/Plan.md'))).toBe(false)
  })
})
describe('a page archived', () => {
  test('is read-only the same way, with no lock of its own, and unarchived through the archive', async () => {
    archived.add('/s/Old.md')
    expect(pageLock.state('/s/Old.md')).toBe('archived')
    expect(pageLock.lockable('/s/Old.md')).toBe(false)
    expect(pageLock.editable(note('/s/Old.md'))).toBe(false)
    expect(await pageLock.unlock('/s/Old.md', { ask: true })).toBe(true)
    expect(asked).toEqual(['Unarchive this note?'])
    expect(unarchived).toEqual(['/s/Old.md'])
    expect(pageLock.state('/s/Old.md')).toBeNull()
    expect(sent).toEqual([])
  })
  test('a draft with no path is never locked', () => {
    expect(pageLock.state(null)).toBeNull()
    expect(pageLock.editable(note(null))).toBe(true)
  })
})
describe('a web page locked (#1947)', () => {
  const SAVED = 'https://svelte.dev/docs'
  const FILE = `[InternetShortcut]\r\nURL=${SAVED}\r\n`
  const tab = (address: string | undefined, path = '/s/Docs.url', kind = 'web') => ({ kind, path, address, doc: FILE })
  test('is marked unsaved while the open address is not the saved one, and no longer once back on it', () => {
    pageLock.lock('/s/Docs.url')
    expect(pageLock.strayed(tab(SAVED))).toBe(false)
    expect(pageLock.strayed(tab('https://svelte.dev/docs/kit'))).toBe(true)
    expect(pageLock.strayed(tab(SAVED))).toBe(false)
  })
  test('unlocked, is never marked, since its saved address follows the reading', () => {
    expect(pageLock.strayed(tab('https://svelte.dev/docs/kit'))).toBe(false)
  })
  test('unlocked and locked again is marked again where it strays', async () => {
    pageLock.lock('/s/Docs.url')
    await pageLock.unlock('/s/Docs.url')
    expect(pageLock.state('/s/Docs.url')).toBeNull()
    expect(pageLock.strayed(tab('https://elsewhere.example/'))).toBe(false)
    pageLock.lock('/s/Docs.url')
    expect(pageLock.strayed(tab('https://elsewhere.example/'))).toBe(true)
    expect(sent.map((one) => one.kind)).toEqual(['locked', 'unlocked', 'locked'])
  })
  test('a tab not yet anywhere, a note, or a page not saved is never marked', () => {
    pageLock.lock('/s/Docs.url')
    pageLock.lock('/s/Plan.md')
    expect(pageLock.strayed(tab(undefined))).toBe(false)
    expect(pageLock.strayed(tab('https://elsewhere.example/', '/s/Plan.md', 'note'))).toBe(false)
    expect(pageLock.strayed({ kind: 'web', path: null, address: 'https://elsewhere.example/', doc: '' })).toBe(false)
  })
})
