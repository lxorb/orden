import { expect, test, vi } from 'vitest'

const note = (name: string, to: string) => ({
  path: `${name}.md`,
  name,
  headings: [],
  blocks: [],
  links: [{ kind: 'wikilink', target: to, line: 1, text: `the words of ${name}` }],
  tags: [],
  icon: null,
  iconColor: null,
  aliases: [],
  url: null,
  favicon: null,
  address: null,
})
const scan = vi.hoisted(() => ({ away: ['x.md'], held: null as Promise<void> | null }))
vi.mock('../../platform/src/api', () => ({
  isNative: true,
  isOwnFile: (path: string) => Promise.resolve(!['/w/x.md', '/w/y.md', '/w/q.md'].includes(path)),
  invoke: async (command: string) => {
    if (command === 'scan_links') {
      await scan.held
      return { notes: [note('Plan', 'Plan')], files: ['Plan.md'], away: scan.away }
    }
    if (command === 'read_note') return Promise.resolve('[[Plan]] the words of Home')
    return Promise.reject(new Error(`no ${command} here`))
  },
  readText: () => Promise.resolve('[[Plan]] the words of Home'),
}))
const { spaceLinks } = await import('./api')
const { startup } = await import('../../launch/src/api')
void startup.shown()
test('a note whose file a link takes out of the space is not in its index, nor among the backlinks (lxorb/orden-issues#2231)', async () => {
  const links = spaceLinks()
  await links.build('/w')
  const from = () => links.backlinks('/w/Plan.md').map((one) => one.path)
  links.noteSaved('/w/x.md', '[[Plan]] the words of Home')
  await links.cameBack('/w/y.md', false)
  expect(from()).toEqual([])
  await links.cameBack('/w/z.md', false)
  expect(from()).toEqual(['z.md'])
})
test('a link told while the space is read stays out once the read lands', async () => {
  const links = spaceLinks()
  let land: () => void = () => undefined
  scan.held = new Promise<void>((done) => (land = done))
  scan.away = []
  const built = links.build('/w')
  await links.cameBack('/w/y.md', false)
  land()
  await built
  links.noteSaved('/w/y.md', '[[Plan]] the words of Home')
  links.noteSaved('/w/z.md', '[[Plan]] the words of Work')
  await vi.waitFor(() => expect(links.backlinks('/w/Plan.md').map((one) => one.path)).toContain('z.md'))
  expect(links.backlinks('/w/Plan.md').map((one) => one.path)).toEqual(['z.md'])
  scan.held = null
  scan.away = ['x.md']
})
test('whoever asks for the space in front while it is being read finds its notes (lxorb/orden-issues#3469)', async () => {
  const links = spaceLinks()
  let land: () => void = () => undefined
  scan.held = new Promise<void>((done) => (land = done))
  const built = links.build('/w')
  const plan = () => links.reachedOf('/w', { kind: 'wikilink', target: 'Plan' })
  const found = Promise.all([links.spaceRead('/w/Plan.md').then(plan), links.readOf('/w').then(plan)])
  await links.cameBack('/w/y.md', false)
  land()
  scan.held = null
  await built
  expect(await found).toEqual(['Plan.md', 'Plan.md'])
})
test('a link no watcher told of is asked about before its note is taken', async () => {
  const links = spaceLinks()
  await links.build('/w')
  links.noteSaved('/w/q.md', '[[Plan]] the words of Home')
  links.noteSaved('/w/z.md', '[[Plan]] the words of Work')
  await vi.waitFor(() => expect(links.backlinks('/w/Plan.md').map((one) => one.path)).toContain('z.md'))
  expect(links.backlinks('/w/Plan.md').map((one) => one.path)).toEqual(['z.md'])
})
