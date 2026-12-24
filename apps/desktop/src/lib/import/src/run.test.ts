import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { freshAnswer } from '../../../../test/disk'
import { sourceOf, type Source } from './sources'
import { linkWriting, setLinkWriting } from '../../link-format/src/api'

interface Entry {
  path: string
  name: string
  is_dir: boolean
  children: Entry[]
}
const wrote = new Set<string>()
const said = new Map<string, string>()
const opened: string[] = []
const ROOT = '/spaces/Brain'
function treeOf(paths: Iterable<string>): Entry {
  const root: Entry = { path: ROOT, name: 'Brain', is_dir: true, children: [] }
  for (const full of paths) {
    const rel = full.slice(ROOT.length + 1)
    if (rel.split('/').some((part) => part.startsWith('.'))) continue
    if (!/\.(md|pdf|canvas|base)$/i.test(rel)) continue
    let at = root
    const parts = rel.split('/')
    parts.forEach((part, i) => {
      let child = at.children.find((one) => one.name === part)
      if (!child) {
        child = {
          path: `${at.path}/${part}`,
          name: part,
          is_dir: i < parts.length - 1,
          children: [],
        }
        at.children.push(child)
      }
      at = child
    })
  }
  const sort = (entry: Entry) => {
    entry.children.sort((a, b) => (a.is_dir !== b.is_dir ? (a.is_dir ? -1 : 1) : a.name.localeCompare(b.name)))
    entry.children.forEach(sort)
  }
  sort(root)
  return root
}
const bytes = new Map<string, Uint8Array>()
const times = new Map<string, number>()
const closed: string[] = []
const emptied: string[] = []
const ws = {
  tree: null as Entry | null,
  activeSpaceId: 'old' as string | null,
  added: 0,
  refusing: false,
  deleted: [] as string[],
  spaces: [{ id: 'old', name: 'Old', root: '/spaces/Old' }] as { id: string; name: string; root: string }[],
  get files() {
    const out: Entry[] = []
    const walk = (entry: Entry) => {
      for (const child of entry.children) {
        if (child.is_dir) walk(child)
        else out.push(child)
      }
    }
    if (this.tree) walk(this.tree)
    return out
  },
  get notes() {
    return this.files.filter((one) => !/\.(pdf|canvas|base)$/i.test(one.name))
  },
  undone: { record: () => undefined },
  fileCame: () => Promise.resolve(),
  addSpace: async (name: string) => {
    if (ws.refusing) return undefined
    ws.added += 1
    const space = { id: 'new', name, root: ROOT }
    ws.spaces.push(space)
    ws.activeSpaceId = space.id
    return space
  },
  deleteSpace: async (id: string) => {
    ws.deleted.push(id)
    ws.spaces = ws.spaces.filter((one) => one.id !== id)
  },
  openUnsaved: (kind: string, text: string, name: string) => ({
    id: `tab-${kind}`,
    kind,
    doc: text,
    name,
    note: { replace: () => undefined },
  }),
  close: (id: string) => void closed.push(id),
  loadTree: async () => {
    ws.tree = treeOf(wrote)
  },
  showSpace: async (id: string) => {
    ws.activeSpaceId = id
  },
  openEntry: async (path: string) => void opened.push(path),
  showPanel: () => undefined,
  binned: [] as string[],
  bin: async (path: string) => {
    ws.binned.push(path)
    wrote.delete(path)
    bytes.delete(path)
    return { content: '', trashId: `t-${path}` }
  },
  fileGone: async () => undefined,
  savedUnder: async () => undefined,
  takeBack: async (mine: { paths: string[] }) => {
    for (const path of mine.paths) await ws.bin(path)
  },
}
let unreadable = ''
let inAccount: string | null = null
const asked: string[] = []
let garbled = ''
vi.mock('../../platform/src/tauri', () => ({
  platform: () => 'linux',
  invoke: (command: string, args: Record<string, unknown>) => {
    const path = String(args.path)
    if (command === 'look_note') return Promise.resolve({ kind: wrote.has(path) ? 'unread' : 'gone' })
    if (command === 'write_note' || command === 'write_bytes') wrote.add(path)
    if (command === 'write_note') {
      said.set(path, String(args.content))
      bytes.set(path, new TextEncoder().encode(String(args.content)))
    }
    if (command === 'write_bytes') {
      if (unreadable && path.endsWith(unreadable)) return Promise.reject(new Error('disk full'))
      bytes.set(path, args.bytes as Uint8Array)
    }
    if (command === 'read_file') {
      const held = bytes.get(path)
      if (held && garbled && path.endsWith(garbled)) return Promise.resolve(new Uint8Array([1, 2, 3]).buffer)
      return held ? Promise.resolve(held.slice().buffer) : Promise.reject(new Error('gone'))
    }
    if (command === 'remove_empty_folder') emptied.push(path)
    if (command === 'read_tree' && (args.options as { showHidden?: boolean } | undefined)?.showHidden) {
      const inside = [...wrote].filter((one) => one.startsWith(`${String(args.root)}/`))
      const spelledByWindows = inside.map((one) => one.replaceAll('/', '\\'))
      return Promise.resolve({
        path: args.root,
        is_dir: true,
        children: spelledByWindows.map((path) => ({ path, is_dir: false, children: [] })),
      })
    }
    if (command === 'set_file_times') times.set(path, Number(args.modified))
    if (command === 'file_stamp') return Promise.resolve(times.has(path) ? { modified: times.get(path) } : null)
    if (typeof args.fresh === 'string') return Promise.resolve(freshAnswer(args))
    return Promise.resolve()
  },
  joinPath: (dir: string, relative: string) => `${dir}/${relative}`,
  isNative: false,
  isDesktop: true,
}))
vi.mock('../../workspace/src/api', () => ({
  workspace: ws,
  firstVisiting: () => Promise.resolve({ firstVisit: { fresh: false, answered: () => undefined } }),
}))
vi.mock('../../sync-store/src/api', () => ({ sync: { nudge: () => undefined, remoteIdFor: () => inAccount } }))
vi.mock('../../spaces/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../spaces/src/api')>()),
  deleteSpace: async ({ id }: { id: string }) => void asked.push(id),
}))
vi.mock('../../web-backend/src/api', () => ({ ownKeys: async () => ({ ownKeysTaken: () => null }) }))
vi.mock('../../ui-kit/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../ui-kit/src/api')>()),
  viewport: { drawer: false },
}))
const { ImportRun, runs, startImport } = await import('./run.svelte')
const { busy } = await import('../../ui-kit/src/api')
const file = (path: string, body: string | Uint8Array = 'x'): Source =>
  sourceOf(path, typeof body === 'string' ? new TextEncoder().encode(body) : body)
async function brought(sources: Source[], name = 'Brain') {
  const run = new ImportRun({ name, label: 'my vault', where: '/Users/me/Brain', read: async () => ({ sources }) })
  runs.set(run.id, run)
  await run.start()
  return run
}
const VAULT = [file('.obsidian/app.json', '{}')]
beforeEach(() => {
  runs.clear()
  wrote.clear()
  said.clear()
  bytes.clear()
  times.clear()
  closed.length = 0
  unreadable = ''
  garbled = ''
  setLinkWriting('wikilink')
  opened.length = 0
  ws.tree = null
  ws.activeSpaceId = 'old'
  ws.added = 0
  ws.refusing = false
  ws.deleted = []
  ws.binned = []
  ws.spaces = [{ id: 'old', name: 'Old', root: '/spaces/Old' }]
  busy.troubles.only()
})
describe('an import', () => {
  test('brings files and changes no setting, whatever the app it came from had set', async () => {
    const { modes } = await import('../../modes/src/api')
    const { shortcuts } = await import('../../shortcuts/src/api')
    const settings = () => ({
      vim: modes.vim,
      quietMarks: modes.quietMarks,
      preset: shortcuts.preset,
      linkWriting: linkWriting(),
    })
    const before = settings()
    const obsidian = await brought([
      file(
        '.obsidian/app.json',
        JSON.stringify({
          vimMode: true,
          strictLineBreaks: true,
          useMarkdownLinks: true,
          newLinkFormat: 'relative',
          attachmentFolderPath: './',
        }),
      ),
      file('Home.md', '# Home\n'),
    ])
    expect(wrote).toContain(`${ROOT}/Home.md`)
    await obsidian.complete()
    expect(settings()).toEqual(before)
    const notion = await brought([file('Plan 0123456789abcdef0123456789abcdef.md', '# Plan\n')], 'Notion')
    expect(notion.format).toBe('notion')
    await notion.complete()
    expect(settings()).toEqual(before)
  })
})
describe('an import into a new space', () => {
  test('is ready for review once every file is written and checked, and opens on its first note when completed', async () => {
    const run = await brought([
      ...VAULT,
      file('Attachments/Paper.pdf', new Uint8Array([0x25, 0x50, 0x44, 0x46])),
      file('Boards/Map.canvas', '{"nodes":[],"edges":[]}'),
      file('Welcome.md', '# Welcome\n\nStart here.'),
    ])
    expect(run.phase).toBe('review')
    expect(run.tally).toEqual({ notes: 1, files: 2, skipped: 0, failed: 0 })
    expect(run.fraction).toBe(1)
    expect([...wrote].filter((path) => path.includes('/.'))).toEqual([`${ROOT}/.vault.json`])
    expect(opened).toEqual([])
    await run.complete()
    expect(closed).toEqual(['tab-import'])
    expect(opened).toEqual([`${ROOT}/Welcome.md`])
  })
  test('keeps its wikilinks when the Links setting was last on markdown links', async () => {
    setLinkWriting('shortest')
    await brought([
      ...VAULT,
      file('Home.md', 'See [[Plan]] and ![[diagram.png]].\n'),
      file('Plan.md', '# Plan\n'),
      file('diagram.png', 'png'),
    ])
    expect(linkWriting()).toBe('shortest')
    expect(said.get(`${ROOT}/Home.md`)).toBe('See [[Plan]] and ![[diagram.png]].\n')
  })
  test('holding nothing but Obsidian housekeeping makes no empty space and says why', async () => {
    const run = await brought([...VAULT, file('.obsidian/workspace.json', '{}'), file('.trash/Old.md', 'gone')])
    expect(run.phase).toBe('failed')
    expect(ws.added).toBe(0)
    expect(busy.trouble).toBe('Nothing in there can be read as notes.')
  })
  test('lists what it left behind, such as files in iCloud rather than on this Mac', async () => {
    const run = await brought([
      ...VAULT,
      file('.Plan.md.icloud', 'bplist00'),
      file('.Budget.md.icloud', 'bplist00'),
      file('Attachments/.diagram.png.icloud', 'bplist00'),
      file('Home.md', '# Home\n\nSee [[Plan]] and [[Budget]].\n'),
    ])
    expect(wrote).toContain(`${ROOT}/Home.md`)
    expect(run.rows.filter((row) => row.kind === 'skipped')).toEqual([
      { kind: 'skipped', path: '', why: '3 files are in iCloud rather than on this Mac' },
    ])
  })
  test('with every note in iCloud says so, rather than only that nothing could be read', async () => {
    await brought([...VAULT, file('.Plan.md.icloud', 'bplist00'), file('.Budget.md.icloud', 'bplist00')])
    expect(busy.trouble).toBe('Nothing in there can be read as notes. 2 files are in iCloud rather than on this Mac')
  })
  test('says it was not written when its space cannot be made', async () => {
    ws.refusing = true
    const run = await brought([...VAULT, file('Home.md', '# Home')])
    expect(run.phase).toBe('failed')
    expect(busy.trouble).toBe('That import could not be written.')
    expect(wrote.size).toBe(0)
  })
  test('a file that cannot be read fails alone and the rest still come over', async () => {
    const broken: Source = {
      path: 'Atlas/Scan.tiff',
      text: () => Promise.reject(new Error('x')),
      bytes: () => Promise.reject(new Error('Atlas/Scan.tiff could not be read.')),
    }
    const run = await brought([...VAULT, broken, file('Home.md', '# Home\n')])
    expect(run.phase).toBe('review')
    expect(run.rows.filter((row) => row.kind === 'failed')).toEqual([
      { kind: 'failed', path: 'Atlas/Scan.tiff', why: 'Could not be read.' },
    ])
    expect(run.tally.notes).toBe(1)
  })
  test('reads a file only when it is written, one after another, so a vault of any size fits', async () => {
    const heard: string[] = []
    const film = (path: string): Source => ({
      ...file(path),
      bytes: async () => {
        heard.push(`${path} after ${[...wrote].filter((one) => one.includes('Film')).length}`)
        return new Uint8Array([1])
      },
    })
    const run = await brought([...VAULT, film('Film 1.mp4'), film('Film 2.mp4'), file('Home.md', '# Home\n')])
    expect(run.tally).toEqual({ notes: 1, files: 2, skipped: 0, failed: 0 })
    expect(heard.slice(0, 2)).toEqual(['Film 1.mp4 after 0', 'Film 2.mp4 after 1'])
  })
  test('a file that cannot be written fails alone and the rest still come over', async () => {
    unreadable = 'diagram.png'
    const run = await brought([...VAULT, file('diagram.png', 'png'), file('Home.md', '# Home\n')])
    expect(run.rows.find((row) => row.kind === 'failed')).toEqual({
      kind: 'failed',
      path: 'diagram.png',
      why: 'Disk full',
    })
    expect(run.tally).toMatchObject({ notes: 1, files: 0, failed: 1 })
  })
  test('a file whose written bytes differ from the source fails the check', async () => {
    garbled = 'diagram.png'
    const run = await brought([...VAULT, file('diagram.png', 'png'), file('Home.md', '# Home\n')])
    expect(run.rows.find((row) => row.kind === 'failed')).toEqual({
      kind: 'failed',
      path: 'diagram.png',
      why: 'What was written differs from the source.',
    })
    expect(run.tally).toMatchObject({ notes: 1, files: 0, failed: 1 })
  })
  test('cancelled, takes its space away again and goes back to the space it came from', async () => {
    const run = await brought([...VAULT, file('Home.md', '# Home\n')])
    await run.cancel()
    expect(ws.deleted).toEqual(['new'])
    expect(ws.activeSpaceId).toBe('old')
    expect(runs.has(run.id)).toBe(false)
  })
  test.each(['My first thought.md', '.env'])(
    'cancelled once %s was put there, takes back what it brought and leaves the space with it',
    async (name) => {
      const run = await brought([...VAULT, file('Home.md', '# Home\n')])
      wrote.add(`${ROOT}/${name}`)
      await run.cancel()
      expect([ws.deleted, [...wrote]]).toEqual([[], [`${ROOT}/.vault.json`, `${ROOT}/${name}`]])
    },
  )
  test('cancelled once the account has the space, asks before the space goes', async () => {
    inAccount = 'r1'
    onTestFinished(() => {
      inAccount = null
    })
    const run = await brought([...VAULT, file('Home.md', '# Home\n')])
    await run.cancel()
    expect([ws.deleted, asked, [...wrote]]).toEqual([[], ['new'], [`${ROOT}/.vault.json`]])
  })
  test('cancelled while it reads, stops reading and leaves no space behind', async () => {
    let release = (): void => undefined
    const held = new Promise<void>((done) => (release = done))
    const slow: Source = {
      path: 'Slow.md',
      text: () => held.then(() => '# Slow\n'),
      bytes: () => held.then(() => new Uint8Array()),
    }
    const run = new ImportRun({
      name: 'Brain',
      label: 'my vault',
      read: async () => ({ sources: [...VAULT, slow, file('Next.md', '# Next\n')] }),
    })
    runs.set(run.id, run)
    const running = run.start()
    await vi.waitFor(() => expect(run.space).not.toBeNull())
    const cancelling = run.cancel()
    release()
    await Promise.all([running, cancelling])
    expect(ws.deleted).toEqual(['new'])
    expect(wrote).not.toContain(`${ROOT}/Next.md`)
  })
  test('writes a prompt with every count and every file that failed or was skipped', async () => {
    unreadable = 'diagram.png'
    const run = await brought([
      ...VAULT,
      file('.Plan.md.icloud', 'bplist00'),
      file('diagram.png', 'png'),
      file('Home.md', '# Home\n'),
    ])
    expect(run.prompt).toBe(
      [
        'I am importing my vault (/Users/me/Brain) into Orden, as the new space “Brain”.',
        '1 note and 0 other files were imported. 1 file was skipped and 1 failed.',
        '',
        'These files failed:',
        '- diagram.png: Disk full',
        '',
        'These files were skipped:',
        '- 1 file is in iCloud rather than on this Mac',
        '',
        'Fix these files in the source so Orden can import them, or tell me why they can’t be imported.',
      ].join('\n'),
    )
  })
})
describe('an import into a space that is already there', () => {
  const MINE = { id: 'mine', name: 'Mine', root: '/spaces/Mine' }
  async function into(folder: string) {
    ws.spaces.push(MINE)
    const run = new ImportRun({
      name: 'Notion',
      label: 'my Notion export',
      into: { root: MINE.root, folder },
      read: async () => ({
        plan: { format: 'markdown', files: [{ kind: 'note', path: 'Plan.md', text: '# Plan\n' }], lost: [] },
      }),
    })
    runs.set(run.id, run)
    await run.start()
    return run
  }
  test('writes into the folder it was sent to and opens its tab in that space', async () => {
    const run = await into('Imported')
    expect(run.phase).toBe('review')
    expect(wrote).toContain(`${MINE.root}/Imported/Plan.md`)
    expect(ws.activeSpaceId).toBe('mine')
    expect(run.kept().made).toBe(false)
  })
  test('cancelled, takes back only what it wrote and leaves the space where it was', async () => {
    const run = await into('Imported')
    await run.cancel()
    expect(ws.binned).toEqual([`${MINE.root}/Imported/Plan.md`])
    expect(ws.deleted).toEqual([])
    expect(closed).toEqual(['tab-import'])
  })
})
test('an import started while another runs waits for it, and both land', async () => {
  const one = startImport({ name: 'One', label: 'one', read: async () => ({ sources: [file('One.md', 'one')] }) })
  const two = startImport({ name: 'Two', label: 'two', read: async () => ({ sources: [file('Two.md', 'two')] }) })
  await Promise.all([one, two])
  expect([...wrote].sort()).toEqual([`${ROOT}/One.md`, `${ROOT}/Two.md`])
  expect([...runs.values()].map((run) => run.phase)).toEqual(['review', 'review'])
})
describe('the same export brought into one folder twice', () => {
  const ROOM = '/spaces/Mine'
  const bring = () => ({
    name: 'Notion',
    label: 'my Notion export',
    into: { root: ROOM, folder: 'In' },
    read: async () => ({
      plan: {
        format: 'markdown' as const,
        files: Array.from({ length: 40 }, (_, at) => ({
          kind: 'note' as const,
          path: `N${at}.md`,
          text: 'words\n',
          times: { modified: 1_000_000 },
        })),
        lost: [],
      },
    }),
  })
  const there = () => [...wrote].filter((one) => one.startsWith(ROOM)).length
  beforeEach(() => {
    ws.spaces.push({ id: 'mine', name: 'Mine', root: ROOM })
  })
  test('what the second found standing is its own once the first is cancelled, whatever its time', async () => {
    await startImport(bring())
    times.set(`${ROOM}/In/N0.md`, 9_000_000)
    await startImport(bring())
    const [one, two] = [...runs.values()]
    expect(two?.tally).toEqual({ notes: 40, files: 0, skipped: 0, failed: 0 })
    await one?.cancel()
    expect(there()).toBe(40)
    await two?.cancel()
    expect(there()).toBe(0)
  })
  test('the first cancelled while it writes is all taken back before the second looks', async () => {
    const add = wrote.add.bind(wrote)
    const writing = vi.spyOn(wrote, 'add')
    const partway = new Promise<void>((reached) => {
      writing.mockImplementation((path) => {
        if (path === `${ROOM}/In/N6.md`) reached()
        return add(path)
      })
    })
    const first = startImport(bring())
    const second = startImport(bring())
    await partway
    writing.mockRestore()
    const [one] = [...runs.values()]
    expect(one?.phase).toBe('writing')
    await Promise.all([one?.cancel(), first, second])
    const [two] = [...runs.values()]
    expect(two?.phase).toBe('review')
    expect(two?.tally).toEqual({ notes: 40, files: 0, skipped: 0, failed: 0 })
    expect(there()).toBe(40)
  })
})
test('a file beside an export that its format does not read is listed as skipped', async () => {
  const run = await brought([file('Costs.csv', 'What,Euro\nTent,90'), file('Map.png', 'png')])
  expect(run.format).toBe('table')
  expect(run.rows).toContainEqual({ kind: 'skipped', path: 'Map.png' })
})
describe('a browser brought in', () => {
  test('that fails partway takes back its spaces and pages, no space it did not make, and says why', async () => {
    emptied.length = ws.binned.length = ws.deleted.length = 0
    const run = new ImportRun({
      label: 'Safari',
      land: async (told) => {
        told.made.push((await ws.addSpace('Safari')) as never)
        told.mine.push({ kind: 'import', paths: ['/spaces/Old/Later/Home.url'], wrote: {} })
        throw new Error('the disk is full')
      },
    })
    runs.set(run.id, run)
    await run.start()
    expect(busy.trouble).toBe('the disk is full')
    expect(ws.deleted).toEqual(['new'])
    expect(ws.binned).toEqual(['/spaces/Old/Later/Home.url'])
    expect(emptied).toEqual(['/spaces/Old/Later'])
  })
  const page = (path: string) => ({ from: path, path, file: { kind: 'note' as const, path, text: '' }, fresh: true })
  test('lists the pages it landed, and cancelled takes it all back', async () => {
    const HELD = { id: 'held', name: 'Held', root: '/spaces/Held' }
    ws.spaces.push(HELD)
    const run = new ImportRun({
      label: 'Safari',
      words: { notes: 'pages', files: 'other files' },
      land: async (told) => {
        const space = await ws.addSpace('Safari')
        told.made.push(space as never)
        const landed = [page(`${ROOT}/Favourites/Home.url`), page(`${HELD.root}/Read later.url`)]
        told.landed.push(...landed)
        told.mine.push({ kind: 'import', paths: landed.map((one) => one.path), wrote: {} })
        told.lost.push('Saved tab groups stay in Safari')
        return space as never
      },
    })
    runs.set(run.id, run)
    await run.start()
    expect(run.phase).toBe('review')
    expect(run.tally).toEqual({ notes: 2, files: 0, skipped: 1, failed: 0 })
    await run.cancel()
    expect(ws.binned).toEqual([`${ROOT}/Favourites/Home.url`, `${HELD.root}/Read later.url`])
    expect(ws.deleted).toEqual(['new'])
  })
})
test('completed, opens a welcome note at the top of the space rather than one deep in a folder', async () => {
  const run = await brought([
    ...VAULT,
    file('_system/maintenance/Spec.md', '# Spec\n'),
    file('Diary.md', '# Diary\n'),
    file('README.md', '# Read me\n'),
  ])
  await run.complete()
  expect(opened).toEqual([`${ROOT}/README.md`])
})
