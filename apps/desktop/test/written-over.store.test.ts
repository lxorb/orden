import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const held = vi.hoisted(() => ({ disk: null as unknown as import('./disk').Disk }))
vi.mock('../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args?: Record<string, unknown>) => held.disk.invoke(command, args),
}))
const { Disk, memoryStorage } = await import('./disk')
const { files, unreadable } = (held.disk = new Disk())
vi.stubGlobal('localStorage', memoryStorage())
const { workspace, acrossStarting } = await import('../src/lib/workspace/src/api')
await (await acrossStarting()).startAcross()
const { account } = await import('../src/lib/accounts/src/account.svelte')
const { links } = await import('../src/lib/link-index/src/api')
const { pages } = await import('../src/lib/web-tab/src/pages.svelte')
const { sync } = await import('../src/lib/sync-store/src/api')
const holdSpaces = (...spaces: { id: string; name: string; root: string }[]) => workspace.changeSpaces(() => spaces)
async function holding(there: Record<string, string>) {
  for (const [path, words] of Object.entries(there)) files.set(path, words)
  await workspace.loadTree()
}
beforeEach(() => {
  held.disk.reset()
  files.set('/away/Other.md', '')
  holdSpaces({ id: 'away', name: 'Away', root: '/away' }, { id: 'home', name: 'Home', root: '/home' })
  workspace.activeSpaceId = 'home'
  workspace.tabs = []
  workspace.panel = 'tree'
  workspace.undone.stack = []
})
const saved = async (tab = workspace.active!, ...where: [string?, string?]) => {
  await workspace.selectSpace('away')
  await workspace.save(tab, ...where)
}
const dropped = (name: string, folder: string) => {
  const { buffer } = new TextEncoder().encode('dropped')
  return workspace.bringIn([{ name, webkitRelativePath: '', arrayBuffer: async () => buffer }], folder)
}
const IDEAS = '# Plan\n\n# Ideas\n\nnew\n'
test.each<[string, string, () => Promise<unknown>, string | null, string?]>([
  [
    'a draft saved into a space not on screen',
    '/home/Plan.md',
    () => {
      workspace.openBlank()
      workspace.active!.note.live.replace('# Plan\nthe draft\n', true)
      return saved()
    },
    '/home/Plan 2.md',
  ],
  [
    'a notebook saved there, whose paper it would take a PDF for',
    '/home/Report.pages.pdf',
    () => {
      workspace.openBlank()
      return saved(workspace.active!, '/home', 'Report.pages')
    },
    '/home/Report 2.pages',
    '/home/Report.pages',
  ],
  [
    'a web page kept there',
    '/home/Example.url',
    () => {
      workspace.openWebsite()
      workspace.active!.address = 'https://example.com/a'
      pages.of(workspace.active!.id).title = 'Example'
      return saved()
    },
    '/home/Example 2.url',
  ],
  [
    'words taken out of a note there',
    '/home/Ideas.md',
    async () => {
      files.set('/home/Source.md', '# Plan\n')
      await workspace.open('/home/Source.md')
      workspace.activeSpaceId = 'away'
      await workspace.loadTree()
      workspace.active!.note.replace(IDEAS, false)
      await workspace.extractSelection(IDEAS.indexOf('# Ideas'), IDEAS.length)
    },
    '/home/Ideas 2.md',
  ],
  [
    'a note out of a canvas card',
    '/home/Ideas.md',
    () => workspace.noteFrom('# Ideas\ncard\n', '/home'),
    '/home/Ideas 2.md',
  ],
  [
    'a note made in a hidden folder',
    '/home/.notes/Plan.md',
    () => workspace.createNote('/home/.notes', 'Plan.md'),
    '/home/.notes/Plan 2.md',
  ],
  ['a hidden file dropped in', '/home/.gitignore', () => dropped('.gitignore', '/home'), '/home/.gitignore 2'],
  [
    'a notebook made in a hidden folder, beside a PDF it would take for its paper',
    '/home/.dir/Untitled.pages.pdf',
    () => workspace.createPages('/home/.dir', 'Untitled.pages'),
    '/home/.dir/Untitled 2.pages',
    '/home/.dir/Untitled.pages',
  ],
  [
    'a paper dropped into a hidden folder beside the notebook it would belong to',
    '/home/.dir/Lecture.pages',
    () => dropped('Lecture.pages.pdf', '/home/.dir'),
    null,
    '/home/.dir/Lecture.pages.pdf',
  ],
])('%s steps past %s there', async (_what, there, make, landed, refused) => {
  await holding({ [there]: 'precious\n' })
  await make()
  await workspace.writesSettled()
  expect(files.get(there)).toBe('precious\n')
  if (landed) expect([...files.keys()]).toContain(landed)
  if (refused) expect([...files.keys()]).not.toContain(refused)
})
describe('a delete undone, signed in', () => {
  const DAY = '/space/Journal/Day.md'
  beforeEach(async () => {
    holdSpaces({ id: 's', name: 'Notes', root: '/space' })
    workspace.activeSpaceId = 's'
    await holding({ '/space/Plan.md': 'old\n', [DAY]: 'old\n' })
    Object.defineProperty(account, 'signedIn', { get: () => true, configurable: true })
    vi.spyOn(sync, 'remoteIdFor').mockReturnValue('remote')
    vi.spyOn(sync, 'holds').mockResolvedValue(true)
    account.spaces = [{ id: 'remote', role: 'owner' } as never]
  })
  afterEach(() => {
    Reflect.deleteProperty(account, 'signedIn')
    account.spaces = []
    vi.restoreAllMocks()
  })
  test.each([
    ['a note', '/space/Plan.md', '/space/Plan.md', '/space/Plan 2.md'],
    ['a folder', '/space/Journal', DAY, '/space/Journal 2/Day.md'],
  ])('puts %s back where it was, or beside what took its name since', async (_what, gone, note, beside) => {
    const [folder, was] = [gone !== note, [...files]]
    await workspace.remove(gone, folder)
    expect(files.has(note)).toBe(false)
    await workspace.undoFileAction()
    expect([...files].sort()).toEqual(was.sort())
    await workspace.remove(gone, folder)
    files.set(note, 'written since\n')
    await workspace.undoFileAction()
    expect([files.get(note), files.get(beside), workspace.undone.stack]).toEqual(['written since\n', 'old\n', []])
  })
  test.each([
    ['a picture goes to the trash, which keeps it', ['shot.png'], 'trash-1'],
    ['a hidden file goes there as well', ['.DS_Store'], 'trash-1'],
    ['only a desktop.ini is put back from the account', ['desktop.ini'], undefined],
  ])('of a folder with %s', async (_what, names, trashId) => {
    for (const name of names) unreadable.add(`/space/Journal/${name}`)
    await holding(Object.fromEntries(names.map((name) => [`/space/Journal/${name}`, 'not words'])))
    await workspace.remove('/space/Journal', true)
    const [step] = workspace.undone.stack
    expect(step?.kind === 'delete' && step.trashId).toBe(trashId)
    if (trashId) return
    await workspace.undoFileAction()
    expect(files.get(DAY)).toBe('old\n')
  })
})
test('a block named from a link in a note open in another tab keeps its name through the next save of that tab', async () => {
  await holding({ '/home/A.md': '# A\n', '/home/B.md': '# B\n\nfirst para\n\nsecond\n' })
  await workspace.open('/home/B.md')
  const tab = workspace.active!
  await workspace.open('/home/A.md')
  const id = await links.nameBlock('B.md', 2, '/home')
  workspace.activate(tab.id)
  tab.note.live.replace(`${tab.note.text}\nmore\n`, true)
  await workspace.save(tab)
  await workspace.writesSettled()
  expect(files.get('/home/B.md')).toBe(`# B\n\nfirst para ^${id!}\n\nsecond\n\nmore\n`)
})
