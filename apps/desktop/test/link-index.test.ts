import { beforeEach, describe, expect, test, vi } from 'vitest'
import { shownName } from '@orden/markdown/note-name'
import { scanNote } from '@orden/scan/note'
import type { Hit } from '@orden/scan/search/match'
import type { Query } from '@orden/scan/search/query'
import { withLook } from './look'

const ROOT = '/space'
let notes: Record<string, string> = {}
let files: string[] = []
let written: string[] = []
let reads = 0
let scansAsked = 0
let afterWrite: ((relative: string) => void) | null = null
let snapshots: string[] = []
const unwritable = new Set<string>()
const holding = new Map<string, { rows: unknown; gate: Promise<void>; taken: () => void }[]>()
const stringOf = (args: Record<string, unknown> | undefined, name: string) => {
  const value = args?.[name]
  return typeof value === 'string' ? value : ''
}
function stampOf(text: string) {
  let mtime = 7
  for (let at = 0; at < text.length; at++) mtime = (mtime * 31 + text.charCodeAt(at)) >>> 0
  return { size: text.length, mtime, ctime: 1, mark: `${text.length}:${mtime}` }
}
let listings = 0
let unlisted = false
let listing: Promise<void> | null = null
const stamped = new Map<string, { size: number; mtime: number; ctime: number; mark?: string }>()
const passedBy = new Set<string>()
const unreadable = new Set<string>()
const unopened = new Set<string>()
let rustShaped = false
let tries = 0
vi.mock('../src/lib/crate/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/crate/src/api')>()),
  scanSpace: async (root: string) => {
    listings += 1
    if (unlisted) throw new Error('the space would not list')
    const rows = [
      ...Object.entries(notes)
        .filter(([one]) => !passedBy.has(one))
        .map(([one, text]) => ({ path: `${root}/${one}`, dir: false, ...(stamped.get(one) ?? stampOf(text)) })),
      ...files.map((one) => ({ path: `${root}/${one}`, dir: false, size: 1, mtime: 1 })),
    ]
    await listing
    return rows.map((one) => ({ ...one, id: null }))
  },
}))
vi.mock('../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/platform/src/tauri')>()),
  invoke: withLook(async (command: string, args?: Record<string, unknown>) => {
    const path = stringOf(args, 'path')
    switch (command) {
      case 'scan_links': {
        scansAsked += 1
        const scan = holding.get(stringOf(args, 'root'))?.shift()
        if (!scan) {
          const root = stringOf(args, 'root')
          const folder = root.startsWith(`${ROOT}/`) ? `${root.slice(ROOT.length + 1)}/` : ''
          const inside = (one: string) => one.startsWith(folder)
          const own = (one: string) => one.slice(folder.length)
          return {
            notes: Object.entries(notes)
              .filter(([one]) => inside(one))
              .map(([one, content]) => {
                const note = { ...scanNote(own(one), content), stamp: stamped.get(one) ?? stampOf(content) }
                return rustShaped
                  ? Object.fromEntries(Object.entries({ ...note, front: null, tasks: [] }).reverse())
                  : note
              }),
            files: files.filter(inside).map(own),
          }
        }
        scan.taken()
        await scan.gate
        return scan.rows
      }
      case 'read_note': {
        const relative = path.slice(ROOT.length + 1)
        const doc = notes[relative]
        if (unreadable.has(relative)) tries += 1
        if (doc === undefined || unreadable.has(relative) || unopened.has(relative)) {
          throw new Error(`no such note: ${path}`)
        }
        reads += 1
        return doc
      }
      case 'file_there': {
        const relative = path.slice(ROOT.length + 1)
        return unreadable.has(relative) ? `opened ${relative}` : unopened.has(relative)
      }
      case 'write_note': {
        const relative = path.slice(ROOT.length + 1)
        if (unwritable.has(relative)) throw new Error(`permission denied: ${path}`)
        notes[relative] = stringOf(args, 'content')
        written.push(relative)
        afterWrite?.(relative)
        return undefined
      }
      case 'snapshot_note':
        snapshots.push(path.slice(ROOT.length + 1))
        return undefined
      default:
        return undefined
    }
  }),
}))
const readOnly = new Set<string>()
const theirs = new Set<string>()
vi.mock('../src/lib/sharing/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/sharing/src/sharing.svelte')>()),
  canWriteAt: (path: string) => ![...readOnly].some((root) => path.startsWith(`${root}/`)),
  trustsHtmlAt: (path: string | null) => path === null || !theirs.has(path),
}))
vi.mock('../src/lib/search/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/search/src/api')>()),
  searchSpace: async (
    _root: string,
    query: Query,
    _terms: string[],
    limit: number,
    onFound: (found: { hits: Hit[]; loose: Hit[] }) => void,
    excluded: readonly string[] = [],
  ) => {
    const { Matcher } = await import('@orden/scan/search/match')
    const matcher = new Matcher(query)
    const hits: Hit[] = []
    for (const [one, content] of Object.entries(notes)) {
      if (excluded.some((left) => one === left || one.startsWith(`${left}/`))) continue
      hits.push(
        ...matcher.hits(
          {
            path: `${ROOT}/${one}`,
            relative: one,
            name: one.split('/').pop() ?? one,
            body: content,
          },
          limit,
        ),
      )
    }
    onFound({ hits, loose: [] })
  },
}))
const { links, notePicture, serveLinks } = await import('../src/lib/link-index/src/api')
serveLinks({ search: (await import('../src/lib/search/src/api')).searchSpace })
const { startup } = await import('../src/lib/launch/src/api')
void startup.shown()
async function space(contents: Record<string, string>, others: string[] = []) {
  notes = { ...contents }
  files = [...others]
  written = []
  snapshots = []
  reads = 0
  await links.build(ROOT)
}
async function opening(
  contents: Record<string, string>,
  root = ROOT,
  others: string[] = [],
): Promise<{ land: () => Promise<void> }> {
  if (root === ROOT) {
    notes = { ...contents }
    files = [...others]
    written = []
    snapshots = []
    reads = 0
  }
  let go: () => void = () => undefined
  let taken: () => void = () => undefined
  const gate = new Promise<void>((done) => (go = done))
  const asked = new Promise<void>((done) => (taken = done))
  const queue = holding.get(root) ?? []
  queue.push({
    rows: {
      notes: Object.entries(contents).map(([one, content]) => scanNote(one, content)),
      files: [...others],
    },
    gate,
    taken,
  })
  holding.set(root, queue)
  const scanned = links.build(root)
  await asked
  return {
    land: async () => {
      go()
      await scanned
    },
  }
}
const at = (relative: string) => `${ROOT}/${relative}`
function renamed(from: string, to: string) {
  const { [from]: words = '', ...rest } = notes
  notes = { ...rest, [to]: words }
  files = files.map((one) => (one === from ? to : one))
}
function listed(): () => void {
  let go: () => void = () => undefined
  listings = 0
  listing = new Promise<void>((done) => (go = done))
  return go
}
beforeEach(() => {
  links.clear()
  holding.clear()
  unlisted = false
  listing = null
  stamped.clear()
  passedBy.clear()
  unreadable.clear()
  unopened.clear()
  rustShaped = false
})
describe('backlinks', () => {
  test('find every note that points here, whichever way it was written', async () => {
    await space({
      'Plan.md': '# Plan',
      'One.md': 'see [[Plan]] for more',
      'Two.md': 'see [the plan](Plan.md)',
      'Three.md': 'nothing to do with it',
    })
    expect(links.backlinks(at('Plan.md')).map((one) => one.name)).toEqual(['One.md', 'Two.md'])
  })
  test('name a note the one way every other list names it', async () => {
    await space({
      'Plan.md': '# Plan',
      'a.canvas.md': 'see [[Plan]]',
      'NOTE.MD': 'see [[Plan]]',
    })
    const shown = links.backlinks(at('Plan.md')).map((one) => shownName(one.name))
    expect(shown).toEqual(['a.canvas', 'NOTE'])
  })
  test('carry the line and the words around it', async () => {
    await space({ 'Plan.md': '# Plan', 'One.md': 'first\nsee [[Plan]] here' })
    expect(links.backlinks(at('Plan.md'))[0]).toMatchObject({
      path: 'One.md',
      line: 1,
      text: 'see [[Plan]] here',
    })
  })
  test('do not count a link that resolves to a different note of the same name', async () => {
    await space({
      'Plan.md': 'the one at the top',
      'ideas/Plan.md': 'the one in the folder',
      'ideas/One.md': 'see [[Plan]]',
    })
    expect(links.backlinks(at('ideas/Plan.md')).map((one) => one.path)).toEqual(['ideas/One.md'])
    expect(links.backlinks(at('Plan.md'))).toEqual([])
  })
  test.each(['Ideas.canvas', 'Report.pdf', 'Site.url'])(
    'a wikilink that keeps the .md of a note named %s.md reaches it',
    async (name) => {
      await space({ [`${name}.md`]: '# It', 'One.md': `see [[${name}.md]]` })
      expect(links.backlinks(at(`${name}.md`)).map((one) => one.path)).toEqual(['One.md'])
    },
  )
  test('a rename tells what each note it rewrote said before and after', async () => {
    await space({ 'Plan.md': '# Plan', 'One.md': 'see [[Plan]]' })
    const wrote: { path: string; before: string; after: string }[] = []
    await links.retarget(at('Plan.md'), at('Road.md'), ROOT, () => null, { wrote })
    expect(wrote).toEqual([{ path: at('One.md'), before: 'see [[Plan]]', after: 'see [[Road]]' }])
  })
  test('words moved to a note in another folder are relinked to reach what they reached', async () => {
    await space(
      {
        'a/x/From.md': 'see [o](../Other.md) and [[Plan]]',
        'a/Other.md': '# Other',
        'a/x/Plan.md': '# Near plan',
        'Plan.md': '# Top plan',
        'Into.md': '# Into',
      },
      ['a/x/img/pic.png', 'pic.png'],
    )
    const text = 'see [o](../Other.md), [[Plan]] and [[Into]] ![](img/pic.png)'
    expect(await links.rebased(text, at('a/x/From.md'), at('Into.md'))).toBe(
      'see [o](a/Other.md), [[x/Plan]] and [[Into]] ![](a/x/img/pic.png)',
    )
    expect(await links.rebased(text, at('a/x/From.md'), at('a/x/Into.md'))).toBeNull()
  })
  test('a markdown link from the top of the space reaches the note there', async () => {
    await space({
      'Road.md': '# Road',
      'B/Road.md': '# Other road',
      'B/x.md': 'see [r](/Road.md)',
      'C/y.md': 'see [r](/Road.md)',
    })
    expect(links.backlinks(at('Road.md')).map((one) => one.path)).toEqual(['B/x.md', 'C/y.md'])
    expect(links.backlinks(at('B/Road.md'))).toEqual([])
  })
  test('a markdown link from the top names that path, not a note elsewhere ending so', async () => {
    await space({
      'C/about.md': '# About',
      'posts/a/index.md': '# Index',
      'B/x.md': 'see [About](/about) and [i](/index.md)',
    })
    expect(links.backlinks(at('C/about.md'))).toEqual([])
    expect(links.backlinks(at('posts/a/index.md'))).toEqual([])
    await links.retarget(at('C/about.md'), at('C/info.md'), ROOT)
    await links.retarget(at('posts/a/index.md'), at('posts/a/_index.md'), ROOT)
    expect(notes['B/x.md']).toBe('see [About](/about) and [i](/index.md)')
  })
  test('a relative markdown link to a note that moves keeps reaching it', async () => {
    await space({
      'Road.md': '# Road',
      'B/Road.md': '# Other road',
      'B/x.md': 'see [r](../Road.md)',
    })
    expect(links.outgoing(at('B/x.md'))[0]?.to).toBe('Road.md')
    await links.retarget(at('Road.md'), at('Z/Road.md'), ROOT, () => null, { moved: true })
    links.notesMoved(at('Road.md'), at('Z/Road.md'))
    expect(notes['B/x.md']).toBe('see [r](../Z/Road.md)')
    expect(links.outgoing(at('B/x.md'))[0]?.to).toBe('Z/Road.md')
  })
  test('a path-qualified link reaches past the nearer note', async () => {
    await space({
      'Plan.md': 'the one at the top',
      'ideas/Plan.md': 'the one in the folder',
      'ideas/One.md': 'see [[ideas/Plan]] and not [[Plan.md]]',
    })
    expect(links.backlinks(at('ideas/Plan.md')).map((one) => one.path)).toEqual(['ideas/One.md', 'ideas/One.md'])
    expect(links.backlinks(at('Plan.md'))).toEqual([])
  })
  test('a note does not link to itself in this list', async () => {
    await space({ 'Plan.md': 'see [[Plan]]' })
    expect(links.backlinks(at('Plan.md'))).toEqual([])
  })
  test('a link in code is not a link', async () => {
    await space({ 'Plan.md': '# Plan', 'One.md': 'write `[[Plan]]` to link' })
    expect(links.backlinks(at('Plan.md'))).toEqual([])
  })
})
describe('links out', () => {
  test('say where each one goes, and which go nowhere', async () => {
    await space({
      'One.md': 'see [[Plan]] and [[Nowhere]] and [[ideas/Spark]]',
      'Plan.md': '# Plan',
      'ideas/Spark.md': '# Spark',
    })
    expect(links.outgoing(at('One.md'))).toEqual([
      expect.objectContaining({ target: 'Plan', to: 'Plan.md', name: 'Plan.md' }),
      expect.objectContaining({ target: 'Nowhere', to: null, name: 'Nowhere' }),
      expect.objectContaining({ target: 'ideas/Spark', to: 'ideas/Spark.md', name: 'Spark.md' }),
    ])
  })
  test('reach a file that is not a note, the way the editor does', async () => {
    await space({ 'n.md': 'see [[spec.docx]] and [s](docs/spec.docx) and [[shot]]', 'shot.md': '# Shot' }, [
      'docs/spec.docx',
      'shot.png',
    ])
    expect(links.outgoing(at('n.md')).map((one) => one.to)).toEqual(['docs/spec.docx', 'docs/spec.docx', 'shot.md'])
    expect(links.reachedOf(at('n.md'), { kind: 'wikilink', target: 'shot.png' })).toBe('shot.png')
    expect(links.reachedOf(at('n.md'), { kind: 'wikilink', target: 'gone.png' })).toBeNull()
  })
  test('a file that is not a note is linked to but never read as a note', async () => {
    await space({ 'n.md': '![[notes.txt]]' }, ['notes.txt'])
    notes['notes.txt'] = '# Not a heading\nraw words'
    expect(links.targetOf(at('n.md'), { kind: 'wikilink', target: 'notes.txt' })).toBeNull()
    expect(await links.embedNote('notes.txt', at('n.md'))).toBeNull()
  })
  test('a link into the note itself is not a link out', async () => {
    await space({ 'One.md': '# Today\n\nsee [[#Today]]' })
    expect(links.outgoing(at('One.md'))).toEqual([])
  })
  test('reach a note whose name the disk keeps decomposed, and back', async () => {
    const decomposed = 'Übersicht.md'
    await space({ [decomposed]: '# Overview', 'One.md': 'see [[Übersicht]]' })
    expect(links.outgoing(at('One.md'))).toEqual([expect.objectContaining({ target: 'Übersicht', to: decomposed })])
    expect(links.backlinks(at(decomposed)).map((one) => one.name)).toEqual(['One.md'])
  })
})
describe('mentions', () => {
  test('are the name written without a link to it', async () => {
    await space({
      'Plan.md': '# Plan',
      'One.md': 'the Plan is coming along',
      'Two.md': 'see [[Plan]]',
    })
    const found = await links.unlinked(at('Plan.md'), ROOT)
    expect(found.map((one) => one.path)).toEqual(['One.md'])
  })
  test('the name has to stand as a word of its own', async () => {
    await space({ 'Plan.md': '# Plan', 'One.md': 'Planning is not the Plan' })
    const found = await links.unlinked(at('Plan.md'), ROOT)
    expect(found).toHaveLength(1)
  })
  test('a name only inside a link to another note or inside code is no mention', async () => {
    await space({
      'Plan.md': '# Plan',
      'One.md': 'see [[Plan B]] here',
      'Two.md': 'the `Plan` key',
      'Three.md': 'a [Plan](Other.md) too',
      'Four.md': 'the Plan and [[Plan B]]',
    })
    const found = await links.unlinked(at('Plan.md'), ROOT)
    expect(found.map((one) => one.path)).toEqual(['Four.md'])
  })
  test('a name too short to search for finds nothing', async () => {
    await space({ 'A.md': '# A', 'One.md': 'A is a letter' })
    expect(await links.unlinked(at('A.md'), ROOT)).toEqual([])
  })
})
describe('a note saved keeps the index up to date', () => {
  test('a link written now is a backlink now', async () => {
    await space({ 'Plan.md': '# Plan', 'One.md': 'nothing yet' })
    expect(links.backlinks(at('Plan.md'))).toEqual([])
    links.noteSaved(at('One.md'), 'now [[Plan]] is linked')
    expect(links.backlinks(at('Plan.md')).map((one) => one.path)).toEqual(['One.md'])
  })
  test('a note that has gone takes its links with it', async () => {
    await space({ 'Plan.md': '# Plan', 'One.md': 'see [[Plan]]' })
    links.noteGone(at('One.md'))
    expect(links.backlinks(at('Plan.md'))).toEqual([])
  })
  test('a note that moved answers to its new path', async () => {
    await space({ 'Plan.md': '# Plan', 'One.md': 'see [[Plan]]' })
    links.notesMoved(at('One.md'), at('deep/One.md'))
    expect(links.backlinks(at('Plan.md')).map((one) => one.path)).toEqual(['deep/One.md'])
  })
  test('a note under a hidden name stays out of the index, as a full scan leaves it', async () => {
    await space({ 'Plan.md': '# Plan', 'One.md': '# One' })
    links.noteSaved(at('.hidden.md'), '- [ ] call about [[Plan]] #work')
    links.noteSaved(at('.drafts/Two.md'), 'see [[Plan]] #work')
    links.noteSaved(at('.board.canvas'), '{"nodes":[]}')
    links.fileWritten(ROOT, '.cache/picture.png')
    links.notesMoved(at('One.md'), at('.old/One.md'))
    await new Promise((settle) => setTimeout(settle, 0))
    expect(links.backlinks(at('Plan.md'))).toEqual([])
    expect(links.spaceTags).toEqual([])
    expect(links.held().map((one) => one.path)).toEqual(['Plan.md'])
    expect(links.fileNamed('picture.png')).toBeNull()
    expect(links.fileNamed('.board.canvas')).toBeNull()
  })
  test('a note brought out from under a hidden name joins the index as it lands', async () => {
    await space({ 'Plan.md': '# Plan' })
    notes = { ...notes, 'Inbox.md': '- [ ] call about [[Plan]] #work' }
    files = ['Drafts/picture.png']
    notes['Drafts/Two.md'] = 'see [[Plan]] #idea'
    await links.follow({
      op: 'moved',
      from: at('.hidden.md'),
      to: at('Inbox.md'),
      kind: 'file',
      root: ROOT,
    })
    await links.follow({
      op: 'moved',
      from: at('.drafts'),
      to: at('Drafts'),
      kind: 'folder',
      root: ROOT,
    })
    expect(
      links
        .backlinks(at('Plan.md'))
        .map((one) => one.path)
        .sort(),
    ).toEqual(['Drafts/Two.md', 'Inbox.md'])
    expect(links.spaceTags.map((one) => one.tag).sort()).toEqual(['idea', 'work'])
    expect(links.fileNamed('picture.png')).toBe('Drafts/picture.png')
  })
  test('the version moves only when something changed', async () => {
    await space({ 'Plan.md': '# Plan' })
    const was = links.version
    links.noteSaved(at('Plan.md'), '# Plan changed')
    expect(links.version).toBeGreaterThan(was)
  })
  test('the index handed to the editor is the same object until it changes', async () => {
    await space({ 'Plan.md': '# Plan', 'One.md': '# One' })
    const first = links.index(at('Plan.md'))
    expect(links.index(at('Plan.md'))).toBe(first)
    links.noteSaved(at('One.md'), '# One changed')
    expect(links.index(at('Plan.md'))).not.toBe(first)
    expect(links.index(at('One.md'))).not.toBe(links.index(at('Plan.md')))
  })
  test('a note read for an embed comes back, and comes back fresh after a save', async () => {
    await space({ 'Plan.md': '# Plan' })
    expect(await links.index(null).read('Plan.md')).toBe('# Plan')
    links.noteSaved(at('Plan.md'), '# Changed')
    expect(await links.index(null).read('Plan.md')).toBe('# Changed')
  })
  test('a website written while the app runs hands the row the site’s own mark', async () => {
    await space({ 'Plan.md': '# Plan' })
    const site = at('A site.url')
    expect(links.faviconOf(site)).toBeNull()
    links.noteSaved(
      site,
      '[InternetShortcut]\nURL=https://a.example/read\nTitle=A site\n' + 'Orden-Icon=https://a.example/icon.png\n',
    )
    expect(links.faviconOf(site)).toBe('https://a.example/icon.png')
    expect(links.shortcutOf(site)).toBe('https://a.example/read')
  })
  test('and the same file written again with a new mark answers with the new one', async () => {
    await space({ 'Plan.md': '# Plan' })
    const site = at('A site.url')
    links.noteSaved(site, '[InternetShortcut]\nURL=https://a.example/\nOrden-Icon=https://a/one.png\n')
    links.noteSaved(site, '[InternetShortcut]\nURL=https://a.example/\nOrden-Icon=https://a/two.png\n')
    expect(links.faviconOf(site)).toBe('https://a/two.png')
  })
})
describe('a space still being read', () => {
  test('keeps a note written while the rows were in the air', async () => {
    const scan = await opening({ 'Plan.md': '# Plan' })
    links.noteSaved(at('One.md'), 'see [[Plan]]')
    await scan.land()
    expect(links.backlinks(at('Plan.md')).map((one) => one.path)).toEqual(['One.md'])
  })
  test('takes the words of the save over the words the walk read', async () => {
    const scan = await opening({ 'Plan.md': '# Plan', 'One.md': 'nothing yet' })
    links.noteSaved(at('One.md'), 'now [[Plan]] is linked')
    await scan.land()
    expect(links.backlinks(at('Plan.md')).map((one) => one.path)).toEqual(['One.md'])
  })
  test('does not bring back a note deleted while the rows were in the air', async () => {
    const scan = await opening({ 'Plan.md': '# Plan', 'One.md': 'see [[Plan]]' })
    links.noteGone(at('One.md'))
    await scan.land()
    expect(links.backlinks(at('Plan.md'))).toEqual([])
  })
  test('leaves a note moved while the rows were in the air where it moved to', async () => {
    const scan = await opening({ 'Plan.md': '# Plan', 'One.md': 'see [[Plan]]' })
    links.notesMoved(at('One.md'), at('deep/One.md'))
    await scan.land()
    expect(links.backlinks(at('Plan.md')).map((one) => one.path)).toEqual(['deep/One.md'])
  })
  test('does not bring back a file deleted or moved while the rows were in the air', async () => {
    const scan = await opening({ 'One.md': 'see [[report.pdf]]' }, ROOT, ['Docs.url', 'Papers/report.pdf'])
    links.noteGone(at('Docs.url'))
    links.notesMoved(at('Papers'), at('Archive'))
    await scan.land()
    expect(links.index(null).files).toEqual(['Archive/report.pdf'])
  })
  test('keeps a file put beside the notes while the rows were in the air', async () => {
    const scan = await opening({ 'Plan.md': '# Plan' })
    links.fileAdded('talk.webm')
    await scan.land()
    expect(links.index(null).files).toContain('talk.webm')
  })
  test('holds nothing of the space before it', async () => {
    await space({ 'Theirs.md': '# Theirs', 'One.md': 'see [[Theirs]]' })
    expect(links.index(null).notes).toHaveLength(2)
    const scan = await opening({ 'Mine.md': '# Mine' }, '/other')
    expect(links.index(null).notes).toEqual([])
    expect(links.scanning).toBe(true)
    await scan.land()
    expect(links.index(null).notes.map((one) => one.path)).toEqual(['Mine.md'])
  })
  test('drops the rows of a space that is no longer open', async () => {
    const first = await opening({ 'Theirs.md': '# Theirs' }, '/one')
    const second = await opening({ 'Mine.md': '# Mine' }, '/two')
    await first.land()
    await second.land()
    expect(links.rootOf()).toBe('/two')
    expect(links.index(null).notes.map((one) => one.path)).toEqual(['Mine.md'])
  })
  test('drops the rows of a scan the space has already been read again since', async () => {
    const first = await opening({ 'Old.md': '# Old' }, '/one')
    links.clear()
    const second = await opening({ 'New.md': '# New' }, '/one')
    links.noteSaved('/one/Fresh.md', '# Fresh')
    await first.land()
    await second.land()
    expect(links.index(null).notes.map((one) => one.path)).toEqual(['New.md', 'Fresh.md'])
  })
  test('does not take a plane read in the space before it', async () => {
    await import('@orden/scan/canvas')
    await space({ 'Plan.md': '# Plan' })
    links.canvasRead(at('Board.canvas'), JSON.stringify({ nodes: [], edges: [] }))
    const scan = await opening({ 'Mine.md': '# Mine' }, '/other')
    await scan.land()
    expect(links.index(null).notes.map((one) => one.path)).toEqual(['Mine.md'])
  })
  test('keeps its notes as they were when a plane is saved with only ink changed', async () => {
    const { scanCanvas } = await import('@orden/scan/canvas')
    await space({ 'Plan.md': '# Plan' })
    const plane = (strokes: number) =>
      JSON.stringify({
        nodes: [{ id: 'a', type: 'file', x: 0, y: 0, width: 1, height: 1, file: 'Plan.md' }],
        edges: [],
        orden: {
          version: 1,
          icon: 'rocket',
          ink: Array.from({ length: strokes }, (_, one) => ({ id: `s${String(one)}`, points: [] })),
        },
      })
    links.noteSaved(at('Board.canvas'), plane(1))
    await vi.waitFor(() => expect(links.iconOf(at('Board.canvas'))).toBe('rocket'))
    const before = links.index(null).notes
    links.noteSaved(at('Board.canvas'), plane(2))
    await import('@orden/scan/canvas')
    await Promise.resolve()
    expect(scanCanvas('Board.canvas', plane(2)).icon).toBe('rocket')
    expect(links.index(null).notes).toBe(before)
  })
  test('leaves a window with no space open empty when the rows land', async () => {
    const scan = await opening({ 'Plan.md': '# Plan' })
    links.clear()
    await scan.land()
    expect(links.rootOf()).toBeNull()
    expect(links.index(null).notes).toEqual([])
    expect(links.scanning).toBe(false)
  })
  test('says it is reading until the rows land, and no longer', async () => {
    const scan = await opening({ 'Plan.md': '# Plan' })
    expect(links.scanning).toBe(true)
    const waited = links.scanned()
    await scan.land()
    await expect(waited).resolves.toBeUndefined()
    expect(links.scanning).toBe(false)
  })
  test('does not let go of the next space’s waiters on its own way out', async () => {
    const first = await opening({ 'Theirs.md': '# Theirs' }, '/one')
    const second = await opening({ 'Mine.md': '# Mine' }, '/two')
    let told = false
    void links.scanned().then(() => (told = true))
    await first.land()
    await Promise.resolve()
    expect(told).toBe(false)
    await second.land()
    await Promise.resolve()
    expect(told).toBe(true)
  })
})
describe('a space of two thousand notes', () => {
  const many = () => {
    const built: Record<string, string> = { 'Plan.md': '# Plan' }
    for (let one = 0; one < 2000; one++) {
      built[`folder${one % 20}/Note ${one}.md`] =
        one % 5 === 0
          ? `# Note ${one}\n\nsee [[Plan]] and [[Note ${one + 1}]]\n`
          : `# Note ${one}\n\nnothing in particular about the plan\n`
    }
    return built
  }
  test('answers for a large space', async () => {
    await space(many())
    expect(links.backlinks(at('Plan.md'))).toHaveLength(400)
    expect(links.outgoing(at('folder0/Note 0.md'))).toHaveLength(2)
  })
  test('a note saved is read on its own, not the space', async () => {
    await space(many())
    links.noteSaved(at('folder0/Note 0.md'), '# Note 0\n\nsee [[Plan]]\n')
    expect(links.outgoing(at('folder0/Note 0.md'))).toHaveLength(1)
  })
})
describe('what the editor is told about the tags', () => {
  test('every tag of the space, with the notes under each', async () => {
    await space({
      'Plan.md': '---\ntags: [work/orden]\n---\n\n# Plan\n\nwords #work/orden again\n',
      'One.md': 'filed under #work\n',
      'Two.md': 'and #reading\n',
    })
    expect(links.index(null).tags).toEqual([
      { tag: 'work', notes: 2 },
      { tag: 'reading', notes: 1 },
      { tag: 'work/orden', notes: 1 },
    ])
  })
  test('a tag written now is offered now', async () => {
    await space({ 'Plan.md': '# Plan\n' })
    expect(links.index(null).tags).toEqual([])
    links.noteSaved(at('Plan.md'), '# Plan\n\n#later\n')
    expect(links.index(null).tags).toEqual([{ tag: 'later', notes: 1 }])
  })
})
describe('the blocks the whole space holds', () => {
  test('are found by their own words, with the name each already carries', async () => {
    await space({
      'Plan.md': '# Plan\n\nthe second half of it ^a1b2c3\n',
      'One.md': '# One\n\nnothing about halves\n',
    })
    expect(await links.searchBlocks('second half', 10)).toEqual([
      { path: 'Plan.md', line: 2, text: 'the second half of it', id: 'a1b2c3' },
    ])
  })
  test('are only ever a note’s, never a website shortcut’s', async () => {
    await space({
      'Plan.md': '# Plan\n\nsvelte docs to read\n',
      'Docs.url': '[InternetShortcut]\r\nURL=https://svelte.dev/docs\r\nTitle=Svelte docs\r\n',
    })
    expect((await links.searchBlocks('svelte docs', 10)).map((one) => one.path)).toEqual(['Plan.md'])
  })
  test('a word too short to search for finds nothing, and asks nothing', async () => {
    await space({ 'Plan.md': '# Plan\n\na line\n' })
    expect(await links.searchBlocks('a', 10)).toEqual([])
  })
  test('leave out the notes the space leaves out', async () => {
    await space({
      'Plan.md': '# Plan\n\nthe second half of it\n',
      'archive/Old.md': '# Old\n\nthe second half of that\n',
    })
    const { workspace } = await import('../src/lib/workspace/src/api')
    const left = vi.spyOn(workspace.excluded, 'of').mockReturnValue(['archive'])
    try {
      expect((await links.searchBlocks('second half', 10)).map((one) => one.path)).toEqual(['Plan.md'])
    } finally {
      left.mockRestore()
    }
  })
})
describe('renaming a note rewrites the links to it', () => {
  test('on a canvas, its file cards and its text cards alike, as JSON', async () => {
    const card = { x: 0, y: 0, width: 10, height: 10 }
    const board = JSON.stringify({
      nodes: [
        { id: 'a', type: 'file', file: 'Plan.md', ...card },
        { id: 'b', type: 'text', text: 'see [[Plan]]', ...card },
      ],
      edges: [],
    })
    await import('@orden/scan/canvas')
    await space({ 'Plan.md': '# Plan' }, ['Board.canvas'])
    notes['Board.canvas'] = board
    links.canvasRead(at('Board.canvas'), board)
    await vi.waitFor(() => expect(links.backlinks(at('Plan.md')).map((one) => one.path)).toContain('Board.canvas'))
    expect(await links.retarget(at('Plan.md'), at('Road "x".md'), ROOT)).toBe(1)
    const after = JSON.parse(notes['Board.canvas'] ?? '') as { nodes: Record<string, string>[] }
    expect(after.nodes.map((one) => one.file ?? one.text)).toEqual(['Road "x".md', 'see [[Road "x"]]'])
  })
  test('and the canvas is still read as a canvas, so a second rename follows its card', async () => {
    const card = { x: 0, y: 0, width: 10, height: 10 }
    const board = JSON.stringify({
      nodes: [
        { id: 'a', type: 'file', file: 'Plan.md', ...card },
        { id: 'b', type: 'text', text: 'see [[Other]]', ...card },
      ],
      edges: [],
    })
    await import('@orden/scan/canvas')
    await space({ 'Plan.md': '# Plan', 'Other.md': '# Other' }, ['Board.canvas'])
    notes['Board.canvas'] = board
    links.canvasRead(at('Board.canvas'), board)
    await vi.waitFor(() => expect(links.backlinks(at('Plan.md')).map((one) => one.path)).toContain('Board.canvas'))
    notes['Roadmap.md'] = notes['Plan.md'] ?? ''
    delete notes['Plan.md']
    await links.retarget(at('Plan.md'), at('Roadmap.md'), ROOT, () => null, { moved: true })
    links.notesMoved(at('Plan.md'), at('Roadmap.md'))
    expect(links.backlinks(at('Roadmap.md')).map((one) => one.path)).toEqual(['Board.canvas'])
    expect(links.backlinks(at('Other.md'))).toEqual([])
  })
  test.each(['Book.pages', 'x/Book.pages'])('a link in a text card of %s follows its note', async (book) => {
    const card = { x: 0, y: 0, width: 10, height: 10 }
    const plane = JSON.stringify({
      nodes: [{ id: 'b', type: 'text', text: 'see [[Plan]]', ...card }],
      edges: [],
    })
    await import('@orden/scan/canvas')
    await space({ 'Plan.md': '# Plan' }, [book])
    notes[book] = plane
    links.canvasRead(at(book), plane)
    await vi.waitFor(() => expect(links.held().map((one) => one.path)).toContain(book))
    expect(await links.retarget(at('Plan.md'), at('Later.md'), ROOT)).toBe(1)
    const after = JSON.parse(notes[book] ?? '') as { nodes: Record<string, string>[] }
    expect(after.nodes.map((one) => one.text)).toEqual(['see [[Later]]'])
  })
  test.each([
    ['x/Plan.md', 'x/Road.md', 'see [[Road]]'],
    ['Plan.md', 'Road.md', 'see [[Plan]]'],
  ])('a text card link on a canvas in a folder is read from beside it when %s is renamed', async (was, now, words) => {
    const card = { x: 0, y: 0, width: 10, height: 10 }
    const plane = JSON.stringify({
      nodes: [{ id: 'b', type: 'text', text: 'see [[Plan]]', ...card }],
      edges: [],
    })
    await import('@orden/scan/canvas')
    await space({ 'Plan.md': '# Plan', 'x/Plan.md': '# Other plan' }, ['x/Board.canvas'])
    notes['x/Board.canvas'] = plane
    links.canvasRead(at('x/Board.canvas'), plane)
    await vi.waitFor(() => expect(links.held().map((one) => one.path)).toContain('x/Board.canvas'))
    await links.retarget(at(was), at(now), ROOT)
    const after = JSON.parse(notes['x/Board.canvas'] ?? '') as {
      nodes: Record<string, string>[]
    }
    expect(after.nodes.map((one) => one.text)).toEqual([words])
  })
  test('a card read before cards named their file from the top still does', async () => {
    const { scanCanvas } = await import('@orden/scan/canvas')
    notes = { 'Plan.md': '# Plan', 'x/Plan.md': '# Other plan' }
    const board = scanCanvas('x/Board.canvas', '{"nodes":[],"edges":[]}')
    const kept = { ...board, links: [{ ...scanNote('n.md', '[[Plan.md]]').links[0], line: 0 }] }
    holding.set(ROOT, [
      {
        rows: {
          notes: [scanNote('Plan.md', '# Plan'), scanNote('x/Plan.md', '# Other'), kept],
          files: [],
        },
        gate: Promise.resolve(),
        taken: () => undefined,
      },
    ])
    await links.build(ROOT)
    expect(links.backlinks(at('Plan.md')).map((one) => one.path)).toEqual(['x/Board.canvas'])
    expect(links.backlinks(at('x/Plan.md'))).toEqual([])
  })
  test('a card on a canvas in a folder names its file from the top of the space', async () => {
    const card = { x: 0, y: 0, width: 10, height: 10 }
    const board = JSON.stringify({
      nodes: [{ id: 'a', type: 'file', file: 'Plan.md', ...card }],
      edges: [],
    })
    await import('@orden/scan/canvas')
    await space({ 'Plan.md': '# Plan', 'x/Plan.md': '# Other plan' }, ['x/Board.canvas'])
    notes['x/Board.canvas'] = board
    links.canvasRead(at('x/Board.canvas'), board)
    await vi.waitFor(() => expect(links.held().map((one) => one.path)).toContain('x/Board.canvas'))
    expect(links.backlinks(at('Plan.md')).map((one) => one.path)).toEqual(['x/Board.canvas'])
    expect(links.backlinks(at('x/Plan.md'))).toEqual([])
    expect(await links.retarget(at('x/Plan.md'), at('x/Later.md'), ROOT)).toBe(0)
    expect(JSON.parse(notes['x/Board.canvas'] ?? '')).toEqual(JSON.parse(board))
  })
  test('every note that pointed at it, and no others', async () => {
    await space({
      'Plan.md': '# Plan',
      'One.md': 'see [[Plan]] now',
      'Two.md': 'and [the plan](Plan.md)',
      'Three.md': 'nothing here',
    })
    const touched = await links.retarget(at('Plan.md'), at('Roadmap.md'), ROOT)
    expect(touched).toBe(2)
    expect(notes['One.md']).toBe('see [[Roadmap]] now')
    expect(notes['Two.md']).toBe('and [the plan](Roadmap.md)')
    expect(notes['Three.md']).toBe('nothing here')
    expect(written.sort()).toEqual(['One.md', 'Two.md'])
  })
  test('a note that cannot be written keeps its link, and the others are rewritten (#537)', async () => {
    await space({
      'Plan.md': '# Plan',
      'One.md': 'see [[Plan]] now',
      'Locked.md': 'also [[Plan]]',
      'Two.md': 'and [the plan](Plan.md)',
    })
    unwritable.add('Locked.md')
    try {
      const touched = await links.retarget(at('Plan.md'), at('Roadmap.md'), ROOT)
      expect(touched).toBe(2)
      expect(notes['Locked.md']).toBe('also [[Plan]]')
      expect(notes['One.md']).toBe('see [[Roadmap]] now')
      expect(notes['Two.md']).toBe('and [the plan](Roadmap.md)')
    } finally {
      unwritable.clear()
    }
  })
  test('one snapshot per note it touched, and none for the rest', async () => {
    await space({ 'Plan.md': '# Plan', 'One.md': '[[Plan]]', 'Two.md': 'nothing' })
    await links.retarget(at('Plan.md'), at('Roadmap.md'), ROOT)
    expect(snapshots).toEqual(['One.md'])
  })
  test('the index knows the new links straight away', async () => {
    await space({ 'Plan.md': '# Plan', 'One.md': '[[Plan]]' })
    await links.retarget(at('Plan.md'), at('Roadmap.md'), ROOT)
    links.notesMoved(at('Plan.md'), at('Roadmap.md'))
    expect(links.backlinks(at('Roadmap.md')).map((one) => one.path)).toEqual(['One.md'])
    expect(links.backlinks(at('Plan.md'))).toEqual([])
  })
  test('rewriting back is the same rewrite the other way round', async () => {
    await space({ 'Plan.md': '# Plan', 'One.md': 'see [[Plan]] now' })
    renamed('Plan.md', 'Roadmap.md')
    await links.retarget(at('Plan.md'), at('Roadmap.md'), ROOT, () => null, { moved: true })
    links.notesMoved(at('Plan.md'), at('Roadmap.md'))
    renamed('Roadmap.md', 'Plan.md')
    await links.retarget(at('Roadmap.md'), at('Plan.md'), ROOT, () => null, { moved: true })
    links.notesMoved(at('Roadmap.md'), at('Plan.md'))
    expect(notes['One.md']).toBe('see [[Plan]] now')
  })
  test('a website renamed and put back keeps each link as it was written', async () => {
    const site = '[InternetShortcut]\r\nURL=https://svelte.dev/\r\n'
    const before = 'see [[Docs]], [[Docs.url]] and [the docs](Docs.url)'
    await space({ 'Docs.url': site, 'One.md': before }, ['Docs.url'])
    renamed('Docs.url', 'Handbook.url')
    await links.retarget(at('Docs.url'), at('Handbook.url'), ROOT, () => null, { moved: true })
    links.notesMoved(at('Docs.url'), at('Handbook.url'))
    expect(notes['One.md']).toBe('see [[Handbook]], [[Handbook.url]] and [the docs](Handbook.url)')
    renamed('Handbook.url', 'Docs.url')
    await links.retarget(at('Handbook.url'), at('Docs.url'), ROOT, () => null, { moved: true })
    links.notesMoved(at('Handbook.url'), at('Docs.url'))
    expect(notes['One.md']).toBe(before)
  })
  test('a file that moved is found where it went', async () => {
    await space({ 'One.md': 'see [[report.pdf]]' }, ['Papers/report.pdf'])
    links.notesMoved(at('Papers'), at('Archive'))
    expect(links.fileNamed('report.pdf')).toBe('Archive/report.pdf')
  })
  test('onto a name another folder holds, with as much path as reaches it', async () => {
    await space({
      'A/Plan.md': '# Plan',
      'B/Road.md': '# other road',
      'B/x.md': 'see [[Plan]], [[Plan#Intro|the plan]], [[Plan#^b1]] and [p](../A/Plan.md)',
      'A/y.md': 'see [[Plan]]',
    })
    await links.retarget(at('A/Plan.md'), at('A/Road.md'), ROOT)
    links.notesMoved(at('A/Plan.md'), at('A/Road.md'))
    expect(notes['B/x.md']).toBe('see [[A/Road]], [[A/Road#Intro|the plan]], [[A/Road#^b1]] and [p](../A/Road.md)')
    expect(notes['A/y.md']).toBe('see [[Road]]')
    expect(links.outgoing(at('B/x.md')).map((one) => one.to)).toEqual([
      'A/Road.md',
      'A/Road.md',
      'A/Road.md',
      'A/Road.md',
    ])
  })
  test('onto a name the top of the space holds', async () => {
    await space({
      'Projects/Plan.md': '# Plan',
      'Road.md': '# root road',
      'x.md': 'see [[Plan]]',
      'Deep/Projects/Road.md': '# deeper',
    })
    await links.retarget(at('Projects/Plan.md'), at('Projects/Road.md'), ROOT)
    links.notesMoved(at('Projects/Plan.md'), at('Projects/Road.md'))
    expect(notes['x.md']).toBe('see [[Projects/Road]]')
    expect(links.outgoing(at('x.md'))[0]?.to).toBe('Projects/Road.md')
  })
  test('at the top of the space, onto a name a folder holds', async () => {
    await space({
      'Plan.md': '# Plan',
      'B/Road.md': '# other road',
      'B/x.md': 'see [[Plan]], [[Plan#Intro|the plan]] and [p](../Plan.md)',
      'y.md': 'see [[Plan]]',
    })
    await links.retarget(at('Plan.md'), at('Road.md'), ROOT)
    links.notesMoved(at('Plan.md'), at('Road.md'))
    expect(notes['B/x.md']).toBe('see [[/Road]], [[/Road#Intro|the plan]] and [p](../Road.md)')
    expect(notes['y.md']).toBe('see [[Road]]')
    expect(links.outgoing(at('B/x.md')).map((one) => one.to)).toEqual(['Road.md', 'Road.md', 'Road.md'])
  })
  test('moved to the top of the space and renamed, onto a name a folder holds', async () => {
    await space({ 'A/Plan.md': '# Plan', 'B/Road.md': '# other road', 'B/x.md': 'see [[Plan]]' })
    await links.retarget(at('A/Plan.md'), at('Road.md'), ROOT, () => null, { moved: true })
    links.notesMoved(at('A/Plan.md'), at('Road.md'))
    expect(notes['B/x.md']).toBe('see [[/Road]]')
    expect(links.outgoing(at('B/x.md'))[0]?.to).toBe('Road.md')
  })
  test('a path written out, onto a name a nested folder beside it holds', async () => {
    await space({
      'A/Plan.md': '# Plan',
      'X/A/Road.md': '# deeper road',
      'X/A/n.md': 'see [[A/Plan]] and [[Plan]]',
    })
    await links.retarget(at('A/Plan.md'), at('A/Road.md'), ROOT)
    links.notesMoved(at('A/Plan.md'), at('A/Road.md'))
    expect(notes['X/A/n.md']).toBe('see [[/A/Road]] and [[/A/Road]]')
    expect(links.outgoing(at('X/A/n.md')).map((one) => one.to)).toEqual(['A/Road.md', 'A/Road.md'])
  })
  test('a markdown link written from the top of the space stays written so', async () => {
    await space({ 'Road.md': '# Road', 'B/x.md': 'see [x](/Road.md)' })
    await links.retarget(at('Road.md'), at('Path.md'), ROOT)
    links.notesMoved(at('Road.md'), at('Path.md'))
    expect(notes['B/x.md']).toBe('see [x](/Path.md)')
    expect(links.outgoing(at('B/x.md'))[0]?.to).toBe('Path.md')
  })
  test('a link written from the top of the space stays written so', async () => {
    await space({ 'A/Plan.md': '# Plan', 'x.md': 'see [[/A/Plan]]' })
    await links.retarget(at('A/Plan.md'), at('C/Road.md'), ROOT, () => null, { moved: true })
    links.notesMoved(at('A/Plan.md'), at('C/Road.md'))
    expect(notes['x.md']).toBe('see [[/C/Road]]')
    expect(links.outgoing(at('x.md'))[0]?.to).toBe('C/Road.md')
  })
  test('a file onto a name the top of the space holds', async () => {
    await space({ 'x.md': 'see [[paper.pdf]]' }, ['Papers/paper.pdf', 'notes.pdf'])
    await links.retarget(at('Papers/paper.pdf'), at('Papers/notes.pdf'), ROOT)
    expect(notes['x.md']).toBe('see [[Papers/notes.pdf]]')
  })
  test('a note whose name did not change is left alone', async () => {
    await space({ 'Plan.md': '# Plan', 'One.md': '[[Plan]]' })
    expect(await links.retarget(at('Plan.md'), at('Plan.md'), ROOT)).toBe(0)
  })
})
describe('a file deleted and put back', () => {
  const SITE = '[InternetShortcut]\r\nURL=https://svelte.dev/\r\n'
  test('stops answering a link the moment it goes', async () => {
    await space({ 'Docs.url': SITE, 'One.md': 'see [[Docs.url]]' }, ['Docs.url', 'Papers/report.pdf'])
    links.noteGone(at('Docs.url'))
    links.noteGone(at('Papers'))
    expect(links.fileNamed('Docs.url')).toBeNull()
    expect(links.fileNamed('report.pdf')).toBeNull()
    expect(links.index(null).files).toEqual([])
  })
  test('answers again the moment it is back, by its name and by its ending', async () => {
    await space({ 'Docs.url': SITE, 'One.md': 'see [[Docs]] and [[Docs.url]]' }, ['Docs.url'])
    links.noteGone(at('Docs.url'))
    expect(links.backlinks(at('Docs.url'))).toEqual([])
    await links.cameBack(at('Docs.url'), false)
    expect(links.fileNamed('Docs.url')).toBe('Docs.url')
    expect(links.backlinks(at('Docs.url')).map((one) => one.path)).toEqual(['One.md', 'One.md'])
  })
  test('a file whose words the index does not read is listed and not read', async () => {
    await space({ 'One.md': 'see [[report.pdf]]' }, ['report.pdf'])
    links.noteGone(at('report.pdf'))
    reads = 0
    await links.cameBack(at('report.pdf'), false)
    expect(links.fileNamed('report.pdf')).toBe('report.pdf')
    expect(reads).toBe(0)
  })
  test('a folder brings everything in it back, notes and files', async () => {
    await space({ 'Papers/Notes.md': '# Notes', 'One.md': 'see [[Notes]] and [[report.pdf]]' }, ['Papers/report.pdf'])
    links.noteGone(at('Papers'))
    expect(links.backlinks(at('Papers/Notes.md'))).toEqual([])
    await links.cameBack(at('Papers'), true)
    expect(links.fileNamed('report.pdf')).toBe('Papers/report.pdf')
    expect(links.backlinks(at('Papers/Notes.md')).map((one) => one.path)).toEqual(['One.md'])
  })
  test('a website written is a file there to link to', async () => {
    await space({ 'One.md': 'see [[Docs.url]]' })
    links.noteSaved(at('Docs.url'), SITE)
    expect(links.fileNamed('Docs.url')).toBe('Docs.url')
  })
})
describe('naming a block of another note', () => {
  test('writes the name at the end of the block and answers with it', async () => {
    await space({ 'Plan.md': '# Plan\n\nfirst line\nsecond line\n\nanother block\n' })
    const id = await links.nameBlock('Plan.md', 2, `${ROOT}/Note.md`)
    expect(id).toMatch(/^[a-z0-9]{6}$/)
    expect(notes['Plan.md']).toBe(`# Plan\n\nfirst line\nsecond line ^${id ?? ''}\n\nanother block\n`)
    expect(snapshots).toEqual(['Plan.md'])
  })
  test('a block that already has a name keeps it', async () => {
    await space({ 'Plan.md': '# Plan\n\na line ^kept\n' })
    expect(await links.nameBlock('Plan.md', 2, `${ROOT}/Note.md`)).toBe('kept')
    expect(written).toEqual([])
  })
  test('the name it gives is one the note has not used', async () => {
    await space({ 'Plan.md': 'one ^aaaaaa\n\ntwo\n' })
    const id = await links.nameBlock('Plan.md', 2, `${ROOT}/Note.md`)
    expect(id).not.toBe('aaaaaa')
  })
  test('names nothing in a file that is not a note, and writes nothing there', async () => {
    const shortcut = '[InternetShortcut]\r\nURL=https://svelte.dev/docs\r\nTitle=Svelte docs\r\n'
    await space({ 'Docs.url': shortcut })
    expect(await links.nameBlock('Docs.url', 2, ROOT)).toBeNull()
    expect(written).toEqual([])
    expect(notes['Docs.url']).toBe(shortcut)
  })
  test('keeps the line ending of a note written with CRLF', async () => {
    await space({ 'Plan.md': '# Plan\r\n\r\nfirst line\r\nsecond line\r\n' })
    const id = await links.nameBlock('Plan.md', 2, ROOT)
    expect(notes['Plan.md']).toBe(`# Plan\r\n\r\nfirst line\r\nsecond line ^${id ?? ''}\r\n`)
  })
  test('names nothing in a space shared to be read, and writes nothing there', async () => {
    await space({ 'Plan.md': '# Plan\n\na line\n' })
    readOnly.add(ROOT)
    try {
      expect(await links.nameBlock('Plan.md', 2, ROOT)).toBeNull()
      expect(written).toEqual([])
      expect(snapshots).toEqual([])
    } finally {
      readOnly.clear()
    }
  })
})
describe('the note an embed names', () => {
  test('says whether its HTML is words, by where it sits', async () => {
    await space({ 'Plan.md': '<b>mine</b>', 'Shared/Theirs.md': '<form>x</form>' })
    theirs.add(`${ROOT}/Shared/Theirs.md`)
    try {
      expect(await links.embedNote('Plan', `${ROOT}/Today.md`)).toEqual({
        text: '<b>mine</b>',
        escapeHtml: false,
        path: `${ROOT}/Plan.md`,
      })
      expect(await links.embedNote('Theirs', `${ROOT}/Today.md`)).toEqual({
        text: '<form>x</form>',
        escapeHtml: true,
        path: `${ROOT}/Shared/Theirs.md`,
      })
      expect(await links.embedNote('Missing', `${ROOT}/Today.md`)).toBeNull()
    } finally {
      theirs.clear()
    }
  })
})
describe('a picture named by an embed', () => {
  test('is found wherever in the space it lives', async () => {
    await space({ 'Plan.md': '![[shot.png]]' }, ['assets/deep/shot.png', 'other.png'])
    expect(links.fileNamed('shot.png')).toBe('assets/deep/shot.png')
    expect(links.fileNamed('other.png')).toBe('other.png')
    expect(links.fileNamed('missing.png')).toBeNull()
  })
})
describe('the icon a note says it wears', () => {
  test('comes off the scan of the space', async () => {
    await space({
      'Plan.md': '---\nicon: rocket\n---\n\n# Plan',
      'Plain.md': '# Plain',
    })
    expect(links.iconOf(at('Plan.md'))).toBe('rocket')
    expect(links.iconOf(at('Plain.md'))).toBeNull()
  })
  test('as written, whichever convention wrote it', async () => {
    await space({
      'Obsidian.md': '---\nicon: LiFileText\n---\n',
      'Emoji.md': '---\nicon: 🚀\n---\n',
    })
    expect(links.iconOf(at('Obsidian.md'))).toBe('LiFileText')
    expect(links.iconOf(at('Emoji.md'))).toBe('🚀')
  })
  test('by the path a row knows, wherever the row is', async () => {
    await space({ 'ideas/Plan.md': '---\nicon: rocket\n---\n' })
    expect(links.iconOf(at('ideas/Plan.md'))).toBe('rocket')
    expect(links.iconOf('ideas/Plan.md')).toBe('rocket')
  })
  test('and changes the moment the note does, without the space being read again', async () => {
    await space({ 'Plan.md': '# Plan' })
    expect(links.iconOf(at('Plan.md'))).toBeNull()
    links.noteSaved(at('Plan.md'), '---\nicon: anchor\n---\n\n# Plan')
    expect(links.iconOf(at('Plan.md'))).toBe('anchor')
    links.noteSaved(at('Plan.md'), '# Plan')
    expect(links.iconOf(at('Plan.md'))).toBeNull()
  })
  test('a note outside the space wears nothing', async () => {
    await space({ 'Plan.md': '---\nicon: rocket\n---\n' })
    expect(links.iconOf('/elsewhere/Plan.md')).toBeNull()
  })
})
describe("a space's tags", () => {
  test('come off the index without a row being read', async () => {
    await space({
      'Plan.md': '#work/orden and #paper, and #work again\n',
      'Ink.md': '#paper on #paper\n',
      'Kestrel.md': 'nothing tagged here\n',
    })
    const before = reads
    expect(links.spaceTags).toEqual([
      { tag: 'paper', notes: 2 },
      { tag: 'work', notes: 1 },
      { tag: 'work/orden', notes: 1 },
    ])
    expect(links.spaceTags).toEqual(links.spaceTags)
    expect(reads - before).toBe(0)
  })
  test('count the notes carrying one, not the times it was written', async () => {
    await space({ 'Plan.md': '#work #work #work\n', 'Ink.md': '#Work\n' })
    expect(links.spaceTags).toEqual([{ tag: 'work', notes: 2 }])
  })
  test('and a note under two branches of one tag counts once for the branch', async () => {
    await space({ 'Plan.md': '#work/orden and #work/lab\n' })
    expect(links.spaceTags).toEqual([
      { tag: 'work', notes: 1 },
      { tag: 'work/lab', notes: 1 },
      { tag: 'work/orden', notes: 1 },
    ])
  })
  test('and follow a note being saved, without the space being read again', async () => {
    await space({ 'Plan.md': '#work\n' })
    const before = reads
    links.noteSaved(at('Plan.md'), '#paper\n')
    expect(links.spaceTags).toEqual([{ tag: 'paper', notes: 1 }])
    expect(reads - before).toBe(0)
  })
  test('and are the same list the editor is handed for its own popup', async () => {
    await space({ 'Plan.md': '#work/orden\n', 'Ink.md': '#paper\n' })
    expect(links.index(at('Plan.md')).tags).toEqual(links.spaceTags)
    expect(links.spaceTags).toEqual([
      { tag: 'paper', notes: 1 },
      { tag: 'work', notes: 1 },
      { tag: 'work/orden', notes: 1 },
    ])
  })
})
describe('resolving a page of links', () => {
  async function page() {
    const contents: Record<string, string> = {}
    for (let one = 0; one < 500; one++) contents[`note-${one}.md`] = `# Note ${one}\n`
    const lines: string[] = []
    for (let one = 0; one < 300; one++) lines.push(`See [[note-${one}]] on this.`)
    contents['long.md'] = lines.join('\n')
    await space(contents)
    return lines.map((_, one) => `note-${one}`)
  }
  test('compares the links, not the links times the space', async () => {
    const targets = await page()
    expect(links.index(at('long.md')).notes).toHaveLength(501)
    const before = links.examined
    for (const target of targets) links.targetOf(at('long.md'), { kind: 'wikilink', target })
    expect(links.examined - before).toBe(targets.length)
  })
  test('asks once for a target however many links name it', async () => {
    const targets = await page()
    const before = links.examined
    for (let round = 0; round < 5; round++) {
      for (const target of targets) links.targetOf(at('long.md'), { kind: 'wikilink', target })
    }
    expect(links.examined - before).toBe(targets.length)
  })
  test('answers what walking the whole space answers', async () => {
    const { resolveNote } = await import('@orden/editor')
    await space({
      'Plan.md': '# Plan',
      'ideas/Plan.md': '# The other plan',
      'ideas/Later.md': '---\naliases:\n  - Eventually\n---\n',
      'Notes/Today.md': 'a note that links out',
    })
    const asked = ['Plan', 'ideas/Plan', 'Later', 'ideas/later', 'Eventually', 'Nowhere', 'PLAN']
    for (const from of ['Notes/Today.md', 'ideas/Later.md']) {
      const index = links.index(at(from))
      for (const target of asked) {
        expect(links.targetOf(at(from), { kind: 'wikilink', target })).toBe(resolveNote(index, target)?.path ?? null)
      }
    }
  })
})
describe('a folder renamed', () => {
  test('rewrites the links that spell out a path through it, and no others', async () => {
    const card = { x: 0, y: 0, width: 10, height: 10 }
    const board = JSON.stringify({
      nodes: [
        { id: 'a', type: 'file', file: 'Projects/Plan.md', ...card },
        { id: 'b', type: 'file', file: 'Projects/shot.png', ...card },
      ],
      edges: [],
    })
    await import('@orden/scan/canvas')
    await space(
      {
        'Projects/Plan.md': '# Plan',
        'One.md': 'see [[Projects/Plan]] and [p](Projects/Plan.md) and ![](Projects/shot.png)\n',
        'Bare.md': 'see [[Plan]] and [p](Plan.md)\n',
      },
      ['Projects/shot.png', 'Board.canvas'],
    )
    notes['Board.canvas'] = board
    links.canvasRead(at('Board.canvas'), board)
    await vi.waitFor(() =>
      expect(links.backlinks(at('Projects/Plan.md')).map((one) => one.path)).toContain('Board.canvas'),
    )
    const touched = await links.retarget(at('Projects'), at('Work'), ROOT, () => null, {
      moved: true,
    })
    expect(touched).toBe(2)
    expect(notes['One.md']).toBe('see [[Work/Plan]] and [p](Work/Plan.md) and ![](Work/shot.png)\n')
    expect(notes['Bare.md']).toBe('see [[Plan]] and [p](Plan.md)\n')
    const after = JSON.parse(notes['Board.canvas'] ?? '') as { nodes: Record<string, string>[] }
    expect(after.nodes.map((one) => one.file)).toEqual(['Work/Plan.md', 'Work/shot.png'])
  })
  test('moved deeper, its notes point out of it from where they now are', async () => {
    await space({
      'Projects/Plan.md': 'see [o](../Other.md), [s](Sub.md) and [[Projects/Sub]]\n',
      'Projects/Sub.md': '# Sub',
      'Other.md': '# Other',
    })
    notes['Area/Projects/Plan.md'] = notes['Projects/Plan.md'] ?? ''
    await links.retarget(at('Projects'), at('Area/Projects'), ROOT, () => null, { moved: true })
    expect(notes['Area/Projects/Plan.md']).toBe('see [o](../../Other.md), [s](Sub.md) and [[Projects/Sub]]\n')
  })
})
describe('a note moved to another folder', () => {
  test('keeps its pictures and markdown links reaching their files', async () => {
    await space(
      {
        'Plan.md': '# Plan\n\n![shot](assets/abc.png)\n\nsee [Other](Other.md) and [[Other]]\n',
        'Other.md': '# Other',
      },
      ['assets/abc.png'],
    )
    notes['Projects/Plan.md'] = notes['Plan.md'] ?? ''
    await links.retarget(at('Plan.md'), at('Projects/Plan.md'), ROOT, () => null, { moved: true })
    expect(notes['Projects/Plan.md']).toBe(
      '# Plan\n\n![shot](../assets/abc.png)\n\nsee [Other](../Other.md) and [[Other]]\n',
    )
  })
  test('and moved back to the top, climbs no further than it has to', async () => {
    await space({ 'Projects/Plan.md': '![shot](../assets/abc.png) [o](../Other.md)\n', 'Other.md': '#' }, [
      'assets/abc.png',
    ])
    notes['Plan.md'] = notes['Projects/Plan.md'] ?? ''
    await links.retarget(at('Projects/Plan.md'), at('Plan.md'), ROOT, () => null, { moved: true })
    expect(notes['Plan.md']).toBe('![shot](assets/abc.png) [o](Other.md)\n')
  })
  test('renamed in its own folder, its own links are left as they were', async () => {
    await space({ 'Plan.md': '![shot](assets/abc.png) [o](Other.md)\n', 'Other.md': '#' }, ['assets/abc.png'])
    notes['Goal.md'] = notes['Plan.md'] ?? ''
    expect(await links.retarget(at('Plan.md'), at('Goal.md'), ROOT, () => null, { moved: true })).toBe(0)
    expect(notes['Goal.md']).toBe('![shot](assets/abc.png) [o](Other.md)\n')
  })
  test('a bare link to it is respelled when a namesake now ranks nearer', async () => {
    await space({
      'Plan.md': '# the plan',
      'Archive/Plan.md': '# old plan',
      'Home.md': 'see [[Plan]]',
    })
    expect(links.outgoing(at('Home.md'))[0]?.to).toBe('Plan.md')
    notes['Projects/2026/Plan.md'] = notes['Plan.md'] ?? ''
    delete notes['Plan.md']
    await links.retarget(at('Plan.md'), at('Projects/2026/Plan.md'), ROOT, () => null, {
      moved: true,
    })
    links.notesMoved(at('Plan.md'), at('Projects/2026/Plan.md'))
    expect(notes['Home.md']).toBe('see [[2026/Plan]]')
    expect(links.outgoing(at('Home.md'))[0]?.to).toBe('Projects/2026/Plan.md')
  })
  test('a bare link into a moved folder is respelled when a namesake now ranks nearer', async () => {
    await space({
      'Proj/Plan.md': '# the plan',
      'Deep/X/Plan.md': '# other plan',
      'Home.md': 'see [[Plan]]',
    })
    expect(links.outgoing(at('Home.md'))[0]?.to).toBe('Proj/Plan.md')
    notes['Archive/Old/Proj/Plan.md'] = notes['Proj/Plan.md'] ?? ''
    delete notes['Proj/Plan.md']
    await links.retarget(at('Proj'), at('Archive/Old/Proj'), ROOT, () => null, { moved: true })
    links.notesMoved(at('Proj'), at('Archive/Old/Proj'))
    expect(notes['Home.md']).not.toBe('see [[Plan]]')
    expect(links.outgoing(at('Home.md'))[0]?.to).toBe('Archive/Old/Proj/Plan.md')
  })
  test('its own bare links are respelled when the folder it lands in holds a namesake', async () => {
    await space({
      'Notes/Draft.md': 'see [[Ideas]] and [[Other]]',
      'Notes/Ideas.md': '# mine',
      'Archive/Ideas.md': '# old',
      'Other.md': '# other',
    })
    expect(links.outgoing(at('Notes/Draft.md'))[0]?.to).toBe('Notes/Ideas.md')
    notes['Archive/Draft.md'] = notes['Notes/Draft.md'] ?? ''
    delete notes['Notes/Draft.md']
    await links.retarget(at('Notes/Draft.md'), at('Archive/Draft.md'), ROOT, () => null, {
      moved: true,
    })
    links.notesMoved(at('Notes/Draft.md'), at('Archive/Draft.md'))
    expect(notes['Archive/Draft.md']).toBe('see [[Notes/Ideas]] and [[Other]]')
    expect(links.outgoing(at('Archive/Draft.md')).map((one) => one.to)).toEqual(['Notes/Ideas.md', 'Other.md'])
  })
})
describe('a folder renamed, in a note that also links into it by other names', () => {
  test('rewrites the path and leaves an alias and another case as written', async () => {
    await space({
      'Projects/Plan.md': '---\naliases: [The Goal]\n---\n# Plan',
      'One.md': '[[Projects/Plan]] [[The Goal]] [[plan]] [p](projects/plan.md)\n',
    })
    await links.retarget(at('Projects'), at('Work'), ROOT, () => null, { moved: true })
    expect(notes['One.md']).toBe('[[Work/Plan]] [[The Goal]] [[plan]] [p](Work/Plan.md)\n')
  })
  test('and a note renamed leaves an alias to it as written', async () => {
    await space({
      'Plan.md': '---\naliases: [The Goal]\n---\n# Plan',
      'One.md': '[[Plan]] [[The Goal]]\n',
    })
    await links.retarget(at('Plan.md'), at('Roadmap.md'), ROOT)
    expect(notes['One.md']).toBe('[[Roadmap]] [[The Goal]]\n')
  })
})
describe('an alias that holds a slash', () => {
  test('links through it count as backlinks and outgoing links', async () => {
    await space({
      'Networking.md': '---\naliases: [TCP/IP, 24/7]\n---\n# Net',
      'x.md': '[[TCP/IP]] and [[24/7]]\n',
    })
    expect(links.backlinks(at('Networking.md')).map((one) => one.path)).toEqual(['x.md', 'x.md'])
    expect(links.outgoing(at('x.md')).map((one) => one.to)).toEqual(['Networking.md', 'Networking.md'])
  })
})
describe('a link written with spaces inside its brackets or a slash at its end', () => {
  test('is rewritten when the picture it names is renamed', async () => {
    await space({ 'One.md': '![[ abc.png ]] ![](assets/abc.png/)\n' }, ['assets/abc.png'])
    await links.retarget(at('assets/abc.png'), at('assets/def.png'), ROOT, () => null, {
      moved: true,
    })
    expect(notes['One.md']).toBe('![[ def.png ]] ![](assets/def.png)\n')
  })
  test('is rewritten when the note it names is renamed', async () => {
    await space({ 'Plan.md': '# Plan', 'One.md': 'see [[ Plan ]]\n' })
    await links.retarget(at('Plan.md'), at('Goal.md'), ROOT)
    expect(notes['One.md']).toBe('see [[ Goal ]]\n')
  })
})
describe('a note saved while a folder rename is still rewriting the space', () => {
  test('keeps what was saved in the index', async () => {
    await space({
      'Journal/A.md': '# A',
      'Foo.md': '# Foo',
      'T0.md': 'see [[Journal/A]]\n',
    })
    afterWrite = (relative) => {
      if (relative === 'T0.md') links.noteSaved(at('T0.md'), 'see [[Diary/A]] [[Foo]]\n')
    }
    try {
      await links.retarget(at('Journal'), at('Diary'), ROOT, () => null, { moved: true })
    } finally {
      afterWrite = null
    }
    expect(links.backlinks(at('Foo.md')).map((one) => one.path)).toEqual(['T0.md'])
  })
  test('and a note saved before the pass reached it is rewritten in the index too', async () => {
    await space({
      'Journal/A.md': '# A',
      'T0.md': 'see [[Journal/A]]\n',
      'T1.md': 'see [[Journal/A]]\n',
    })
    afterWrite = (relative) => {
      if (relative !== 'T0.md') return
      notes['T1.md'] = 'see [[Journal/A]] more\n'
      links.noteSaved(at('T1.md'), 'see [[Journal/A]] more\n')
    }
    try {
      await links.retarget(at('Journal'), at('Diary'), ROOT, () => null, { moved: true })
    } finally {
      afterWrite = null
    }
    links.notesMoved(at('Journal'), at('Diary'))
    expect(notes['T1.md']).toBe('see [[Diary/A]] more\n')
    expect(links.backlinks(at('Diary/A.md')).map((one) => one.path)).toEqual(['T0.md', 'T1.md'])
  })
})
describe('a folder renamed, in a note inside it that is rewritten', () => {
  test('keeps a relative link that still reaches as it was written', async () => {
    await space({ 'Journal/A.md': '[[Journal/B]] [b2](./B.md)\n', 'Journal/B.md': '# B' })
    notes['Diary/A.md'] = notes['Journal/A.md'] ?? ''
    await links.retarget(at('Journal'), at('Diary'), ROOT, () => null, { moved: true })
    expect(notes['Diary/A.md']).toBe('[[Diary/B]] [b2](./B.md)\n')
  })
})
describe('a space’s AGENTS.md, an ordinary note', () => {
  test('is offered by `[[`, counted for its tags, and a link to it resolves', async () => {
    await space({
      'AGENTS.md': '#hidden\n',
      'Plan.md': '#seen\n',
      'sub/AGENTS.md': '#nested\n',
    })
    const notes = links.index(at('Plan.md')).notes
    expect(notes.find((one) => one.path === 'AGENTS.md')?.archived).toBeUndefined()
    expect(notes.find((one) => one.path === 'sub/AGENTS.md')?.archived).toBeUndefined()
    expect(links.spaceTags.map((one) => one.tag).sort()).toEqual(['hidden', 'nested', 'seen'])
    expect(links.targetOf(at('Plan.md'), { kind: 'wikilink', target: 'AGENTS' })).toBe('AGENTS.md')
  })
})
function lineOfLocks() {
  const tails = new Map<string, Promise<unknown>>()
  return {
    request(name: string, ...rest: unknown[]) {
      const run = rest.at(-1) as (lock: unknown) => unknown
      const { ifAvailable } = (rest.length > 1 ? rest[0] : {}) as { ifAvailable?: boolean }
      if (ifAvailable) return Promise.resolve(run({ name }))
      const done = (tails.get(name) ?? Promise.resolve()).then(() => run({ name }))
      tails.set(
        name,
        done.catch(() => undefined),
      )
      return done
    },
  } as unknown as LockManager
}
describe('another window writing the file as a link is rewritten', () => {
  async function whileAnotherWrites(path: string, work: () => Promise<unknown>, write: () => void) {
    const locks = lineOfLocks()
    vi.stubGlobal('navigator', { locks })
    try {
      let letGo = (): unknown => undefined
      const held = locks.request(`orden:file:${path}`, () => new Promise((go) => (letGo = () => go(undefined))))
      const working = work()
      await new Promise((resolve) => setTimeout(resolve, 5))
      write()
      letGo()
      await held
      await working
    } finally {
      vi.unstubAllGlobals()
    }
  }
  test('the rewrite is worked out from what it wrote, in the turn', async () => {
    await space({ 'Hub.md': '# Hub\n\nsee [[Target]] here\n', 'Target.md': '# Target' })
    await whileAnotherWrites(
      at('Hub.md'),
      () => links.retarget(at('Target.md'), at('Renamed.md'), ROOT),
      () => (notes['Hub.md'] = '# Hub\n\nsee [[Target]] here\nWORDS-IN-B\n'),
    )
    expect(notes['Hub.md']).toBe('# Hub\n\nsee [[Renamed]] here\nWORDS-IN-B\n')
  })
  test('a block named the same way', async () => {
    await space({ 'Plan.md': '# Plan\n\nA line.\n', 'Note.md': '# Note' })
    await whileAnotherWrites(
      at('Plan.md'),
      () => links.nameBlock('Plan.md', 2, at('Note.md')),
      () => (notes['Plan.md'] = '# Plan\n\nA line.\n\nWORDS-IN-B\n'),
    )
    expect(notes['Plan.md']).toContain('WORDS-IN-B')
    expect(notes['Plan.md']).toContain('^')
  })
})
describe('a note that is protected and shut', () => {
  test('is read for no hover, embed or backlink, and shows none of its own links', async () => {
    await space({
      'Plan.md': '# Plan\n\n![[One]]',
      'One.md': 'see [[Plan]] for more',
      'Two.md': 'see [[Plan]] too',
    })
    expect(await links.index(at('Plan.md')).read('One.md')).toBe('see [[Plan]] for more')
    const shut = new Set([at('One.md')])
    let seen = 'shut'
    links.lockedAt = (path) => shut.has(path)
    links.locksSeen = () => seen
    try {
      expect(await links.index(at('Plan.md')).read('One.md')).toBeNull()
      expect(await links.index(at('Plan.md')).read('Two.md')).toBe('see [[Plan]] too')
      expect(await links.embedNote('One', at('Plan.md'))).toBeNull()
      expect(links.backlinks(at('Plan.md')).map((one) => one.name)).toEqual(['Two.md'])
      expect(links.outgoing(at('One.md'))).toEqual([])
      shut.clear()
      seen = 'open'
      expect(await links.index(at('Plan.md')).read('One.md')).toBe('see [[Plan]] for more')
      expect(links.backlinks(at('Plan.md')).map((one) => one.name)).toEqual(['One.md', 'Two.md'])
    } finally {
      links.lockedAt = () => false
      links.locksSeen = () => ''
    }
  })
  test('lends none of its headings, blocks, aliases, tags or links to completion, the tags or the graph', async () => {
    links.lockedAt = (path) => path === at('Secret.md')
    links.locksSeen = () => 'shut'
    try {
      await space({
        'Secret.md': '---\naliases: [Hidden name]\n---\n# Diagnosis\n\nline ^mark #private [[Plan]]',
        'Plan.md': '# Plan\n\n#shared [[Secret]]',
      })
      const refs = links.index(at('Plan.md')).notes
      const secret = refs.find((one) => one.path === 'Secret.md')
      expect(secret).toMatchObject({ headings: [], blocks: [], aliases: [] })
      expect(refs.find((one) => one.path === 'Plan.md')?.headings).toEqual(['Plan'])
      expect(links.spaceTags.map((one) => one.tag)).toEqual(['shared'])
      const graph = links.pictureOf(false)
      expect(graph.edges.map((one) => one.both)).toEqual([false])
    } finally {
      links.lockedAt = () => false
      links.locksSeen = () => ''
    }
  })
  test('hands every open note a fresh index when a lock opens or shuts, so embeds draw again', async () => {
    await space({ 'Plan.md': '# Plan' })
    let seen = 'one'
    links.locksSeen = () => seen
    try {
      const before = links.index(at('Plan.md'))
      expect(links.index(at('Plan.md'))).toBe(before)
      seen = 'two'
      expect(links.index(at('Plan.md'))).not.toBe(before)
    } finally {
      links.locksSeen = () => ''
    }
  })
})
describe('a move that leaves a bare link pointing at a namesake', () => {
  test('a note moved away from its linker gets a path that still reaches it', async () => {
    await space({ 'Plan.md': '# Plan', 'X/Plan.md': '# X', 'One.md': 'see [[Plan]]\n' })
    notes['Y/Plan.md'] = notes['Plan.md'] ?? ''
    delete notes['Plan.md']
    await links.retarget(at('Plan.md'), at('Y/Plan.md'), ROOT, () => null, { moved: true })
    links.notesMoved(at('Plan.md'), at('Y/Plan.md'))
    expect(notes['One.md']).toBe('see [[Y/Plan]]\n')
    expect(links.backlinks(at('Y/Plan.md')).map((one) => one.path)).toEqual(['One.md'])
  })
  test('a folder renamed past a namesake gets a path that still reaches its note', async () => {
    await space({ 'A/Plan.md': '# A', 'Z/Plan.md': '# Z', 'One.md': 'see [[Plan]]\n' })
    notes['Zz/Plan.md'] = notes['A/Plan.md'] ?? ''
    delete notes['A/Plan.md']
    await links.retarget(at('A'), at('Zz'), ROOT, () => null, { moved: true })
    expect(notes['One.md']).toBe('see [[Zz/Plan]]\n')
  })
  test('a note moved beside a namesake of what it links to keeps reaching the old one', async () => {
    await space({ 'Other.md': '# Other', 'X/Other.md': '# X', 'Plan.md': 'see [[Other]]\n' })
    notes['X/Plan.md'] = notes['Plan.md'] ?? ''
    delete notes['Plan.md']
    await links.retarget(at('Plan.md'), at('X/Plan.md'), ROOT, () => null, { moved: true })
    expect(notes['X/Plan.md']).toBe('see [[/Other]]\n')
  })
  test('a note renamed beside a link to its new namesake leaves that link reaching the old one', async () => {
    await space({ 'Plan.md': '# Plan', 'a/Draft.md': '# Draft', 'a/n.md': 'see [[Plan]]\n' })
    notes['a/Plan.md'] = notes['a/Draft.md'] ?? ''
    delete notes['a/Draft.md']
    await links.retarget(at('a/Draft.md'), at('a/Plan.md'), ROOT, () => null, { moved: true })
    links.notesMoved(at('a/Draft.md'), at('a/Plan.md'))
    expect(notes['a/n.md']).toBe('see [[/Plan]]\n')
    expect(links.backlinks(at('Plan.md')).map((one) => one.path)).toEqual(['a/n.md'])
    expect(links.backlinks(at('a/Plan.md'))).toEqual([])
  })
  test('a note made beside a link to its namesake is told it would take that link over', async () => {
    await space({
      'Plan.md': '# top plan',
      'Roadmap.md': '# road',
      'sub/Other.md': 'see [[Plan]] and [p](Plan.md) and [q](/Plan.md)\n',
      'sub/Note.md': '## Plan\n',
      'far/Note.md': 'see [[Roadmap]]\n',
    })
    expect(links.takesOver(at('sub/Plan.md'))).toBe(true)
    expect(links.takesOver(at('sub/Roadmap.md'))).toBe(false)
    expect(links.takesOver(at('far/Roadmap.md'))).toBe(true)
    expect(links.takesOver(at('sub/Budget.md'))).toBe(false)
    expect(links.takesOver(at('Plan.md'))).toBe(false)
  })
  test('a note moved beside a link to its namesake leaves that link reaching the old one', async () => {
    await space({
      'Plan.md': '# Plan',
      'b/Plan.md': '# B',
      'a/n.md': 'see [[Plan]] and [x](Plan.md)\n',
    })
    notes['a/Plan.md'] = notes['b/Plan.md'] ?? ''
    delete notes['b/Plan.md']
    await links.retarget(at('b/Plan.md'), at('a/Plan.md'), ROOT, () => null, { moved: true })
    links.notesMoved(at('b/Plan.md'), at('a/Plan.md'))
    expect(notes['a/n.md']).toBe('see [[/Plan]] and [x](../Plan.md)\n')
    expect(links.backlinks(at('a/Plan.md'))).toEqual([])
  })
  test('a markdown link by name keeps reaching its note when a move makes another namesake nearer', async () => {
    await space({
      'a/Road.md': '# A',
      'c/Road.md': '# C',
      'Draft.md': '[x](Road.md) and [[Road]]\n',
    })
    notes['Archive/z/Road.md'] = notes['a/Road.md'] ?? ''
    delete notes['a/Road.md']
    await links.retarget(at('a'), at('Archive/z'), ROOT, () => null, { moved: true })
    expect(notes['Draft.md']).toBe('[x](Archive/z/Road.md) and [[z/Road]]\n')
  })
  test('a markdown link by name follows its note past a namesake that is now nearer', async () => {
    await space({ 'b/Road.md': '# B', 'c/Road.md': '# C', 'Draft.md': '[x](Road.md)\n' })
    notes['x/y/Road.md'] = notes['b/Road.md'] ?? ''
    delete notes['b/Road.md']
    await links.retarget(at('b/Road.md'), at('x/y/Road.md'), ROOT, () => null, { moved: true })
    expect(notes['Draft.md']).toBe('[x](x/y/Road.md)\n')
  })
  test('a note renamed to an alias another note answers to leaves the alias link reaching that note', async () => {
    await space({
      'People/Robert.md': '---\naliases: [Bob]\n---\n# Robert',
      'Draft.md': '# Draft',
      'x.md': 'see [[Bob]] and [[Bob#Intro]] and ![[Bob]]\n| [[Bob]] |\n',
    })
    notes['Bob.md'] = notes['Draft.md'] ?? ''
    delete notes['Draft.md']
    await links.retarget(at('Draft.md'), at('Bob.md'), ROOT, () => null, { moved: true })
    links.notesMoved(at('Draft.md'), at('Bob.md'))
    expect(notes['x.md']).toBe('see [[Robert|Bob]] and [[Robert#Intro|Bob]] and ![[Robert]]\n| [[Robert\\|Bob]] |\n')
    expect(links.backlinks(at('People/Robert.md')).map((one) => one.path)).toEqual(['x.md', 'x.md', 'x.md', 'x.md'])
    expect(links.backlinks(at('Bob.md'))).toEqual([])
  })
  test('a renamed note that answers to its old name keeps links a namesake would take', async () => {
    await space({
      'People/Bob.md': '---\naliases: [Bob]\n---\n# Bob',
      'Old/Bob.md': '# other Bob',
      'People/x.md': 'see [[Bob]] and [[Bob#H]]\n',
    })
    notes['People/Robert.md'] = notes['People/Bob.md'] ?? ''
    delete notes['People/Bob.md']
    await links.retarget(at('People/Bob.md'), at('People/Robert.md'), ROOT, () => null, {
      moved: true,
    })
    expect(notes['People/x.md']).toBe('see [[Robert]] and [[Robert#H]]\n')
  })
  test('a renamed note that answers to its old name keeps links a nearer alias holder would take', async () => {
    await space({
      'Plan.md': '---\naliases: [Plan]\n---\n',
      'a/Notes.md': '---\naliases: [Plan]\n---\n',
      'a/x.md': 'see [[Plan]]\n',
    })
    notes['Roadmap.md'] = notes['Plan.md'] ?? ''
    delete notes['Plan.md']
    await links.retarget(at('Plan.md'), at('Roadmap.md'), ROOT, () => null, { moved: true })
    expect(notes['a/x.md']).toBe('see [[Roadmap]]\n')
  })
  test('another note with the alias moving nearer leaves the alias link where it was', async () => {
    await space({
      'People/Robert.md': '---\naliases: [Bob]\n---\n',
      'Zoo/Bobby.md': '---\naliases: [Bob]\n---\n',
      'Team/x.md': 'see [[Bob]] and [[Bob|]]\nrow | [[Bob]] | end\n',
    })
    notes['Team/Bobby.md'] = notes['Zoo/Bobby.md'] ?? ''
    delete notes['Zoo/Bobby.md']
    await links.retarget(at('Zoo/Bobby.md'), at('Team/Bobby.md'), ROOT, () => null, {
      moved: true,
    })
    expect(notes['Team/x.md']).toBe('see [[Robert|Bob]] and [[Robert|Bob]]\nrow | [[Robert\\|Bob]] | end\n')
  })
  test('a note moved away from an alias link keeps it when another note shares the alias', async () => {
    await space({
      'A/X.md': '---\naliases: [Bob]\n---\n',
      'B/Y.md': '---\naliases: [Bob]\n---\n',
      'A/n.md': 'see [[Bob]]\n',
    })
    notes['C/X.md'] = notes['A/X.md'] ?? ''
    delete notes['A/X.md']
    await links.retarget(at('A/X.md'), at('C/X.md'), ROOT, () => null, { moved: true })
    expect(notes['A/n.md']).toBe('see [[X|Bob]]\n')
  })
  test('a link that still reaches its note after the move is left as written', async () => {
    await space({ 'Plan.md': '# Plan', 'One.md': 'see [[Plan]]\n', 'Two.md': '[[Other]]\n' })
    notes['Y/Plan.md'] = notes['Plan.md'] ?? ''
    delete notes['Plan.md']
    expect(await links.retarget(at('Plan.md'), at('Y/Plan.md'), ROOT, () => null, { moved: true })).toBe(0)
    expect(notes['One.md']).toBe('see [[Plan]]\n')
  })
})
describe('a rename while the space is still being read', () => {
  test('waits for the rows and rewrites the links to the note', async () => {
    const scan = await opening({ 'Plan.md': '# Plan', 'One.md': 'see [[Plan]]\n' })
    const renamed = links.retarget(at('Plan.md'), at('Roadmap.md'), ROOT)
    await scan.land()
    expect(await renamed).toBe(1)
    expect(notes['One.md']).toBe('see [[Roadmap]]\n')
  })
  test('rewrites the links even when the rows were read after the rename', async () => {
    const scan = await opening({ 'Roadmap.md': '# Plan', 'One.md': 'see [[Plan]]\n' })
    const renamed = links.retarget(at('Plan.md'), at('Roadmap.md'), ROOT, () => null, { moved: true })
    await scan.land()
    expect(await renamed).toBe(1)
    expect(notes['One.md']).toBe('see [[Roadmap]]\n')
  })
  test('and when a folder was renamed before its rows were read', async () => {
    const scan = await opening({ 'later/Plan.md': '# Plan', 'One.md': 'see [[ideas/Plan]]\n' })
    const renamed = links.retarget(at('ideas'), at('later'), ROOT, () => null, { moved: true })
    await scan.land()
    expect(await renamed).toBe(1)
    expect(notes['One.md']).toBe('see [[later/Plan]]\n')
  })
})
describe('a markdown link written from the top or by name alone', () => {
  test('is a backlink, and a rename keeps it reaching its note', async () => {
    await space({
      'ideas/Plan.md': '# Plan',
      'journal/Monday.md': 'see [Plan](Plan.md) and [it](ideas/Plan.md)\n',
    })
    expect(links.backlinks(at('ideas/Plan.md')).map((one) => one.name)).toEqual(['Monday.md', 'Monday.md'])
    expect(await links.retarget(at('ideas/Plan.md'), at('ideas/Road.md'), ROOT)).toBe(1)
    expect(notes['journal/Monday.md']).toBe('see [Plan](../ideas/Road.md) and [it](../ideas/Road.md)\n')
  })
})
describe('an attachment reached by name or from the top', () => {
  test('is followed by a rename however the link was written', async () => {
    await space(
      {
        'journal/Monday.md': '![](../files/pic.png) and ![](pic.png) and ![](files/pic.png) and [r](report.docx)\n',
      },
      ['files/pic.png', 'files/report.docx'],
    )
    expect(await links.retarget(at('files/pic.png'), at('files/photo.png'), ROOT)).toBe(1)
    expect(await links.retarget(at('files/report.docx'), at('files/rep.docx'), ROOT)).toBe(1)
    expect(notes['journal/Monday.md']).toBe(
      '![](../files/photo.png) and ![](../files/photo.png) and ![](../files/photo.png) and [r](../files/rep.docx)\n',
    )
  })
})
describe('a file renamed across the note extension', () => {
  test('becomes a note when it takes the extension and stops being one when it drops it', async () => {
    await space({ 'Other.md': 'see [[Draft]]\n', 'Plan.md': 'see [[Target]]\n', 'Target.md': '# t' }, ['Draft.txt'])
    notes['Draft.md'] = '# Draft'
    await links.follow({
      op: 'moved',
      from: at('Draft.txt'),
      to: at('Draft.md'),
      kind: 'file',
      root: ROOT,
    })
    notes['Plan.txt'] = notes['Plan.md'] ?? ''
    delete notes['Plan.md']
    await links.follow({
      op: 'moved',
      from: at('Plan.md'),
      to: at('Plan.txt'),
      kind: 'file',
      root: ROOT,
    })
    expect(links.backlinks(at('Draft.md')).map((one) => one.path)).toEqual(['Other.md'])
    expect(links.backlinks(at('Target.md'))).toEqual([])
    expect(
      links
        .held()
        .map((one) => one.path)
        .sort(),
    ).toEqual(['Draft.md', 'Other.md', 'Target.md'])
    expect(links.index(null).files).toEqual(['Plan.txt'])
  })
})
describe('a rename before the space is read at all', () => {
  test('rewrites the links from what the disk holds, waiting for nothing', async () => {
    const { spaceLinks } = await import('../src/lib/link-index/src/links.svelte')
    const early = spaceLinks()
    notes = { 'Plan.md': '# Plan', 'One.md': 'see [[Plan]]\n' }
    files = []
    const reached = vi.spyOn(startup, 'reached').mockReturnValue(false)
    void early.build(ROOT)
    const touched = await early.retarget(at('Plan.md'), at('Roadmap.md'), ROOT)
    reached.mockRestore()
    expect(touched).toBe(1)
    expect(notes['One.md']).toBe('see [[Roadmap]]\n')
  })
})
describe('a link written in a text card of a canvas', () => {
  test('follows its note when the note is renamed, with no card naming the note', async () => {
    const card = { x: 0, y: 0, width: 10, height: 10 }
    const board = JSON.stringify({
      nodes: [{ id: 'a', type: 'text', text: 'see [[Plan]]', ...card }],
      edges: [],
    })
    await import('@orden/scan/canvas')
    await space({ 'Plan.md': '# Plan' }, ['Board.canvas'])
    notes['Board.canvas'] = board
    links.canvasRead(at('Board.canvas'), board)
    await vi.waitFor(() => expect(links.held().map((one) => one.path)).toContain('Board.canvas'))
    expect(await links.retarget(at('Plan.md'), at('Roadmap.md'), ROOT)).toBe(1)
    const after = JSON.parse(notes['Board.canvas'] ?? '') as { nodes: Record<string, string>[] }
    expect(after.nodes.map((one) => one.text)).toEqual(['see [[Roadmap]]'])
  })
})
describe('a relative link to a note that is not there', () => {
  test('is no backlink of a namesake elsewhere and is left as written when it is renamed', async () => {
    await space({
      'Archive/Plan.md': '# old plan',
      'Notes/Day/x.md': 'see [p](./Plan.md) and [q](../Plan.md)',
    })
    expect(links.backlinks(at('Archive/Plan.md'))).toEqual([])
    await links.retarget(at('Archive/Plan.md'), at('Archive/Strategy.md'), ROOT)
    expect(notes['Notes/Day/x.md']).toBe('see [p](./Plan.md) and [q](../Plan.md)')
  })
})
describe('a markdown link to a file written from the top of the space or by its name', () => {
  test('names the file, follows it when it is renamed and shows it as a picture', async () => {
    await space({ 'Notes/Day/x.md': '[r](attachments/report.pdf) and [s](report.pdf)' }, [
      'attachments/report.pdf',
      'attachments/cat.png',
      'attachments/my cat.png',
    ])
    const from = at('Notes/Day/x.md')
    expect(links.targetOf(from, { kind: 'markdown', target: 'attachments/report.pdf' })).toBe('attachments/report.pdf')
    expect(links.targetOf(from, { kind: 'markdown', target: 'report.pdf' })).toBe('attachments/report.pdf')
    expect(links.targetOf(from, { kind: 'markdown', target: '/report.pdf' })).toBeNull()
    expect(links.targetOf(from, { kind: 'markdown', target: './report.pdf' })).toBeNull()
    expect(links.targetOf(from, { kind: 'markdown', target: '../attachments/report.pdf' })).toBeNull()
    expect(notePicture('attachments/cat.png', from, '')).toBe('/asset/space/attachments/cat.png')
    expect(notePicture('cat.png', from, '')).toBe('/asset/space/attachments/cat.png')
    expect(notePicture('attachments/my%20cat.png', from, '')).toBe('/asset/space/attachments/my%20cat.png')
    await links.retarget(at('attachments/report.pdf'), at('attachments/summary.pdf'), ROOT)
    expect(notes['Notes/Day/x.md']).toBe('[r](../../attachments/summary.pdf) and [s](../../attachments/summary.pdf)')
  })
  test('a picture named from the top or by name follows its rename', async () => {
    await space({ 'Notes/Day/x.md': '![](attachments/cat.png) and ![](cat.png)' }, ['attachments/cat.png'])
    const from = at('Notes/Day/x.md')
    expect(notePicture('attachments/cat.png', from, '')).toBe('/asset/space/attachments/cat.png')
    expect(notePicture('cat.png', from, '')).toBe('/asset/space/attachments/cat.png')
    await links.retarget(at('attachments/cat.png'), at('attachments/dog.png'), ROOT)
    expect(notes['Notes/Day/x.md']).toBe('![](../../attachments/dog.png) and ![](../../attachments/dog.png)')
  })
})
describe('a file named by a name that more than one folder holds', () => {
  test('is the one beside the note', async () => {
    await space({ 'Trips/Paris.md': '![](cover.jpg) [[guide.pdf]]' }, [
      'Home/cover.jpg',
      'Home/guide.pdf',
      'Trips/cover.jpg',
      'Trips/guide.pdf',
    ])
    expect(notePicture('cover.jpg', at('Trips/Paris.md'), '')).toBe('/asset/space/Trips/cover.jpg')
    expect(links.fileFor('cover.jpg', at('Trips/Paris.md'))).toBe(at('Trips/cover.jpg'))
    expect(links.targetOf(at('Trips/Paris.md'), { kind: 'wikilink', target: 'guide.pdf' })).toBe('Trips/guide.pdf')
    expect(links.targetOf(at('Notes/x.md'), { kind: 'wikilink', target: 'guide.pdf' })).toBe('Home/guide.pdf')
  })
})
describe('an alias with a slash in it', () => {
  test('is reached by a wikilink, so the note it names lists the link as a backlink', async () => {
    await space({
      'Continuous integration.md': '---\naliases: [CI/CD]\n---\n# CI\n',
      'Build.md': 'See [[CI/CD]].\n',
    })
    expect(links.targetOf(at('Build.md'), { kind: 'wikilink', target: 'CI/CD' })).toBe('Continuous integration.md')
    expect(links.backlinks(at('Continuous integration.md')).map((one) => one.path)).toEqual(['Build.md'])
  })
})
describe('a note changed on disk where the index did not hear it', () => {
  test('has its links rewritten by a retarget all the same, and a save made while the disk is read stands', async () => {
    await space({ 'Idea.md': '# Idea\n', 'Plan.md': '# Plan\n', 'Told.md': '# Told\n', 'Unheard.md': '# Unheard\n' })
    notes['Unheard.md'] = '# Unheard\n\nsee [[Idea]]\n'
    notes['Made.md'] = 'from [[Idea]]\n'
    notes['Told.md'] = '# Told\n\nold [[Idea]]\n'
    let go: () => void = () => undefined
    let taken: () => void = () => undefined
    const asked = new Promise<void>((done) => (taken = done))
    const rows = { notes: Object.entries(notes).map(([one, text]) => scanNote(one, text)), files: [] }
    holding.set(ROOT, [{ rows, gate: new Promise<void>((done) => (go = done)), taken }])
    const retargeted = links.retarget(at('Idea.md'), at('Plan.md'), ROOT)
    await Promise.race([asked, retargeted])
    notes['Told.md'] = '# Told\n\nsaved\n'
    links.noteSaved(at('Told.md'), notes['Told.md'])
    go()
    await retargeted
    expect(['Unheard.md', 'Made.md', 'Told.md'].map((one) => notes[one])).toEqual([
      '# Unheard\n\nsee [[Plan]]\n',
      'from [[Plan]]\n',
      '# Told\n\nsaved\n',
    ])
    const from = (path: string) => links.backlinks(at(path)).map((one) => one.path)
    expect([from('Plan.md').sort(), from('Idea.md')]).toEqual([['Made.md', 'Unheard.md'], []])
  })
  test.each([
    ['Projects', 'Area/Projects', 'Projects/Plan.md', 'Area/Projects/Plan.md', '../Other.md', '../../Other.md'],
    ['Plan.md', 'Projects/Plan.md', 'Plan.md', 'Projects/Plan.md', 'Other.md', '../Other.md'],
  ])(
    'a move of %s rewrites what the moved note says on disk, reading the space once',
    async (was, now, before, after, link, moved) => {
      await space({ [before]: '# Plan\n', 'Other.md': '# Other\n' })
      notes = { 'Other.md': '# Other\n', [after]: `[o](${link})\n` }
      scansAsked = 0
      await links.retarget(at(was), at(now), ROOT, () => null, { moved: true })
      expect([notes[after], scansAsked]).toEqual([`[o](${moved})\n`, 1])
      notes = { 'Other.md': '# Other\n', [before]: notes[after] ?? '' }
      links.notesMoved(at(now), at(was))
      scansAsked = 0
      await links.retarget(at(now), at(was), ROOT, () => null, { moved: true })
      expect([notes[before], scansAsked]).toEqual([`[o](${link})\n`, 1])
    },
  )
  test('a folder move rewrites a note in it the index never heard of, and the links into that note', async () => {
    await space({ 'Projects/Plan.md': '# Plan\n', 'Other.md': '# Other\n' })
    notes = {
      'Area/Work/Plan.md': '# Plan\n',
      'Area/Work/New.md': '[o](../Other.md)\n',
      'Other.md': '[n](Projects/New.md) and [[Projects/New]]\n',
    }
    scansAsked = 0
    await links.retarget(at('Projects'), at('Area/Work'), ROOT, () => null, { moved: true })
    expect([notes['Area/Work/New.md'], notes['Other.md'], scansAsked]).toEqual([
      '[o](../../Other.md)\n',
      '[n](Area/Work/New.md) and [[Area/Work/New]]\n',
      1,
    ])
  })
  test('a merge of a note the index never heard of rewrites the links in the note it went into', async () => {
    await space({ 'Plan.md': '# Plan\n' })
    notes['Idea.md'] = '# Idea\n'
    notes['Plan.md'] = '# Plan\n\nsee [[Idea]]\n'
    await links.retarget(at('Idea.md'), at('Plan.md'), ROOT)
    expect([notes['Plan.md'], notes['Idea.md']]).toEqual(['# Plan\n\nsee [[Plan]]\n', '# Idea\n'])
  })
  test('a note gone while the disk is read does not come back', async () => {
    await space({
      'Idea.md': '# Idea\n',
      'Plan.md': '# Plan\n',
      'Stay.md': 'see [[Idea]]\n',
      'Gone.md': 'see [[Idea]]\n',
    })
    let go: () => void = () => undefined
    let taken: () => void = () => undefined
    const asked = new Promise<void>((done) => (taken = done))
    const rows = { notes: Object.entries(notes).map(([one, text]) => scanNote(one, text)), files: [] }
    holding.set(ROOT, [{ rows, gate: new Promise<void>((done) => (go = done)), taken }])
    const retargeted = links.retarget(at('Idea.md'), at('Plan.md'), ROOT)
    await Promise.race([asked, retargeted])
    delete notes['Gone.md']
    links.noteGone(at('Gone.md'))
    go()
    await retargeted
    expect([notes['Stay.md'], written, links.held().some((one) => one.path === 'Gone.md')]).toEqual([
      'see [[Plan]]\n',
      ['Stay.md'],
      false,
    ])
  })
  test('is read again when the index is brought up to the disk, and only it', async () => {
    await space({
      'Idea.md': '# Idea\n',
      'Seen.md': 'see [[Idea]]\n',
      'Edited.md': '# Edited\n',
      'Same.md': '# Same\n',
    })
    notes['Edited.md'] = 'now [[Idea]]\n'
    scansAsked = 0
    reads = 0
    await links.catchUp(ROOT)
    expect([links.backlinks(at('Idea.md')).map((one) => one.path), reads, scansAsked]).toEqual([
      ['Seen.md', 'Edited.md'],
      1,
      0,
    ])
  })
  test('joins the index when it was made on disk, and leaves it when it was removed there', async () => {
    await space({ 'Idea.md': '# Idea\n', 'Old.md': 'see [[Idea]]\n' })
    delete notes['Old.md']
    notes['New.md'] = 'see [[Idea]]\n'
    await links.catchUp(ROOT)
    expect(links.backlinks(at('Idea.md')).map((one) => one.path)).toEqual(['New.md'])
  })
  test('is read once by a catch-up after the app saved it, and a catch-up that finds nothing changed touches nothing', async () => {
    await space({ 'Idea.md': '# Idea\n', 'Saved.md': '# Saved\n' })
    notes['Saved.md'] = 'see [[Idea]]\n'
    links.noteSaved(at('Saved.md'), notes['Saved.md'])
    reads = 0
    await links.catchUp(ROOT)
    const version = links.version
    await links.catchUp(ROOT)
    expect([reads, links.version === version]).toEqual([1, true])
  })
  test('is caught up by one scan when the space will not list', async () => {
    await space({ 'Idea.md': '# Idea\n', 'Edited.md': '# Edited\n' })
    notes['Edited.md'] = 'see [[Idea]]\n'
    unlisted = true
    scansAsked = 0
    await links.catchUp(ROOT)
    expect([links.backlinks(at('Idea.md')).map((one) => one.path), scansAsked]).toEqual([['Edited.md'], 1])
  })
  test('has its links rewritten by a rename even when a catch-up missed it behind an unchanged stamp', async () => {
    await space({ 'Y.md': '# Y\n', 'X.md': '# X\n', 'A.md': 'see [[X]]\n' })
    stamped.set('A.md', { size: 10, mtime: 5000, ctime: 1, mark: 'kept' })
    await links.catchUp(ROOT)
    notes['A.md'] = 'see [[Y]]\n'
    await links.catchUp(ROOT)
    notes['Z.md'] = notes['Y.md'] ?? ''
    delete notes['Y.md']
    await links.retarget(at('Y.md'), at('Z.md'), ROOT, () => null, { moved: true })
    expect(notes['A.md']).toBe('see [[Z]]\n')
  })
  test('gone from a folder a retarget moves leaves the index, and leaves no backlink', async () => {
    await space({ 'Old/A.md': 'a\n', 'Old/B.md': 'b [[X]]\n', 'X.md': '# X\n' })
    delete notes['Old/B.md']
    renamed('Old/A.md', 'New/A.md')
    await links.retarget(at('Old'), at('New'), ROOT, () => null, { moved: true })
    links.notesMoved(at('Old'), at('New'))
    expect([
      links
        .held()
        .map((one) => one.path)
        .sort(),
      links.backlinks(at('X.md')),
    ]).toEqual([['New/A.md', 'X.md'], []])
  })
  test('that the listing never shows is asked about alone, and leaves the index and its version as they were', async () => {
    await space({ 'X.md': '# X\n', 'Linked/A.md': 'a [[X]]\n' })
    passedBy.add('Linked/A.md')
    await links.catchUp(ROOT)
    const version = links.version
    await links.catchUp(ROOT)
    expect([links.version === version, links.backlinks(at('X.md')).map((one) => one.path)]).toEqual([
      true,
      ['Linked/A.md'],
    ])
  })
  test('that will not read joins the index by name once, and is not asked for again', async () => {
    await space({ 'X.md': '# X\n', 'A.md': 'see [[Huge]]\n' })
    notes['Huge.md'] = 'see [[X]]\n'
    unreadable.add('Huge.md')
    tries = 0
    await links.catchUp(ROOT)
    await links.catchUp(ROOT)
    expect([tries, links.targetOf(at('A.md'), { kind: 'wikilink', target: 'Huge' })]).toEqual([1, 'Huge.md'])
  })
  test('edited to the same size inside one tick of its time is read again, as its mark moved', async () => {
    await space({ 'X.md': '# X\n', 'Y.md': '# Y\n', 'A.md': 'see [[Y]]\n' })
    stamped.set('A.md', { size: 10, mtime: 5000, ctime: 1, mark: 'one' })
    await links.catchUp(ROOT)
    notes['A.md'] = 'see [[X]]\n'
    stamped.set('A.md', { size: 10, mtime: 5000, ctime: 1, mark: 'two' })
    await links.catchUp(ROOT)
    expect(links.backlinks(at('X.md')).map((one) => one.path)).toEqual(['A.md'])
  })
  test('with no mark is read at every catch-up, and moves nothing when it did not change', async () => {
    await space({ 'X.md': '# X\n', 'A.md': 'see [[X]]\n' })
    stamped.set('A.md', { size: 10, mtime: 5000, ctime: 1 })
    await links.catchUp(ROOT)
    const version = links.version
    reads = 0
    await links.catchUp(ROOT)
    expect([reads, links.version === version]).toEqual([1, true])
  })
  test('that could not be opened for a moment joins by name and is read again at the next catch-up', async () => {
    await space({ 'X.md': '# X\n', 'A.md': 'see [[Late]]\n' })
    notes['Late.md'] = 'see [[X]]\n'
    unopened.add('Late.md')
    await links.catchUp(ROOT)
    const named = links.targetOf(at('A.md'), { kind: 'wikilink', target: 'Late' })
    unopened.delete('Late.md')
    await links.catchUp(ROOT)
    expect([named, links.backlinks(at('X.md')).map((one) => one.path)]).toEqual(['Late.md', ['Late.md']])
  })
  test('in a folder the listing could not read stays, and the catch-up still compares marks', async () => {
    await space({ 'X.md': '# X\n', 'Plan.md': '# Plan\n', 'Shut/A.md': 'a [[X]]\n' })
    passedBy.add('Shut/A.md')
    unopened.add('Shut/A.md')
    scansAsked = 0
    reads = 0
    await links.catchUp(ROOT)
    expect([scansAsked, reads, links.backlinks(at('X.md')).map((one) => one.path)]).toEqual([0, 0, ['Shut/A.md']])
  })
  test('read alone after a whole scan written in another key order moves nothing', async () => {
    rustShaped = true
    await space({ 'X.md': '# X\n', 'Linked/A.md': 'a [[X]]\n' })
    passedBy.add('Linked/A.md')
    const version = links.version
    await links.catchUp(ROOT)
    expect(links.version === version).toBe(true)
  })
  test('is caught up once more for any number of catch-ups asked while one runs', async () => {
    await space({ 'X.md': '# X\n', 'A.md': '# A\n' })
    notes['A.md'] = 'see [[X]]\n'
    const go = listed()
    const asked = [links.catchUp(ROOT), links.catchUp(ROOT), links.catchUp(ROOT), links.catchUp(ROOT)]
    await vi.waitFor(() => expect(listings).toBe(1))
    listing = null
    go()
    await Promise.all(asked)
    expect([listings, links.backlinks(at('X.md')).map((one) => one.path)]).toEqual([2, ['A.md']])
  })
  test('a retarget held to some notes reads only those, and not the space', async () => {
    await space({ 'Idea.md': '# Idea\n', 'Plan.md': '# Plan\n', 'Kept.md': '# Kept\n', 'Left.md': '# Left\n' })
    notes['Kept.md'] = 'see [[Idea]]\n'
    notes['Left.md'] = 'see [[Idea]]\n'
    scansAsked = 0
    await links.retarget(at('Idea.md'), at('Plan.md'), ROOT, () => null, { only: [at('Kept.md')] })
    expect([notes['Kept.md'], notes['Left.md'], scansAsked]).toEqual(['see [[Plan]]\n', 'see [[Idea]]\n', 0])
  })
})
