import { disk, machine } from '../../../../test/machine'
import '../../sync-ports'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../platform/src/tauri', () => machine())
const { workspace } = await import('./api')
const { account } = await import('../../accounts/src/api')
const { sync } = await import('../../sync-store/src/api')
const ROOT = '/spaces/Notes'
beforeEach(() => {
  disk.reset()
  disk.folders.add(ROOT)
  account.token = 'session'
  account.user = { id: 'u1', email: 'one@example.com', name: null }
  vi.spyOn(sync, 'remoteIdFor').mockReturnValue('s1')
})
afterEach(() => {
  account.token = null
  account.user = null
  vi.restoreAllMocks()
})
const under = (...names: string[]) => names.map((name) => `Work/${name}`)
test.each<[string, string, string[], string[], string?]>([
  ['delete_note', 'a.md', ['a.md'], ['a.md']],
  ['trash_item', 'a.md', ['a.md'], []],
  ['trash_item', 'a.md', ['a.md'], ['a.md'], 'write'],
  ['trash_item', 'p.pdf', ['p.pdf'], ['p.pdf']],
  ['trash_item held', 'Work', under('a.md', 'In/b.md'), under('a.md', 'In/b.md')],
  ['trash_item', 'Work', under('a.md', 'In/b.md'), under('a.md')],
  ['trash_item', 'Work', under('a.md', 'p.pdf'), under('a.md', 'p.pdf')],
  ['trash_item', 'Work', under('a.md'), under('a.md'), 'write'],
])('%s is how %s goes, of %j where the account holds %j', async (command, path, files, held, role = 'owner') => {
  for (const name of files) disk.files.set(`${ROOT}/${name}`, '# words')
  account.spaces = [{ id: 's1', name: 'Notes', role }] as unknown as typeof account.spaces
  vi.spyOn(sync, 'holds').mockImplementation((one) => Promise.resolve(held.some((name) => one === `${ROOT}/${name}`)))
  workspace.changeSpaces(() => [{ id: 'notes', name: 'Notes', root: ROOT }])
  workspace.activeSpaceId = 'notes'
  await workspace.loadTree()
  await workspace.remove(`${ROOT}/${path}`, path === 'Work')
  const [sent, whole] = command.split(' ')
  expect(disk.sent.filter((one) => /^(delete|trash)_/.test(one))).toEqual([`${sent} ${ROOT}/${path}`])
  expect(disk.trash.size).toBe(sent === 'trash_item' && !whole ? 1 : 0)
})
const { acrossStarting } = await import('./api')
const { links } = await import('../../link-index/src/api')
const { startup } = await import('../../launch/src/api')
const { rowIds } = await import('../../tree/src/api')
const { stepsOf } = await import('../../file-undo/src/api')
describe('several rows at once', () => {
  const seen = { asked: [] as [string, unknown][], refuses: null as string | null, journal: '', turned: false }
  const asking: (() => void)[] = []
  const lastFirst = () =>
    new Promise<void>((done) => {
      const together = JSON.parse(localStorage.getItem('orden:moving') ?? '[]') as unknown[]
      if (asking.push(done) === together.length) for (const lands of asking.splice(0).reverse()) lands()
    })
  const answers = disk.invoke
  const at = (name: string) => `${ROOT}/${name}`
  const NAMES = ['a', 'b', 'c', 'd', 'e'].map((one) => `Work/${one}.md`)
  const LINKS = NAMES.map((name) => `[x](${name})`).join('\n')
  const times = (command: string) => seen.asked.filter(([one]) => one === command).length
  const lying = (folder: string) =>
    [...disk.files.keys()].filter((path) => path.startsWith(at(`${folder}/`))).map((path) => path.slice(at('').length))
  const into = (names: string[]) => names.map((name) => name.replace('Work', 'Into'))
  beforeEach(async () => {
    vi.restoreAllMocks()
    account.token = account.user = null
    await (await acrossStarting()).startAcross()
    void startup.shown()
    vi.spyOn(disk, 'invoke').mockImplementation(async (command, args = {}) => {
      seen.asked.push([command, args])
      if (command === 'rehome_snapshots') return (args.moves as unknown[]).length
      if (command === 'rename_note' && seen.turned) await lastFirst()
      if (command === 'rename_note') seen.journal ||= localStorage.getItem('orden:moving') ?? ''
      const refused = [args.path, args.from, args.id].includes(seen.refuses) && /^(rename|trash|restore)_/.test(command)
      if (refused) throw new Error('is held')
      return answers(command, args)
    })
    for (const folder of ['Work', 'Into']) disk.folders.add(at(folder))
    for (const name of [...NAMES, 'Work/stays.md']) disk.files.set(at(name), `# ${name}`)
    disk.files.set(at('Links.md'), LINKS)
    workspace.changeSpaces(() => [{ id: 'notes', name: 'Notes', root: ROOT }])
    workspace.activeSpaceId = 'notes'
    workspace.undone.stack = []
    await workspace.loadTree()
    await links.build(ROOT)
    const first = { kind: 'markdown' as const, target: NAMES[0]! }
    await vi.waitFor(() => expect(links.reachedOf(at('Links.md'), first)).not.toBeNull())
    Object.assign(seen, { asked: [], refuses: null, journal: '', turned: false })
    asking.length = 0
  })
  test('a selection moves as one act: what is refused stays, the rest goes, and one undo takes back what went (lxorb/orden-issues#3337)', async () => {
    seen.refuses = at('Work/c.md')
    const went = NAMES.filter((name) => name !== 'Work/c.md')
    expect(await workspace.moveMany(NAMES.map(at), at('Into'), false, true)).toBe(false)
    expect([lying('Into'), lying('Work').sort()]).toEqual([into(went), ['Work/c.md', 'Work/stays.md']])
    expect(disk.files.get(at('Links.md'))).toBe(LINKS.replace(/Work\/([abde])/g, 'Into/$1'))
    expect(times('read_tree')).toBeLessThan(NAMES.length)
    expect(seen.asked.filter(([one]) => one === 'rehome_snapshots')).toEqual([
      ['rehome_snapshots', { moves: went.map((name) => ({ from: at(name), to: at(name.replace('Work', 'Into')) })) }],
    ])
    expect(JSON.parse(seen.journal)).toEqual(
      NAMES.map((name) => ({ from: at(name), to: at(name.replace('Work', 'Into')), kind: 'file', words: [] })),
    )
    expect([localStorage.getItem('orden:moving'), workspace.undone.stack.length]).toEqual([null, 1])
    seen.refuses = at('Into/d.md')
    await workspace.undoFileAction()
    expect(lying('Into')).toEqual(['Into/d.md'])
    expect(disk.files.get(at('Links.md'))).toBe(LINKS.replace('Work/d', 'Into/d'))
    seen.refuses = null
    await workspace.undoFileAction()
    expect([lying('Into'), disk.files.get(at('Links.md')), workspace.undone.stack]).toEqual([[], LINKS, []])
    await workspace.redoFileAction()
    expect(lying('Into')).toEqual(['Into/d.md'])
  })
  test.each<[string, [string, string][]]>([
    [
      'a chain',
      [
        ['Work/stays.md', 'More'],
        ['More/stays.md', 'Last'],
        ['Last/stays.md', 'Into/In'],
      ],
    ],
    [
      'a turn',
      [
        ['Work/stays.md', 'More'],
        ['Into/stays.md', 'Work'],
        ['More/stays.md', 'Into'],
      ],
    ],
    [
      'a folder and what was in it',
      [
        ['Work/stays.md', 'Into/In'],
        ['Into', 'More'],
        ['More/Into/In/stays.md', 'Last'],
      ],
    ],
  ])(
    '%s of moves in one act is taken back whole, whichever of them lands first (lxorb/orden-issues#3337)',
    async (_, moves) => {
      for (const folder of ['Into/In', 'More', 'Last']) disk.folders.add(at(folder))
      disk.files.set(at('Into/stays.md'), 'the other')
      await workspace.loadTree()
      const was = new Map(disk.files)
      for (const [from, to] of moves) await workspace.move(at(from), at(to), undefined, true)
      expect(disk.files).not.toEqual(was)
      workspace.undone.stack = [{ kind: 'many', steps: workspace.undone.stack.flatMap(stepsOf) }]
      seen.turned = true
      await workspace.undoFileAction()
      expect([disk.files, workspace.undone.stack]).toEqual([was, []])
    },
  )
  test('a selection is deleted as one act, and one undo brings back what went (lxorb/orden-issues#3337)', async () => {
    seen.refuses = at('Work/b.md')
    expect(await workspace.removeMany(NAMES.map(at), true)).toEqual([at('Work/b.md')])
    expect(lying('Work').sort()).toEqual(['Work/b.md', 'Work/stays.md'])
    expect(times('read_tree')).toBeLessThan(NAMES.length)
    expect(workspace.undone.stack).toHaveLength(1)
    const went = workspace.undone.stack.flatMap(stepsOf).filter((step) => step.kind === 'delete')
    const refused = went.find(({ path }) => path === at('Work/c.md'))
    expect(refused?.trashId).toBeTruthy()
    Object.assign(refused ?? {}, { content: '' })
    Object.assign(seen, { refuses: refused?.trashId, asked: [] })
    await workspace.undoFileAction()
    expect(lying('Work').sort()).toEqual([...NAMES.filter((name) => name !== 'Work/c.md'), 'Work/stays.md'])
    expect(workspace.undone.stack.flatMap(stepsOf)).toMatchObject([{ kind: 'delete', path: at('Work/c.md') }])
    expect(times('read_tree')).toBeLessThan(NAMES.length)
    seen.refuses = null
    await workspace.undoFileAction()
    expect([lying('Work').sort(), workspace.undone.stack]).toEqual([[...NAMES, 'Work/stays.md'], []])
  })
  test('of two notes of one name that go into one folder the first goes and the other is named, both with what they are (lxorb/orden-issues#3337)', async () => {
    disk.folders.add(at('More'))
    disk.files.set(at('More/a.md'), 'the other')
    await workspace.loadTree()
    const second = rowIds.idOf(at('More/a.md'))
    expect(await workspace.moveMany([at('Work/a.md'), at('More/a.md')], at('Into'), false, true)).toBe(false)
    expect([disk.files.get(at('Into/a.md')), disk.files.get(at('More/a.md'))]).toEqual(['# Work/a.md', 'the other'])
    expect([rowIds.pathOf(second), disk.asked('rename_note')]).toEqual([at('More/a.md'), [at('Work/a.md')]])
  })
})
