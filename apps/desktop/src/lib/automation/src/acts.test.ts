import { SpaceRoles } from '../../../../test/roles'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { appliedEdits, type TextEdit as Edit } from '@orden/markdown/edits'
import { frontMatterValue } from '@orden/markdown/front-matter'
const readOnly = new SpaceRoles()

const space = { id: 'work', name: 'Work', root: '/Work' }
let named: string | null = null
let scanning: Promise<void> = Promise.resolve()
const indexed: {
  outgoing: unknown[]
  backlinks: unknown[]
  nodes: { path: string | null; name: string; degree: number }[]
} = { outgoing: [], backlinks: [], nodes: [] }
let scans = 0
const opened: string[] = []
const held = new Map<string, string>()
const refusing = new Set<string>()
const written: { path: string; before: string; after: string }[] = []
vi.mock('../../link-index/src/api', () => ({
  links: {
    targetOf: () => named,
    scanned: () => {
      scans += 1
      return scanning
    },
    outgoing: () => indexed.outgoing,
    backlinks: () => indexed.backlinks,
  },
}))
vi.mock('../../link-index/src/late', () => ({ spaceGraph: { of: () => ({ nodes: indexed.nodes }) } }))
const moves = vi.hoisted(() => ({
  rename: vi.fn(() => Promise.resolve()),
  moveMany: vi.fn(() => Promise.resolve(true)),
}))
let saveTrouble: string | null = null
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    get saveTrouble() {
      return saveTrouble
    },
    spaces: [space],
    rename: moves.rename,
    moveMany: moves.moveMany,
    activeSpace: space,
    activeSpaceId: space.id,
    tabs: [{ path: '/Work/notes/Plan.md' }],
    openEntry: (path: string) => {
      opened.push(path)
      return Promise.resolve()
    },
    noteText: (path: string) => Promise.resolve(held.get(path) ?? null),
    replaceInNotes: (
      changes: ({ path: string } & ({ after: string } | { make: (now: string) => string | Edit[] }))[],
    ) => {
      const taken = changes.filter((change) => !refusing.has(change.path))
      for (const change of taken) {
        const before = held.get(change.path) ?? ''
        const said = 'make' in change ? change.make(before) : change.after
        const after = typeof said === 'string' ? said : appliedEdits(before, said)
        written.push({ path: change.path, before, after })
        held.set(change.path, after)
      }
      return Promise.resolve(taken.length)
    },
    writeNoteText: (path: string, before: string, after: string) => {
      if (refusing.has(path)) return Promise.resolve(false)
      written.push({ path, before, after })
      held.set(path, after)
      return Promise.resolve(true)
    },
    open: (path: string) => {
      opened.push(path)
      return Promise.resolve()
    },
    loadTree: () => Promise.resolve(),
  },
}))
const rows = [
  { id: 'files', touches: 'nothing', agents: 'view', label: 'File list', run: () => ran.push('files') },
  { id: 'record', touches: 'note', agents: 'reader', label: 'Record', byHand: true, run: () => ran.push('record') },
  { id: 'shut', touches: 'nothing', agents: 'view', label: 'Shut', disabled: true, run: () => ran.push('shut') },
  {
    id: 'new-terminal',
    touches: 'nothing',
    agents: 'reader',
    label: 'New terminal',
    ownWindow: true,
    run: () => ran.push('shell'),
  },
  { id: 'reformat', touches: 'note', agents: 'notes.write', label: 'Tidy up', run: () => ran.push('reformat') },
  {
    id: 'agent-undo:claude',
    touches: 'note',
    agents: 'reader',
    label: 'Undo edits by Claude',
    run: () => ran.push('agent-undo'),
  },
  { id: 'undo-file', touches: 'everywhere', agents: 'tree', label: 'Undo', run: () => ran.push('undo-file') },
]
const ran: string[] = []
vi.mock('../../commands/src/api', () => ({ appCommands: () => rows }))
vi.mock('../../sync-store/src/api', () => ({
  sync: {
    pass: () => Promise.resolve(true),
    status: 'idle',
    lastSyncedAt: 7,
  },
}))
const laid: { path: string; content: string }[] = []
vi.mock('../../file-writes/src/api', () => ({
  writeIfAbsent: (path: string, content: string) => {
    if (held.has(path)) return Promise.resolve(false)
    laid.push({ path, content })
    held.set(path, content)
    return Promise.resolve(true)
  },
}))
const { appendNote, deleteFile, moveFile, newNote, openNote, runCommand, setProperty, syncNow, writeFile } =
  await import('./acts')
const { listBacklinks, listCommands, listLinks, listOrphans, syncStatus } = await import('./answers')
test('sync names a note that is not saved, asked or run', async () => {
  expect(await syncStatus()).toEqual({ status: 'idle', lastError: null, lastSyncedAt: 7 })
  saveTrouble = 'Plan could not be written.'
  const said = { status: 'error', lastError: saveTrouble }
  expect(await syncStatus()).toMatchObject(said)
  expect(await syncNow()).toEqual({ moved: true, ...said })
  saveTrouble = null
})
beforeEach(() => {
  for (const one of [opened, written, laid, ran]) one.length = 0
  held.clear()
  vi.clearAllMocks()
})
const plan = { path: 'notes/Plan.md', heading: null, block: null }
describe('a note named rather than pathed', () => {
  test('is opened at the path the index holds it under, not a file beside it', async () => {
    named = 'notes/Plan.md'
    expect(await openNote({ path: 'Plan' })).toEqual(plan)
    expect(opened).toEqual(['/Work/notes/Plan.md'])
  })
  test('and an index answer no space would take is refused like any other path', async () => {
    named = '../../outside.md'
    await expect(openNote({ path: 'outside' })).rejects.toThrow(/not a path inside the space/)
    expect(opened).toEqual([])
  })
  test('waits for the scan the launch started before asking it anything', async () => {
    named = null
    scans = 0
    scanning = new Promise((landed) => {
      setTimeout(() => {
        named = 'notes/Plan.md'
        landed()
      }, 20)
    })
    expect(await openNote({ path: 'Plan' })).toEqual(plan)
    expect(scans).toBe(1)
    expect(opened).toEqual(['/Work/notes/Plan.md'])
    scanning = Promise.resolve()
  })
  test('and a path is taken as written, whatever the index would say about it', async () => {
    named = 'notes/Somewhere else.md'
    expect(await openNote({ path: 'notes/Plan.md' })).toEqual(plan)
    expect(opened).toEqual(['/Work/notes/Plan.md'])
  })
  test('but a name written with its folder, as a link writes it, is looked up like a bare one', async () => {
    named = 'notes/Plan.md'
    expect(await openNote({ path: 'notes/Plan' })).toEqual(plan)
    expect(opened).toEqual(['/Work/notes/Plan.md'])
  })
})
describe('a row of the palette', () => {
  test('runs for the command line and for a link alike', async () => {
    expect(await runCommand({ id: 'files' }, 'link')).toEqual({ id: 'files', label: 'File list' })
    expect(await runCommand({ id: 'files' }, 'here')).toEqual({ id: 'files', label: 'File list' })
    expect(ran).toEqual(['files', 'files'])
  })
  test('unless it is one only somebody at the keyboard may press', async () => {
    await expect(runCommand({ id: 'record' }, 'link')).rejects.toThrow(/not something a link may run/)
    expect(ran).toEqual([])
    expect(await runCommand({ id: 'record' }, 'here')).toEqual({ id: 'record', label: 'Record' })
    expect(ran).toEqual(['record'])
  })
  test('and never one that opens a shell, on either road', async () => {
    await expect(runCommand({ id: 'new-terminal' }, 'here')).rejects.toThrow(/not something the command line may run/)
    await expect(runCommand({ id: 'new-terminal' }, 'link')).rejects.toThrow(/not something/)
    expect(ran).toEqual([])
  })
  test('and a row that cannot run just now says so rather than doing nothing', async () => {
    await expect(runCommand({ id: 'shut' }, 'here')).rejects.toThrow(/cannot run just now/)
    await expect(runCommand({ id: 'nothing' }, 'here')).rejects.toThrow(/there is no command/)
    await expect(runCommand({}, 'here')).rejects.toThrow(/say which command/)
    expect(ran).toEqual([])
  })
})
describe('words appended to a note', () => {
  test('go onto the end of the one that is there, once', async () => {
    held.set('/Work/Daily.md', '# Monday\n\nA kestrel.')
    expect(await appendNote({ path: 'Daily.md', content: 'And a buzzard.' })).toEqual({
      path: 'Daily.md',
      added: true,
    })
    expect(laid).toEqual([])
    expect(written).toHaveLength(1)
    expect(written[0]?.after).toBe('# Monday\n\nA kestrel.\n\nAnd a buzzard.\n')
    expect(written[0]?.before).toBe('# Monday\n\nA kestrel.')
  })
  test('make the note when it is not there, rather than refusing', async () => {
    expect(await appendNote({ path: 'notes/Fresh.md', content: 'A line.' })).toEqual({
      path: 'notes/Fresh.md',
      added: false,
    })
    expect(laid).toEqual([{ path: '/Work/notes/Fresh.md', content: 'A line.' }])
    expect(written).toEqual([])
  })
  test('never reach a path the space would not take', async () => {
    await expect(appendNote({ path: '../../outside.md', content: 'x' })).rejects.toThrow(/not a path inside the space/)
    expect(written).toEqual([])
    expect(laid).toEqual([])
  })
})
describe('a property an automation sets', () => {
  test('lands as the words it was given, whatever YAML would read them as bare', async () => {
    const values = ['Meeting: notes', '#tag', '- item', 'yes', '@home', '012', 'a #b', '1e3']
    for (const value of values) {
      held.set('/Work/Plan.md', '---\ntitle: Plan\n---\n# Plan\n')
      await setProperty({ path: 'Plan.md', key: 'status', value })
      const after = written.at(-1)?.after ?? ''
      expect(after, value).toMatch(/^---\ntitle: Plan\nstatus: '.*'\n---\n# Plan\n$/)
      expect(frontMatterValue(after, 'status'), value).toBe(value)
    }
  })
  test('is one line however many the value had', async () => {
    held.set('/Work/Plan.md', '# Plan\n')
    await setProperty({ path: 'Plan.md', key: 'status', value: 'one\n---\ntwo' })
    expect(written[0]?.after).toBe('---\nstatus: one --- two\n---\n# Plan\n')
  })
  test('that the note already says is no change, quoted or not', async () => {
    held.set('/Work/Plan.md', "---\nstatus: 'yes'\n---\n# Plan\n")
    expect(await setProperty({ path: 'Plan.md', key: 'status', value: 'yes' })).toMatchObject({
      changed: false,
    })
    expect(written).toEqual([])
  })
  test('that is a checkbox, a number or a list keeps that type', async () => {
    const typed: [string, string][] = [
      ['true', 'status: true'],
      ['False', 'status: false'],
      ['In progress', 'status: In progress'],
      ['3', 'status: 3'],
      ['-1.5', 'status: -1.5'],
      ['[work, home]', 'status: [work, home]'],
      ['[1, true, x]', 'status: [1, true, x]'],
      ['[-2.5, false, 10]', 'status: [-2.5, false, 10]'],
      [`['1', "true", x]`, "status: ['1', 'true', x]"],
      ['[007, 1e3, null, True]', "status: ['007', '1e3', 'null', 'True']"],
      ['[]', 'status: []'],
      ["['a, b', yes]", "status: ['a, b', 'yes']"],
      ['[[Project X]]', "status: '[[Project X]]'"],
      ['[[A]], [[B]]', "status: ['[[A]]', '[[B]]']"],
      ['[[[A]], [[B]]]', "status: ['[[A]]', '[[B]]']"],
    ]
    for (const [value, line] of typed) {
      held.set('/Work/Plan.md', '# Plan\n')
      await setProperty({ path: 'Plan.md', key: 'status', value })
      expect(written.at(-1)?.after, value).toBe(`---\n${line}\n---\n# Plan\n`)
    }
  })
  test('over the same words in quotes is a change of type, not no change', async () => {
    for (const [line, value, after] of [
      ['done: "true"', 'true', 'done: true'],
      ["count: '3'", '3', 'count: 3'],
    ] as const) {
      held.set('/Work/Plan.md', `---\n${line}\n---\n# Plan\n`)
      const key = line.slice(0, line.indexOf(':'))
      expect(await setProperty({ path: 'Plan.md', key, value }), line).toMatchObject({
        changed: true,
      })
      expect(written.at(-1)?.after, line).toBe(`---\n${after}\n---\n# Plan\n`)
    }
  })
})
describe('properties.set over a file that is not Markdown', () => {
  test('is refused, and writes nothing', async () => {
    for (const name of ['Board.canvas', 'Pages.pages', 'Base.base', 'Talk.chat', 'Link.url']) {
      held.set(`/Work/${name}`, '{}')
      await expect(setProperty({ path: name, key: 'status', value: 'done' })).rejects.toThrow(/not a markdown note/)
    }
    expect(written).toEqual([])
  })
})
describe('a space shared to be read', () => {
  test('takes no write from a verb, and says why', async () => {
    held.set('/Work/Plan.md', '# Plan')
    readOnly.add('/Work')
    const asked = [
      () => setProperty({ path: 'Plan.md', key: 'status', value: 'done' }),
      () => appendNote({ path: 'Daily.md', content: 'A line.' }),
      () => newNote({ path: 'Fresh.md' }),
      () => writeFile({ path: 'Plan.md', content: 'Gone.' }),
      () => moveFile({ path: 'Plan.md', to: 'Later.md' }),
      () => deleteFile({ path: 'Plan.md' }),
    ]
    for (const one of asked) await expect(one()).rejects.toThrow(/shared with you to read/)
    expect(written).toEqual([])
    expect(laid).toEqual([])
    readOnly.clear()
  })
})
describe('a note or folder kept from agents', () => {
  test('is never written, moved, moved into or deleted by a verb, as it is never read', async () => {
    const { protection } = await import('../../protect/src/api')
    held.set('/Work/Secret/Diary.md', '# Diary\nthe merger')
    held.set('/Work/Plan.md', '# Plan')
    protection.set('/Work', '/Work/Secret', 'password')
    const asked = [
      () => moveFile({ path: 'Secret/Diary.md', to: 'Diary.md' }),
      () => moveFile({ path: 'Plan.md', to: 'Secret/Plan.md' }),
      () => deleteFile({ path: 'Secret/Diary.md' }),
      () => writeFile({ path: 'Secret/Diary.md', content: 'Gone.' }),
      () => writeFile({ path: 'Secret/Planted.md', content: 'planted' }),
      () => writeFile({ path: 'Secret/drawing.canvas', content: '{}' }),
      () => newNote({ path: 'Secret/Fresh.md' }),
      () => appendNote({ path: 'Secret/Diary.md', content: 'More.' }),
    ]
    for (const one of asked) await expect(one()).rejects.toThrow(/is protected/)
    expect(written).toEqual([])
    expect(laid).toEqual([])
    expect(moves.moveMany).not.toHaveBeenCalled()
    expect(moves.rename).not.toHaveBeenCalled()
    expect(held.get('/Work/Secret/Diary.md')).toBe('# Diary\nthe merger')
    protection.set('/Work', '/Work/Secret', null)
  })
})
describe('files.write to a path with nothing there', () => {
  test('makes the file under the name it was given, and says that name', async () => {
    expect(await writeFile({ path: 'Books.base', content: 'views: []\n' })).toEqual({
      path: 'Books.base',
      written: 10,
    })
    expect(laid).toEqual([{ path: '/Work/Books.base', content: 'views: []\n' }])
  })
  test('and a path with no ending is a note, reported with the ending it got', async () => {
    expect(await writeFile({ path: 'notes/Plan', content: '# Plan\n' })).toEqual({
      path: 'notes/Plan.md',
      written: 7,
    })
    expect(laid).toEqual([{ path: '/Work/notes/Plan.md', content: '# Plan\n' }])
  })
})
describe('a write the note refuses, being locked', () => {
  test('is said to have failed by append, files.write and properties.set alike', async () => {
    held.set('/Work/Locked.md', '# Locked\n')
    refusing.add('/Work/Locked.md')
    await expect(appendNote({ path: 'Locked.md', content: 'More.' })).rejects.toThrow(
      /nothing was written to Locked.md/,
    )
    await expect(writeFile({ path: 'Locked.md', content: 'Gone.' })).rejects.toThrow(/nothing was written to Locked.md/)
    await expect(setProperty({ path: 'Locked.md', key: 'status', value: 'done' })).rejects.toThrow(
      /nothing was written to Locked.md/,
    )
    expect(written).toEqual([])
    expect(held.get('/Work/Locked.md')).toBe('# Locked\n')
    refusing.clear()
  })
})
describe('words prepended to a note', () => {
  test.each([
    ['---\nstatus: draft\n---\n# Plan\n', '---\nstatus: draft\n---\nTop line.\n\n# Plan\n'],
    ['---\nstatus: draft\n---', '---\nstatus: draft\n---\nTop line.'],
    ['# Plan\n', 'Top line.\n\n# Plan\n'],
  ])('go above the body of %j, under its front matter on a line of their own', async (before, after) => {
    held.set('/Work/Plan.md', before)
    await newNote({ path: 'Plan.md', content: 'Top line.', prepend: true, silent: true })
    expect(written[0]?.after).toBe(after)
  })
})
describe('links, backlinks and orphans asked while the index is still being built', () => {
  const landing = (change: () => void) => {
    indexed.outgoing = []
    indexed.backlinks = []
    indexed.nodes = []
    scanning = new Promise((landed) => {
      setTimeout(() => {
        change()
        landed()
      }, 20)
    })
  }
  test('wait for the scan and answer from the whole index', async () => {
    held.set('/Work/Plan.md', '# Plan\n')
    landing(() => (indexed.outgoing = [{ target: 'Soup' }]))
    expect(await listLinks({ path: 'Plan.md' })).toEqual({
      path: 'Plan.md',
      links: [{ target: 'Soup' }],
    })
    landing(() => (indexed.backlinks = [{ path: 'Recipes.md' }]))
    expect(await listBacklinks({ path: 'Plan.md' })).toEqual({
      path: 'Plan.md',
      backlinks: [{ path: 'Recipes.md' }],
    })
    landing(() => (indexed.nodes = [{ path: 'Lonely.md', name: 'Lonely', degree: 0 }]))
    expect(await listOrphans({})).toEqual({ orphans: [{ path: 'Lonely.md', name: 'Lonely' }] })
    scanning = Promise.resolve()
  })
})
describe('a command on the note in front', () => {
  test('is refused while that note is kept from agents', async () => {
    const { protection } = await import('../../protect/src/api')
    const { workspace } = await import('../../workspace/src/api')
    const front = workspace as { active: { path: string } | null }
    front.active = { path: '/Work/Secret/Diary.md' }
    protection.set('/Work', '/Work/Secret', 'password')
    try {
      for (const id of ['reformat', 'record', 'agent-undo:claude'])
        await expect(runCommand({ id }, 'here')).rejects.toThrow(/is protected/)
      const listed = (await listCommands()) as { commands: { id: string }[] }
      expect(listed.commands.map((one) => one.id)).toEqual(['files', 'shut'])
      expect(await runCommand({ id: 'files' }, 'here')).toEqual({ id: 'files', label: 'File list' })
      expect(ran).toEqual(['files'])
      front.active = { path: '/Work/Plan.md' }
      await expect(runCommand({ id: 'undo-file' }, 'here')).rejects.toThrow(/protected from agents/)
      expect(await runCommand({ id: 'reformat' }, 'here')).toEqual({
        id: 'reformat',
        label: 'Tidy up',
      })
    } finally {
      protection.set('/Work', '/Work/Secret', null)
      front.active = null
    }
  })
})
describe('undoing the last file action from the command line', () => {
  test('is refused while another space keeps notes from agents', async () => {
    const { protection } = await import('../../protect/src/api')
    protection.set('/Home', '/Home/Private', 'password')
    try {
      await expect(runCommand({ id: 'undo-file' }, 'here')).rejects.toThrow(/protected from agents/)
    } finally {
      protection.set('/Home', '/Home/Private', null)
    }
  })
})
