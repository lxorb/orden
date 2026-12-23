import { afterEach, expect, test, vi } from 'vitest'
import { flushSync } from 'svelte'
import { withLook } from '../look'

const answer = vi.hoisted(() => {
  let release: () => void = () => undefined
  const given = new Promise<void>((done) => {
    release = done
  })
  return { held: () => given, release: () => release() }
})
vi.mock('../../src/lib/accounts/src/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/lib/accounts/src/client')>()
  return {
    ...real,
    api: {
      ...real.api,
      writeNote: async (_token: string, id: string, path: string) => {
        await answer.held()
        return { note: { id, path, version: 2, hash: 'h2' } }
      },
    },
  }
})
const OLD = '/Notes'
const NEW = '/Renamed'
const NOTE = 'together.md'
vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: withLook(async (command: string, args?: Record<string, unknown>) => {
    switch (command) {
      case 'read_note':
        return '# Together\n'
      case 'file_stamp':
        return { modified: 1, len: 1 }
      case 'rename_space':
        return { name: 'Renamed', path: NEW }
      case 'read_tree':
        return {
          name: '',
          path: args?.root,
          is_dir: true,
          modified: 0,
          created: 0,
          children: [],
        }
      default:
        return undefined
    }
  }),
}))
await import('../../src/lib/sync-ports')
const { account } = await import('../../src/lib/accounts/src/account.svelte')
const { workspace } = await import('../../src/lib/workspace/src/api')
const { sync } = await import('../../src/lib/sync-store/src/api')
const { root, watch } = await import('./runes.svelte')
let stop: (() => void) | undefined
async function begun(at: string) {
  workspace.tabs = []
  flushSync()
  workspace.changeSpaces(() => [{ id: 'notes', name: at.slice(1), root: at }])
  workspace.activeSpaceId = 'notes'
  await workspace.open(`${at}/${NOTE}`)
  localStorage.setItem(
    'orden:mirrors',
    JSON.stringify({
      account: null,
      seen: true,
      mirrors: {
        [at]: {
          spaceId: 'space-1',
          cursor: 1,
          notes: { [NOTE]: { id: 'note-1', version: 1, hash: 'h' } },
          files: {},
          offered: {},
        },
      },
    }),
  )
  account.user = { id: 'u1', email: 'one@example.com', name: 'One', syncVersion: 1 }
  sync.start()
}
afterEach(() => {
  stop?.()
  stop = undefined
  sync.stop()
  account.token = null
  account.user = null
})
test('the note is the account’s note at every moment of a space rename', async () => {
  await begun(OLD)
  const answered: (string | null)[] = []
  stop = root(() => {
    watch(() => {
      for (const one of workspace.openNotes) answered.push(sync.tracked(one.path)?.id ?? null)
    })
  })
  flushSync()
  expect(answered).toEqual(['note-1'])
  const space = workspace.spaces[0]
  if (!space) throw new Error('the space')
  await workspace.renameSpace(space.id, 'Renamed')
  flushSync()
  expect(workspace.documents[0]?.path).toBe(`${NEW}/${NOTE}`)
  expect(answered).not.toContain(null)
  expect(answered.at(-1)).toBe('note-1')
})
test('and at every moment of its own rename, while the account is being told', async () => {
  await begun(NEW)
  account.token = 'a session'
  const answered: (string | null)[] = []
  stop = root(() => {
    watch(() => {
      for (const one of workspace.openNotes) answered.push(sync.tracked(one.path)?.id ?? null)
    })
  })
  flushSync()
  const renaming = workspace.rename(`${NEW}/${NOTE}`, 'apart.md')
  await vi.waitFor(() => expect(workspace.documents[0]?.path).toBe(`${NEW}/apart.md`))
  flushSync()
  expect(answered).not.toContain(null)
  answer.release()
  await renaming
  flushSync()
  expect(answered).not.toContain(null)
  expect(sync.tracked(`${NEW}/apart.md`)?.version).toBe(2)
})
