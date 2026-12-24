import { expect, onTestFinished, test, vi } from 'vitest'

type Workspace = (typeof import('../../workspace/src/api'))['workspace']
type Accounts = typeof import('../../accounts/src/api')
type Remote = import('../../accounts/src/api').RemoteSpace & import('../../accounts/src/api').SpaceSetup
const ROOT = '/space'
interface Entry {
  name: string
  path: string
  is_dir: boolean
  modified: number
  created: number
  children: Entry[]
}
const file = (name: string, children?: Entry[]): Entry => ({
  name,
  path: `${ROOT}/${name}`,
  is_dir: !!children,
  modified: 0,
  created: 0,
  children: children ?? [],
})
const TREE = {
  ...file('space', [
    file('Google Docs', []),
    file('Important Links', []),
    file('License Agreements', []),
    file('ETHCC.md'),
    file('advertisement ideas.md'),
    file('Expenses.md'),
    file('Google Docs.url'),
    file('Infra-Architektur.canvas'),
    file('Old Branding.pages'),
    file('Proton Mail.url'),
    file('Sponsors.md'),
    file('Board.base'),
  ]),
  path: ROOT,
}
const remote = (role: Remote['role'], said: Partial<Remote> = {}): Remote =>
  ({
    id: 'r1',
    name: 'ETH CodeClash',
    role,
    bookmarks: [{ kind: 'note', path: 'Proton Mail.url', text: '' }],
    icons: { 'ETHCC.md': 'sparkles' },
    graph: null,
    excluded: [],
    sort: 'manual',
    arranged: {
      '': ['ETHCC.md', 'Important Links', 'advertisement ideas.md', 'Expenses.md', 'Google Docs', 'Sponsors.md'],
    },
    archived: { 'Old Branding.pages': 1_700_000_000_000 },
    ...said,
  }) as Remote
const OTHER: Partial<Remote> = {
  bookmarks: [{ kind: 'note', path: 'Sponsors.md', text: '' }],
  icons: { 'Expenses.md': 'bag' },
  sort: 'name',
  arranged: { '': ['Sponsors.md', 'Expenses.md'] },
  archived: { 'Expenses.md': 1_600_000_000_000 },
}
const SENT: Partial<Remote> = { ...OTHER, archived: { 'Old Branding.pages': 1_700_000_000_000 } }
async function client(
  who: string,
  role: Remote['role'],
  before: (
    workspace: Workspace,
    adoptKept: (root: string, remote: Remote, who: string) => Promise<unknown>,
  ) => Promise<void> = async () => undefined,
) {
  vi.resetModules()
  localStorage.clear()
  const { workspace } = await import('../../workspace/src/api')
  const { adoptKept } = await import('./kept')
  workspace.changeSpaces(() => [{ id: 's', name: 'ETH CodeClash', root: ROOT }])
  workspace.activeSpaceId = 's'
  workspace.tree = TREE
  await before(workspace, adoptKept)
  const said = remote(role)
  await adoptKept(ROOT, said, who)
  void workspace.bookmarks.adopt(ROOT, said, who)
  return {
    rows: workspace.shownTree?.children.map((one) => one.name),
    archived: [...workspace.archive.keysOf(ROOT)],
    icons: workspace.folderIcons.of(ROOT),
    pinned: workspace.bookmarks.of(ROOT).map((one) => one.path),
    sort: workspace.sorting.formerOf(ROOT),
  }
}
async function asking() {
  vi.resetModules()
  localStorage.clear()
  onTestFinished(() => {
    vi.doUnmock('../../accounts/src/api')
    vi.doUnmock('./vault')
    vi.restoreAllMocks()
  })
  const vault = { told: true }
  vi.doMock('./vault', () => ({ adoptVault: () => Promise.resolve(vault.told) }))
  const answers: ((said: Remote | null) => void)[] = []
  const spaceSetup = () => new Promise((answer) => answers.push(answer))
  const saveSpacePart = () => Promise.reject(new Error('offline'))
  vi.doMock('../../accounts/src/api', async (own) => ({
    ...(await own<Accounts>()),
    api: { spaceSetup, saveSpacePart },
  }))
  const { account } = await import('../../accounts/src/api')
  const { workspace } = await import('../../workspace/src/api')
  const { fetchKept } = await import('./kept')
  const { sync } = await import('../../sync-store/src/api')
  const paired = vi.spyOn(sync, 'remoteIdFor').mockReturnValue('r1')
  vi.spyOn(account, 'signIn', 'get').mockReturnValue({ stands: () => true } as never)
  vi.spyOn(account, 'who', 'get').mockReturnValue('u1')
  account.spaces = [remote('owner', { updatedAt: 1 })]
  return { account, workspace, fetchKept, paired, answers, vault }
}
test('what a space keeps is asked for only when the list says it changed, or a change made here is still owed (lxorb/orden-issues#3002)', async () => {
  const { account, workspace, fetchKept, answers, vault } = await asking()
  const asked = async (said: Remote | null) => {
    const before = answers.length
    const fetched = fetchKept(ROOT, 'r1')
    answers[before]?.(said)
    await fetched
    return answers.length > before
  }
  const listed = (role: Remote['role'], updatedAt: number) => {
    account.spaces = [remote(role, { updatedAt })]
  }
  expect(await asked(null)).toBe(true)
  vault.told = false
  expect(await asked(remote('owner', { updatedAt: 1 }))).toBe(true)
  vault.told = true
  expect(await asked(remote('owner', { updatedAt: 1 }))).toBe(true)
  expect(await asked(null)).toBe(false)
  listed('owner', 1)
  expect(await asked(null)).toBe(false)
  listed('owner', 2)
  const other: Partial<Remote> = { ...SENT, sort: 'manual', updatedAt: 3 }
  expect(await asked(remote('owner', other))).toBe(true)
  expect(workspace.folderIcons.of(ROOT)).toEqual({ 'Expenses.md': 'bag' })
  listed('owner', 3)
  expect(await asked(null)).toBe(false)
  listed('write', 3)
  expect(await asked(remote('write', other))).toBe(true)
  expect(await asked(null)).toBe(false)
  workspace.changeSpaces(() => [{ id: 's', name: 'ETH CodeClash', root: ROOT }])
  workspace.activeSpaceId = 's'
  workspace.folderIcons.set(`${ROOT}/Sponsors.md`, 'star')
  expect(await asked(remote('write', other))).toBe(true)
  expect(workspace.folderIcons.of(ROOT)).toEqual({ 'Expenses.md': 'bag', 'Sponsors.md': 'star' })
  workspace.folderIcons.forget(ROOT)
  expect(await asked(null)).toBe(true)
})
test('what a space keeps is taken from the newest answer, and only while the folder is that space (lxorb/orden-issues#3002)', async () => {
  const { workspace, fetchKept, paired, answers } = await asking()
  const [older, newer] = [fetchKept(ROOT, 'r1'), fetchKept(ROOT, 'r1')]
  answers[1]?.(remote('owner', OTHER))
  answers[0]?.(remote('owner'))
  await Promise.all([older, newer])
  expect(workspace.folderIcons.of(ROOT)).toEqual({ 'Expenses.md': 'bag' })
  const late = fetchKept(ROOT, 'r1')
  paired.mockReturnValue(null)
  answers[2]?.(remote('owner'))
  await late
  expect(workspace.folderIcons.of(ROOT)).toEqual({ 'Expenses.md': 'bag' })
})
test('clients with the same synced data show the same tree: an account, a guest, a reader with another account behind it, and a device whose old order was already sent (#2556)', async () => {
  const account = await client('u1', 'owner')
  expect(account.pinned).toEqual(['Proton Mail.url'])
  expect(account.archived).toEqual(['Old Branding.pages'])
  expect(account.rows?.[0]).toBe('ETHCC.md')
  expect(account.rows).toContain('Board.base')
  expect(await client('guest:g1', 'write')).toEqual(account)
  expect(
    await client('u2', 'read', async (_, adoptKept) => {
      const other = remote('owner', OTHER)
      await adoptKept(ROOT, other, 'other')
    }),
  ).toEqual(account)
  expect(
    await client('u1', 'owner', async (workspace, adoptKept) => {
      const old = remote('owner', SENT)
      await adoptKept(ROOT, old, 'u1')
      void workspace.bookmarks.adopt(ROOT, old, 'u1')
    }),
  ).toEqual(account)
})
