import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Listed } from '../../space-pairing/src/seed-space'
import { freshAnswer, memoryStorage } from '../../../../test/disk'
import { settle } from '../../../../test/effects/settle'
import { withLook } from '../../../../test/look'

const disk = vi.hoisted(() => ({
  notes: new Map<string, string>(),
  made: [] as { name: string; path: string }[],
  asked: (_command: string): unknown => undefined,
  left: Infinity,
}))
const off = () => new Error('the power is off')
const { notes, made } = disk
const text = (value: unknown) => (typeof value === 'string' ? value : '')
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: withLook(async (command: string, args?: Record<string, unknown>) => {
    const path = text(args?.path)
    await disk.asked(command)
    if (disk.left < 0) throw off()
    const last = disk.left-- === 0
    switch (command) {
      case 'create_space': {
        const space = { name: text(args?.name), path: `/spaces/${text(args?.name)}` }
        made.push(space)
        if (last) throw off()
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
        return notes.get(path) ?? ''
      case 'write_note':
        if (args?.taken === 'refuse' && notes.has(path)) return null
        notes.set(path, text(args?.content))
        if (last) throw off()
        return freshAnswer(args)
      default:
        return undefined
    }
  }),
}))
vi.mock('../../sync-store/src/api', () => ({ sync: { nudge: () => undefined } }))
vi.stubGlobal('localStorage', memoryStorage())
const { WELCOME, WELCOME_NAME, WELCOME_SPACE, isUntouchedWelcome } = await import('@orden/contracts')
const welcome = `/spaces/${WELCOME_SPACE}/${WELCOME_NAME}`
async function launched() {
  vi.resetModules()
  disk.asked = () => undefined
  const [{ workspace }, { account }, { joining }, { firstStart, gate }, { firstSpace }] = await Promise.all([
    import('../../workspace/src/api'),
    import('../../accounts/src/api'),
    import('../../sharing/src/api'),
    import('./api'),
    import('./first-space.svelte'),
  ])
  workspace.changeSpaces(() => made.map(({ name, path }) => ({ id: name, name, root: path })))
  workspace.activeSpaceId = made[0]?.name ?? null
  workspace.restored = true
  return { workspace, account, joining, gate, firstStart, firstSpace }
}
beforeEach(() => {
  notes.clear()
  made.length = 0
  localStorage.clear()
})
describe('a fresh start', () => {
  test('makes the first space, however often it is asked, and opens the welcome note under the setup', async () => {
    const { workspace, gate, firstStart } = await launched()
    firstStart()
    firstStart()
    await vi.waitFor(() => expect(gate.showing).toBe(true))
    firstStart()
    await vi.dynamicImportSettled()
    expect(made).toHaveLength(1)
    expect(workspace.spaces.map((one) => one.name)).toEqual([WELCOME_SPACE])
    expect(notes.get(welcome)).toBe(WELCOME)
    expect(workspace.active?.path).toBe(welcome)
  })
  test.each<[string, (now: Awaited<ReturnType<typeof launched>>) => unknown]>([
    ['before the spaces folder has been read', ({ workspace }) => (workspace.restored = false)],
    ['while the account is still being looked for', ({ account }) => (account.restoring = true)],
    [
      'for somebody signed in, whose spaces are on their way',
      ({ account }) => Object.assign(account, { token: 'token', user: { id: 'one', email: 'one@example.com' } }),
    ],
    [
      'while a link somebody followed is being walked through',
      ({ joining }) => Object.assign(joining, { step: 'here' }),
    ],
    ['over a file handed over at launch', ({ workspace }) => workspace.openPage('https://example.com/', 'front')],
  ])('makes nothing %s', async (_, given) => {
    const now = await launched()
    given(now)
    now.firstStart()
    await settle()
    expect(made).toEqual([])
  })
  test('never writes the welcome note over a note already at its name, and opens that note', async () => {
    notes.set(welcome, 'mine')
    const { workspace, firstSpace } = await launched()
    await firstSpace.start()
    expect(notes.get(welcome)).toBe('mine')
    expect(workspace.active?.path).toBe(welcome)
  })
  test('leaves a page opened while the welcome note is read in front', async () => {
    const { workspace, firstSpace } = await launched()
    let page: string | null = null
    disk.asked = (command) => {
      if (command === 'read_note') page ??= workspace.openPage('https://example.com/', 'front')
    }
    await firstSpace.start()
    expect(page).not.toBeNull()
    expect(workspace.active?.id).toBe(page)
    expect(workspace.tabs.map((one) => one.path)).toContain(welcome)
  })
  test('on a device introduced before, a space and neither a welcome note nor a setup', async () => {
    localStorage.setItem('orden:seeded', 'yes')
    const { workspace, gate, firstSpace } = await launched()
    await firstSpace.start()
    expect(workspace.spaces).toHaveLength(1)
    expect(notes.has(welcome)).toBe(false)
    expect(gate.showing).toBe(false)
  })
  test('cut off at any command is finished by the next launch, with one space, the setup and, in a space known as made here, the welcome note', async () => {
    async function startedWith(commands: number): Promise<number> {
      notes.clear()
      made.length = 0
      localStorage.clear()
      const first = await launched()
      disk.left = commands
      await first.firstSpace.start().catch(() => undefined)
      const { left } = disk
      disk.left = Infinity
      return commands - left
    }
    const all = await startedWith(1000)
    expect(all).toBeGreaterThan(2)
    for (let cut = 0; cut < all; cut++) {
      await startedWith(cut)
      const known = !made.length || localStorage.getItem('orden:seed-space') !== null
      expect(known, String(cut)).toBe(cut > 0)
      const next = await launched()
      expect(next.gate.ahead, String(cut)).toBe('setup')
      next.firstStart()
      await vi.waitFor(() => expect(next.gate.showing, String(cut)).toBe(true))
      expect(made, String(cut)).toHaveLength(1)
      expect(notes.get(welcome), String(cut)).toBe(known ? WELCOME : undefined)
    }
  })
  test('that may not make a folder shows the app, and the setup once there is a space, with nothing written in it whatever its name', async () => {
    const { workspace, gate, firstStart, firstSpace } = await launched()
    disk.asked = (command) => {
      if (command === 'create_space') throw new Error('Permission denied')
    }
    await firstSpace.start()
    expect([gate.showing, gate.ahead]).toEqual([false, null])
    workspace.changeSpaces(() => [{ id: 'theirs', name: WELCOME_SPACE, root: `/spaces/${WELCOME_SPACE}` }])
    firstStart()
    await vi.waitFor(() => expect(gate.showing).toBe(true))
    expect([notes.size, localStorage.getItem('orden:seed-space')]).toEqual([0, null])
  })
  test('left part way writes nothing once somebody is signed in, whose space may have taken the place of the one made here', async () => {
    localStorage.setItem('orden:setup', '"waiting"')
    localStorage.setItem('orden:seed-space', `/spaces/${WELCOME_SPACE}`)
    made.push({ name: WELCOME_SPACE, path: `/spaces/${WELCOME_SPACE}` })
    const { account, gate, firstStart } = await launched()
    Object.assign(account, { token: 'token', user: { id: 'one', email: 'one@example.com' } })
    firstStart()
    await vi.waitFor(() => expect(gate.showing).toBe(true))
    expect(notes.size).toBe(0)
  })
})
test('the welcome note is nobody’s writing as this or an earlier version wrote it, and somebody’s once a word is added', () => {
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
describe('the space a fresh start made', () => {
  async function seeded() {
    const now = await launched()
    const [{ seedSpaceRoot }, { untouchedSeedSpace }, { madeSpace }, { invoke }] = await Promise.all([
      import('../../seeded/src/api'),
      import('../../space-pairing/src/seed-space'),
      import('../../spaces/src/api'),
      import('../../platform/src/tauri'),
    ])
    const read = {
      tree: (root: string) => invoke<Listed>('read_tree', { root }),
      note: (path: string) => invoke<string>('read_note', { path }),
    }
    const roots = () => now.workspace.spaces.map((one) => one.root)
    return { ...now, seedSpaceRoot, madeSpace, untouched: () => untouchedSeedSpace(seedSpaceRoot(), roots(), read) }
  }
  test('is known as the seed before anything is written in it, and untouched until the reader writes in it', async () => {
    const { firstSpace, seedSpaceRoot, untouched } = await seeded()
    const root = `/spaces/${WELCOME_SPACE}`
    const seeds: (string | null)[] = []
    disk.asked = (command) => {
      if (command === 'write_note') seeds.push(seedSpaceRoot())
    }
    await firstSpace.start()
    expect(seeds[0]).toBe(root)
    expect(await untouched()).toBe(root)
    notes.set(welcome, `${WELCOME}\nmine\n`)
    expect(await untouched()).toBeNull()
  })
  test('and a space the reader makes is never it', async () => {
    const { madeSpace, seedSpaceRoot, untouched } = await seeded()
    await madeSpace(WELCOME_SPACE)
    expect(seedSpaceRoot()).toBeNull()
    expect(await untouched()).toBeNull()
  })
})
