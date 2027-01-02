import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { scanCanvas } from '@orden/scan/canvas'
import { scanNote, scanShortcut, type ScannedNote } from '@orden/scan/note'
import type { Hit } from '@orden/scan/search/match'
import { HERE, providePort, workspaceNotes } from '@orden/contracts'
import { fakeLocks } from './fake-locks'
import { tokenOf, withLook } from './look'

type Disk = Record<string, string>
type Args = Record<string, unknown>
interface Stamp {
  size: number
  mtime: number
  ctime: number
  mark?: string
}
const ROOT = '/space'
const at = (relative: string) => `${ROOT}/${relative}`
let disk: Disk = {}
let others: Record<string, Disk> = {}
let written: string[] = []
let snapshots: string[] = []
let count = { reads: 0, scans: 0, listings: 0, tries: 0 }
let afterWrite: (relative: string) => void = () => undefined
let listing: Promise<void> | null = null
let unlisted = false
const gates: { gate: Promise<void>; taken: () => void }[] = []
const stamped = new Map<string, Stamp>()
let slow: Promise<void> | null = null
const odd = {
  unwritable: new Set<string>(),
  passedBy: new Set<string>(),
  unreadable: new Set<string>(),
  unopened: new Set<string>(),
  readOnly: new Set<string>(),
  theirs: new Set<string>(),
}
const isNote = (path: string) => path.toLowerCase().endsWith('.md')
const hidden = (path: string) => path.split('/').some((part) => part.startsWith('.'))
const names = (from: Disk) =>
  Object.keys(from)
    .filter((one) => !hidden(one))
    .sort()
const textOf = (args: Args | undefined, name: string) => {
  const value = args?.[name]
  return typeof value === 'string' ? value : ''
}
function isOver(args: Args | undefined, words: string | undefined): boolean {
  const { token } = (args?.was ?? {}) as { token?: string }
  return token === undefined || (words !== undefined && token === tokenOf(words))
}
function stampOf(path: string): Stamp {
  const text = disk[path] ?? ''
  let mtime = 7
  for (let one = 0; one < text.length; one++) mtime = (mtime * 31 + text.charCodeAt(one)) >>> 0
  return stamped.get(path) ?? { size: text.length, mtime, ctime: 1, mark: `${text.length}:${mtime}` }
}
function scanOf(path: string, text: string): ScannedNote | null {
  if (isNote(path)) return scanNote(path, text)
  if (/\.(canvas|pages)$/.test(path)) return scanCanvas(path, text)
  return path.endsWith('.url') ? scanShortcut(path, text) : null
}
const asTheCrateWrites = (note: object) => Object.fromEntries(Object.entries({ ...note, front: null }).reverse())
function rowsOf(root: string) {
  const other = others[root]
  const folder = root.startsWith(`${ROOT}/`) ? `${root.slice(ROOT.length + 1)}/` : ''
  const inside = names(other ?? disk).filter((one) => one.startsWith(folder))
  const own = (one: string) => one.slice(folder.length)
  return {
    notes: inside.flatMap((one) => {
      const note = scanOf(own(one), (other ?? disk)[one] ?? '')
      return note ? [asTheCrateWrites({ ...note, stamp: stampOf(one) })] : []
    }),
    files: inside.filter((one) => !isNote(one)).map(own),
  }
}
vi.mock('../src/lib/platform/src/tauri', async () => ({
  invoke: withLook(async (command: string, args?: Args) => {
    const path = textOf(args, 'path').slice(ROOT.length + 1)
    switch (command) {
      case 'scan_links': {
        count.scans += 1
        const rows = rowsOf(textOf(args, 'root'))
        const held = gates.shift()
        held?.taken()
        await held?.gate
        return rows
      }
      case 'list_stamps': {
        count.listings += 1
        if (unlisted) throw new Error('the space would not list')
        const rows = names(disk)
          .filter((one) => !odd.passedBy.has(one))
          .map((one) => ({ path: `${textOf(args, 'root')}/${one}`, stamp: stampOf(one) }))
        await listing
        return rows
      }
      case 'read_note':
        if (odd.unreadable.has(path)) count.tries += 1
        if (disk[path] === undefined || odd.unreadable.has(path) || odd.unopened.has(path)) throw new Error('unread')
        count.reads += 1
        if (path === 'Slow.md') await slow
        return disk[path]
      case 'file_there':
        return odd.unreadable.has(path) ? `opened ${path}` : odd.unopened.has(path)
      case 'write_note':
        if (odd.unwritable.has(path)) throw new Error('permission denied')
        if (!isOver(args, disk[path])) return 'changed'
        disk[path] = textOf(args, 'content')
        written.push(path)
        afterWrite(path)
        return undefined
      case 'snapshot_note':
        snapshots.push(path)
        return undefined
      default:
        return undefined
    }
  }),
}))
const { answeredCase, invoke } = await import('../src/lib/platform/src/api')
providePort('backend.web', { invoke })
vi.mock('../src/lib/sharing/src/api', () => ({
  canWriteAt: (path: string) => !odd.readOnly.has(path),
  canWriteWordsAt: (path: string) => !odd.readOnly.has(path),
  trustsHtmlAt: (path: string | null) => path === null || !odd.theirs.has(path),
}))
const { links, serveLinks } = await import('../src/lib/link-index/src/api')
const { spaceLinks } = await import('../src/lib/link-index/src/links.svelte')
const { spaceGraph } = await import('../src/lib/link-index/src/late')
await import('../src/lib/workspace/src/api')
links.spaceOf = (path) => (path.startsWith(`${ROOT}/`) ? ROOT : null)
const { Matcher } = await import('@orden/scan/search/match')
const { answerOf } = await import('@orden/scan/search/query')
serveLinks({
  search: (_root, query, limit, excluded) => {
    const matcher = new Matcher(query)
    const hits: Hit[] = names(disk)
      .filter((one) => !excluded.some((left) => one.startsWith(`${left}/`)))
      .flatMap((one) =>
        matcher.hits(
          { path: at(one), relative: one, name: one.split('/').at(-1) ?? one, body: disk[one] ?? '' },
          limit,
        ),
      )
    return Promise.resolve(answerOf(matcher.ended, hits.slice(0, limit)))
  },
})
const { changeText } = await import('../src/lib/file-writes/src/api')
const shut = { documentAt: () => null, saveNow: () => Promise.reject(new Error('no note is open')) }
providePort('workspace.notes', {
  ...workspaceNotes(),
  changeText: (path, make, how) => changeText(shut, path, make, how),
})
const { startup } = await import('../src/lib/launch/src/api')
void startup.shown()

async function space(now: Disk) {
  disk = { ...now }
  await links.build(ROOT)
  forget()
}
function forget() {
  written = []
  snapshots = []
  count = { reads: 0, scans: 0, listings: 0, tries: 0 }
}
async function reading(root = ROOT) {
  let go: () => void = () => undefined
  let taken: () => void = () => undefined
  const asked = new Promise<void>((done) => (taken = done))
  gates.push({ gate: new Promise<void>((done) => (go = done)), taken })
  const built = links.build(root)
  await asked
  return async () => {
    go()
    await built
  }
}
const carrier = (from: string, to: string) => (path: string) =>
  path === from || path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : path
function rename(from: string, to: string) {
  const moved = carrier(from, to)
  disk = Object.fromEntries(Object.entries(disk).map(([path, text]) => [moved(path), text]))
}
function remove(path: string) {
  disk = Object.fromEntries(Object.entries(disk).filter(([one]) => one !== path && !one.startsWith(`${path}/`)))
}
function save(path: string, text: string) {
  disk[path] = text
  links.noteSaved(at(path), text)
}
const move = (from: string, to: string) => {
  rename(from, to)
  return links.retarget([{ from: at(from), to: at(to) }], ROOT, () => null, { moved: true })
}
const from = (path: string) => links.backlinks(at(path)).map((one) => one.path)
const byPath = (a: { path: string }, b: { path: string }) => (a.path < b.path ? -1 : 1)
function told(index: typeof links) {
  const notes = index.held().map((note) => ({
    path: note.path,
    name: note.name,
    headings: note.headings,
    blocks: note.blocks,
    aliases: note.aliases,
    icon: index.iconOf(note.path),
    favicon: index.faviconOf(note.path),
    out: index.outgoing(at(note.path)).map((one) => [one.target, one.line, one.to]),
  }))
  return { notes: notes.sort(byPath), files: [...index.index(HERE).files].sort(), tags: index.spaceTags }
}
async function asReadAnew() {
  const fresh = spaceLinks()
  await fresh.build(ROOT)
  await vi.waitFor(() => expect(told(links)).toEqual(told(fresh)))
}
beforeEach(() => {
  links.clear()
  gates.length = 0
  others = {}
  listing = null
  unlisted = false
  stamped.clear()
  for (const one of Object.values(odd)) one.clear()
  afterWrite = () => undefined
})
const card = { x: 0, y: 0, width: 10, height: 10 }
const board = (...cards: string[]) =>
  JSON.stringify({
    nodes: cards.map((one, id) =>
      one.includes('[[')
        ? { id: `${id}`, type: 'text', text: one, ...card }
        : { id: `${id}`, type: 'file', file: one, ...card },
    ),
    edges: [],
  })
const aka = (...aliases: string[]) => `---\naliases: [${aliases.join(', ')}]\n---\n`
const SITE = '[InternetShortcut]\r\nURL=https://svelte.dev/\r\nOrden-Icon=https://svelte.dev/icon.png\r\n'

describe('what a link reaches', () => {
  const REACHES: [string, Disk, string, Record<string, string | null | undefined>][] = [
    [
      'the note of its name that is nearest, or the one at its path',
      { 'Plan.md': '', 'ideas/Plan.md': '', 'AGENTS.md': '' },
      'ideas/One.md',
      {
        '[[Plan]]': 'ideas/Plan.md',
        '[[PLAN]]': 'ideas/Plan.md',
        '[[Plan.md]]': 'ideas/Plan.md',
        '[[ideas/Plan]]': 'ideas/Plan.md',
        '[p](../Plan.md)': 'Plan.md',
        '[[AGENTS]]': 'AGENTS.md',
        '[[Nowhere]]': null,
        '`[[Plan]]`': undefined,
        '[[#Today]]': undefined,
      },
    ],
    [
      'a note named like a file, or spelled another way by the disk',
      { 'Ideas.canvas.md': '', 'Report.pdf.md': '', 'Site.url.md': '', 'U\u0308bersicht.md': '' },
      'One.md',
      {
        '[[Ideas.canvas.md]]': 'Ideas.canvas.md',
        '[[Report.pdf.md]]': 'Report.pdf.md',
        '[[Site.url.md]]': 'Site.url.md',
        '[[\u00dcbersicht]]': 'U\u0308bersicht.md',
      },
    ],
    [
      'a path written from the top, and no other note that ends so',
      { 'Road.md': '', 'B/Road.md': '', 'C/about.md': '', 'posts/a/index.md': '' },
      'B/x.md',
      { '[r](/Road.md)': 'Road.md', '[r](Road.md)': 'B/Road.md', '[a](/about)': null, '[i](/index.md)': null },
    ],
    [
      'the note that answers to an alias, unless a note is called that',
      {
        'Plan.md': aka('Roadmap', 'The plan', 'Real'),
        'One.md': '---\naliases:\n  - Blueprint\n---\n',
        'Two.md': '---\naliases: Sketch\n---\n',
        'Net.md': aka('TCP/IP', '24/7'),
        'Real.md': '',
      },
      'Other.md',
      {
        '[[Roadmap]]': 'Plan.md',
        '[[The plan]]': 'Plan.md',
        '[[Blueprint]]': 'One.md',
        '[[Sketch]]': 'Two.md',
        '[[TCP/IP]]': 'Net.md',
        '[[24/7]]': 'Net.md',
        '[[Real]]': 'Real.md',
      },
    ],
    [
      'a file by its name or from the top, and not by a path that leads elsewhere',
      { 'files/report.pdf': '', 'docs/spec.docx': '', 'shot.png': '', 'shot.md': '', 'Home/guide.pdf': '' },
      'Notes/Day/x.md',
      {
        '[[spec.docx]]': 'docs/spec.docx',
        '[s](docs/spec.docx)': 'docs/spec.docx',
        '[[shot]]': 'shot.md',
        '[[shot.png]]': 'shot.png',
        '[[gone.png]]': null,
        '[r](report.pdf)': 'files/report.pdf',
        '[r](/report.pdf)': null,
        '[r](./report.pdf)': null,
        '[r](../files/report.pdf)': null,
      },
    ],
    [
      'the file beside the note where several share a name',
      { 'Home/guide.pdf': '', 'Trips/guide.pdf': '' },
      'Trips/Paris.md',
      { '[[guide.pdf]]': 'Trips/guide.pdf' },
    ],
  ]
  test.each(REACHES)(
    '%s, and the backlinks are those links the other way round',
    async (_name, before, path, wanted) => {
      await space({ ...before, [path]: `first\n${Object.keys(wanted).join('\n')}\n` })
      const out = Object.entries(wanted).filter(([, to]) => to !== undefined)
      expect(links.outgoing(at(path)).map((one) => [one.text, one.to])).toEqual(out)
      for (const note of names(before).filter(isNote)) {
        const into = out.filter(([, to]) => to === note)
        const lines = into.map(([text]) => ({ path, text, line: 1 + Object.keys(wanted).indexOf(text) }))
        expect(links.backlinks(at(note))).toMatchObject(lines)
        expect(links.backlinks(at(note))).toHaveLength(lines.length)
      }
    },
  )
  test('a card kept from before cards named their file from the top still names it so', async () => {
    await space({ 'Plan.md': '', 'x/Plan.md': '' })
    const kept = scanNote('n.md', '[[Plan.md]]').links.map((one) => ({ ...one, line: 0 }))
    links.indexed(ROOT, [{ ...scanCanvas('x/Board.canvas', board()), links: kept }])
    expect([from('Plan.md'), from('x/Plan.md')]).toEqual([['x/Board.canvas'], []])
  })
  test('a note is told when it would take over a link to a namesake', async () => {
    await space({
      'Plan.md': '',
      'Roadmap.md': '',
      'sub/Other.md': 'see [[Plan]] and [q](/Plan.md)',
      'far/Note.md': 'see [[Roadmap]]',
    })
    const made = ['sub/Plan.md', 'far/Roadmap.md', 'sub/Roadmap.md', 'sub/Budget.md', 'Plan.md']
    expect(made.map((one) => links.takesOver(at(one)))).toEqual([true, true, false, false, false])
  })
  test('words moved to a note in another folder are spelled to reach what they reached', async () => {
    await space({
      'a/x/From.md': '',
      'a/Other.md': '',
      'a/x/Plan.md': '',
      'Plan.md': '',
      'Into.md': '',
      'a/x/img/pic.png': '',
      'pic.png': '',
    })
    const text = 'see [o](../Other.md), [[Plan]] and [[Into]] ![](img/pic.png)'
    expect(await links.rebased(text, at('a/x/From.md'), at('Into.md'))).toBe(
      'see [o](a/Other.md), [[x/Plan]] and [[Into]] ![](a/x/img/pic.png)',
    )
    expect(await links.rebased(text, at('a/x/From.md'), at('a/x/Into.md'))).toBeNull()
  })
  test('a mention is a name or alias that stands as a word outside links and code, once a line', async () => {
    await space({
      'Plan.md': aka('Roadmap', 'Blueprint'),
      'Yes.md': 'the Plan is coming along',
      'Beside.md': 'the Plan and [[Plan B]]',
      'Alias.md': 'The Roadmap, also the Blueprint.',
      'Linked.md': 'see [[Plan]] and [[Plan B]] and [Plan](Other.md)',
      'Part.md': 'Planning ahead',
      'Code.md': 'the `Plan` key',
      'A.md': '',
      'Short.md': 'A is a letter',
    })
    const found = await links.unlinked(at('Plan.md'), ROOT)
    expect(found.map((one) => one.path).sort()).toEqual(['Alias.md', 'Beside.md', 'Yes.md'])
    expect(await links.unlinked(at('A.md'), ROOT)).toEqual([])
  })
  test('mentions of a note are found however many lines link to it, and however late in a long line', async () => {
    const long = `# Z\r\n${'some words '.repeat(40)}`
    await space({
      'Plan.md': '',
      'Links.md': 'see [[Plan]]\n'.repeat(900),
      'Y.md': `${long} and [[Plan B]]`,
      'Z.md': `${long} and the Plan`,
    })
    expect((await links.unlinked(at('Plan.md'), ROOT)).map((one) => one.path)).toEqual(['Z.md'])
  })
})

describe('a rename or a move leaves every link reaching what it reached', () => {
  const MOVES: [string, Disk, [string, string], Disk][] = [
    [
      'however the link was written',
      {
        'Plan.md': '# Plan',
        'One.md': 'see [[Plan]] and [[ Plan ]] now',
        'Two.md': 'and [the plan](Plan.md)',
        'Three.md': 'nothing here',
      },
      ['Plan.md', 'Roadmap.md'],
      { 'One.md': 'see [[Roadmap]] and [[ Roadmap ]] now', 'Two.md': 'and [the plan](Roadmap.md)' },
    ],
    [
      'to a website',
      { 'Docs.url': SITE, 'One.md': '[[Docs]], [[Docs.url]] and [d](Docs.url)' },
      ['Docs.url', 'Handbook.url'],
      { 'One.md': '[[Handbook]], [[Handbook.url]] and [d](Handbook.url)' },
    ],
    [
      'onto a name another folder holds',
      {
        'A/Plan.md': '',
        'B/Road.md': '',
        'B/x.md': '[[Plan]], [[Plan#Intro|the plan]], [[Plan#^b1]] and [p](../A/Plan.md)',
        'A/y.md': '[[Plan]]',
      },
      ['A/Plan.md', 'A/Road.md'],
      { 'B/x.md': '[[A/Road]], [[A/Road#Intro|the plan]], [[A/Road#^b1]] and [p](../A/Road.md)', 'A/y.md': '[[Road]]' },
    ],
    [
      'onto a name the top of the space holds',
      { 'Projects/Plan.md': '', 'Road.md': '', 'x.md': '[[Plan]]', 'Deep/Projects/Road.md': '' },
      ['Projects/Plan.md', 'Projects/Road.md'],
      { 'x.md': '[[Projects/Road]]' },
    ],
    [
      'at the top, onto a name a folder holds',
      {
        'Plan.md': '',
        'B/Road.md': '',
        'B/x.md': '[[Plan]], [[Plan#Intro|p]] and [p](../Plan.md)',
        'y.md': '[[Plan]]',
      },
      ['Plan.md', 'Road.md'],
      { 'B/x.md': '[[/Road]], [[/Road#Intro|p]] and [p](../Road.md)', 'y.md': '[[Road]]' },
    ],
    [
      'to the top, onto a name a folder holds',
      { 'A/Plan.md': '', 'B/Road.md': '', 'B/x.md': '[[Plan]]' },
      ['A/Plan.md', 'Road.md'],
      { 'B/x.md': '[[/Road]]' },
    ],
    [
      'where a nested folder beside the link ends in the same path',
      { 'A/Plan.md': '', 'X/A/Road.md': '', 'X/A/n.md': '[[A/Plan]] and [[Plan]]' },
      ['A/Plan.md', 'A/Road.md'],
      { 'X/A/n.md': '[[/A/Road]] and [[/A/Road]]' },
    ],
    [
      'written from the top, and it stays written so',
      { 'A/Plan.md': '', 'B/x.md': '[[/A/Plan]] and [x](/A/Plan.md)' },
      ['A/Plan.md', 'C/Road.md'],
      { 'B/x.md': '[[/C/Road]] and [x](/C/Road.md)' },
    ],
    [
      'to a picture, named by path, by name or from the top',
      {
        'files/pic.png': '',
        'dog.png': '',
        'journal/Mon.md': '![](../files/pic.png) ![](pic.png) ![](files/pic.png) ![[ pic.png ]] ![](../files/pic.png/)',
      },
      ['files/pic.png', 'files/dog.png'],
      {
        'journal/Mon.md':
          '![](../files/dog.png) ![](../files/dog.png) ![](../files/dog.png) ![[ files/dog.png ]] ![](../files/dog.png)',
      },
    ],
    [
      'through a folder, and only the links that spell the folder change',
      {
        'Projects/Plan.md': aka('The Goal'),
        'Projects/shot.png': '',
        'One.md': '[[Projects/Plan]] [p](Projects/Plan.md) ![](Projects/shot.png) [[The Goal]] [[plan]]',
        'Bare.md': '[[Plan]] and [p](Plan.md)',
        'Board.canvas': board('Projects/Plan.md', 'Projects/shot.png'),
      },
      ['Projects', 'Work'],
      {
        'One.md': '[[Work/Plan]] [p](Work/Plan.md) ![](Work/shot.png) [[The Goal]] [[plan]]',
        'Board.canvas': board('Work/Plan.md', 'Work/shot.png'),
      },
    ],
    [
      'out of a folder that moved deeper',
      {
        'Projects/Plan.md': '[o](../Other.md), [s](Sub.md), [t](./Sub.md) and [[Projects/Sub]]',
        'Projects/Sub.md': '',
        'Other.md': '',
      },
      ['Projects', 'Area/Projects'],
      { 'Area/Projects/Plan.md': '[o](../../Other.md), [s](Sub.md), [t](./Sub.md) and [[Projects/Sub]]' },
    ],
    [
      'out of a note that moved into a folder',
      { 'Plan.md': '![shot](assets/abc.png) [o](Other.md) [[Other]]', 'Other.md': '', 'assets/abc.png': '' },
      ['Plan.md', 'Projects/Plan.md'],
      { 'Projects/Plan.md': '![shot](../assets/abc.png) [o](../Other.md) [[Other]]' },
    ],
    [
      'out of a note that moved to the top',
      { 'Projects/Plan.md': '![shot](../assets/abc.png) [o](../Other.md)', 'Other.md': '', 'assets/abc.png': '' },
      ['Projects/Plan.md', 'Plan.md'],
      { 'Plan.md': '![shot](assets/abc.png) [o](Other.md)' },
    ],
    [
      'out of a note renamed where it is, which is not written at all',
      { 'Plan.md': '![shot](assets/abc.png) [o](Other.md)', 'Other.md': '', 'assets/abc.png': '' },
      ['Plan.md', 'Goal.md'],
      {},
    ],
    [
      'that still works as written, which is not written at all',
      { 'Plan.md': '', 'One.md': '[[Plan]]' },
      ['Plan.md', 'Y/Plan.md'],
      {},
    ],
    [
      'to a note that now has a nearer namesake',
      { 'Plan.md': '', 'Archive/Plan.md': '', 'Home.md': '[[Plan]]' },
      ['Plan.md', 'Projects/2026/Plan.md'],
      { 'Home.md': '[[2026/Plan]]' },
    ],
    [
      'into a folder that went past a namesake',
      { 'A/Plan.md': '', 'Z/Plan.md': '', 'One.md': '[[Plan]]' },
      ['A', 'Zz'],
      { 'One.md': '[[Zz/Plan]]' },
    ],
    [
      'out of a note that landed beside a namesake of what it links',
      {
        'Other.md': '',
        'X/Other.md': '',
        'Notes/Ideas.md': '',
        'X/Ideas.md': '',
        'Notes/Draft.md': '[[Ideas]] [[Other]]',
      },
      ['Notes/Draft.md', 'X/Draft.md'],
      { 'X/Draft.md': '[[Notes/Ideas]] [[/Other]]' },
    ],
    [
      'to the namesake of a note renamed beside it',
      { 'Plan.md': '', 'a/Draft.md': '', 'a/n.md': '[[Plan]]' },
      ['a/Draft.md', 'a/Plan.md'],
      { 'a/n.md': '[[/Plan]]' },
    ],
    [
      'to the namesake of a note moved beside it',
      { 'Plan.md': '', 'b/Plan.md': '', 'a/n.md': '[[Plan]] and [x](Plan.md)' },
      ['b/Plan.md', 'a/Plan.md'],
      { 'a/n.md': '[[/Plan]] and [x](../Plan.md)' },
    ],
    [
      'by name alone in markdown, past a namesake now nearer',
      { 'a/Road.md': '', 'c/Road.md': '', 'Draft.md': '[x](Road.md) and [[Road]]' },
      ['a', 'Archive/z'],
      { 'Draft.md': '[x](Archive/z/Road.md) and [[z/Road]]' },
    ],
    [
      'by an alias, which stays as written',
      { 'Plan.md': aka('The Goal'), 'One.md': '[[Plan]] [[The Goal]]' },
      ['Plan.md', 'Roadmap.md'],
      { 'One.md': '[[Roadmap]] [[The Goal]]' },
    ],
    [
      'by an alias another note now has for its name',
      {
        'People/Robert.md': aka('Bob'),
        'Draft.md': '',
        'x.md': '[[Bob]] and [[Bob#Intro]] and ![[Bob]]\n| [[Bob]] |',
      },
      ['Draft.md', 'Bob.md'],
      { 'x.md': '[[Robert|Bob]] and [[Robert#Intro|Bob]] and ![[Robert]]\n| [[Robert\\|Bob]] |' },
    ],
    [
      'to a note that answers to its old name, where a namesake would take it',
      { 'People/Bob.md': aka('Bob'), 'Old/Bob.md': '', 'People/x.md': '[[Bob]] and [[Bob#H]]' },
      ['People/Bob.md', 'People/Robert.md'],
      { 'People/x.md': '[[Robert]] and [[Robert#H]]' },
    ],
    [
      'to a note that answers to its old name, where a nearer alias would take it',
      { 'Plan.md': aka('Plan'), 'a/Notes.md': aka('Plan'), 'a/x.md': '[[Plan]]' },
      ['Plan.md', 'Roadmap.md'],
      { 'a/x.md': '[[Roadmap]]' },
    ],
    [
      'by an alias another note brings nearer',
      { 'People/Robert.md': aka('Bob'), 'Zoo/Bobby.md': aka('Bob'), 'Team/x.md': '[[Bob]] and [[Bob|]]' },
      ['Zoo/Bobby.md', 'Team/Bobby.md'],
      { 'Team/x.md': '[[Robert|Bob]] and [[Robert|Bob]]' },
    ],
    [
      'by an alias two notes share, when its own moves away',
      { 'A/X.md': aka('Bob'), 'B/Y.md': aka('Bob'), 'A/n.md': '[[Bob]]' },
      ['A/X.md', 'C/X.md'],
      { 'A/n.md': '[[X|Bob]]' },
    ],
    [
      'to nothing, which is left as written',
      { 'Archive/Plan.md': '', 'Notes/Day/x.md': '[p](./Plan.md) [q](../Plan.md) [r](/Plan.md)' },
      ['Archive/Plan.md', 'Archive/Strategy.md'],
      {},
    ],
    [
      'on a canvas or a page, in file cards and text cards',
      {
        'Plan.md': '',
        'Board.canvas': board('Plan.md', 'see [[Plan]]', 'see [[Other]]'),
        'x/Book.pages': board('see [[Plan]]'),
      },
      ['Plan.md', 'Road "x".md'],
      {
        'Board.canvas': board('Road "x".md', 'see [[Road "x"]]', 'see [[Other]]'),
        'x/Book.pages': board('see [[Road "x"]]'),
      },
    ],
    [
      'on a canvas in a folder, whose file cards name their file from the top',
      { 'Plan.md': '', 'x/Plan.md': '', 'x/Board.canvas': board('Plan.md', 'see [[Plan]]') },
      ['x/Plan.md', 'x/Road.md'],
      { 'x/Board.canvas': board('Plan.md', 'see [[Road]]') },
    ],
  ]
  const goals = () =>
    Object.fromEntries(links.held().map((one) => [one.path, links.outgoing(at(one.path)).map((link) => link.to)]))
  test.each(MOVES)('%s', async (_name, before, [was, now], after) => {
    await space(before)
    const reached = goals()
    const moved = carrier(was, now)
    expect(await move(was, now)).toBe(Object.keys(after).length)
    const folder = !was.includes('.')
    await links.notesMoved(at(was), at(now), folder)
    expect(disk).toEqual({
      ...Object.fromEntries(Object.entries(before).map(([one, text]) => [moved(one), text])),
      ...after,
    })
    expect([written.sort(), snapshots.sort()]).toEqual([Object.keys(after).sort(), Object.keys(after).sort()])
    expect(goals()).toEqual(
      Object.fromEntries(
        Object.entries(reached).map(([one, to]) => [moved(one), to.map((goal) => goal && moved(goal))]),
      ),
    )
    await asReadAnew()
    await move(now, was)
    await links.notesMoved(at(now), at(was), folder)
    expect(goals()).toEqual(reached)
  })
  test('a note that cannot be written keeps its link, and the rest are rewritten and told of', async () => {
    await space({ 'Plan.md': '', 'Locked.md': '[[Plan]]', 'One.md': '[[Plan]]' })
    odd.unwritable.add('Locked.md')
    const wrote: { path: string; before: string; after: string }[] = []
    rename('Plan.md', 'Road.md')
    expect(
      await links.retarget([{ from: at('Plan.md'), to: at('Road.md') }], ROOT, () => null, { moved: true, wrote }),
    ).toBe(1)
    expect(disk).toMatchObject({ 'Locked.md': '[[Plan]]', 'One.md': '[[Road]]' })
    expect(wrote).toEqual([{ path: at('One.md'), before: '[[Plan]]', after: '[[Road]]' }])
  })
  test.each([
    ['Plan.md', 'Roadmap.md', 'see [[Plan]]', 'see [[Roadmap]]'],
    ['ideas', 'later', 'see [[ideas/Plan]]', 'see [[later/Plan]]'],
  ])('%s renamed while the space is being read, or before it is', async (was, now, before, after) => {
    const start = { 'Plan.md': '', 'ideas/Plan.md': '', 'One.md': before }
    for (const late of [false, true]) {
      disk = { ...start }
      if (late) rename(was, now)
      const land = await reading()
      if (!late) rename(was, now)
      const renamed = links.retarget([{ from: at(was), to: at(now) }], ROOT, () => null, { moved: true })
      await land()
      expect([await renamed, disk['One.md']]).toEqual([1, after])
    }
    disk = { ...start }
    rename(was, now)
    const early = spaceLinks()
    const reached = vi.spyOn(startup, 'reached').mockReturnValue(false)
    void early.build(ROOT)
    expect(await early.retarget([{ from: at(was), to: at(now) }], ROOT, () => null, { moved: true })).toBe(1)
    reached.mockRestore()
    expect(disk['One.md']).toBe(after)
  })
  test('notes saved while a folder rename is rewriting the space keep what was saved', async () => {
    await space({ 'Journal/A.md': '', 'Foo.md': '', 'T0.md': '[[Journal/A]]', 'T1.md': '[[Journal/A]]' })
    afterWrite = (path) => {
      if (path === 'T0.md') save('T1.md', '[[Journal/A]] more')
      if (path === 'T1.md') save('T0.md', '[[Diary/A]] [[Foo]]')
    }
    await move('Journal', 'Diary')
    await links.notesMoved(at('Journal'), at('Diary'), true)
    expect(disk).toMatchObject({ 'T0.md': '[[Diary/A]] [[Foo]]', 'T1.md': '[[Diary/A]] more' })
    await asReadAnew()
  })
  test('notes the index never heard of are rewritten from the disk, by one read of the space', async () => {
    await space({ 'Projects/Plan.md': '', 'Projects/Gone.md': '[[Other]]', 'Other.md': '' })
    disk = {
      'Projects/Plan.md': '[o](../Other.md)',
      'Projects/New.md': '[o](../Other.md)',
      'Other.md': '[n](Projects/New.md) and [[Projects/New]]',
    }
    await move('Projects', 'Area/Work')
    expect([count.listings, count.scans]).toEqual([1, 0])
    expect(disk).toEqual({
      'Area/Work/Plan.md': '[o](../../Other.md)',
      'Area/Work/New.md': '[o](../../Other.md)',
      'Other.md': '[n](Area/Work/New.md) and [[Area/Work/New]]',
    })
    await links.notesMoved(at('Projects'), at('Area/Work'), true)
    await asReadAnew()
  })
  test('a note merged into another takes its links along, and what is saved or deleted meanwhile stands', async () => {
    const heard = { 'Idea.md': '', 'Plan.md': '', 'Told.md': '', 'Unheard.md': '', 'Gone.md': '[[Idea]]' }
    await space(heard)
    unlisted = true
    disk = { ...heard, 'Plan.md': 'own [[Idea]]', 'Told.md': '[[Idea]]', 'Unheard.md': '[[Idea]]' }
    let go: () => void = () => undefined
    let taken: () => void = () => undefined
    const asked = new Promise<void>((done) => (taken = done))
    gates.push({ gate: new Promise<void>((done) => (go = done)), taken })
    const merged = links.retarget([{ from: at('Idea.md'), to: at('Plan.md') }], ROOT)
    await asked
    save('Told.md', 'saved')
    remove('Gone.md')
    links.noteGone(at('Gone.md'))
    go()
    await merged
    expect(disk).toEqual({
      'Idea.md': '',
      'Plan.md': 'own [[Plan]]',
      'Told.md': 'saved',
      'Unheard.md': '[[Plan]]',
    })
    expect([from('Plan.md'), from('Idea.md')]).toEqual([['Unheard.md'], []])
  })
  test('held to some notes, it reads and rewrites only those', async () => {
    await space({ 'Idea.md': '', 'Plan.md': '', 'Kept.md': '', 'Left.md': '' })
    disk = { ...disk, 'Kept.md': '[[Idea]]', 'Left.md': '[[Idea]]' }
    await links.retarget([{ from: at('Idea.md'), to: at('Plan.md') }], ROOT, () => null, { only: [at('Kept.md')] })
    expect([disk['Kept.md'], disk['Left.md'], count.scans]).toEqual(['[[Plan]]', '[[Idea]]', 0])
  })
})

describe('the index says what a fresh read of the space says', () => {
  const START: Disk = {
    'Plan.md': '# Plan',
    'One.md': 'see [[Plan]] #work',
    'Papers/Notes.md': '# Notes',
    'Papers/report.pdf': '',
    'Docs.url': SITE,
    'Draft.txt': '',
    'See.md': '[[Notes]] [[report.pdf]] [[Docs]] [[Docs.url]] [[Draft]] [[Uno]] [[Two]]',
    '.hidden.md': 'call about [[Plan]] #idea',
    '.drafts/Two.md': 'see [[Plan]]',
    '.drafts/picture.png': '',
  }
  const gone = (path: string) => {
    remove(path)
    links.noteGone(at(path))
  }
  const back = (path: string, folder: boolean) => {
    gone(path)
    for (const [one, text] of Object.entries(START)) if (one === path || one.startsWith(`${path}/`)) disk[one] = text
    return links.cameBack(at(path), folder)
  }
  const follow = (was: string, now: string, kind: 'file' | 'folder') => {
    rename(was, now)
    return links.follow({ op: 'moved', from: at(was), to: at(now), kind, root: ROOT })
  }
  const relocated = (was: string, now: string) => {
    rename(was, now)
    return links.notesMoved(at(was), at(now), !was.includes('.'))
  }
  const put = (path: string) => {
    disk[path] = ''
    return path
  }
  const DONE: [string, () => unknown][] = [
    ['a note is saved', () => save('One.md', '---\nicon: anchor\naliases: [Uno]\n---\n[[See]] #later/on ^b1')],
    ['a note is made', () => save('Two.md', '[[Plan]]')],
    ['a website is written', () => save('Site.url', SITE)],
    ['a canvas is written', () => save('Board.canvas', board('Plan.md'))],
    ['a file is put beside the notes', () => links.fileAdded([put('talk.webm')])],
    ['a note is deleted', () => gone('One.md')],
    ['a folder is deleted', () => gone('Papers')],
    ['a note is moved', () => relocated('One.md', 'deep/Uno.md')],
    ['a folder is moved', () => relocated('Papers', 'Archive')],
    ['a note is moved under a hidden name', () => relocated('One.md', '.o/One.md')],
    ['a hidden note is saved', () => save('.new.md', '[[Plan]] #no')],
    ['a hidden canvas is saved', () => save('.b.canvas', board())],
    ['a hidden file is written', () => links.fileWritten(ROOT, put('.cache/p.png'))],
    ['a note comes out from under a hidden name', () => follow('.hidden.md', 'Inbox.md', 'file')],
    ['a folder comes out from under a hidden name', () => follow('.drafts', 'Drafts', 'folder')],
    ['a file becomes a note by its ending', () => follow('Draft.txt', 'Draft.md', 'file')],
    ['a note stops being one by its ending', () => follow('One.md', 'One.txt', 'file')],
    ['a deleted note is put back', () => back('One.md', false)],
    ['a deleted website is put back', () => back('Docs.url', false)],
    ['a deleted file is put back', () => back('Papers/report.pdf', false)],
    ['a deleted folder is put back', () => back('Papers', true)],
  ]
  test.each(DONE)('once %s, and also while the space is still being read', async (_name, act) => {
    await space(START)
    await act()
    await asReadAnew()
    links.clear()
    disk = { ...START }
    const land = await reading()
    expect(links.scanning).toBe(true)
    await act()
    await land()
    await asReadAnew()
  })
  const same: Stamp = { size: 10, mtime: 5000, ctime: 1 }
  const CHANGED: [string, () => void, () => void, number, number][] = [
    ['edited', () => undefined, () => (disk['One.md'] = 'now [[See]]'), 1, 0],
    ['made', () => undefined, () => (disk['New.md'] = '[[Plan]]'), 1, 0],
    ['removed', () => undefined, () => remove('One.md'), 0, 0],
    ['saved by the app', () => undefined, () => save('One.md', 'now [[See]]'), 1, 0],
    [
      'edited to the same size in one tick, with a new mark',
      () => stamped.set('One.md', { ...same, mark: 'one' }),
      () => (stamped.set('One.md', { ...same, mark: 'two' }), (disk['One.md'] = 'see [[See.]] #work')),
      1,
      0,
    ],
    ['with no mark', () => stamped.set('One.md', same), () => undefined, 1, 0],
    ['that the listing passes by', () => odd.passedBy.add('One.md'), () => undefined, 1, 0],
    [
      'in a folder that cannot be read now',
      () => (odd.passedBy.add('One.md'), odd.unopened.add('One.md')),
      () => undefined,
      0,
      0,
    ],
    ['in a space that will not list', () => (unlisted = true), () => (disk['One.md'] = 'now [[See]]'), 0, 1],
  ]
  test.each(CHANGED)(
    'once it catches up with a note %s, and catching up again moves nothing',
    async (_name, before, change, reads, scans) => {
      before()
      await space(START)
      change()
      await links.catchUp(ROOT)
      expect([count.reads, count.scans]).toEqual([reads, scans])
      await asReadAnew()
      const { version } = links
      await links.catchUp(ROOT)
      expect(links.version).toBe(version)
    },
  )
  test('words told with how their file stands change nothing only while the note was read from it as it stands', async () => {
    const held = { size: 3, mtime: 5000, mark: 'one' }
    const owned: string[] = []
    links.hearOwn((_root, note) => owned.push(...note.tags))
    for (const [seen, words, changes] of [
      [held, '#a\n', false],
      [held, '#b\n', true],
      [{ ...held, size: 4 }, '#a\n', true],
      [{ ...held, mtime: 5001 }, '#a\n', true],
      [{ ...held, mark: 'two' }, '#a\n', true],
      [{ size: 3, mtime: 5000 }, '#a\n', false],
      [{ size: 3, mtime: 5000 }, '#b\n', true],
      [undefined, '#a\n', true],
    ] as const) {
      stamped.set('One.md', { ...held, ctime: 1 })
      await space({ 'One.md': '#a\n' })
      const { version } = links
      links.noteSaved(at('One.md'), words, 'here', undefined, seen)
      expect([seen, links.version !== version, owned.splice(0)]).toEqual([seen, changes, [words.slice(1, 2)]])
    }
  })
  test('a time the index guessed for its own words is never the time of a file, nor its creation', async () => {
    const [held, disks] = [{ size: 4, mtime: 5000, mark: 'one' }, () => links.held()[0]?.stamp?.ctime]
    await space({ 'One.md': '#a\n' })
    stamped.set('One.md', { ...held, ctime: 7 })
    const clock = vi.spyOn(Date, 'now').mockReturnValue(5000)
    links.noteSaved(at('One.md'), 'one\n', 'here')
    const { version } = links
    links.noteSaved(at('One.md'), 'two\n', 'here', undefined, held)
    clock.mockRestore()
    expect([links.version > version, disks()]).toEqual([true, 1])
    disk['One.md'] = 'two\n'
    await links.catchUp(ROOT)
    expect(disks()).toBe(7)
  })
  test('a note away and back while the index catches up stays in it, though it stands as it did', async () => {
    await space({ 'One.md': '#a\n', 'Slow.md': '#b\n', 'To.md': '[[One]]\n' })
    const seen = stampOf('One.md')
    remove('One.md')
    disk['Slow.md'] = '#c more\n'
    let go: () => void = () => undefined
    slow = new Promise((done) => (go = done))
    const caught = links.catchUp(ROOT)
    await vi.waitFor(() => expect(count.reads).toBe(1))
    disk['One.md'] = '#a\n'
    links.noteSaved(at('One.md'), '#a\n', 'here', undefined, seen)
    go()
    await caught
    slow = null
    expect([links.held().length, links.outgoing(at('To.md')).map((one) => one.to)]).toEqual([3, ['One.md']])
  })
  test('a note edited outside its links to the same size in one tick is new to who draws it, by its mark', async () => {
    stamped.set('One.md', { ...same, mark: 'one' })
    await space({ 'One.md': 'some words' })
    const { version } = links
    stamped.set('One.md', { ...same, mark: 'two' })
    disk['One.md'] = 'more words'
    await links.catchUp(ROOT)
    expect(links.version).toBeGreaterThan(version)
  })
  test('a note that will not read joins by name, and is asked for again only if it could not be opened', async () => {
    await space({ 'X.md': '', 'A.md': '[[Huge]] [[Late]]' })
    disk = { ...disk, 'Huge.md': '[[X]]', 'Late.md': '[[X]]' }
    odd.unreadable.add('Huge.md')
    odd.unopened.add('Late.md')
    await links.catchUp(ROOT)
    expect(links.outgoing(at('A.md')).map((one) => one.to)).toEqual(['Huge.md', 'Late.md'])
    odd.unopened.clear()
    await links.catchUp(ROOT)
    expect([count.tries, from('X.md')]).toEqual([1, ['Late.md']])
  })
  test('a name changed only in its case while nothing told of it is the name the folder lists (lxorb/orden-issues#3192)', async () => {
    answeredCase(ROOT, true)
    onTestFinished(() => answeredCase(ROOT, null))
    await space({ 'One.md': 'words', 'Shot.png': '' })
    rename('One.md', 'one.md')
    rename('Shot.png', 'shot.png')
    stamped.set('one.md', { size: 5, mtime: 1, ctime: 1, mark: 'moved' })
    await links.catchUp(ROOT)
    const { notes, files } = links.index(HERE)
    expect([notes.map((one) => one.path), files]).toEqual([['one.md'], ['shot.png']])
  })
  test('any number of catch-ups asked while one runs are one more', async () => {
    await space({ 'X.md': '', 'A.md': '' })
    disk['A.md'] = '[[X]]'
    let go: () => void = () => undefined
    listing = new Promise<void>((done) => (go = done))
    const asked = [links.catchUp(ROOT), links.catchUp(ROOT), links.catchUp(ROOT)]
    await vi.waitFor(() => expect(count.listings).toBe(1))
    go()
    await Promise.all(asked)
    expect([count.listings, from('X.md')]).toEqual([2, ['A.md']])
  })
  test('of the space that is open: one left behind, read again or closed gives nothing', async () => {
    const paths = () => links.index(HERE).notes.map((one) => one.path)
    await space({ 'Old.md': '' })
    others = { '/one': { 'Theirs.md': '' }, '/two': { 'Mine.md': '' } }
    links.canvasRead(at('Board.canvas'), board())
    const first = await reading('/one')
    expect(paths()).toEqual([])
    const second = await reading('/two')
    let waited = false
    void links.scanned().then(() => (waited = true))
    await first()
    await Promise.resolve()
    expect([waited, links.scanning]).toEqual([false, true])
    await second()
    await links.scanned()
    expect([waited, links.scanning, links.rootOf(), paths()]).toEqual([true, false, '/two', ['Mine.md']])
    const stale = await reading('/two')
    links.clear()
    others['/two'] = { 'New.md': '' }
    const again = await reading('/two')
    await stale()
    await again()
    expect(paths()).toEqual(['New.md'])
    const closed = await reading('/two')
    links.clear()
    await closed()
    expect([links.rootOf(), links.scanning, paths()]).toEqual([null, false, []])
  })
})

describe('what the app reads off the index', () => {
  test('the icon a note wears and the address and mark of a website', async () => {
    await space({ 'ideas/Plan.md': '---\nicon: rocket\n---\n', 'Emoji.md': '---\nicon: 🚀\n---\n', 'Docs.url': SITE })
    const paths = [at('ideas/Plan.md'), 'ideas/Plan.md', at('Emoji.md'), at('Docs.url'), '/elsewhere/ideas/Plan.md']
    expect(paths.map((one) => links.iconOf(one))).toEqual(['rocket', 'rocket', '🚀', null, null])
    expect(links.shortcutOf(at('Docs.url'))).toBe('https://svelte.dev/')
    expect(links.faviconOf(at('Docs.url'))).toBe('https://svelte.dev/icon.png')
  })
  test('the tags, each with the notes under it, the same list for the editor, with no note read', async () => {
    await space({
      'Plan.md': '---\ntags: [work/orden]\n---\n#work/lab #work #Work\n',
      'Ink.md': '#paper\n',
      'One.md': '#work\n',
    })
    expect(links.spaceTags).toEqual([
      { tag: 'work', notes: 2 },
      { tag: 'paper', notes: 1 },
      { tag: 'work/lab', notes: 1 },
      { tag: 'work/orden', notes: 1 },
    ])
    expect([links.index(at('Plan.md')).tags, count.reads]).toEqual([links.spaceTags, 0])
  })
  test('the words of an embedded note, fresh after a save, with HTML drawn only from trusted notes', async () => {
    await space({ 'Plan.md': '<b>mine</b>', 'Shared/Theirs.md': '<form>x</form>', 'notes.txt': '# raw' })
    odd.theirs.add(at('Shared/Theirs.md'))
    const embed = (name: string) => links.embedNote(name, at('Today.md'))
    expect(await embed('Plan')).toEqual({ text: '<b>mine</b>', escapeHtml: false, path: at('Plan.md') })
    expect(await embed('Theirs')).toMatchObject({ text: '<form>x</form>', escapeHtml: true })
    expect([await embed('Missing'), await embed('notes.txt')]).toEqual([null, null])
    save('Plan.md', 'changed')
    expect(await links.index(HERE).read('Plan.md')).toBe('changed')
  })
  test('the blocks that hold some words, with the names they carry, in notes the space does not leave out', async () => {
    await space({
      'Plan.md': '# Plan\n\nthe second half of it ^a1b2c3\n',
      'archive/Old.md': 'the second half of that\n',
      'Docs.url': `${SITE}Title=second half\r\n`,
    })
    const { workspace } = await import('../src/lib/workspace/src/api')
    const left = vi.spyOn(workspace.excluded, 'of').mockReturnValue(['archive'])
    expect(await links.searchBlocks('second half', 10)).toEqual([
      { path: 'Plan.md', line: 2, text: 'the second half of it', id: 'a1b2c3' },
    ])
    expect(await links.searchBlocks('a', 10)).toEqual([])
    left.mockRestore()
  })
  test('nothing of a note that is protected and shut, until it opens', async () => {
    let shut = true
    links.lockedAt = (path) => shut && path === at('Secret.md')
    links.locksSeen = () => `${shut}`
    try {
      await space({
        'Secret.md': `${aka('Hidden name')}# Diagnosis\n\nline ^mark #private [[Plan]]`,
        'Plan.md': '# Plan\n\n#shared [[Secret]]',
      })
      const shown = async () => ({
        ref: links.index(at('Plan.md')).notes.find((one) => one.path === 'Secret.md'),
        read: await links.index(at('Plan.md')).read('Secret.md'),
        embed: (await links.embedNote('Secret', at('Plan.md')))?.path,
        links: [from('Plan.md'), links.outgoing(at('Secret.md')).length],
        tags: links.spaceTags.map((one) => one.tag),
        both: spaceGraph.of(false).edges.map((one) => one.both),
      })
      expect(await shown()).toMatchObject({
        ref: { headings: [], blocks: [], aliases: [] },
        read: null,
        embed: undefined,
        links: [[], 0],
        tags: ['shared'],
        both: [false],
      })
      shut = false
      expect(await shown()).toMatchObject({
        read: disk['Secret.md'],
        embed: at('Secret.md'),
        links: [['Secret.md'], 1],
      })
    } finally {
      links.lockedAt = () => false
      links.locksSeen = () => ''
    }
  })
})

describe('naming a block of another note', () => {
  test.each([
    ['\n', 'a line of its own'],
    ['\r\n', 'a line of its own'],
  ])('writes an unused name after the block and answers with it, line endings (%j) kept', async (end, words) => {
    const text = ['one ^aaaaaa', '', words, 'more', '', 'another', ''].join(end)
    await space({ 'Plan.md': text })
    const id = await links.nameBlock('Plan.md', 2, at('Note.md'))
    expect(id).toMatch(/^(?!aaaaaa)[a-z0-9]{6}$/)
    expect(disk['Plan.md']).toBe(text.replace(`more${end}`, `more ^${id ?? ''}${end}`))
    expect(snapshots).toEqual(['Plan.md'])
    expect(await links.nameBlock('Plan.md', 0, at('Note.md'))).toBe('aaaaaa')
    expect(written).toEqual(['Plan.md'])
  })
  test('names nothing in a file that is not a note or a note that may only be read', async () => {
    await space({ 'Docs.url': SITE, 'Plan.md': 'a line\n' })
    odd.readOnly.add(at('Plan.md'))
    expect([await links.nameBlock('Docs.url', 1, ROOT), await links.nameBlock('Plan.md', 0, ROOT)]).toEqual([
      null,
      null,
    ])
    expect([written, snapshots]).toEqual([[], []])
  })
})

test('a link rewritten or a block named while another window writes the note keeps what that window wrote', async () => {
  const locks = fakeLocks()
  vi.stubGlobal('navigator', { locks })
  onTestFinished(() => void vi.unstubAllGlobals())
  for (const work of [
    () => links.retarget([{ from: at('Target.md'), to: at('Renamed.md') }], ROOT),
    () => links.nameBlock('Hub.md', 0, at('Target.md')),
  ]) {
    await space({ 'Hub.md': 'see [[Target]]\n', 'Target.md': '' })
    let letGo: () => void = () => undefined
    void locks.request(`orden:file:${at('Hub.md')}`, () => new Promise<void>((go) => (letGo = go)))
    const working = work()
    await vi.waitFor(async () => expect((await locks.query()).pending).toHaveLength(1))
    disk['Hub.md'] = 'see [[Target]]\n\nWORDS OF THE OTHER\n'
    letGo()
    await working
    expect(disk['Hub.md']).toMatch(/^see (\[\[Renamed\]\]|\[\[Target\]\] \^\w{6})\n\nWORDS OF THE OTHER\n$/)
  }
})
