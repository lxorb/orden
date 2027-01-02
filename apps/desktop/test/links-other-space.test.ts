import { beforeEach, expect, test, vi } from 'vitest'
import { EVERYWHERE, type Into } from '@orden/contracts'
import { disk, machine } from './machine'

const assets: unknown[] = []
vi.mock('../src/lib/platform/src/tauri', () =>
  machine({
    invoke: (command: string, args?: Record<string, unknown>) => {
      if (command !== 'save_asset') return disk.invoke(command, args)
      assets.push(args?.folder, args?.bytes instanceof Uint8Array)
      return Promise.resolve('../assets/clip.pdf')
    },
  }),
)
const searched: string[] = []
vi.mock('../src/lib/search/src/api', () => ({
  searched: (root: string) => {
    searched.push(root)
    const hit = { path: `${root}/Plan.md`, name: 'Plan', line: 0, text: '# Plan here', ranges: [] }
    return Promise.resolve({ ended: 'whole', hits: [hit] })
  },
}))
const { files } = disk
await import('../src/lib/chats-client/src/view/host-here')
const { workspace, storeBeside } = await import('../src/lib/workspace/src/api')
const { links, notePicture, serveLinks } = await import('../src/lib/link-index/src/api')
serveLinks({ search: (await import('../src/lib/search/src/api')).searched })
const { assetUrl } = await import('../src/lib/platform/src/tauri')
const { readingHtml } = await import('../src/lib/reading/src/render')
serveLinks({ html: (text, path) => readingHtml({ text, path }, 'light', true) })
const { renderOptions } = await import('../src/lib/export/src/api')
const { fileSource } = await import('../src/lib/plane/src/render')
const { bodyHtml } = await import('../src/lib/chats-client/src/view/body')
void (await import('../src/lib/launch/src/api')).startup.shown()
await import('../src/lib/workspace-ports')
await (await (await import('../src/lib/scratchpad/src/api')).pad()).loose()
const [A, B, PAD, LETTER] = ['/home/me/A', '/home/me/B', '/app/Scratchpad.md', '/home/me/Downloads/Letter.md']
const NOTE = `${A}/Note.md`
const holdSpaces = (...spaces: { id: string; name: string; root: string }[]) => workspace.changeSpaces(() => spaces)
const goTo = async (id: string, root: string) => {
  workspace.activeSpaceId = id
  await links.build(root)
  await workspace.loadTree()
}
beforeEach(async () => {
  disk.reset()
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
  expect(links.relativeTarget({ ...wikilink('Only A') }, NOTE)).toBe('Only A.md')
  const plan = files.get(`${A}/Plan.md`)
  expect([await index.read('Plan.md'), (await links.embedNote('Plan', NOTE))?.text]).toEqual([plan, plan])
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
  ['from the scratchpad the one of the open space', NOTE, jump('Plan.md', 'Plan'), PAD, `${B}/Plan.md`, false],
])('a link followed opens %s', async (_what, front, link, from, opens, makes) => {
  if (front) await workspace.open(front)
  const before = [...files.keys()]
  await workspace.followLink(link, 'plain', from)
  await workspace.writesSettled()
  expect(workspace.active?.path).toBe(opens)
  expect([...files.keys()].filter((path) => !before.includes(path))).toEqual(makes ? [opens] : [])
})
test('a file outside every space is in none: its links and searches never reach the space in front', async () => {
  files.set(LETTER, '[[Answer]]')
  await workspace.open(LETTER)
  expect([workspace.spaceOf(workspace.active!.note), workspace.rootHolding(LETTER)]).toEqual([null, null])
  const before = [...files.keys()]
  await workspace.followLink(jump(null, 'Answer'))
  expect([...files.keys()]).toEqual(before)
  await readingHtml({ text: '```query\nplan\n```\n', path: LETTER }, 'light', true)
  expect(searched).toEqual([])
})
test.each<[string, Into]>([
  ['a file outside every space', LETTER],
  ['a note shared with me', { shared: 'theirs', vault: false }],
])('nothing of the space in front is shown, offered or written to by %s', async (_what, from) => {
  files.set(`${B}/photo.png`, 'png')
  files.set(`${B}/Plan.md`, '# Plan of B\n\nwords\n')
  await goTo('b', B)
  const shown = (path: Into) => readingHtml({ text: '[[Plan]]\n\n![[Plan]]\n', path }, 'light', true)
  expect(await shown(`${B}/Letter.md`)).toMatch(/href="Plan\.md"[^]*Plan of B/)
  expect(await shown(from)).not.toMatch(/href="Plan\.md"|Plan of B/)
  expect(bodyHtml('[[Plan]]', from)).not.toContain('href="Plan.md"')
  const plan = { kind: 'wikilink' as const, target: 'Plan' }
  expect([links.targetOf(PAD, plan), links.targetOf(from, plan)]).toEqual(['Plan.md', null])
  expect([links.fileFor('photo.png', PAD), links.fileFor('photo.png', from)]).toEqual([`${B}/photo.png`, null])
  expect([links.topOf(from), workspace.rootAround(from), links.relativeTarget(plan, from)]).toEqual([null, null, null])
  expect(await fileSource('Plan.md', from)).toBeNull()
  const index = links.index(from)
  expect([index.notes, index.files, await index.searchBlocks?.('Plan', 5)]).toEqual([[], [], []])
  expect(await index.render?.('![[Plan]]\n', index.path)).not.toContain('Plan of B')
  expect(await links.nameBlock('Plan.md', 2, from)).toBeNull()
  expect(files.get(`${B}/Plan.md`)).toBe('# Plan of B\n\nwords\n')
  const carried = async (path: Into) => {
    const { readNote, resolveImage } = await renderOptions(
      { source: '', name: 'Letter.md', path, trusted: true },
      EVERYWHERE,
    )
    return [await readNote?.('Plan'), await resolveImage?.('photo.png')]
  }
  expect(await carried(`${B}/Letter.md`)).toMatchObject([{ path: `${B}/Plan.md` }, `${B}/photo.png`])
  expect(await carried(from)).toEqual([null, from === LETTER ? 'photo.png' : null])
  holdSpaces({ id: 'a', name: 'A', root: A })
  expect(links.index(`${B}/Plan.md`).notes).toEqual([])
})
test('each file outside every space draws the picture beside itself', async () => {
  const drawn = (path: string) => links.index(path).render?.('![](pic.png)\n', null)
  expect(await drawn(LETTER)).toContain(assetUrl('/home/me/Downloads/pic.png'))
  expect(await drawn('/home/me/Desktop/Other.md')).toContain(assetUrl('/home/me/Desktop/pic.png'))
})
test('a base in a note is mounted from where that note is', async () => {
  const mounted = vi.fn(() => () => undefined)
  serveLinks({ bases: () => Promise.resolve(mounted) })
  const [host, ask] = [{} as HTMLElement, { code: '' }]
  links.index(`${B}/Sub/Thing.md`).mountBase?.(host, ask)
  await vi.waitFor(() => expect(mounted).toHaveBeenCalledWith(host, ask, `${B}/Sub/Thing.md`))
})
test('a note a message of another space links opens in that space, at the heading it names', async () => {
  const jump = { path: 'Plan.md', target: 'Plan.md', heading: 'plan-of-a', block: null, page: null }
  await workspace.followLink(jump, 'plain', `${A}/Team.chat`)
  await vi.waitFor(() => expect(workspace.goto).toEqual({ path: `${A}/Plan.md`, line: 0 }))
  expect(workspace.active?.path).toBe(`${A}/Plan.md`)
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
  await workspace.showSpace('b')
  await links.scanned()
  await workspace.undoFileAction()
  expect([files.has(`${A}/Plan.md`), link()]).toEqual([true, 'Plan'])
  await workspace.redoFileAction()
  expect([files.has(`${A}/Roadmap.md`), link()]).toEqual([true, 'Roadmap'])
})
