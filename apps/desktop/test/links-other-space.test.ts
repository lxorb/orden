import { scanNote } from '@orden/scan/note'
import { beforeEach, expect, test, vi } from 'vitest'

const held = vi.hoisted(() => ({ disk: null as unknown as import('./disk').Disk }))
const assets: unknown[] = []
vi.mock('../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    if (command === 'save_asset') {
      assets.push(args.folder, args.bytes instanceof Uint8Array)
      return Promise.resolve('../assets/clip.pdf')
    }
    if (command !== 'scan_links') return held.disk.invoke(command, args)
    const root = `${String(args.root)}/`
    const own = [...held.disk.files].flatMap(([path, words]) =>
      path.startsWith(root) ? [[path.slice(root.length), words] as const] : [],
    )
    return Promise.resolve({
      notes: own.filter(([path]) => path.endsWith('.md')).map(([path, words]) => scanNote(path, words)),
      files: own.filter(([path]) => !path.endsWith('.md')).map(([path]) => path),
    })
  },
}))
const searched: string[] = []
vi.mock('../src/lib/search/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/search/src/api')>()),
  searchSpace: (root: string, _query: unknown, _terms: unknown, _most: number, onFound: (found: object) => void) => {
    searched.push(root)
    const hit = { path: `${root}/Plan.md`, name: 'Plan', line: 0, text: '# Plan here', ranges: [] }
    onFound({ hits: [hit], loose: [] })
    return Promise.resolve()
  },
}))
const { Disk, memoryStorage } = await import('./disk')
const { files } = (held.disk = new Disk())
vi.stubGlobal('localStorage', memoryStorage())
await import('../src/lib/chats-client/src/view/host-here')
const { workspace, storeBeside } = await import('../src/lib/workspace/src/api')
const { links, notePicture, serveLinks } = await import('../src/lib/link-index/src/api')
serveLinks({ search: (await import('../src/lib/search/src/api')).searchSpace })
const { assetUrl } = await import('../src/lib/platform/src/tauri')
const { readingHtml } = await import('../src/lib/reading/src/render')
const { fileSource } = await import('../src/lib/plane/src/render')
const { bodyHtml } = await import('../src/lib/chats-client/src/view/body')
void (await import('../src/lib/launch/src/api')).startup.shown()
const [A, B] = ['/home/me/A', '/home/me/B']
const NOTE = `${A}/Note.md`
const holdSpaces = (...spaces: { id: string; name: string; root: string }[]) => workspace.changeSpaces(() => spaces)
const goTo = async (id: string, root: string) => {
  workspace.activeSpaceId = id
  await links.build(root)
  await workspace.loadTree()
}
beforeEach(async () => {
  held.disk.reset()
  files.set(NOTE, '# Note\n\n[[Plan]] and [[Only A]]\n')
  files.set(`${A}/Plan.md`, '# Plan of A\n\nthe plan here\n')
  files.set(`${A}/Only A.md`, '# Only A\n')
  files.set(`${A}/sub/Deep.md`, '# Deep\n')
  files.set(`${A}/pics/photo.png`, 'png')
  files.set(`${B}/Plan.md`, '# Plan of B\n')
  files.set(`${B}/Sub/Thing.md`, '# Thing of B\n')
  holdSpaces({ id: 'a', name: 'A', root: A }, { id: 'b', name: 'B', root: B })
  workspace.tabs = []
  workspace.undone.stack = []
  workspace.undone.ahead = []
  await goTo('b', B)
  for (const list of [assets, searched]) list.length = 0
})
test('all a note of another space links to, embeds, draws or lists is of that space', async () => {
  await links.spaceRead(NOTE)
  const wikilink = (target: string) => ({ kind: 'wikilink' as const, target })
  const target = (name: string) => links.targetOf(NOTE, wikilink(name))
  const index = links.index(NOTE)
  expect([index.path, index.notes.map((one) => one.path).sort()]).toEqual([
    'Note.md',
    ['Note.md', 'Only A.md', 'Plan.md', 'sub/Deep.md'],
  ])
  expect([target('Only A'), target('Plan'), target('Thing'), target('photo.png')]).toEqual([
    'Only A.md',
    'Plan.md',
    null,
    null,
  ])
  expect(links.reachedOf(NOTE, wikilink('photo.png'))).toBe('pics/photo.png')
  expect(notePicture('photo.png', NOTE, 'Note.md')).toBe(assetUrl(`${A}/pics/photo.png`))
  expect(links.relativeTarget({ ...wikilink('Only A') } as never, NOTE)).toBe('Only A.md')
  const plan = files.get(`${A}/Plan.md`)
  expect([await index.read('Plan.md'), await links.embedSource('Plan', NOTE)]).toEqual([plan, plan])
  expect(await fileSource('Plan.md', `${A}/Board.canvas`)).toMatchObject({ text: plan })
  expect(bodyHtml('[[Only A]]', `${A}/Team.chat`)).toContain('href="Only%20A.md"')
  expect(bodyHtml('[[Only A]]', `${B}/Team.chat`)).not.toContain('href="Only%20A.md"')
  expect(await index.searchBlocks?.('Plan here', 5)).toMatchObject([{ path: 'Plan.md', line: 0 }])
  const html = await readingHtml({ text: '```query\nplan\n```\n', path: NOTE }, 'light', true)
  expect(html).toContain(`data-path="${A}/Plan.md"`)
  expect(searched).toEqual([A, A])
})
const jump = (path: string | null, target: string) => ({ path, target, heading: null, block: null, page: null })
test.each([
  ['a note of the space of the tab in front', NOTE, jump('Plan.md', 'Plan'), undefined, `${A}/Plan.md`, false],
  ['it there though that space is not read yet', NOTE, jump(null, 'Plan'), undefined, `${A}/Plan.md`, false],
  ['a new note in that space', NOTE, jump(null, 'Ideas'), undefined, `${A}/Ideas.md`, true],
  [
    'a note beside the one the link is in',
    `${B}/Plan.md`,
    jump(null, 'New'),
    `${A}/sub/Deep.md`,
    `${A}/sub/New.md`,
    true,
  ],
  ['the note of the space the link is in', null, jump('Only A.md', 'Only A'), NOTE, `${A}/Only A.md`, false],
  [
    'from the scratchpad the one of the open space',
    NOTE,
    jump('Plan.md', 'Plan'),
    '/app/pad.md',
    `${B}/Plan.md`,
    false,
  ],
])('a link followed opens %s', async (_what, front, link, from, opens, makes) => {
  if (front) await workspace.open(front)
  const before = [...files.keys()]
  await workspace.followLink(link, 'plain', from)
  await workspace.writesSettled()
  expect(workspace.active?.path).toBe(opens)
  expect([...files.keys()].filter((path) => !before.includes(path))).toEqual(makes ? [opens] : [])
})
test('a note a message of another space links opens in that space', async () => {
  workspace.openRelative('Plan.md', {}, `${A}/Team.chat`)
  await vi.waitFor(() => expect(workspace.active?.path).toBe(`${A}/Plan.md`))
})
test('a block named and a file kept for a note of another space are written there', async () => {
  const id = await links.nameBlock('Plan.md', 2, NOTE)
  expect(files.get(`${A}/Plan.md`)).toBe(`# Plan of A\n\nthe plan here ^${id!}\n`)
  expect(files.get(`${B}/Plan.md`)).toBe('# Plan of B\n')
  await storeBeside(new ArrayBuffer(1), `${A}/sub/Note.md`, 'clip.pdf')
  expect(assets).toEqual(['../assets', true])
})
test('a rename in one space takes its links along from another, and so do its undo and redo', async () => {
  const link = () => /\[\[(.*?)\]\]/.exec(files.get(NOTE)!)?.[1]
  await workspace.rename(`${A}/Plan.md`, 'Roadmap.md')
  expect(link()).toBe('Roadmap')
  await workspace.undoFileAction()
  await goTo('a', A)
  await workspace.rename(`${A}/Plan.md`, 'Roadmap.md')
  await workspace.selectSpace('b')
  await links.scanned()
  await workspace.undoFileAction()
  expect([files.has(`${A}/Plan.md`), link()]).toEqual([true, 'Plan'])
  await workspace.redoFileAction()
  expect([files.has(`${A}/Roadmap.md`), link()]).toEqual([true, 'Roadmap'])
})
