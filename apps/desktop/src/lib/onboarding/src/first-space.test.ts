import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Listed } from '../../space-pairing/src/seed-space'
import { freshAnswer, memoryStorage } from '../../../../test/disk'
import { withLook } from '../../../../test/look'

const notes = new Map<string, string>()
let reading: (() => void) | null = null
let writing: (() => void) | null = null
const made: { name: string; path: string }[] = []
const text = (value: unknown) => (typeof value === 'string' ? value : '')
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: withLook(async (command: string, args?: Record<string, unknown>) => {
    const path = text(args?.path)
    switch (command) {
      case 'create_space': {
        const space = { name: text(args?.name), path: `/spaces/${text(args?.name)}` }
        made.push(space)
        return space
      }
      case 'list_spaces':
        return made
      case 'read_tree': {
        const root = made.at(-1)?.path ?? '/spaces'
        const children = [...notes.keys()]
          .filter((one) => one.startsWith(`${root}/`))
          .map((one) => ({
            name: one.slice(root.length + 1),
            path: one,
            is_dir: false,
            modified: 0,
            created: 0,
            children: [],
          }))
        return { name: 'space', path: root, is_dir: true, modified: 0, created: 0, children }
      }
      case 'read_note':
        reading?.()
        return notes.get(path) ?? ''
      case 'write_note':
        writing?.()
        if (args?.taken === 'refuse' && notes.has(path)) return null
        notes.set(path, text(args?.content))
        return freshAnswer(args)
      default:
        return undefined
    }
  }),
}))
vi.mock('../../sync-store/src/api', () => ({ sync: { nudge: () => undefined } }))
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('../../workspace/src/api')
const { firstSpace } = await import('./first-space.svelte')
const { WELCOME, WELCOME_NAME, WELCOME_SPACE, isUntouchedWelcome } = await import('@orden/contracts')
const FRESH = {
  native: true,
  plugin: false,
  restored: true,
  spaces: 0,
  restoring: false,
  signedIn: false,
  invited: false,
  tabs: 0,
}
beforeEach(() => {
  notes.clear()
  made.length = 0
  localStorage.clear()
  workspace.changeSpaces(() => [])
  workspace.activeSpaceId = null
  workspace.tree = null
  workspace.tabs = []
})
describe('a fresh start', () => {
  const welcome = `/spaces/${WELCOME_SPACE}/${WELCOME_NAME}`
  test('makes the first space and opens it on the welcome note', async () => {
    await firstSpace.start(FRESH)
    expect(workspace.spaces.map((one) => one.name)).toEqual([WELCOME_SPACE])
    expect(notes.get(welcome)).toBe(WELCOME)
    expect(workspace.active?.path).toBe(welcome)
  })
  test('never writes the welcome note over a note already at its name, and opens that note', async () => {
    notes.set(welcome, 'mine')
    await firstSpace.start(FRESH)
    expect(notes.get(welcome)).toBe('mine')
    expect(workspace.active?.path).toBe(welcome)
  })
  test('leaves a page opened while the welcome note is read in front', async () => {
    let page: string | null = null
    reading = () => {
      reading = null
      page = workspace.openPage('https://example.com/', 'front')
    }
    await firstSpace.start(FRESH)
    expect(page).not.toBeNull()
    expect(workspace.active?.id).toBe(page)
    expect(workspace.tabs.map((one) => one.path)).toContain(welcome)
  })
  test('makes one space, only at a fresh start, however often it is asked', async () => {
    await firstSpace.start({ ...FRESH, signedIn: true })
    expect(made).toEqual([])
    await Promise.all([firstSpace.start(FRESH), firstSpace.start(FRESH)])
    await firstSpace.start(FRESH)
    expect(made).toHaveLength(1)
  })
  test('on a device introduced before, a space and no welcome note', async () => {
    localStorage.setItem('orden:seeded', 'yes')
    await firstSpace.start(FRESH)
    expect(workspace.spaces).toHaveLength(1)
    expect(notes.has(welcome)).toBe(false)
  })
})
describe('the welcome note', () => {
  test('is nobody’s writing as this or an earlier version wrote it, and somebody’s once a word is added', () => {
    const first = [
      '# Welcome to Orden',
      '',
      'Your notes live on this device until you sign in',
      'and turn on syncing, and then they follow you everywhere.',
      '',
      '- Everything is markdown, and nothing else',
      '- **Bold**, *italic*, ==highlight==, `code`',
      '- $E = mc^2$ renders as you type',
      '',
      '```js',
      "const hello = 'world'",
      '```',
      '',
      '| What | Where |',
      '| ---- | ----- |',
      '| Notes | this device |',
      '| Synced notes | your account |',
      '',
    ].join('\n')
    const promising = WELCOME.replace('with bases and boards', 'with to-dos, bases and boards')
    const linked = `${WELCOME}\n[Import from Obsidian or Notion](orden://settings/import)\n`
    for (const written of [WELCOME, first, promising, linked]) {
      expect(isUntouchedWelcome(`/spaces/Journal/${WELCOME_NAME}`, written)).toBe(true)
      expect(isUntouchedWelcome(`/spaces/Journal/${WELCOME_NAME}`, `${written}mine\n`)).toBe(false)
    }
  })
})
const { seedSpaceRoot } = await import('../../seeded/src/api')
const { untouchedSeedSpace } = await import('../../space-pairing/src/seed-space')
const { madeSpace } = await import('../../spaces/src/api')
const { invoke } = await import('../../platform/src/tauri')
describe('the space a fresh start made', () => {
  const read = {
    tree: (root: string) => invoke<Listed>('read_tree', { root }),
    note: (path: string) => invoke<string>('read_note', { path }),
  }
  const roots = () => workspace.spaces.map((one) => one.root)
  test('is the default space, and untouched until the reader writes in it', async () => {
    await firstSpace.start(FRESH)
    const root = `/spaces/${WELCOME_SPACE}`
    expect(seedSpaceRoot()).toBe(root)
    expect(await untouchedSeedSpace(seedSpaceRoot(), roots(), read)).toBe(root)
    notes.set(`${root}/${WELCOME_NAME}`, `${WELCOME}\nmine\n`)
    expect(await untouchedSeedSpace(seedSpaceRoot(), roots(), read)).toBeNull()
  })
  test('is known as the seed before anything is written in it, for a pairing pass meanwhile', async () => {
    const seeds: (string | null)[] = []
    writing = () => void seeds.push(seedSpaceRoot())
    await firstSpace.start(FRESH)
    writing = null
    expect(seeds[0]).toBe(`/spaces/${WELCOME_SPACE}`)
  })
  test('and a space the reader makes is never it', async () => {
    await madeSpace(WELCOME_SPACE)
    expect(seedSpaceRoot()).toBeNull()
    expect(await untouchedSeedSpace(seedSpaceRoot(), roots(), read)).toBeNull()
  })
})
