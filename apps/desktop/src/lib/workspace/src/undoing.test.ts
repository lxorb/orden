import { withLook } from '../../../../test/look'
import '../../sync-ports'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const sent: { command: string; path: string; content: string }[] = []
const refused = new Set<string>()
const disk = new Map<string, string>()
const restores = new Map<string, string>()
const trashed = new Map<string, string>()
const trees = new Map<string, unknown>()
const shut = new Set<string>()
const inShut = (path: string) => [...shut].some((root) => path === root || path.startsWith(`${root}/`))
const late = new Set<string>()
vi.mock('../../platform/src/tauri', () => ({
  isNative: true,
  joinPath: (dir: string, rest: string) => `${dir}/${rest}`,
  platform: () => 'linux',
  invoke: withLook((command: string, args?: Record<string, unknown>) => {
    const path = typeof args?.path === 'string' ? args.path : ''
    const content = typeof args?.content === 'string' ? args.content : ''
    const id = typeof args?.id === 'string' ? args.id : ''
    if (command === 'list_trash')
      return Promise.resolve([...restores, ...trashed].map(([one, from]) => ({ id: one, from: from || '/s/gone.md' })))
    sent.push({ command, path, content })
    if (command === 'read_tree') {
      const root = typeof args?.root === 'string' ? args.root : ''
      const tree = trees.get(root)
      return tree ? Promise.resolve(tree) : Promise.reject(new Error('root is not a directory'))
    }
    const named = path || id
    if (refused.has(named) || refused.has(`${command} ${named}`))
      return Promise.reject(new Error(`${named} will not budge`))
    if (command === 'restore_trash') return Promise.resolve(restores.get(id) ?? '')
    const held = [...disk.keys()].some((one) => one.startsWith(`${path}/`))
    if (command === 'fresh_folder') return Promise.resolve(held ? `${path} 2` : path)
    if (command === 'remove_empty_folder') return Promise.resolve(held ? 'filled' : null)
    if (command === 'write_note' && typeof args?.fresh === 'string') {
      const name = disk.has(path) || late.has(path) ? path.replace(/\.md$/, ' 2.md') : path
      disk.set(name, content)
      return Promise.resolve(name.slice(name.lastIndexOf('/') + 1))
    }
    if (command === 'read_file') {
      const held = disk.get(path)
      return held === undefined || !args?.most
        ? Promise.reject(new Error('gone or too large'))
        : Promise.resolve(new TextEncoder().encode(held))
    }
    if (command === 'file_there') return Promise.resolve(![...trashed.values()].includes(path))
    if (command === 'read_note') return Promise.resolve(disk.get(path) ?? '')
    if (command === 'file_stamp') return Promise.resolve(disk.has(path) ? { modified: 0 } : '')
    return Promise.resolve('')
  }),
}))
const told: string[] = []
const backs: (string | undefined)[] = []
const { accountHoldsAll, undoLastFileAction } = await import('./undoing')
const redoing = await import('./redoing')
type DoesAgain = import('./redoing').DoesAgain
const redoLastFileAction = (ws: DoesAgain) => ws.undone.turn(() => redoing.redoLastFileAction(ws))
const skipped = async () => (await (await import('./api')).notices()).failed.giveUp()
const { FileActions } = await import('../../file-undo/src/api')
const { links } = await import('../../link-index/src/api')
links.hearSaves((path) => told.push(`saved ${path}`))
type PutsBack = import('./undoing').PutsBack
type FileAction = import('../../file-undo/src/api').FileAction
function store(action: FileAction): PutsBack & { loaded: number; wrote: number } {
  const undone = new FileActions()
  undone.stack = [action]
  const kept = {
    undone,
    documentAt: () => null,
    entryAt: () => null,
    fileMoved: async (from: string, to: string) => void told.push(`moved ${from} -> ${to}`),
    fileGone: async (path: string, _kind: string, back?: string) => {
      told.push(`gone ${path}`)
      backs.push(back)
    },
    fileCame: async (path: string) => void told.push(`back ${path}`),
    puttingBack: (_path: string, _kind: string, run: () => Promise<void>) => run(),
    holdingUnder: (_path: string, run: () => Promise<void>) => run(),
    renameOnDisk: async (from: string, to: string) => {
      const { invoke } = await import('../../platform/src/tauri')
      await invoke('rename_note', { from, to })
    },
    savedUnder: () => Promise.resolve(),
    bin: (path: string, folder: boolean) => {
      if (refused.has(`bin ${path}`)) return Promise.reject(new Error(`${path} will not budge`))
      told.push(folder ? `binned folder ${path}` : `binned ${path}`)
      trashed.set(`t-${path}`, path)
      return Promise.resolve({ content: '# new', trashId: `t-${path}` })
    },
    retarget: (from: string, to: string) => {
      told.push(`retargeted ${from} -> ${to}`)
      return Promise.resolve(1)
    },
    loadTree: async () => {
      kept.loaded += 1
    },
    persist: () => {
      kept.wrote += 1
    },
    takesWritesAt: async (...paths: string[]) => {
      const takes = !paths.some(inShut)
      if (!takes) told.push('gate')
      return takes
    },
    tabsBack: () => Promise.resolve(),
    loaded: 0,
    wrote: 0,
  }
  return kept as unknown as PutsBack & { loaded: number; wrote: number }
}
beforeEach(() => {
  sent.length = 0
  trashed.clear()
  told.length = 0
  backs.length = 0
  refused.clear()
  disk.clear()
  restores.clear()
  shut.clear()
  late.clear()
})
describe('an entry that goes back', () => {
  test('comes off the stack, and the rows and the strip are written again', async () => {
    const ws = store({ kind: 'delete', path: '/s/a.md', content: '# a' })
    await undoLastFileAction(ws)
    expect(sent).toEqual([{ command: 'write_note', path: '/s/a.md', content: '# a' }])
    expect(ws.undone.stack).toEqual([])
    expect(ws.loaded).toBe(1)
    expect(ws.wrote).toBe(1)
  })
  test('and nothing at all happens where the stack is empty', async () => {
    const ws = store({ kind: 'delete', path: '/s/a.md', content: '# a' })
    ws.undone.drop()
    await undoLastFileAction(ws)
    expect(sent).toEqual([])
    expect(ws.loaded).toBe(0)
  })
})
describe('an entry that cannot go back', () => {
  test('stays on the stack, so the same undo can be asked for again', async () => {
    refused.add('/s/a.md')
    const ws = store({ kind: 'delete', path: '/s/a.md', content: '# a' })
    await undoLastFileAction(ws)
    expect(ws.undone.stack).toHaveLength(1)
    expect(ws.undone.ahead).toEqual([])
    expect(told).toEqual([])
  })
  test('and a deletion with nothing kept says so rather than writing nothing', async () => {
    const ws = store({ kind: 'delete', path: '/s/paper.pdf', content: '' })
    await undoLastFileAction(ws)
    expect(sent.filter((one) => one.command !== 'write_log')).toEqual([])
    expect(ws.undone.stack).toHaveLength(1)
  })
  test('and a deletion the trash refuses falls back to the snapshot', async () => {
    refused.add('trash-1')
    trashed.set('trash-1', '/s/a.md')
    const ws = store({ kind: 'delete', path: '/s/a.md', content: '# a', trashId: 'trash-1' })
    await undoLastFileAction(ws)
    expect(sent.map((one) => one.command)).toEqual(['restore_trash', 'write_note'])
    expect(ws.undone.stack).toEqual([])
  })
})
describe('a replacement put back', () => {
  const NOTE = {
    content: 'alpha beta',
    after: 'gamma beta',
    edits: [{ from: 0, to: 5, insert: 'alpha' }],
  }
  test('puts the old words back in every note', async () => {
    disk.set('/s/a.md', NOTE.after)
    disk.set('/s/b.md', NOTE.after)
    const ws = store({
      kind: 'replace',
      notes: [
        { path: '/s/a.md', ...NOTE },
        { path: '/s/b.md', ...NOTE },
      ],
    })
    await undoLastFileAction(ws)
    expect(sent.filter((one) => one.command === 'write_note')).toEqual([
      { command: 'write_note', path: '/s/a.md', content: NOTE.content },
      { command: 'write_note', path: '/s/b.md', content: NOTE.content },
    ])
    expect(ws.undone.stack).toEqual([])
  })
  test('and leaves it alone where a note will not read', async () => {
    disk.set('/s/a.md', NOTE.after)
    refused.add('read_note /s/b.md')
    const ws = store({
      kind: 'replace',
      notes: [
        { path: '/s/a.md', ...NOTE },
        { path: '/s/b.md', ...NOTE },
      ],
    })
    await undoLastFileAction(ws)
    expect(sent.filter((one) => one.command === 'write_note')).toEqual([])
    expect(ws.undone.last?.kind).toBe('replace')
  })
})
describe('an import taken back', () => {
  const landed = async (files: Record<string, string>) => {
    const { sha256 } = await import('../../platform/src/bytes')
    const wrote: Record<string, string[]> = {}
    for (const [path, words] of Object.entries(files)) {
      disk.set(path, words)
      wrote[path] = [await sha256(words)]
    }
    return store({ kind: 'import', paths: Object.keys(files), wrote })
  }
  test('steps over the one file that will not go, sends the rest to the trash, and tries that one again', async () => {
    refused.add('bin /s/b.md')
    const ws = await landed({ '/s/a.md': '# a', '/s/b.md': '# b', '/s/paper.pdf': '%PDF' })
    await undoLastFileAction(ws)
    expect(told).toEqual(['binned /s/a.md', 'gone /s/a.md', 'binned /s/paper.pdf', 'gone /s/paper.pdf'])
    expect(backs).toEqual(['t-/s/a.md', 't-/s/paper.pdf'])
    expect(ws.undone.last?.kind).toBe('import')
    refused.clear()
    await undoLastFileAction(ws)
    expect(told.slice(4)).toEqual(['binned /s/b.md', 'gone /s/b.md'])
    expect(ws.undone.stack).toEqual([])
  })
  test('and keeps what has been written in since: a note, a paper, and a notebook with the paper it is drawn on', async () => {
    const paper = { '/s/Notes.pages': '{}', '/s/Notes.pages.pdf': '%PDF' }
    const ws = await landed({ '/s/a.md': '# a', '/s/b.md': '# b', '/s/c.pdf': '%PDF', ...paper })
    disk.set('/s/b.md', '# b\n\na week of notes')
    disk.set('/s/c.pdf', '%PDF highlighted')
    disk.set('/s/Notes.pages', '{"ink":[]}')
    await undoLastFileAction(ws)
    expect(told).toEqual(['binned /s/a.md', 'gone /s/a.md'])
    expect(ws.undone.stack).toEqual([])
  })
})
describe('a copy taken back', () => {
  test('sends what it made to the trash, a folder as a folder, and tells the index', async () => {
    const ws = store({
      kind: 'many',
      steps: [
        { kind: 'copy', path: '/s/a copy.md', folder: false, from: '/s/a.md' },
        { kind: 'copy', path: '/s/Trip copy', folder: true, from: '/s/Trip' },
      ],
    })
    await undoLastFileAction(ws)
    expect(sent.filter((one) => one.command.startsWith('delete'))).toEqual([])
    expect(told).toEqual([
      'binned folder /s/Trip copy',
      'gone /s/Trip copy',
      'binned /s/a copy.md',
      'gone /s/a copy.md',
    ])
    expect(backs).toEqual(['t-/s/Trip copy', 't-/s/a copy.md'])
    expect(ws.undone.next?.kind).toBe('many')
  })
  test('in two tries, the second leaves alone a note made where a copy went in the first', async () => {
    refused.add('bin /s/b copy.md')
    disk.set('/s/a copy.md', '# a')
    disk.set('/s/b copy.md', '# b')
    const a = { kind: 'copy' as const, path: '/s/a copy.md', folder: false, from: '/s/a.md' }
    const b = { kind: 'copy' as const, path: '/s/b copy.md', folder: false, from: '/s/b.md' }
    const ws = store({ kind: 'many', steps: [a, b] })
    await undoLastFileAction(ws)
    expect([ws.undone.stack, ws.undone.ahead]).toMatchObject([[{ steps: [b] }], [{ steps: [a] }]])
    refused.clear()
    disk.set('/s/a copy.md', 'made since')
    await undoLastFileAction(ws)
    expect(told.slice(2)).toEqual(['binned /s/b copy.md', 'gone /s/b copy.md'])
  })
  test('and one dropped from outside cannot be made again', async () => {
    const ws = store({ kind: 'copy', path: '/s/map.png', folder: false })
    await undoLastFileAction(ws)
    expect(ws.undone.ahead).toEqual([])
  })
})
describe('an undo or a redo where the gate refuses to write', () => {
  const kinds: [string, FileAction][] = [
    ['a move', { kind: 'move', from: '/ro/a.md', to: '/ro/Work/a.md' }],
    ['a rename', { kind: 'rename', from: '/ro/a.md', to: '/ro/b.md' }],
    ['a deletion', { kind: 'delete', path: '/ro/a.md', content: '# a' }],
    ['a note made', { kind: 'create', path: '/ro/a.md' }],
    [
      'a merge',
      {
        kind: 'merge',
        from: '/ro/a.md',
        fromContent: '# a',
        into: '/ro/b.md',
        intoContent: '# b',
        intoAfter: '# b\n# a',
      },
    ],
    [
      'a split',
      {
        kind: 'split',
        from: '/ro/a.md',
        fromContent: '# a',
        fromAfter: '[[b]]',
        created: '/ro/b.md',
        createdContent: '# b',
      },
    ],
    ['a replacement', { kind: 'replace', notes: [{ path: '/ro/a.md', content: 'a', after: 'b', edits: [] }] }],
    ['an import', { kind: 'import', paths: ['/ro/a.md'], wrote: {} }],
    ['a copy', { kind: 'copy', path: '/ro/a.md', folder: false, from: '/s/a.md' }],
    ['an archiving', { kind: 'archive', root: '/ro', archived: ['/ro/a.md'], restored: [], closed: [] }],
    ['a bookmark move', { kind: 'keep', root: '/ro', before: [], after: [] }],
    [
      'a gesture of several, one of them there',
      {
        kind: 'many',
        steps: [
          { kind: 'move', from: '/s/a.md', to: '/s/Work/a.md' },
          { kind: 'delete', path: '/ro/b.md', content: '# b' },
        ],
      },
    ],
  ]
  test.each(kinds)('%s is not undone, stays to undo, writes nothing and says why', async (_, action) => {
    shut.add('/ro')
    const ws = store(structuredClone(action))
    await undoLastFileAction(ws)
    expect(sent).toEqual([])
    expect(ws.undone.stack).toHaveLength(1)
    expect(told).toEqual(['gate'])
  })
  test('a refused undo can be skipped, and the one below it is undone next', async () => {
    const ws = store({ kind: 'rename', from: '/s/a.md', to: '/s/b.md' })
    ws.undone.record({ kind: 'rename', from: '/ro/c.md', to: '/ro/d.md' })
    shut.add('/ro')
    await undoLastFileAction(ws)
    await skipped()
    await undoLastFileAction(ws)
    expect(sent.map((one) => `${one.command} ${one.path}`)).toEqual(['rename_note '])
    expect(ws.undone.stack).toEqual([])
  })
  test('is told by its own step: Retry asks for that step, and the notice goes once another is on top (lxorb/orden-issues#2214)', async () => {
    const { failed } = await (await import('./api')).notices()
    const step: FileAction = { kind: 'rename', from: '/ro/c.md', to: '/ro/d.md' }
    const ws = store(step)
    const retried: [string, FileAction | undefined][] = []
    const does = Object.assign(ws, {
      undoFileAction: async (only?: FileAction) => void retried.push(['undo', only]),
      redoFileAction: async (only?: FileAction) => void retried.push(['redo', only]),
    }) as unknown as PutsBack & DoesAgain
    shut.add('/ro')
    await undoLastFileAction(does)
    expect(failed.now?.words).toBe('Not undone')
    failed.again()
    shut.clear()
    await undoLastFileAction(does)
    shut.add('/ro')
    await redoLastFileAction(does)
    expect(failed.now?.words).toBe('Not done')
    failed.again()
    expect(retried).toEqual([
      ['undo', step],
      ['redo', step],
    ])
    await redoLastFileAction(does)
    ws.undone.record({ kind: 'rename', from: '/s/a.md', to: '/s/b.md' })
    expect(failed.now).toBeNull()
  })
  test('a refused redo can be skipped, and is gone from what there is to redo', async () => {
    const ws = store({ kind: 'rename', from: '/ro/a.md', to: '/ro/b.md' })
    await undoLastFileAction(ws)
    shut.add('/ro')
    await redoLastFileAction({ ...ws, undone: ws.undone } as unknown as DoesAgain)
    await skipped()
    expect(ws.undone.canRedo).toBe(false)
  })
  test('a redo the gate refuses is not done, stays to redo, and writes nothing', async () => {
    const ws = store({ kind: 'rename', from: '/ro/a.md', to: '/ro/b.md' })
    const asked: string[] = []
    const does = { ...ws, undone: ws.undone, rename: async (path: string) => void asked.push(path) }
    await undoLastFileAction(ws)
    shut.add('/ro')
    sent.length = 0
    await redoLastFileAction(does as unknown as DoesAgain)
    expect(asked).toEqual([])
    expect(sent.filter((one) => one.command !== 'write_log')).toEqual([])
    expect(ws.undone.canRedo).toBe(true)
  })
})
describe('a new folder taken back', () => {
  test('is removed as a folder, never sent to the bin as a file, and made again by a redo', async () => {
    const ws = store({ kind: 'create', path: '/s/New folder', folder: true })
    await undoLastFileAction(ws)
    expect(sent.map((one) => `${one.command} ${one.path}`)).toEqual(['remove_empty_folder /s/New folder'])
    expect(told).toContain('gone /s/New folder')
    expect(ws.undone.stack).toEqual([])
    sent.length = 0
    await redoLastFileAction({ ...ws, undone: ws.undone } as unknown as DoesAgain)
    expect(sent.map((one) => `${one.command} ${one.path}`)).toEqual(['fresh_folder /s/New folder'])
    expect(ws.undone.last).toEqual({ kind: 'create', path: '/s/New folder', folder: true })
  })
  test('with something put in it since, stays, keeps what is in it and stays to undo', async () => {
    disk.set('/s/New folder/Plan.md', '# Plan')
    const ws = store({ kind: 'create', path: '/s/New folder', folder: true })
    await undoLastFileAction(ws)
    expect(sent.map((one) => one.command).filter((one) => one !== 'write_log')).toEqual(['remove_empty_folder'])
    expect(told).not.toContain('gone /s/New folder')
    expect(ws.undone.stack).toHaveLength(1)
  })
})
describe('doing it again', () => {
  function again(action: FileAction, refuse = false) {
    const ws = store(action)
    const asked: string[] = []
    const does = {
      ...ws,
      undone: ws.undone,
      move: async (from: string, into: string) => {
        asked.push(`move ${from} -> ${into}`)
        if (refuse) return Promise.reject(new Error('taken'))
        ws.undone.record({ kind: 'move', from, to: `${into}/x` })
      },
      rename: async (path: string, name: string) => void asked.push(`rename ${path} -> ${name}`),
      remove: async (path: string) => void asked.push(`remove ${path}`),
    }
    return { ws: does as unknown as PutsBack & DoesAgain, asked }
  }
  test('asks for the same operation, and it is one undo away again', async () => {
    const { ws, asked } = again({ kind: 'move', from: '/s/a.md', to: '/s/Work/a.md' })
    await undoLastFileAction(ws)
    await redoLastFileAction(ws)
    expect(asked).toEqual(['move /s/a.md -> /s/Work'])
    expect(ws.undone.last?.kind).toBe('move')
    expect(ws.undone.ahead).toEqual([])
  })
  test('deletes the note where it stepped aside to, not the one at its old name', async () => {
    disk.set('/s/old.md', 'newer words')
    const written = again({ kind: 'delete', path: '/s/old.md', content: 'kept words' })
    await undoLastFileAction(written.ws)
    await redoLastFileAction(written.ws)
    expect(written.asked).toEqual(['remove /s/old 2.md'])
    const trashed = again({ kind: 'delete', path: '/s/old.md', content: '', trashId: 't-1' })
    restores.set('t-1', '/s/old 2.md')
    await undoLastFileAction(trashed.ws)
    await redoLastFileAction(trashed.ws)
    expect(trashed.asked).toEqual(['remove /s/old 2.md'])
  })
  test('renames to the name it had been given, and deletes what it had deleted', async () => {
    const renamed = again({ kind: 'rename', from: '/s/a.md', to: '/s/Plan.md' })
    await undoLastFileAction(renamed.ws)
    await redoLastFileAction(renamed.ws)
    const deleted = again({ kind: 'delete', path: '/s/old.md', content: 'kept words' })
    await undoLastFileAction(deleted.ws)
    await redoLastFileAction(deleted.ws)
    expect(renamed.asked).toEqual(['rename /s/a.md -> Plan.md'])
    expect(deleted.asked).toEqual(['remove /s/old.md'])
    expect(deleted.ws.undone.canRedo).toBe(false)
  })
  test('keeps what is further ahead when it does the nearer one again', async () => {
    const { ws, asked } = again({ kind: 'move', from: '/s/a.md', to: '/s/Work/a.md' })
    ws.undone.record({ kind: 'move', from: '/s/b.md', to: '/s/Work/b.md' })
    await undoLastFileAction(ws)
    await undoLastFileAction(ws)
    expect(ws.undone.ahead.map((one) => one.kind === 'move' && one.from)).toEqual(['/s/b.md', '/s/a.md'])
    await redoLastFileAction(ws)
    expect(asked).toEqual(['move /s/a.md -> /s/Work'])
    expect(ws.undone.next).toEqual({ kind: 'move', from: '/s/b.md', to: '/s/Work/b.md' })
  })
  test('does nothing at all when nothing was taken back', async () => {
    const { ws, asked } = again({ kind: 'move', from: '/s/a.md', to: '/s/Work/a.md' })
    await redoLastFileAction(ws)
    expect(asked).toEqual([])
    expect(ws.undone.last?.kind).toBe('move')
  })
  test('keeps what it could not do, to be asked for again', async () => {
    const { ws } = again({ kind: 'move', from: '/s/a.md', to: '/s/Work/a.md' }, true)
    await undoLastFileAction(ws)
    await redoLastFileAction(ws)
    expect(ws.undone.next?.kind).toBe('move')
  })
  test('of a folder that came back beside another, stopped part way, takes away only what is left', async () => {
    const { ws, asked } = again({ kind: 'create', path: '/s/new.md' })
    const held = new Set(['/s/b.md'])
    ws.undone.ahead = [{ kind: 'delete', path: '/s/A', content: '', folder: true, restored: ['/s/a.md', '/s/b.md'] }]
    ws.remove = async (path) => {
      if (held.has(path)) throw new Error('held')
      asked.push(`remove ${path}`)
    }
    await redoLastFileAction(ws)
    held.clear()
    await redoLastFileAction(ws)
    expect(asked).toEqual(['remove /s/a.md', 'remove /s/b.md'])
    expect(ws.undone.canRedo).toBe(false)
  })
  test('stops at a merge, which kept only the way back', async () => {
    const ws = store({
      kind: 'merge',
      from: '/s/a.md',
      fromContent: 'a',
      into: '/s/b.md',
      intoContent: 'b',
      intoAfter: '',
    })
    await undoLastFileAction(ws)
    expect(ws.undone.ahead).toEqual([])
    expect(ws.undone.canRedo).toBe(false)
  })
})
describe('a name put back', () => {
  test('rewrites the links that followed it, and only when they were rewritten', async () => {
    const ws = store({ kind: 'rename', from: '/s/a.md', to: '/s/b.md', rewrote: true })
    await undoLastFileAction(ws)
    expect(sent).toEqual([{ command: 'rename_note', path: '', content: '' }])
    expect(told).toEqual(['retargeted /s/b.md -> /s/a.md', 'moved /s/b.md -> /s/a.md'])
  })
  test('and leaves the links alone where the rename did not touch them', async () => {
    const ws = store({ kind: 'move', from: '/s/a.md', to: '/s/f/a.md' })
    await undoLastFileAction(ws)
    expect(told).toEqual(['moved /s/f/a.md -> /s/a.md'])
  })
})
describe('a note put back where a note was made meanwhile', () => {
  test('a deletion put back lands beside it, never over it', async () => {
    late.add('/s/a.md')
    const ws = store({ kind: 'delete', path: '/s/a.md', content: '# a' })
    await undoLastFileAction(ws)
    expect(disk.get('/s/a 2.md')).toBe('# a')
    expect(disk.has('/s/a.md')).toBe(false)
  })
  test('a merge taken back puts the note that left beside it, never over it', async () => {
    late.add('/s/a.md')
    disk.set('/s/b.md', '# b\n\n# a')
    const ws = store({
      kind: 'merge',
      from: '/s/a.md',
      fromContent: '# a',
      into: '/s/b.md',
      intoContent: '# b',
      intoAfter: '# b\n\n# a',
    })
    await undoLastFileAction(ws)
    expect(disk.get('/s/a 2.md')).toBe('# a')
    expect(told).toContain('retargeted /s/b.md -> /s/a 2.md')
  })
})
describe('a merge and a carve put back', () => {
  const MERGE = {
    kind: 'merge',
    from: '/s/a.md',
    fromContent: '# a',
    into: '/s/b.md',
    intoContent: '# b',
    intoAfter: '# b\n\n# a',
  } as const
  const SPLIT = {
    kind: 'split',
    from: '/s/a.md',
    fromContent: '# a\n\n## b\n',
    fromAfter: '# a\n\n[[b]]\n',
    created: '/s/b.md',
    createdContent: '## b\n',
  } as const
  test('a merge writes both notes and points the links back at the one that left', async () => {
    disk.set('/s/b.md', MERGE.intoAfter)
    const ws = store({ ...MERGE })
    await undoLastFileAction(ws)
    expect(sent.filter((one) => one.command === 'write_note').map((one) => one.path)).toEqual(['/s/b.md', '/s/a.md'])
    expect(told).toEqual(['saved /s/b.md', 'back /s/a.md', 'retargeted /s/b.md -> /s/a.md'])
  })
  test('a merge puts back the very words it relinked, so a link that was always to the note it went into stays', async () => {
    const relinks = [{ path: '/s/c.md', before: 'see [[a]] and [[b]]', after: 'see [[b]] and [[b]]' }]
    disk.set('/s/b.md', MERGE.intoAfter)
    disk.set('/s/c.md', 'see [[b]] and [[b]]')
    const ws = store({ ...MERGE, relinked: ['/s/c.md'], relinks })
    await undoLastFileAction(ws)
    const written = sent.filter((one) => one.command === 'write_note')
    expect(written.map((one) => [one.path, one.content])).toContainEqual(['/s/c.md', 'see [[a]] and [[b]]'])
    expect(told.filter((one) => one.startsWith('retargeted'))).toEqual([])
  })
  test.each([
    ['beside the link has it put back', 'see [[b]], typed since', 'see [[a]], typed since', false],
    ['over the link has what is there now pointed back', '[[b|B]]', '[[b|B]]', true],
  ])('and a relinked note written in since %s', async (_where, now, then, retargeted) => {
    const relinks = [{ path: '/s/c.md', before: 'see [[a]]', after: 'see [[b]]' }]
    disk.set('/s/b.md', MERGE.intoAfter)
    disk.set('/s/c.md', now)
    const ws = store({ ...MERGE, relinked: ['/s/c.md'], relinks })
    await undoLastFileAction(ws)
    const wrote = sent.find((one) => one.path === '/s/c.md' && one.command === 'write_note')
    expect(wrote?.content ?? now).toBe(then)
    expect(told.includes('retargeted /s/b.md -> /s/a.md')).toBe(retargeted)
  })
  test('a carve puts back the links it moved to the new note, in one step', async () => {
    const relinks = [{ path: '/s/c.md', before: 'see [[a#b]] and [[a]]', after: 'see [[b#b]] and [[a]]' }]
    disk.set('/s/a.md', SPLIT.fromAfter)
    disk.set('/s/b.md', SPLIT.createdContent)
    disk.set('/s/c.md', 'see [[b#b]] and [[a]]')
    const ws = store({ ...SPLIT, relinked: ['/s/c.md'], relinks })
    await undoLastFileAction(ws)
    const written = sent.filter((one) => one.command === 'write_note').map((one) => [one.path, one.content])
    expect(written).toContainEqual(['/s/c.md', 'see [[a#b]] and [[a]]'])
    expect(written).toContainEqual(['/s/a.md', SPLIT.fromContent])
    expect(ws.undone.stack).toEqual([])
  })
  test('a merge put back hands the note back under the id it left with, so what it kept returns', async () => {
    disk.set('/s/b.md', MERGE.intoAfter)
    const ws = store({ ...MERGE, back: 'merged-1' })
    await undoLastFileAction(ws)
    expect(told).toContain('back /s/a.md')
  })
  test('and leaves a merge alone whose note has been written in since', async () => {
    disk.set('/s/b.md', `${MERGE.intoAfter}\n\ntyped since`)
    const ws = store({ ...MERGE })
    await undoLastFileAction(ws)
    expect(sent.filter((one) => one.command === 'write_note')).toEqual([])
    expect(ws.undone.last?.kind).toBe('merge')
  })
  test('and writes the folded note beside one that has arrived at its name', async () => {
    disk.set('/s/b.md', MERGE.intoAfter)
    disk.set('/s/a.md', '# a, arrived since')
    const ws = store({ ...MERGE })
    await undoLastFileAction(ws)
    expect(disk.get('/s/a 2.md')).toBe('# a')
    expect(disk.get('/s/a.md')).toBe('# a, arrived since')
    expect(told).toContain('retargeted /s/b.md -> /s/a 2.md')
  })
  test('a split writes the note whole again and takes the carved one away', async () => {
    disk.set('/s/a.md', SPLIT.fromAfter)
    disk.set('/s/b.md', SPLIT.createdContent)
    const ws = store({ ...SPLIT })
    await undoLastFileAction(ws)
    expect(
      sent
        .filter((one) => one.command === 'write_note' || one.command === 'delete_note')
        .map((one) => `${one.command} ${one.path}`),
    ).toEqual(['write_note /s/a.md', 'delete_note /s/b.md'])
    expect(told).toEqual(['saved /s/a.md', 'gone /s/b.md'])
  })
  test('and leaves a split alone whose note has been written in since', async () => {
    disk.set('/s/a.md', `${SPLIT.fromAfter}typed since\n`)
    disk.set('/s/b.md', SPLIT.createdContent)
    const ws = store({ ...SPLIT })
    await undoLastFileAction(ws)
    expect(sent.filter((one) => one.command === 'write_note' || one.command === 'delete_note')).toEqual([])
    expect(ws.undone.last?.kind).toBe('split')
  })
  test('and keeps a carved note that has been written in since', async () => {
    disk.set('/s/a.md', SPLIT.fromAfter)
    disk.set('/s/b.md', `${SPLIT.createdContent}typed since\n`)
    const ws = store({ ...SPLIT })
    await undoLastFileAction(ws)
    expect(sent.filter((one) => one.command === 'delete_note')).toEqual([])
    expect(told).toEqual(['saved /s/a.md'])
  })
  test('and leaves both notes alone while the carved one will not read', async () => {
    refused.add('read_note /s/b.md')
    disk.set('/s/a.md', SPLIT.fromAfter)
    disk.set('/s/b.md', SPLIT.createdContent)
    const ws = store({ ...SPLIT })
    await undoLastFileAction(ws)
    expect(told).toEqual([])
    expect(ws.undone.last?.kind).toBe('split')
  })
  test('and a carved note that will not go does not stop the note coming back, and can be tried again', async () => {
    refused.add('delete_note /s/b.md')
    disk.set('/s/a.md', '[[b]]')
    disk.set('/s/b.md', '')
    disk.set('/s/c.md', 'see [[b]]')
    const ws = store({
      kind: 'extract',
      from: '/s/a.md',
      fromContent: '# a',
      fromAfter: '[[b]]',
      created: '/s/b.md',
      createdContent: '',
      relinks: [{ path: '/s/c.md', before: 'see [[a]]', after: 'see [[b]]' }],
    })
    await undoLastFileAction(ws)
    expect(ws.undone.last?.kind).toBe('extract')
    expect(told).toEqual(['saved /s/a.md'])
    refused.clear()
    await undoLastFileAction(ws)
    expect(ws.undone.stack).toEqual([])
    expect(told).toContain('gone /s/b.md')
    const linked = sent.filter((one) => one.command === 'write_note' && one.path === '/s/c.md')
    expect(linked.map((one) => one.content)).toEqual(['see [[a]]'])
  })
})
describe('an archiving put back', () => {
  function archived(action: FileAction) {
    const changes: unknown[] = []
    const opened: unknown[] = []
    const ws = Object.assign(store(action), {
      archive: { change: (...args: unknown[]) => void changes.push(args) },
      tabsBack: async (tabs: unknown[]) => void opened.push(...tabs),
    }) as unknown as PutsBack
    return { ws, changes, opened }
  }
  test('takes back what it put away, and opens the tabs it closed', async () => {
    const draft = {
      kind: 'note' as const,
      path: '/s/Plan.md',
      name: 'Plan.md',
      doc: '',
      dirty: false,
      cursor: 0,
      scroll: 0,
    }
    const closed = [{ draft, paneId: 'p', at: 0 }]
    const { ws, changes, opened } = archived({
      kind: 'archive',
      root: '/s',
      archived: ['Plan.md'],
      restored: [],
      closed,
    })
    await undoLastFileAction(ws)
    expect(changes).toEqual([['/s', [], ['Plan.md']]])
    expect(opened).toEqual(closed)
    expect(ws.undone.stack).toEqual([])
    expect(sent).toEqual([])
  })
  test('and puts back away what taking a note out of a folder left out', async () => {
    const { ws, changes } = archived({
      kind: 'unarchive',
      root: '/s',
      archived: ['Old/Notes.md'],
      restored: ['Old'],
      closed: [],
    })
    await undoLastFileAction(ws)
    expect(changes).toEqual([['/s', ['Old'], ['Old/Notes.md']]])
    expect(ws.undone.ahead).toHaveLength(1)
  })
})
describe('a gesture of several', () => {
  test('is recorded as one step, and one that recorded one is that one', async () => {
    const undone = new FileActions()
    await undone.batch(async () => {
      undone.record({ kind: 'delete', path: '/s/a.md', content: '# a' })
      undone.record({ kind: 'delete', path: '/s/b.md', content: '# b' })
    })
    await undone.batch(async () => {
      undone.record({ kind: 'move', from: '/s/c.md', to: '/s/W/c.md' })
    })
    expect(undone.stack.map((one) => one.kind)).toEqual(['many', 'move'])
    expect(undone.label).toBe('Undo moving c')
    undone.stack = undone.stack.slice(0, 1)
    expect(undone.label).toBe('Undo the deletion')
  })
  test('is said as its first step where it mixed kinds, and keeps a trash id', async () => {
    const undone = new FileActions()
    await undone.batch(async () => {
      undone.record({ kind: 'delete', path: '/s/A/b.md', content: '# b' })
      undone.trashed('/s/A/b.md', 'id-b')
      undone.record({ kind: 'move', from: '/s/A/A.md', to: '/s/A.md', follows: true })
    })
    expect(undone.label).toBe('Undo deleting b')
    const [step] = undone.stack
    expect(step?.kind === 'many' && step.steps[0]).toMatchObject({ trashId: 'id-b' })
    undone.forget('id-b')
    expect(undone.stack).toEqual([
      { kind: 'many', steps: [{ kind: 'move', from: '/s/A/A.md', to: '/s/A.md', follows: true }] },
    ])
  })
  test('goes back newest first, and is one step to do again', async () => {
    const ws = store({
      kind: 'many',
      steps: [
        { kind: 'delete', path: '/s/A/b.md', content: '# b' },
        { kind: 'move', from: '/s/A/A.md', to: '/s/A.md', follows: true },
      ],
    })
    await undoLastFileAction(ws)
    expect(sent.map((one) => `${one.command} ${one.path}`)).toEqual(['rename_note ', 'write_note /s/A/b.md'])
    expect(told).toEqual(['moved /s/A.md -> /s/A/A.md', 'back /s/A/b.md'])
    expect(ws.undone.stack).toEqual([])
    expect(ws.undone.next?.kind).toBe('many')
  })
  test('that stops half way keeps what is left on the stack, and what went back is there to redo', async () => {
    refused.add('/s/A/b.md')
    const ws = store({
      kind: 'many',
      steps: [
        { kind: 'delete', path: '/s/A/b.md', content: '# b' },
        { kind: 'move', from: '/s/c.md', to: '/s/W/c.md' },
      ],
    })
    await undoLastFileAction(ws)
    expect(ws.undone.stack).toEqual([{ kind: 'many', steps: [{ kind: 'delete', path: '/s/A/b.md', content: '# b' }] }])
    expect(ws.undone.ahead).toEqual([{ kind: 'many', steps: [{ kind: 'move', from: '/s/c.md', to: '/s/W/c.md' }] }])
  })
  test('of a bulk delete brings back every note it can, and keeps only the one that would not come (lxorb/orden-issues#1957)', async () => {
    refused.add('/s/b.md')
    const ws = store({
      kind: 'many',
      steps: ['a', 'b', 'c', 'd'].map((name) => ({
        kind: 'delete' as const,
        path: `/s/${name}.md`,
        content: `# ${name}`,
      })),
    })
    await undoLastFileAction(ws)
    expect(told.sort()).toEqual(['back /s/a.md', 'back /s/c.md', 'back /s/d.md'])
    expect(ws.undone.stack).toEqual([{ kind: 'many', steps: [{ kind: 'delete', path: '/s/b.md', content: '# b' }] }])
  })
  test('of a move that will not go back stops there, keeping the steps before it', async () => {
    refused.add('rename_note ')
    const steps: import('../../file-undo/src/api').FileStep[] = [
      { kind: 'delete', path: '/s/a.md', content: '# a' },
      { kind: 'move', from: '/s/c.md', to: '/s/W/c.md' },
      { kind: 'delete', path: '/s/d.md', content: '# d' },
    ]
    const ws = store({ kind: 'many', steps: [...steps] })
    await undoLastFileAction(ws)
    expect(told).toEqual(['back /s/d.md'])
    expect(ws.undone.stack).toEqual([{ kind: 'many', steps: steps.slice(0, 2) }])
  })
  test('done again asks for each step but the ones the others cause', async () => {
    const ws = store({
      kind: 'many',
      steps: [
        { kind: 'delete', path: '/s/A/b.md', content: '# b' },
        { kind: 'move', from: '/s/A/A.md', to: '/s/A.md', follows: true },
        { kind: 'move', from: '/s/c.md', to: '/s/W/c.md' },
      ],
    })
    const asked: string[] = []
    const does = Object.assign(ws, {
      move: async (from: string, into: string) => {
        asked.push(`move ${from} -> ${into}`)
        ws.undone.record({ kind: 'move', from, to: `${into}/c.md` })
      },
      remove: async (path: string, folder: boolean) => {
        asked.push(`remove ${path}${folder ? ' folder' : ''}`)
        ws.undone.record({ kind: 'delete', path, content: '' })
      },
      rename: () => Promise.resolve(),
    }) as unknown as PutsBack & DoesAgain
    await undoLastFileAction(does)
    await redoLastFileAction(does)
    expect(asked).toEqual(['remove /s/A/b.md', 'move /s/c.md -> /s/W'])
    expect(does.undone.stack.map((one) => one.kind)).toEqual(['many'])
    expect(does.undone.ahead).toEqual([])
  })
})
describe('something made, taken back', () => {
  test('goes to Recently deleted, and comes back out of it when done again', async () => {
    const ws = store({ kind: 'create', path: '/s/New.md' })
    const does = Object.assign(ws, {
      puttingBack: async (path: string, _kind: string, run: () => Promise<void>) => {
        told.push(`held ${path}`)
        await run()
        told.push(`let go ${path}`)
      },
      move: () => Promise.resolve(),
      rename: () => Promise.resolve(),
      remove: () => Promise.resolve(),
    }) as unknown as PutsBack & DoesAgain
    await undoLastFileAction(does)
    expect(told).toEqual(['binned /s/New.md', 'gone /s/New.md'])
    expect(does.undone.next).toEqual({
      kind: 'create',
      path: '/s/New.md',
      content: '# new',
      trashId: 't-/s/New.md',
    })
    told.length = 0
    await redoLastFileAction(does)
    expect(sent.at(-1)).toMatchObject({ command: 'restore_trash' })
    expect(told).toEqual(['held /s/New.md', 'back /s/New.md', 'let go /s/New.md'])
    expect(does.undone.last).toEqual({ kind: 'create', path: '/s/New.md' })
  })
  test('and a folder a nesting made goes with the note that went into it', async () => {
    const ws = store({ kind: 'move', from: '/s/A.md', to: '/s/A/A.md', nests: true })
    await undoLastFileAction(ws)
    expect(sent.map((one) => `${one.command} ${one.path}`)).toEqual(['rename_note ', 'remove_empty_folder /s/A'])
  })
})
async function syncSays(paths: Record<string, string>, brought: readonly string[]) {
  const { sync } = await import('../../sync-store/src/api')
  const pathOf = vi.spyOn(sync, 'pathOf').mockImplementation((id) => paths[id] ?? null)
  const back = vi
    .spyOn(sync, 'broughtBack')
    .mockImplementation((id, path) => Promise.resolve(brought.includes(id) && paths[id] === path))
  return () => {
    pathOf.mockRestore()
    back.mockRestore()
  }
}
describe('a folder deleted', () => {
  test('signed in comes back as the folders and the words it held', async () => {
    const ws = store({
      kind: 'delete',
      path: '/s/A',
      content: '',
      folder: true,
      notes: [{ path: '/s/A/B/b.md', content: '# b' }],
      folders: ['/s/A/B'],
    })
    await undoLastFileAction(ws)
    expect(sent.map((one) => `${one.command} ${one.path}`)).toEqual([
      'fresh_folder /s/A',
      'create_folder /s/A/B',
      'write_note /s/A/B/b.md',
    ])
    expect(told).toEqual(['back /s/A', 'back /s/A/B/b.md'])
  })
  test('where a folder of its name has come since, comes back beside it, never into it, and a redo takes away only what came back', async () => {
    disk.set('/s/A/theirs.md', '# theirs')
    const ws = store({
      kind: 'delete',
      path: '/s/A',
      content: '',
      folder: true,
      notes: [{ path: '/s/A/B/b.md', content: '# b' }],
      folders: ['/s/A/B'],
    })
    await undoLastFileAction(ws)
    expect(disk.get('/s/A 2/B/b.md')).toBe('# b')
    expect(told[0]).toBe('back /s/A 2')
    const asked: string[] = []
    const does = { ...ws, undone: ws.undone, remove: async (path: string) => void asked.push(`remove ${path}`) }
    sent.length = 0
    await redoLastFileAction(does as unknown as DoesAgain)
    expect(asked).toEqual(['remove /s/A 2/B/b.md'])
    expect(sent.map((one) => `${one.command} ${one.path}`)).toEqual([
      'remove_empty_folder /s/A 2/B',
      'remove_empty_folder /s/A 2',
    ])
    expect(disk.get('/s/A/theirs.md')).toBe('# theirs')
  })
  test('writes nothing beside a note sync has already brought back (lxorb/orden-issues#2029)', async () => {
    const restore = await syncSays({ kept: '/s/A/kept.md' }, ['kept'])
    disk.set('/s/A/kept.md', '# kept, and written in elsewhere')
    const ws = store({
      kind: 'delete',
      path: '/s/A',
      content: '',
      folder: true,
      notes: [
        { path: '/s/A/kept.md', content: '# kept', id: 'kept' },
        { path: '/s/A/gone.md', content: '# gone', id: 'gone' },
      ],
    })
    await undoLastFileAction(ws)
    restore()
    expect(sent.filter((one) => one.command === 'write_note').map((one) => one.path)).toEqual(['/s/A/gone.md'])
    expect(told[0]).toBe('back /s/A')
  })
  test('puts the old words back beside a note of its name made again outside Orden, which sync does not say it brought back (lxorb/orden-issues#2213)', async () => {
    const restore = await syncSays({ kept: '/s/A/kept.md' }, [])
    disk.set('/s/A/kept.md', '# made in Finder')
    const ws = store({
      kind: 'delete',
      path: '/s/A',
      content: '',
      folder: true,
      notes: [
        { path: '/s/A/kept.md', content: '# kept, the old words', id: 'kept' },
        { path: '/s/A/gone.md', content: '# gone', id: 'gone' },
      ],
    })
    await undoLastFileAction(ws)
    restore()
    expect(disk.get('/s/A/kept.md')).toBe('# made in Finder')
    expect(disk.get('/s/A 2/kept.md')).toBe('# kept, the old words')
    expect(disk.get('/s/A 2/gone.md')).toBe('# gone')
  })
  test('whose note sync brought back elsewhere comes back beside a folder of its name made since, never into it', async () => {
    const restore = await syncSays({ kept: '/s/Archive/kept.md' }, ['kept'])
    disk.set('/s/Archive/kept.md', '# kept')
    disk.set('/s/A/theirs.md', '# theirs')
    const ws = store({
      kind: 'delete',
      path: '/s/A',
      content: '',
      folder: true,
      notes: [
        { path: '/s/A/kept.md', content: '# kept', id: 'kept' },
        { path: '/s/A/gone.md', content: '# gone', id: 'gone' },
      ],
    })
    await undoLastFileAction(ws)
    restore()
    expect(disk.get('/s/A 2/gone.md')).toBe('# gone')
    expect(disk.has('/s/A/gone.md')).toBe(false)
  })
  test('signed out comes back out of the trash whole', async () => {
    trashed.set('f1', '/s/A')
    const ws = store({ kind: 'delete', path: '/s/A', content: '', folder: true, trashId: 'f1' })
    await undoLastFileAction(ws)
    expect(sent).toEqual([{ command: 'restore_trash', path: '', content: '' }])
    expect(told.at(-1)).toBe('back /s/A')
  })
})
describe('what the account holds of a folder', () => {
  const at = (path: string, children: unknown[] = [], more: object = {}) => ({
    name: path.split('/').pop(),
    path,
    is_dir: children.length > 0 || 'unlisted' in more,
    modified: 0,
    created: 0,
    children,
    ...more,
  })
  const holdsAll = () => Promise.resolve(true)
  beforeEach(() => trees.clear())
  test('one whose every file is held is held', async () => {
    trees.set('/s/Work', at('/s/Work', [at('/s/Work/Inner', [at('/s/Work/Inner/a.md')])]))
    expect(await accountHoldsAll('/s/Work', holdsAll)).toBe(true)
  })
  test('one holding a picture is not, however well the account holds it', async () => {
    trees.set('/s/Work', at('/s/Work', [at('/s/Work/a.md'), at('/s/Work/cat.png')]))
    expect(await accountHoldsAll('/s/Work', holdsAll)).toBe(false)
  })
  test('nor one holding a paper deeper down', async () => {
    trees.set('/s/Work', at('/s/Work', [at('/s/Work/Inner', [at('/s/Work/Inner/paper.pdf')])]))
    expect(await accountHoldsAll('/s/Work', holdsAll)).toBe(false)
  })
  test('clutter sync leaves alone does not count against it', async () => {
    trees.set('/s/Work', at('/s/Work', [at('/s/Work/a.md'), at('/s/Work/Thumbs.db')]))
    expect(await accountHoldsAll('/s/Work', holdsAll)).toBe(true)
  })
  test('one holding a folder the listing did not read into is not', async () => {
    trees.set('/s/Work', at('/s/Work', [at('/s/Work/linked', [], { unlisted: true })]))
    expect(await accountHoldsAll('/s/Work', holdsAll)).toBe(false)
  })
  test('nor one the listing could not read into itself', async () => {
    trees.set('/s/Work', at('/s/Work', [], { unlisted: true }))
    expect(await accountHoldsAll('/s/Work', holdsAll)).toBe(false)
  })
  test('asks after each file with when it was written and one allowance for all', async () => {
    trees.set('/s/Work', at('/s/Work', [at('/s/Work/a.md'), at('/s/Work/b.md')]))
    const asked: { path: string; modified?: number; budget?: object }[] = []
    await accountHoldsAll('/s/Work', (path, how) => {
      asked.push({ path, ...how })
      return Promise.resolve(true)
    })
    expect(asked.map((one) => [one.path, one.modified])).toEqual([
      ['/s/Work/a.md', 0],
      ['/s/Work/b.md', 0],
    ])
    expect(asked[0]?.budget).toBe(asked[1]?.budget)
  })
})
describe('a replacement put back with another window here', () => {
  const NOTE = {
    content: 'alpha line\n',
    after: 'gamma line\n',
    edits: [{ from: 0, to: 5, insert: 'alpha' }],
  }
  test("a closed note is read again in the file's turn", async () => {
    disk.set('/s/a.md', NOTE.after)
    const turns: (() => unknown)[] = []
    let inTurn = false
    vi.stubGlobal('navigator', {
      locks: {
        request: async (name: string, ...rest: unknown[]) => {
          const run = rest.at(-1) as (lock: unknown) => unknown
          if (!name.startsWith('orden:file:')) return run({ name })
          await new Promise((go) => turns.push(() => go(undefined)))
          inTurn = true
          try {
            return await run({ name })
          } finally {
            inTurn = false
          }
        },
      },
    })
    try {
      const ws = store({ kind: 'replace', notes: [{ path: '/s/a.md', ...NOTE }] })
      const undoing = undoLastFileAction(ws)
      await vi.waitFor(() => expect(turns.length).toBe(1))
      expect(inTurn).toBe(false)
      disk.set('/s/a.md', 'gamma line\nWORDS-IN-B\n')
      turns[0]?.()
      await undoing
    } finally {
      vi.unstubAllGlobals()
    }
    expect(sent.filter((one) => one.command === 'write_note').at(-1)?.content).toBe('alpha line\nWORDS-IN-B\n')
  })
})
