import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

const held = vi.hoisted(() => ({
  texts: new Map<string, string>(),
  signedIn: false,
  root: '/space',
  refused: false,
  unread: false,
  tried: 0,
}))
vi.mock('../../link-index/src/api', () => ({
  links: {
    scanned: () => Promise.resolve(),
    rootOf: () => held.root,
    held: () =>
      [...held.texts.keys()].map((path) => {
        const text = held.texts.get(path) ?? ''
        return {
          path: path.slice(held.root.length + 1),
          icon: /^icon:/m.test(text) ? 'x' : null,
          iconColor: null,
          cover: /^cover:/m.test(text) ? 'x' : null,
        }
      }),
  },
}))
const timed: unknown[] = []
vi.mock('../../platform/src/tauri', async (original) => ({
  ...(await original<object>()),
  invoke: (command: string, args: { path: string; modified?: number; created?: number }) => {
    if (command === 'file_stamp')
      return Promise.resolve({ modified: 1_600_000_000_000, created: 1_500_000_000_000, len: 1 })
    if (command === 'set_file_times') timed.push(args)
    return Promise.reject(new Error(`${command} is not here`))
  },
}))
vi.stubGlobal('localStorage', memoryStorage())
vi.mock('./note-text', () => ({
  noteText: (_ws: unknown, path: string) => Promise.resolve(held.unread ? null : (held.texts.get(path) ?? null)),
  writeUnasked: (_ws: unknown, changes: readonly { path: string; after: string }[]) => {
    held.tried += changes.length
    if (held.refused) return Promise.resolve({ written: 0, left: changes.map((one) => one.path) })
    for (const change of changes) held.texts.set(change.path, change.after)
    return Promise.resolve({ written: changes.length, left: [] })
  },
}))
const { ItemMetaStore } = await import('../../space-kept/src/api')
const { moveOwnKeysSoon } = await import('./own-keys-moved')
const workspace = {
  itemMeta: new ItemMetaStore(() => held.root),
  documentAt: () => null,
} as unknown as Parameters<typeof moveOwnKeysSoon>[1]
const PLAN = '/space/Plan.md'
async function moved(root = held.root) {
  await moveOwnKeysSoon(root, workspace, held.signedIn)
}
beforeEach(() => {
  held.texts.clear()
  held.signedIn = false
  held.root = '/space'
  timed.length = 0
})
describe("a space's notes from before Orden kept its own metadata", () => {
  test('have their icon, colour and cover moved out of the text, once', async () => {
    held.texts.set(PLAN, '---\ntitle: Plan\nicon: rocket\nicon-color: red\ncover: sea.png\n---\n\n# Plan\n')
    held.texts.set('/space/Bare.md', '# Bare\n')
    await moved()
    expect(workspace.itemMeta.of(PLAN)).toEqual({
      icon: 'rocket',
      'icon-color': 'red',
      cover: 'sea.png',
    })
    expect(held.texts.get(PLAN)).toBe('---\ntitle: Plan\n---\n\n# Plan\n')
    expect(held.texts.get('/space/Bare.md')).toBe('# Bare\n')
    expect(timed).toEqual([{ path: PLAN, modified: 1_600_000_000_000, created: 1_500_000_000_000 }])
    expect(workspace.itemMeta.movedFromText('/space')).toBe(true)
    held.texts.set('/space/Imported.md', '---\nicon: leaf\n---\n\n# From Obsidian\n')
    await moved()
    expect(held.texts.get('/space/Imported.md')).toBe('---\nicon: leaf\n---\n\n# From Obsidian\n')
  })
  test('keep what the metadata already says over what the text still said', async () => {
    held.root = '/kept'
    workspace.itemMeta.set('/kept/Plan.md', { icon: 'star' }, '/kept')
    held.texts.set('/kept/Plan.md', '---\nicon: rocket\ncover: sea.png\n---\n\n# Plan\n')
    await moved('/kept')
    expect(workspace.itemMeta.of('/kept/Plan.md', '/kept')).toEqual({
      icon: 'star',
      cover: 'sea.png',
    })
    expect(held.texts.get('/kept/Plan.md')).toBe('# Plan\n')
  })
  test('keep their icon in the text where the first launch could not read them', async () => {
    held.root = '/shut'
    held.texts.set('/shut/Plan.md', '---\nicon: rocket\n---\n')
    held.unread = true
    await moved('/shut')
    held.unread = false
    vi.resetModules()
    await (await import('./own-keys-moved')).moveOwnKeysSoon('/shut', workspace, false)
    expect(held.texts.get('/shut/Plan.md')).toContain('icon: rocket')
  })
  test('are tried once in a launch where a note cannot be written', async () => {
    held.root = '/fixed'
    held.refused = true
    held.tried = 0
    held.texts.set('/fixed/Plan.md', '---\nicon: rocket\n---\n')
    for (let pass = 0; pass < 3; pass++) await moved('/fixed')
    held.refused = false
    expect(held.tried).toBe(1)
  })
  test('stay in the text where the account cannot keep the metadata for the other devices', async () => {
    held.root = '/synced'
    held.signedIn = true
    held.texts.set('/synced/Plan.md', '---\nicon: rocket\n---\n\n# Plan\n')
    await moved('/synced')
    expect(held.texts.get('/synced/Plan.md')).toBe('---\nicon: rocket\n---\n\n# Plan\n')
    expect(workspace.itemMeta.of('/synced/Plan.md', '/synced')).toBeNull()
    expect(workspace.itemMeta.movedFromText('/synced')).toBe(false)
  })
})
