import { tokenOf, withLook } from '../../../../test/look'
import '../../sync-ports'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { ChangedSince, needPort, providePort, type Read, WriteRefused } from '@orden/contracts'

const notes = new Map<string, string>()
const renames: Record<string, unknown>[] = []
const trashed: Record<string, unknown>[] = []
const unreadable = new Set<string>()
const aside = new Set<string>()
const asked: { command: string; raw: boolean | undefined }[] = []
const trees = new Map<string, unknown>()
const deleted: string[] = []
const saved: unknown[][] = []
const rootIs: { id: string | null; leaves?: boolean } = { id: 'disk' }
const host = { native: false, desktop: false, unsure: false, full: false }
const made: string[] = []
vi.mock('../../platform/src/tauri', () => ({
  get isNative() {
    return host.native
  },
  get isDesktop() {
    return host.desktop
  },
  platform: () => 'web',
  invoke: withLook((command: string, args?: { path?: string; from?: string; to?: string; raw?: boolean }) => {
    const path = args?.path ?? ''
    if (['read_note', 'file_there', 'path_exists'].includes(command)) asked.push({ command, raw: args?.raw })
    const was = (args as { was?: 'none' | { token?: string } } | undefined)?.was
    if (was !== undefined && ['write_note', 'write_bytes', 'delete_note', 'trash_item'].includes(command)) {
      const now = notes.get(path)
      const held =
        was === 'none'
          ? now === undefined && !unreadable.has(path)
          : now !== undefined && was.token !== undefined && was.token === tokenOf(now)
      if (!held) return Promise.resolve('changed')
    }
    if (command === 'create_folder') return Promise.resolve(void made.push(path))
    if (rootIs.leaves && (command === 'write_note' || command === 'write_bytes')) rootIs.id = 'mount point'
    if (command === 'write_note') {
      notes.set(path, (args as { content: string }).content)
      return Promise.resolve()
    }
    if (command === 'rename_note') {
      renames.push({ ...args })
      const holder = args?.to?.replace(/\.pdf$/i, '')
      const held = (args as { hold?: boolean }).hold === true
      if (args?.to?.endsWith('.pages.pdf') && holder && notes.has(holder) && !held)
        return Promise.reject(new Error(`${holder} is already there`))
      const { from = '', to = '' } = args ?? {}
      if (notes.has(from)) notes.set(to, notes.get(from)!)
      notes.delete(from)
      const alone = (args as { alone?: boolean }).alone === true
      if (from.endsWith('.pages') && notes.has(`${from}.pdf`)) {
        notes.set(`${to}.pdf`, notes.get(`${from}.pdf`)!)
        notes.delete(`${from}.pdf`)
      }
      if (from.endsWith('.pdf') && !alone) {
        const sidecar = notes.get(`${from}.highlights.json`)
        notes.delete(`${from}.highlights.json`)
        if (sidecar === undefined) notes.delete(`${to}.highlights.json`)
        else notes.set(`${to}.highlights.json`, sidecar)
      }
      return Promise.resolve()
    }
    if (command === 'write_bytes') {
      notes.set(path, `bytes ${String((args as { bytes?: Uint8Array }).bytes?.length ?? 0)}`)
      return Promise.resolve()
    }
    if (command === 'trash_item') {
      trashed.push({ ...args })
      notes.delete(path)
      unreadable.delete(path)
      if (path.endsWith('.pdf') && (args as { alone?: boolean }).alone !== true) notes.delete(`${path}.highlights.json`)
      return Promise.resolve({ id: `trash:${path}` })
    }
    if (command === 'remove_empty_folder') {
      return Promise.resolve([...notes.keys()].some((one) => one.startsWith(`${path}/`)) ? 'filled' : null)
    }
    if (command === 'put_back_note') {
      if (aside.has(path)) notes.set(path, 'back')
      return Promise.resolve()
    }
    if (command === 'root_identity') return Promise.resolve(path === '/s' ? rootIs.id : null)
    if (command === 'file_stamp') return Promise.resolve(null)
    if (command === 'read_tree') {
      const root = (args as { root?: string }).root ?? ''
      const tree = trees.get(root)
      return tree ? Promise.resolve(tree) : Promise.reject(new Error(`no folder at ${root}`))
    }
    if (command === 'path_exists' || command === 'file_there') {
      if (host.unsure) return Promise.reject(new Error('the disk would not say'))
      return Promise.resolve(notes.has(path) || unreadable.has(path))
    }
    if (command === 'gone_from') {
      asked.push({ command: `gone_from ${path}`, raw: args?.raw })
      if (host.unsure) return Promise.reject(new Error('the disk would not say'))
      return Promise.resolve((args as { names: string[] }).names.filter((name) => !notes.has(`${path}/${name}`)))
    }
    if (command === 'delete_note') {
      deleted.push(path)
      notes.delete(path)
      unreadable.delete(path)
      return Promise.resolve()
    }
    if (command === 'snapshot_note' && !host.full) return Promise.resolve()
    if (command === 'read_note' && notes.has(path)) return Promise.resolve(notes.get(path))
    return Promise.reject(new Error(`nothing at ${path}`))
  }),
}))
vi.mock('../../accounts/src/client', () => ({ api: {}, BASE: '' }))
vi.mock('../../crate/src/api', () => ({
  scanSpace: () => Promise.reject(new Error('could not put back /s/Plan.md')),
}))
const { appWorld } = await import('./api')
const { RootDisk } = await import('./root-disk')
const GONE = { kind: 'gone' } as const
const { invoke, look, oneWriteAt } = await import('../../platform/src/api')
const { links } = await import('../../link-index/src/api')
links.hearSaves((...said) => saved.push(said))
beforeEach(() => {
  rootIs.id = 'disk'
  notes.clear()
  notes.set('/s/Plan.md', '# Plan\n')
  renames.length = 0
  trashed.length = 0
  saved.length = 0
  unreadable.clear()
  aside.clear()
  deleted.length = 0
  host.native = false
  host.desktop = false
  host.unsure = false
  host.full = false
  made.length = 0
})
test('a space whose scan fails on the desktop has no listing, so a note held aside is never taken for one that is missing', async () => {
  host.desktop = true
  trees.set('/s', { path: '/s', is_dir: true, children: [] })
  try {
    const listing = appWorld(() => null, {} as Parameters<typeof appWorld>[1]).list?.('/s')
    await expect(listing).rejects.toThrow('could not put back')
  } finally {
    trees.clear()
  }
})
describe('one look at a file, for sync and for everyone else', () => {
  for (const native of [true, false]) {
    test(`sync and the platform tell a note, a missing file and an unreadable one apart alike (${native ? 'native' : 'web'})`, async () => {
      notes.set('/s/Plan.md', 'plan')
      unreadable.add('/s/Odd.md')
      const { disk } = appWorld(() => null, {} as Parameters<typeof appWorld>[1])
      host.native = native
      asked.length = 0
      const seen = async (path: string) => {
        const ours = await disk.look(path)
        expect(await look(path, !native)).toEqual(ours)
        return ours
      }
      expect(await seen('/s/Plan.md')).toEqual({ kind: 'text', text: 'plan', token: expect.any(String) })
      expect(await seen('/s/Gone.md')).toEqual({ kind: 'gone' })
      expect(await seen('/s/Odd.md')).toEqual({ kind: 'unread' })
      host.unsure = true
      expect(await seen('/s/Gone.md')).toEqual({ kind: 'unread' })
      expect(new Set(asked.map((one) => one.command))).toEqual(new Set(['read_note', 'file_there']))
      expect(asked.every((one) => one.raw === (native ? undefined : true))).toBe(true)
    })
  }
})
describe("the browser's disk, as the v2 engine sees it", () => {
  const telling = {} as Parameters<typeof appWorld>[1]
  test('says a listing it could not read, rather than an empty folder', async () => {
    const world = appWorld(() => null, telling)
    expect(await world.list?.('/s')).toBeNull()
  })
  test('has a note that is there, and not one that is not', async () => {
    const { disk } = appWorld(() => null, telling)
    expect(await disk.exists('/s/Plan.md')).toBe(true)
    expect(await disk.exists('/s/Gone.md')).toBe(false)
  })
})
test('what others wrote is asked and told of through the app', () => {
  const desk = needPort('sync.workspace')
  const told: string[][] = []
  const stop = providePort('sync.workspace', {
    ...desk,
    carried: (path) => path === '/t/Theirs.md',
    carries: (from, to) => void told.push([from, to]),
  })
  const world = appWorld(() => null, {} as Parameters<typeof appWorld>[1])
  world.carries?.('/s/Theirs.md', '/t/Theirs.md')
  expect([world.theirs?.('/t/Theirs.md'), world.theirs?.('/t/Own.md'), told]).toEqual([
    true,
    false,
    [['/s/Theirs.md', '/t/Theirs.md']],
  ])
  stop()
})
describe('a note another device wrote', () => {
  test('is told to the app as heard, so no device but the one that wrote it dates its todos', async () => {
    const telling = {
      written: () => undefined,
      left: () => Promise.resolve(false),
      holdingWrites: (_from: string, run: () => Promise<void>) => run(),
    } as unknown as Parameters<typeof appWorld>[1]
    await appWorld(() => null, telling).disk.write('/s/Errands.md', '- [x] Post the letter\n', GONE)
    expect(notes.get('/s/Errands.md')).toBe('- [x] Post the letter\n')
    expect(saved).toEqual([['/s/Errands.md', '- [x] Post the letter\n', 'arrived']])
  })
  test('and so is a base, whose words come as bytes, for the view that shows it', async () => {
    const telling = { written: () => undefined, holdingWrites: () => Promise.resolve() }
    const world = appWorld(() => null, telling as unknown as Parameters<typeof appWorld>[1])
    await world.blobs?.write('/s/All.base', new TextEncoder().encode('views: []\n'), GONE)
    await world.blobs?.write('/s/cat.png', new Uint8Array([1]), GONE)
    expect(saved).toEqual([['/s/All.base', 'views: []\n', 'arrived']])
  })
})
describe('a move the engine makes', () => {
  test('is refused, the file left alone, under a write that has stalled', async () => {
    notes.set('/s/Stuck.md', '# Stuck\n')
    const told: string[] = []
    const telling = {
      holdingWrites: (_from: string, _run: unknown, stalled: () => Promise<void>) => stalled(),
      moved: () => {
        told.push('told')
        return Promise.resolve()
      },
    } as unknown as Parameters<typeof appWorld>[1]
    await expect(appWorld(() => null, telling).disk.move('/s/Stuck.md', '/s/Moved too.md', 'file')).rejects.toThrow(
      '/s/Stuck.md',
    )
    expect(notes.has('/s/Stuck.md')).toBe(true)
    expect(notes.has('/s/Moved too.md')).toBe(false)
    expect(told).toEqual([])
  })
  test('waits for the writes of what it moves, its telling included', async () => {
    notes.set('/s/Held.md', '# Held\n')
    const order: string[] = []
    const telling = {
      holdingWrites: async (from: string, run: () => Promise<void>) => {
        order.push(`held ${from}, ${String(notes.has(from))}`)
        await run()
        order.push('let go')
      },
      moved: () => {
        order.push('told')
        return Promise.resolve()
      },
    } as unknown as Parameters<typeof appWorld>[1]
    await appWorld(() => null, telling).disk.move('/s/Held.md', '/s/Moved.md', 'file')
    expect(order).toEqual(['held /s/Held.md, true', 'told', 'let go'])
    expect(notes.has('/s/Moved.md')).toBe(true)
  })
})
describe('a PDF another device turned into its notebook', () => {
  test('moves to the paper of the notebook beside it', async () => {
    notes.set('/s/X.pages', '{}')
    const telling = {
      holdingWrites: (_from: string, run: () => Promise<void>) => run(),
      moved: () => Promise.resolve(),
    } as unknown as Parameters<typeof appWorld>[1]
    const { disk } = appWorld(() => null, telling)
    await disk.move('/s/X.pdf', '/s/X.pages.pdf', 'file')
    expect(renames.at(-1)).toEqual({
      arrived: true,
      from: '/s/X.pdf',
      to: '/s/X.pages.pdf',
      alone: true,
      hold: true,
      raw: true,
    })
  })
  test('holds nothing for any other move', async () => {
    const telling = {
      holdingWrites: (_from: string, run: () => Promise<void>) => run(),
      moved: () => Promise.resolve(),
    } as unknown as Parameters<typeof appWorld>[1]
    const { disk } = appWorld(() => null, telling)
    await disk.move('/s/Plan.md', '/s/Done.md', 'file')
    expect(renames.at(-1)).toEqual({
      from: '/s/Plan.md',
      to: '/s/Done.md',
      alone: true,
      arrived: true,
      raw: true,
    })
  })
})
describe('a PDF another device renamed, with its highlights', () => {
  test('keeps the highlights that arrived ahead of the PDF', async () => {
    notes.set('/s/A.pdf', '%PDF')
    notes.set('/s/A.pdf.highlights.json', '{"version":1}')
    const telling = {
      holdingWrites: (_from: string, run: () => Promise<void>) => run(),
      moved: () => Promise.resolve(),
    } as unknown as Parameters<typeof appWorld>[1]
    const { disk } = appWorld(() => null, telling)
    await disk.move('/s/A.pdf.highlights.json', '/s/B.pdf.highlights.json', 'file')
    await disk.move('/s/A.pdf', '/s/B.pdf', 'file')
    expect(notes.get('/s/B.pdf.highlights.json')).toBe('{"version":1}')
    expect(renames.at(-1)).toEqual({
      from: '/s/A.pdf',
      to: '/s/B.pdf',
      alone: true,
      arrived: true,
      raw: true,
    })
  })
})
describe('a notebook another device renamed', () => {
  test('moves the note and its paper', async () => {
    notes.set('/s/X.pages', '{}')
    notes.set('/s/X.pages.pdf', '%PDF')
    const telling = {
      holdingWrites: (_from: string, run: () => Promise<void>) => run(),
      moved: () => Promise.resolve(),
    } as unknown as Parameters<typeof appWorld>[1]
    const { disk } = appWorld(() => null, telling)
    await disk.move('/s/X.pages', '/s/Y.pages', 'file')
    expect(notes.has('/s/Y.pages')).toBe(true)
    expect(notes.get('/s/Y.pages.pdf')).toBe('%PDF')
    expect(notes.has('/s/X.pages.pdf')).toBe(false)
  })
})
describe('a highlighted PDF another device turned into its notebook', () => {
  test('keeps the highlights', async () => {
    notes.set('/s/T.pdf', '%PDF')
    notes.set('/s/T.pdf.highlights.json', '{"version":1}')
    const telling = {
      holdingWrites: (_from: string, run: () => Promise<void>) => run(),
      moved: () => Promise.resolve(),
      gone: () => Promise.resolve(),
    } as unknown as Parameters<typeof appWorld>[1]
    const { disk } = appWorld(() => null, telling)
    await disk.remove('/s/T.pdf', await disk.look('/s/T.pdf'))
    await disk.move('/s/T.pdf.highlights.json', '/s/T.pages.pdf.highlights.json', 'file')
    expect(trashed.at(-1)).toEqual({
      path: '/s/T.pdf',
      kind: 'note',
      alone: true,
      arrived: true,
      was: { token: tokenOf('%PDF') },
    })
    expect(notes.get('/s/T.pages.pdf.highlights.json')).toBe('{"version":1}')
  })
})
describe('a file another device deleted', () => {
  test('tells which trash entry holds it, so a lock it had can come back with it', async () => {
    notes.set('/s/Scan.pdf', '%PDF')
    const gone: unknown[] = []
    const telling = {
      holdingWrites: (_from: string, run: () => Promise<void>) => run(),
      gone: (...told: unknown[]) => {
        gone.push(told)
        return Promise.resolve()
      },
    } as unknown as Parameters<typeof appWorld>[1]
    const { disk } = appWorld(() => null, telling)
    await disk.remove('/s/Scan.pdf', await disk.look('/s/Scan.pdf'))
    expect(gone).toEqual([['/s/Scan.pdf', 'file', 'trash:/s/Scan.pdf']])
  })
})
describe('a file looked at', () => {
  const telling = {} as Parameters<typeof appWorld>[1]
  test.each([false, true])(
    'reads as words, is not there, or is there and does not read (native: %s)',
    async (native) => {
      host.native = native
      unreadable.add('/s/Latin.md')
      const { disk } = appWorld(() => null, telling)
      expect(await disk.look('/s/Plan.md')).toEqual({ kind: 'text', text: '# Plan\n', token: expect.any(String) })
      notes.set('/s/Empty.md', '')
      expect(await disk.look('/s/Empty.md')).toEqual({ kind: 'text', text: '', token: expect.any(String) })
      expect(await disk.look('/s/Gone.md')).toEqual({ kind: 'gone' })
      expect(await disk.look('/s/Latin.md')).toEqual({ kind: 'unread' })
      host.unsure = true
      expect(await disk.look('/s/Gone.md')).toEqual({ kind: 'unread' })
    },
  )
  test('is put back first when it lies aside under its hidden name', async () => {
    host.native = true
    for (const path of ['/s/Aside.md', '/s/Latin.md']) unreadable.add(path)
    aside.add('/s/Aside.md')
    const { disk } = appWorld(() => null, telling)
    expect(await disk.look('/s/Aside.md')).toMatchObject({ kind: 'text', text: 'back' })
    expect(await disk.look('/s/Latin.md')).toEqual({ kind: 'unread' })
  })
})
describe('a folder asked after', () => {
  test('is one when its own listing reads, whatever its children, and not one when that listing fails', async () => {
    trees.set('/s/Trip', {
      path: '/s/Trip',
      is_dir: true,
      children: [{ path: '/s/Trip/x', is_dir: false, unlisted: true }],
    })
    trees.set('/s/Shut', { path: '/s/Shut', is_dir: true, unlisted: true })
    const { disk } = appWorld(() => null, {} as Parameters<typeof appWorld>[1])
    expect(await disk.folder?.('/s/Trip')).toBe(true)
    expect(await disk.folder?.('/s/Shut')).toBe(false)
    expect(await disk.folder?.('/s/Plan.md')).toBe(false)
    trees.clear()
  })
  test('in the browser, whose listing makes a folder of any path, is one only with something in it', async () => {
    trees.set('/s/Trip', { path: '/s/Trip', is_dir: true, children: [{ path: '/s/Trip/Map.md', is_dir: false }] })
    trees.set('/s/Latin.md', { path: '/s/Latin.md', is_dir: true, children: [] })
    trees.set('/s/Empty', { path: '/s/Empty', is_dir: true, children: [] })
    notes.set('/s/Empty/.keep', '')
    const { disk } = appWorld(() => null, {} as Parameters<typeof appWorld>[1])
    expect(await disk.folder?.('/s/Trip')).toBe(true)
    expect(await disk.folder?.('/s/Latin.md')).toBe(false)
    expect(await disk.folder?.('/s/Empty')).toBe(true)
    notes.delete('/s/Empty/.keep')
    host.native = true
    expect(await disk.folder?.('/s/Empty')).toBe(true)
    trees.clear()
  })
})
describe('a note removed for good', () => {
  const telling = {
    gone: () => Promise.resolve(),
    holdingWrites: (_from: string, run: () => Promise<void>) => run(),
  } as unknown as Parameters<typeof appWorld>[1]
  test('in the browser, when the disk cannot say whether a note that does not read is there, it goes to Recently deleted', async () => {
    const { disk } = appWorld(() => null, telling)
    unreadable.add('/s/Latin.md')
    host.unsure = true
    await disk.remove('/s/Latin.md', await disk.look('/s/Latin.md'))
    expect(deleted).toEqual([])
    expect(trashed).toEqual([{ path: '/s/Latin.md', kind: 'note', alone: true, arrived: true }])
  })
  test('is removed when it reads, and goes to Recently deleted as it is when it does not', async () => {
    const { disk } = appWorld(() => null, telling)
    await disk.remove('/s/Plan.md', await disk.look('/s/Plan.md'))
    unreadable.add('/s/Latin.md')
    await disk.remove('/s/Latin.md', await disk.look('/s/Latin.md'))
    expect(deleted).toEqual(['/s/Plan.md'])
    expect(trashed).toEqual([{ path: '/s/Latin.md', kind: 'note', alone: true, arrived: true }])
  })
  test('leaves a folder that is no longer empty where it is, and nothing of it goes to Recently deleted', async () => {
    const { disk } = appWorld(() => null, telling)
    await expect(disk.rmdir('/s')).rejects.toThrow(ChangedSince)
    await disk.rmdir('/s/Empty')
    expect(notes.has('/s/Plan.md')).toBe(true)
    expect(trashed).toEqual([])
  })
  test('goes to Recently deleted when no version of its words could be kept', async () => {
    const { disk } = appWorld(() => null, telling)
    host.full = true
    await disk.remove('/s/Plan.md', await disk.look('/s/Plan.md'))
    expect(deleted).toEqual([])
    expect(trashed.map((one) => one.path)).toEqual(['/s/Plan.md'])
  })
})
describe('a space whose folder is not there', () => {
  type Rooted = ConstructorParameters<typeof RootDisk>[1]
  const into = (rootId: string | null, drives: Rooted['drives'] = () => []) => {
    const world = appWorld(() => null, {
      written: () => undefined,
      left: () => Promise.resolve(false),
      holdingWrites: (_from: string, run: () => Promise<void>) => run(),
      moved: () => Promise.resolve(),
      gone: () => Promise.resolve(),
    })
    return new RootDisk(
      { ...world, drives: true },
      {
        row: { root: '/s' },
        rootId,
        drives,
        heldAt: () => null,
        put: () => undefined,
      },
    )
  }
  test('has nothing written, made, moved or removed in it, until it is there', async () => {
    rootIs.id = null
    const disk = into('disk')
    const refused = '/s is not there'
    await expect(disk.write('/s/New.md', 'words', GONE)).rejects.toThrow(refused)
    await expect(disk.mkdir('/s/Trip')).rejects.toThrow(refused)
    await expect(disk.move('/s/Plan.md', '/s/Moved.md', 'file')).rejects.toThrow(refused)
    await expect(disk.remove('/s/Plan.md', await disk.look('/s/Plan.md'))).rejects.toThrow(refused)
    await expect(disk.writeBytes('/s/cat.png', new Uint8Array([1]), GONE)).rejects.toThrow(refused)
    expect([...notes.keys()]).toEqual(['/s/Plan.md'])
    rootIs.id = 'disk'
    await disk.write('/s/New.md', 'words', GONE)
    expect(notes.get('/s/New.md')).toBe('words')
  })
  test('that goes as it is written to has nothing written down as in it', async () => {
    const disk = into('disk')
    rootIs.leaves = true
    await expect(disk.write('/s/New.md', 'words', GONE)).rejects.toThrow('/s is not there')
    rootIs.id = 'disk'
    await expect(disk.writeBytes('/s/cat.png', new Uint8Array([1]), GONE)).rejects.toThrow('/s is not there')
    rootIs.leaves = false
  })
  test('is not there while another folder is at its path, or before a look at it', async () => {
    const disk = into('drive')
    await expect(disk.write('/s/New.md', 'words', GONE)).rejects.toThrow('/s is not there')
    await expect(into(null).write('/s/New.md', 'words', GONE)).rejects.toThrow('/s is not there')
    rootIs.id = 'drive'
    await disk.write('/s/New.md', 'words', GONE)
    expect(notes.get('/s/New.md')).toBe('words')
  })
  test('says none of its files is gone, and says it of many files with one question for each folder', async () => {
    notes.set('/s/Trip/Here.md', 'here')
    notes.set('/s/a\\b.md', 'a name with a backslash')
    const files = ['Plan.md', 'Lost.md', 'a\\b.md', 'Trip/Here.md', 'Trip/A.md', 'Trip/B.md']
    asked.length = 0
    const drive = { local_path: 'Trip', written_hash: 'stick' }
    const drives = (path: string, below: boolean) => (below || path.startsWith('Trip') ? [drive] : [])
    expect([...(await into('disk', drives).goneOf(files))]).toEqual(['Lost.md'])
    expect(asked.map((one) => one.command)).toEqual(['gone_from /s', 'gone_from /s/Trip'])
    expect([...(await into('disk').goneOf(files))]).toEqual(['Lost.md', 'Trip/A.md', 'Trip/B.md'])
    expect([...(await into('drive').goneOf(files))]).toEqual([])
    host.unsure = true
    expect([...(await into('disk').goneOf(files))]).toEqual([])
  })
})
describe('a write by sync', () => {
  const told: string[] = []
  const { disk } = appWorld(() => null, {
    written: (path: string) => void told.push(path),
    holdingWrites: (_from: string, run: () => Promise<void>) => run(),
  } as unknown as Parameters<typeof appWorld>[1])
  test('does not write over a file that came where the engine saw none', async () => {
    told.length = 0
    notes.set('/s/New.md', 'made here meanwhile\n')
    await expect(disk.write('/s/New.md', 'from there\n', GONE)).rejects.toMatchObject({ name: 'ChangedSince' })
    expect(notes.get('/s/New.md')).toBe('made here meanwhile\n')
    expect(told).toEqual([])
  })
  test('does not write over a file that will not read now', async () => {
    const seen = await disk.look('/s/Plan.md')
    notes.delete('/s/Plan.md')
    unreadable.add('/s/Plan.md')
    await expect(disk.write('/s/Plan.md', 'from there\n', seen)).rejects.toMatchObject({ name: 'ChangedSince' })
    expect(notes.has('/s/Plan.md')).toBe(false)
  })
  test('writes a file that is still what the engine saw, and looks at it no second time', async () => {
    const seen = await disk.look('/s/Plan.md')
    asked.length = 0
    await disk.write('/s/Plan.md', 'from there\n', seen)
    expect(notes.get('/s/Plan.md')).toBe('from there\n')
    expect(asked.filter((one) => one.command === 'read_note' && one.raw !== undefined)).toEqual([])
  })
  test('hands the backend the token of what the engine saw, and takes its "changed" as a change since', async () => {
    const seen = await disk.look('/s/Plan.md')
    notes.set('/s/Plan.md', '# Plan\nwritten by another program\n')
    told.length = 0
    await expect(disk.write('/s/Plan.md', 'from there\n', seen)).rejects.toMatchObject({ name: 'ChangedSince' })
    expect(notes.get('/s/Plan.md')).toBe('# Plan\nwritten by another program\n')
    expect(told).toEqual([])
  })
  test('makes the folder of a note that is not there, and never one for a note whose folder went since it was read', async () => {
    const seen = await disk.look('/s/Plan.md')
    notes.delete('/s/Plan.md')
    await expect(disk.write('/s/Plan.md', 'from there\n', seen)).rejects.toMatchObject({ name: 'ChangedSince' })
    expect(made).toEqual([])
    await disk.write('/s/Trip/New.md', 'from there\n', GONE)
    expect(made).toEqual(['/s/Trip'])
  })
  test('a read that carries no token never writes over the file', async () => {
    await expect(disk.write('/s/Plan.md', 'from there\n', { kind: 'text', text: '# Plan\n' })).rejects.toMatchObject({
      name: 'ChangedSince',
    })
    expect(notes.get('/s/Plan.md')).toBe('# Plan\n')
  })
})
test('a rename by sync is shown before the disk is asked, told after it, and taken back when the disk refuses', async () => {
  const said: string[] = []
  const at = () => (notes.has('/s/Plan.md') ? 'old' : 'new')
  const { disk } = appWorld(() => null, {
    holdingWrites: (_from: string, run: () => Promise<void>) => run(),
    shows: () => {
      said.push(`shown ${at()}`)
      return () => said.push(`back ${at()}`)
    },
    moved: () => Promise.resolve(void said.push(`told ${at()}`)),
  } as unknown as Parameters<typeof appWorld>[1])
  notes.set('/s/Lecture.pages', '')
  await expect(disk.move('/s/Plan.md', '/s/Lecture.pages.pdf', 'folder')).rejects.toThrow('already there')
  await disk.move('/s/Plan.md', '/s/Moved.md', 'file')
  expect(said).toEqual(['shown old', 'back old', 'shown old', 'told new'])
})
describe('a removal by sync', () => {
  const { disk } = appWorld(() => null, {
    written: () => undefined,
    left: () => Promise.resolve(false),
    gone: () => Promise.resolve(),
    holdingWrites: (_from: string, run: () => Promise<void>) => run(),
  } as unknown as Parameters<typeof appWorld>[1])
  test('removes only the file it looked at, so words written meanwhile are not removed', async () => {
    const seen = await disk.look('/s/Plan.md')
    notes.set('/s/Plan.md', '# Plan\nwritten by another program\n')
    await expect(disk.remove('/s/Plan.md', seen)).rejects.toMatchObject({ name: 'ChangedSince' })
    expect(notes.get('/s/Plan.md')).toBe('# Plan\nwritten by another program\n')
    expect(deleted).toEqual([])
  })
})
function fileTurns() {
  let goOn!: () => void
  const second = new Promise<void>((go) => (goOn = go))
  const tails = new Map<string, Promise<unknown>>()
  const asked: string[] = []
  const locks = {
    request(name: string, ...rest: unknown[]) {
      const run = rest.at(-1) as (lock: unknown) => unknown
      const options = (rest.length > 1 ? rest[0] : {}) as { ifAvailable?: boolean }
      if (options.ifAvailable) return Promise.resolve(run({ name }))
      if (name.startsWith('orden:file:') && asked.push(name) === 2) goOn()
      const done = (tails.get(name) ?? Promise.resolve()).then(() => run({ name }))
      tails.set(
        name,
        done.catch(() => undefined),
      )
      return done
    },
  }
  vi.stubGlobal('navigator', { locks })
  return { second, goOn, asked }
}
const holdingOnly = {
  written: () => undefined,
  left: () => Promise.resolve(false),
  moved: () => Promise.resolve(),
  gone: () => Promise.resolve(),
  holdingWrites: (_from: string, run: () => Promise<void>) => run(),
} as unknown as Parameters<typeof appWorld>[1]
async function rewritingWhile(path: string, act: (disk: ReturnType<typeof appWorld>['disk']) => Promise<unknown>) {
  const { second, goOn } = fileTurns()
  try {
    const { disk } = appWorld(() => null, holdingOnly)
    let reading!: () => void
    const read = new Promise<void>((go) => (reading = go))
    const retargeting = oneWriteAt(path, async (turn) => {
      const words = await invoke('read_note', { path })
      reading()
      await second
      const was = { token: tokenOf(words) }
      await turn.write(() => invoke('write_note', { path, content: `${words}[[Trip]]\n`, was }))
    })
    await read
    const synced = act(disk)
    void synced.catch(() => undefined).finally(goOn)
    return { synced, retargeting }
  } catch (error) {
    vi.unstubAllGlobals()
    throw error
  }
}
describe('a write or a removal by sync beside another write of the file in its turn', () => {
  const PLAN = '/s/Plan.md'
  test.each<[string, (disk: ReturnType<typeof appWorld>['disk'], seen: Read) => Promise<unknown>]>([
    ['a write', (disk, seen) => disk.write(PLAN, '# Plan\nfrom there\n', seen)],
    ['a removal', (disk, seen) => disk.remove(PLAN, seen)],
  ])('%s waits for that turn and leaves what it wrote', async (_, act) => {
    const seen = await look(PLAN)
    try {
      const { synced, retargeting } = await rewritingWhile(PLAN, (disk) => act(disk, seen))
      await expect(synced).rejects.toMatchObject({ name: 'ChangedSince' })
      await retargeting
      expect(notes.get(PLAN)).toBe('# Plan\n[[Trip]]\n')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
test('a note brought down for a reader that holds its write turn is written while the reader waits', async () => {
  fileTurns()
  try {
    const { disk } = appWorld(() => null, holdingOnly)
    const read = await oneWriteAt('/s/Away.md', async () => {
      await disk.write('/s/Away.md', 'from there\n', GONE)
      return look('/s/Away.md')
    })
    expect(read).toMatchObject({ kind: 'text', text: 'from there\n' })
  } finally {
    vi.unstubAllGlobals()
  }
})
describe('a move or a trashing by sync beside a rewrite of the file in its turn', () => {
  const PLAN = '/s/Plan.md'
  test('a trashing waits for that turn, so the rewrite does not bring the file back', async () => {
    try {
      const { synced, retargeting } = await rewritingWhile(PLAN, (disk) => disk.remove(PLAN, { kind: 'unread' }))
      await Promise.all([synced, retargeting])
      expect(notes.has(PLAN)).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })
  test('a move waits for that turn, so the rewrite goes with the file and leaves none behind', async () => {
    try {
      const { synced, retargeting } = await rewritingWhile(PLAN, (disk) => disk.move(PLAN, '/s/Trip/Plan.md', 'file'))
      await Promise.all([synced, retargeting])
      expect(notes.has(PLAN)).toBe(false)
      expect(notes.get('/s/Trip/Plan.md')).toBe('# Plan\n[[Trip]]\n')
    } finally {
      vi.unstubAllGlobals()
    }
  })
  test('a move takes the turns of both paths in one order, whichever way it goes', async () => {
    const { asked } = fileTurns()
    try {
      const { disk } = appWorld(() => null, holdingOnly)
      notes.set('/s/B.md', 'b')
      await disk.move('/s/B.md', '/s/A.md', 'file')
      const there = asked.splice(0)
      await disk.move('/s/A.md', '/s/B.md', 'file')
      expect(there).toHaveLength(2)
      expect(asked).toEqual(there)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
describe('a space shared to read', () => {
  const SHARED = (path: string) => (path === '/Shared' || path.startsWith('/Shared/') ? 'read' : null)
  const world = () =>
    appWorld(() => null, {
      written: () => undefined,
      left: () => Promise.resolve(false),
      holdingWrites: (_from: string, run: () => Promise<void>) => run(),
      moved: () => Promise.resolve(),
      gone: () => Promise.resolve(),
    })
  test('still receives what another device did there: a new note, a change, a rename, a move, a delete, a folder and a file', async () => {
    const gate = providePort('writes.gate', { refuses: SHARED, holdsSpaceAt: () => false })
    try {
      notes.set('/Shared/Plan.md', '# Plan\n')
      notes.set('/Shared/Old.md', '# Old\n')
      const { disk, blobs } = world()
      await disk.write('/Shared/New.md', '# New\n', GONE)
      await disk.write('/Shared/Plan.md', '# Plan, changed\n', await disk.look('/Shared/Plan.md'))
      await disk.move('/Shared/Plan.md', '/Shared/Later.md', 'file')
      await disk.move('/Shared/Later.md', '/Shared/Trip/Later.md', 'file')
      await disk.remove('/Shared/Old.md', await disk.look('/Shared/Old.md'))
      await disk.mkdir('/Shared/Folder')
      await blobs?.write('/Shared/cat.png', new Uint8Array([1]), GONE)
      const seen = await disk.look('/Shared/cat.png')
      await blobs?.write('/Shared/cat.png', new Uint8Array([1, 2, 3]), seen)
      for (const was of [GONE, seen, { kind: 'unread' } as const]) {
        await expect(blobs?.write('/Shared/cat.png', new Uint8Array(4), was)).rejects.toThrow(ChangedSince)
      }
      expect(Object.fromEntries([...notes].filter(([path]) => path.startsWith('/Shared/')))).toEqual({
        '/Shared/New.md': '# New\n',
        '/Shared/Trip/Later.md': '# Plan, changed\n',
        '/Shared/cat.png': 'bytes 3',
      })
      const mine = invoke('write_note', { path: '/Shared/Mine.md', content: 'mine', was: 'none' })
      await expect(mine).rejects.toBeInstanceOf(WriteRefused)
      expect(notes.has('/Shared/Mine.md')).toBe(false)
    } finally {
      gate()
      providePort('writes.gate', { refuses: () => null, holdsSpaceAt: () => false })
    }
  })
})
test('the world says which paths another window is still to tell of', async () => {
  const world = appWorld(() => null, {
    written: () => undefined,
    left: (path) => Promise.resolve(path === '/s/Plan.md'),
    holdingWrites: (_from: string, run: () => Promise<void>) => run(),
    moved: () => Promise.resolve(),
    gone: () => Promise.resolve(),
  })
  expect([await world.left?.('/s/Plan.md'), await world.left?.('/s/Log.md')]).toEqual([true, false])
})
