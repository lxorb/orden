import { freshOf, withLook } from '../../../../test/look'
import '../../sync-ports'
import type { HoldCheck } from '@orden/sync-core'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const sent: { command: string; path: string; content: string }[] = []
const refused = new Set<string>()
const disk = new Map<string, string>()
const restores = new Map<string, string>()
const trashed = new Map<string, string>()
const trees = new Map<string, unknown>()
const shut = new Set<string>()
const inShut = (path: string) => [...shut].some((root) => path === root || path.startsWith(`${root}/`))
vi.mock('../../platform/src/tauri', () => ({
  isNative: true,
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
    if (command === 'delete_note') disk.delete(path)
    if (command === 'write_note') {
      const name = freshOf(args) !== undefined && disk.has(path) ? path.replace(/\.md$/, ' 2.md') : path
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
const did = () => sent.flatMap((one) => (one.command === 'write_log' ? [] : `${one.command} ${one.path}`))
const told: string[] = []
const backs: (string | undefined)[] = []
const { accountHoldsAll, undoLastFileAction } = await import('./undoing')
const redoing = await import('./redoing')
type DoesAgain = import('./redoing').DoesAgain
interface Pair {
  from: string
  to: string
}
const redo = (ws: DoesAgain) => {
  sent.length = told.length = 0
  return ws.undone.turn(() => redoing.redoLastFileAction(ws))
}
const { FileActions } = await import('../../file-undo/src/api')
const { FileOps } = await import('../../file-ops/src/api')
const { links } = await import('../../link-index/src/api')
links.hearSaves((path) => told.push(`saved ${path}`))
type PutsBack = import('./undoing').PutsBack
type FileAction = import('../../file-undo/src/api').FileAction
type FileStep = import('../../file-undo/src/api').FileStep
function store(action: FileAction): PutsBack & DoesAgain & { loaded: number } {
  const undone = new FileActions()
  undone.stack = [action]
  const gated = async (...paths: string[]) => {
    const takes = !paths.some(inShut)
    if (!takes) told.push('gate')
    return takes
  }
  const kept = {
    undone,
    documentAt: () => null,
    filesMoved: async (moves: Pair[]) => void told.push(...moves.map(({ from, to }) => `moved ${from} -> ${to}`)),
    fileGone: async (path: string, _kind: string, back?: string) => {
      told.push(`gone ${path}`)
      backs.push(back)
    },
    fileCame: async (path: string) => void told.push(`back ${path}`),
    puttingBack: async (was: string, _kind: string, back: string | null, run: (path: string) => Promise<unknown>) => {
      if (back) told.push(`held ${was} ${back}`)
      await run(was)
    },
    holdingUnder: <T>(_paths: string[], run: () => Promise<T>) => run(),
    fileOps: new FileOps(),
    renamedOnDisk: async (moves: Pair[]) => {
      const { invoke } = await import('../../platform/src/tauri')
      const went: Pair[] = []
      for (const { from, to } of moves)
        await invoke('rename_note', { from, to }).then(
          () => went.push(moves.find((one) => one.from === from)!),
          () => undefined,
        )
      return { went, left: moves.filter((one) => !went.includes(one)) }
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
    retargetAll: (moves: Pair[]) => {
      told.push(...moves.map(({ from, to }) => `retargeted ${from} -> ${to}`))
      return Promise.resolve(1)
    },
    loadTree: async () => {
      kept.loaded += 1
    },
    takesWritesAt: gated,
    takesWordsAt: gated,
    tabsBack: () => Promise.resolve(),
    move: async (from: string, into: string) => {
      told.push(`move ${from} -> ${into}`)
      undone.record({ kind: 'move', from, to: `${into}/x`, folder: false })
    },
    rename: async (path: string, name: string) => void told.push(`rename ${path} -> ${name}`),
    remove: async (path: string) => void told.push(`remove ${path}`),
    loaded: 0,
  }
  return kept as unknown as PutsBack & DoesAgain & { loaded: number }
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
})
describe('a deletion taken back', () => {
  test('comes off the stack, and the rows are read again', async () => {
    const ws = store({ kind: 'delete', path: '/s/a.md', content: '# a' })
    await undoLastFileAction(ws)
    expect(sent).toEqual([{ command: 'write_note', path: '/s/a.md', content: '# a' }])
    expect(ws.undone.stack).toEqual([])
    expect(ws.loaded).toBe(1)
  })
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
    const asked = sent.map((one) => one.command).filter((command) => command !== 'write_log')
    expect(asked).toEqual(['restore_trash', 'write_note'])
    expect(ws.undone.stack).toEqual([])
  })
})
test('a replacement puts the old words back in every note it can, and keeps only the one that will not read', async () => {
  const one = { content: 'alpha beta', after: 'gamma beta', edits: [{ from: 0, to: 5, insert: 'alpha' }] }
  const notes = ['/s/a.md', '/s/b.md'].map((path) => ({ path, ...one }))
  for (const { path, after } of notes) disk.set(path, after)
  refused.add('read_note /s/b.md')
  const ws = store({ kind: 'replace', notes })
  await undoLastFileAction(ws)
  expect([...disk.values()]).toEqual([one.content, one.after])
  expect(ws.undone.stack).toEqual([{ kind: 'replace', notes: [notes[1]] }])
  refused.clear()
  await undoLastFileAction(ws)
  expect([...disk.values()]).toEqual([one.content, one.content])
  expect(ws.undone.stack).toEqual([])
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
})
describe('an undo or a redo where the gate refuses to write', () => {
  const merged = {
    fromContent: '# a',
    into: '/ro/b.md',
    intoContent: '# b',
    intoAfter: '# b\n# a',
    relinked: [],
    back: 'm',
  }
  const carved = { fromContent: '# a', fromAfter: '[[b]]', created: '/ro/b.md', createdContent: '# b' }
  const kinds: FileStep[] = [
    { kind: 'move', from: '/ro/a.md', to: '/s/a.md', folder: false },
    { kind: 'rename', from: '/ro/a.md', to: '/ro/b.md', folder: false },
    { kind: 'delete', path: '/ro/a.md', content: '# a' },
    { kind: 'create', path: '/ro/a.md' },
    { kind: 'merge', from: '/s/a.md', ...merged, relinks: [] },
    { kind: 'split', from: '/s/a.md', ...carved, relinks: [] },
    { kind: 'replace', notes: [{ path: '/ro/a.md', content: 'a', after: 'b', edits: [] }] },
    { kind: 'import', paths: ['/ro/a.md'], wrote: {} },
    { kind: 'copy', path: '/ro/a.md', folder: false, from: '/s/a.md' },
    { kind: 'archive', root: '/ro', archived: ['/ro/a.md'], restored: [], closed: [] },
    { kind: 'keep', root: '/ro', before: [], after: [] },
  ]
  test.each(kinds)('$kind is not undone, alone or in a gesture, stays to undo and writes nothing', async (step) => {
    shut.add('/ro')
    const made: FileAction = { kind: 'many', steps: [{ kind: 'delete', path: '/s/a.md', content: '' }, step] }
    for (const action of [step, made]) {
      const ws = store(action)
      await undoLastFileAction(ws)
      expect([sent, ws.undone.stack, told.splice(0)]).toEqual([[], [action], ['gate']])
    }
  })
  test('is told by its own step: Retry asks for that step, and the notice goes once another is on top (lxorb/orden-issues#2214)', async () => {
    const { failed } = await import('./api')
    failed.only()
    const step: FileAction = { kind: 'rename', from: '/ro/c.md', to: '/ro/d.md', folder: false }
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
    await redo(does)
    expect(failed.now?.words).toBe('Not done')
    failed.again()
    expect(retried).toEqual([
      ['undo', step],
      ['redo', step],
    ])
    await redo(does)
    ws.undone.record({ kind: 'rename', from: '/s/a.md', to: '/s/b.md', folder: false })
    expect(failed.now).toBeNull()
  })
  test('a redo is not done, stays to redo, and writes nothing', async () => {
    const ws = store({ kind: 'rename', from: '/ro/a.md', to: '/ro/b.md', folder: false })
    await undoLastFileAction(ws)
    shut.add('/ro')
    await redo(ws)
    expect([did(), told, ws.undone.canRedo]).toEqual([[], ['gate'], true])
  })
  test('a step of a rename and of words asks for each part what that part changes, to undo and to redo', async () => {
    shut.add('/ro')
    const rename = (root: string): FileStep => ({
      kind: 'rename',
      from: `${root}/c.md`,
      to: `${root}/d.md`,
      folder: false,
    })
    const words: FileStep = { kind: 'replace', notes: [{ path: '/ro/a.md', content: 'a', after: 'b', edits: [] }] }
    const refused: boolean[] = []
    for (const root of ['/s', '/ro']) {
      const ws = store({ kind: 'many', steps: [rename(root), words] })
      ws.takesWordsAt = async () => true
      disk.set('/ro/a.md', 'b')
      await undoLastFileAction(ws)
      refused.push(told.splice(0).includes('gate'))
      ws.undone.ahead = [{ kind: 'many', steps: [rename(root), words] }]
      await redo(ws)
      refused.push(told.includes('gate'))
    }
    expect(refused).toEqual([false, false, true, true])
  })
})
describe('a new folder taken back', () => {
  const folder: FileAction = { kind: 'create', path: '/s/New folder', folder: true }
  test('is removed as a folder, never sent to the bin as a file, and made again by a redo', async () => {
    const ws = store(folder)
    await undoLastFileAction(ws)
    expect(did()).toEqual(['remove_empty_folder /s/New folder'])
    expect(told).toEqual(['gone /s/New folder'])
    expect(ws.undone.stack).toEqual([])
    await redo(ws)
    expect(did()).toEqual(['fresh_folder /s/New folder'])
    expect(ws.undone.last).toEqual(folder)
  })
  test('with something put in it since, stays, keeps what is in it and stays to undo', async () => {
    disk.set('/s/New folder/Plan.md', '# Plan')
    const ws = store(folder)
    await undoLastFileAction(ws)
    expect([did(), told]).toEqual([['remove_empty_folder /s/New folder'], []])
    expect(ws.undone.stack).toHaveLength(1)
  })
})
describe('doing it again', () => {
  test.each<[string, FileAction]>([
    ['move /s/a.md -> /s/Work', { kind: 'move', from: '/s/a.md', to: '/s/Work/a.md', folder: false }],
    ['rename /s/a.md -> Plan.md', { kind: 'rename', from: '/s/a.md', to: '/s/Plan.md', folder: false }],
    ['remove /s/old.md', { kind: 'delete', path: '/s/old.md', content: 'kept words' }],
  ])('asks for the same operation: %s', async (asked, action) => {
    const ws = store(action)
    await undoLastFileAction(ws)
    await redo(ws)
    expect([told, ws.undone.canRedo]).toEqual([[asked], false])
  })
  test('deletes the note where it stepped aside to, not the one at its old name', async () => {
    disk.set('/s/old.md', 'newer words')
    restores.set('t-1', '/s/old 2.md')
    for (const kept of [{ content: 'kept words' }, { content: '', trashId: 't-1' }]) {
      const ws = store({ kind: 'delete', path: '/s/old.md', ...kept })
      await undoLastFileAction(ws)
      await redo(ws)
      expect(told).toEqual(['remove /s/old 2.md'])
    }
  })
  test('keeps what is further ahead when it does the nearer one again', async () => {
    const ws = store({ kind: 'move', from: '/s/a.md', to: '/s/Work/a.md', folder: false })
    const second = { kind: 'move' as const, from: '/s/b.md', to: '/s/Work/b.md', folder: false }
    ws.undone.record(second)
    await undoLastFileAction(ws)
    await undoLastFileAction(ws)
    await redo(ws)
    expect([told, ws.undone.ahead]).toEqual([['move /s/a.md -> /s/Work'], [second]])
  })
  test('of a folder that came back beside another, stopped part way, takes away only what is left', async () => {
    const ws = store({ kind: 'create', path: '/s/new.md' })
    const remove = ws.remove.bind(ws)
    ws.undone.ahead = [{ kind: 'delete', path: '/s/A', content: '', folder: true, restored: ['/s/a.md', '/s/b.md'] }]
    ws.remove = (path, folder) => (path === '/s/b.md' ? Promise.reject(new Error('held')) : remove(path, folder))
    await redo(ws)
    expect(told).toEqual(['remove /s/a.md'])
    ws.remove = remove
    await redo(ws)
    expect([told, ws.undone.canRedo]).toEqual([['remove /s/b.md'], false])
  })
  test('is not offered for a copy dropped from outside, nor for a merge, which kept only the way back', async () => {
    disk.set('/s/b.md', MERGE.intoAfter)
    for (const action of [{ kind: 'copy', path: '/s/map.png', folder: false } as const, MERGE]) {
      const ws = store(action)
      await undoLastFileAction(ws)
      expect([ws.undone.stack, ws.undone.ahead]).toEqual([[], []])
    }
  })
})
test('a name put back turns the links that lead to it', async () => {
  await undoLastFileAction(store({ kind: 'rename', from: '/s/a.md', to: '/s/b.md', folder: false }))
  expect(told).toEqual(['retargeted /s/b.md -> /s/a.md', 'moved /s/b.md -> /s/a.md'])
})
const MERGE = {
  kind: 'merge' as const,
  from: '/s/a.md',
  fromContent: '# a',
  into: '/s/b.md',
  intoContent: '# b',
  intoAfter: '# b\n\n# a',
  relinked: ['/s/c.md'],
  relinks: [],
  back: 'merged-1',
}
describe('a merge taken back', () => {
  beforeEach(() => void disk.set('/s/b.md', MERGE.intoAfter))
  test('writes both notes, the one that left under the id it left with, and points the links back at it', async () => {
    await undoLastFileAction(store(MERGE))
    expect([disk.get('/s/b.md'), disk.get('/s/a.md')]).toEqual(['# b', '# a'])
    expect(told).toEqual(['held /s/a.md merged-1', 'back /s/a.md', 'saved /s/b.md', 'retargeted /s/b.md -> /s/a.md'])
  })
  test('writes nothing while the note it went into has been written in since, and is then still there to undo', async () => {
    disk.set('/s/b.md', '# b, since')
    const ws = store(MERGE)
    await undoLastFileAction(ws)
    expect([disk.get('/s/a.md'), disk.get('/s/b.md')]).toEqual([undefined, '# b, since'])
    expect(ws.undone.stack).toEqual([MERGE])
  })
  test('puts the note back once, however often the other one will not be written', async () => {
    refused.add('write_note /s/b.md')
    const ws = store(MERGE)
    await undoLastFileAction(ws)
    expect([disk.get('/s/a.md'), disk.get('/s/b.md')]).toEqual(['# a', MERGE.intoAfter])
    await undoLastFileAction(ws)
    refused.clear()
    await undoLastFileAction(ws)
    expect([disk.get('/s/a.md'), disk.get('/s/b.md'), disk.has('/s/a 2.md')]).toEqual(['# a', '# b', false])
    expect(ws.undone.stack).toEqual([])
  })
  test('writes the note that left beside one that has arrived at its name', async () => {
    disk.set('/s/a.md', '# a, arrived since')
    await undoLastFileAction(store(MERGE))
    expect([disk.get('/s/a.md'), disk.get('/s/a 2.md')]).toEqual(['# a, arrived since', '# a'])
    expect(told).toContain('retargeted /s/b.md -> /s/a 2.md')
  })
  test.each([
    ['as it left it has its very words back', 'see [[b]] and [[b]]', 'see [[a]] and [[b]]', false],
    ['written in beside the link has it put back', 'see [[b]] and [[b]], since', 'see [[a]] and [[b]], since', false],
    ['written in over the link is pointed back as it stands', '[[b|B]] and [[b]]', '[[b|B]] and [[b]]', true],
  ])('a relinked note %s', async (_where, now, then, retargeted) => {
    disk.set('/s/c.md', now)
    const relinks = [{ path: '/s/c.md', before: 'see [[a]] and [[b]]', after: 'see [[b]] and [[b]]' }]
    await undoLastFileAction(store({ ...MERGE, relinks }))
    expect(disk.get('/s/c.md')).toBe(then)
    expect(told.includes('retargeted /s/b.md -> /s/a.md')).toBe(retargeted)
  })
})
describe('a carve taken back', () => {
  const [WHOLE, LEFT, CARVED] = ['# a\n\n## b\n', '# a\n\n[[b]]\n', '## b\n']
  const SPLIT = {
    kind: 'split' as const,
    from: '/s/a.md',
    fromContent: WHOLE,
    fromAfter: LEFT,
    created: '/s/b.md',
    createdContent: CARVED,
    relinks: [{ path: '/s/c.md', before: 'see [[a#b]] and [[a]]', after: 'see [[b#b]] and [[a]]' }],
  }
  const words = () => [...disk.values()]
  beforeEach(() => {
    disk.set('/s/a.md', LEFT)
    disk.set('/s/b.md', CARVED)
    disk.set('/s/c.md', 'see [[b#b]] and [[a]]')
  })
  test('writes the note whole again, takes the carved one away and puts back the links moved to it', async () => {
    const ws = store(SPLIT)
    await undoLastFileAction(ws)
    expect(words()).toEqual([WHOLE, 'see [[a#b]] and [[a]]'])
    expect(told).toEqual(['saved /s/a.md', 'gone /s/b.md', 'saved /s/c.md'])
    expect(ws.undone.stack).toEqual([])
  })
  test('keeps a carved note that has been written in since', async () => {
    disk.set('/s/b.md', `${CARVED}typed since\n`)
    await undoLastFileAction(store(SPLIT))
    expect(words().slice(0, 2)).toEqual([WHOLE, `${CARVED}typed since\n`])
    expect(told).not.toContain('gone /s/b.md')
  })
  test.each([
    ['where the note has been written in since', () => disk.set('/s/a.md', `${LEFT}typed since\n`)],
    ['while the carved one will not read', () => refused.add('read_note /s/b.md')],
  ])('leaves both alone %s', async (_when, happens) => {
    happens()
    const ws = store(SPLIT)
    const before = words()
    await undoLastFileAction(ws)
    expect([words(), told, ws.undone.last]).toEqual([before, [], SPLIT])
  })
  test('with a carved note that will not go brings the note back, and can be tried again', async () => {
    refused.add('delete_note /s/b.md')
    const ws = store(SPLIT)
    await undoLastFileAction(ws)
    expect([ws.undone.last, told]).toEqual([SPLIT, ['saved /s/a.md']])
    refused.clear()
    await undoLastFileAction(ws)
    expect([ws.undone.stack, words()]).toEqual([[], [WHOLE, 'see [[a#b]] and [[a]]']])
    expect(told).toContain('gone /s/b.md')
  })
})
test('an archiving put back takes back what it put away or let out, and opens the tabs it closed', async () => {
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
  const did: unknown[] = []
  for (const kind of ['archive', 'unarchive'] as const) {
    const ws = Object.assign(store({ kind, root: '/s', archived: ['Old/Plan.md'], restored: ['Old'], closed }), {
      archive: { change: (...args: unknown[]) => void did.push(args) },
      tabsBack: async (tabs: unknown) => void did.push(tabs),
    }) as unknown as PutsBack
    await undoLastFileAction(ws)
    expect(did.splice(0)).toEqual([['/s', ['Old'], ['Old/Plan.md']], closed])
    expect([ws.undone.stack.length, ws.undone.ahead.length, sent]).toEqual([0, 1, []])
  }
})
describe('a gesture of several', () => {
  test('is recorded as one step, and one that recorded one is that one', async () => {
    const undone = new FileActions()
    await undone.batch(async () => {
      undone.record({ kind: 'delete', path: '/s/a.md', content: '# a' })
      undone.record({ kind: 'delete', path: '/s/b.md', content: '# b' })
    })
    await undone.batch(async () => {
      undone.record({ kind: 'move', from: '/s/c.md', to: '/s/W/c.md', folder: false })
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
      undone.record({ kind: 'move', from: '/s/A/A.md', to: '/s/A.md', folder: false, follows: true })
    })
    expect(undone.label).toBe('Undo deleting b')
    const [step] = undone.stack
    expect(step?.kind === 'many' && step.steps[0]).toMatchObject({ trashId: 'id-b' })
    undone.forget('id-b')
    expect(undone.stack).toEqual([
      { kind: 'many', steps: [{ kind: 'move', from: '/s/A/A.md', to: '/s/A.md', folder: false, follows: true }] },
    ])
  })
  test('goes back newest first, and is one step to do again', async () => {
    const ws = store({
      kind: 'many',
      steps: [
        { kind: 'delete', path: '/s/A/b.md', content: '# b' },
        { kind: 'move', from: '/s/A/A.md', to: '/s/A.md', folder: false, follows: true },
      ],
    })
    await undoLastFileAction(ws)
    expect(did()).toEqual(['rename_note ', 'write_note /s/A/b.md'])
    expect(told).toEqual(['retargeted /s/A.md -> /s/A/A.md', 'moved /s/A.md -> /s/A/A.md', 'back /s/A/b.md'])
    expect(ws.undone.stack).toEqual([])
    expect(ws.undone.next?.kind).toBe('many')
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
    const steps: FileStep[] = [
      { kind: 'delete', path: '/s/a.md', content: '# a' },
      { kind: 'move', from: '/s/c.md', to: '/s/W/c.md', folder: false },
      { kind: 'delete', path: '/s/d.md', content: '# d' },
    ]
    const ws = store({ kind: 'many', steps: [...steps] })
    await undoLastFileAction(ws)
    expect(told).toEqual(['back /s/d.md'])
    expect(ws.undone.stack).toEqual([{ kind: 'many', steps: steps.slice(0, 2) }])
  })
  test('done again asks for each step but the ones the others cause, and is one step to undo', async () => {
    const ws = store({
      kind: 'many',
      steps: [
        { kind: 'rename', from: '/s/A/b.md', to: '/s/A/c.md', folder: false },
        { kind: 'move', from: '/s/A/A.md', to: '/s/A.md', folder: false, follows: true },
        { kind: 'move', from: '/s/c.md', to: '/s/W/c.md', folder: false },
        { kind: 'move', from: '/s/d.md', to: '/s/W/d.md', folder: false },
      ],
    })
    await undoLastFileAction(ws)
    await redo(ws)
    expect(told).toEqual(['rename /s/A/b.md -> c.md', 'move /s/c.md -> /s/W', 'move /s/d.md -> /s/W'])
    expect([ws.undone.stack.map((one) => one.kind), ws.undone.ahead]).toEqual([['many'], []])
  })
})
describe('something made, taken back', () => {
  test('goes to Recently deleted, and comes back out of it when done again', async () => {
    const made = { kind: 'create', path: '/s/New.md' } as const
    const ws = store({ ...made })
    await undoLastFileAction(ws)
    expect(told).toEqual(['binned /s/New.md', 'gone /s/New.md'])
    expect(ws.undone.next).toEqual({ ...made, content: '# new', trashId: 't-/s/New.md' })
    await redo(ws)
    expect(sent.at(-1)).toMatchObject({ command: 'restore_trash' })
    expect(told).toEqual(['held /s/New.md t-/s/New.md', 'back /s/New.md'])
    expect(ws.undone.last).toEqual(made)
  })
  test('and a folder a nesting made goes with the note that went into it', async () => {
    await undoLastFileAction(store({ kind: 'move', from: '/s/A.md', to: '/s/A/A.md', folder: false, nests: true }))
    expect(did()).toEqual(['rename_note ', 'remove_empty_folder /s/A'])
  })
})
describe('a folder deleted', () => {
  type Held = NonNullable<Extract<FileAction, { kind: 'delete' }>['notes']>
  const deleted = (notes: Held, folders?: string[]) =>
    store({ kind: 'delete', path: '/s/A', content: '', folder: true, notes, ...(folders && { folders }) })
  const KEPT = { path: '/s/A/kept.md', content: '# kept, the old words', id: 'kept' }
  const GONE = { path: '/s/A/gone.md', content: '# gone', id: 'gone' }
  afterEach(() => vi.restoreAllMocks())
  async function broughtBack(at: string, says: boolean) {
    const { sync } = await import('../../sync-store/src/api')
    vi.spyOn(sync, 'pathOf').mockImplementation((id) => (id === 'kept' ? at : null))
    vi.spyOn(sync, 'broughtBack').mockImplementation((id, path) =>
      Promise.resolve(says && id === 'kept' && path === at),
    )
  }
  test('signed in comes back as the folders and the words it held', async () => {
    await undoLastFileAction(deleted([{ path: '/s/A/B/b.md', content: '# b' }], ['/s/A/B']))
    expect(did()).toEqual(['fresh_folder /s/A', 'create_folder /s/A/B', 'write_note /s/A/B/b.md'])
    expect(told).toEqual(['back /s/A', 'back /s/A/B/b.md'])
  })
  test('where a folder of its name has come since, comes back beside it, never into it, and a redo takes away only what came back', async () => {
    disk.set('/s/A/theirs.md', '# theirs')
    const ws = deleted([{ path: '/s/A/B/b.md', content: '# b' }], ['/s/A/B'])
    await undoLastFileAction(ws)
    expect(disk.get('/s/A 2/B/b.md')).toBe('# b')
    expect(told[0]).toBe('back /s/A 2')
    await redo(ws)
    expect(told).toEqual(['remove /s/A 2/B/b.md'])
    expect(did()).toEqual(['remove_empty_folder /s/A 2/B', 'remove_empty_folder /s/A 2'])
    expect(disk.get('/s/A/theirs.md')).toBe('# theirs')
  })
  test('writes nothing beside a note sync has already brought back (lxorb/orden-issues#2029)', async () => {
    await broughtBack(KEPT.path, true)
    disk.set(KEPT.path, '# kept, and written in elsewhere')
    await undoLastFileAction(deleted([KEPT, GONE]))
    expect(did().filter((one) => one.startsWith('write_note'))).toEqual(['write_note /s/A/gone.md'])
    expect(told[0]).toBe('back /s/A')
  })
  test('puts the old words back beside a note of its name made again outside Orden, which sync does not say it brought back (lxorb/orden-issues#2213)', async () => {
    await broughtBack(KEPT.path, false)
    disk.set(KEPT.path, '# made in Finder')
    await undoLastFileAction(deleted([KEPT, GONE]))
    expect(disk.get(KEPT.path)).toBe('# made in Finder')
    expect(disk.get('/s/A 2/kept.md')).toBe(KEPT.content)
    expect(disk.get('/s/A 2/gone.md')).toBe(GONE.content)
  })
  test('whose note sync brought back elsewhere comes back beside a folder of its name made since, never into it', async () => {
    await broughtBack('/s/Archive/kept.md', true)
    disk.set('/s/Archive/kept.md', '# kept')
    disk.set('/s/A/theirs.md', '# theirs')
    await undoLastFileAction(deleted([KEPT, GONE]))
    expect([disk.get('/s/A 2/gone.md'), disk.has(GONE.path)]).toEqual([GONE.content, false])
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
  const at = (path: string, children?: unknown[], more: object = {}) => ({
    name: path.split('/').pop(),
    path,
    is_dir: children !== undefined,
    modified: 7,
    children: children ?? [],
    ...more,
  })
  const A = at('/s/W/a.md')
  test.each<[string, unknown[], object | null, object?]>([
    [
      'with every file held is held, clutter aside',
      [A, at('/s/W/In', [at('/s/W/In/b.md')]), at('/s/W/Thumbs.db')],
      { 'a.md': 7, 'In/': 7, 'In/b.md': 7, 'Thumbs.db': 7 },
    ],
    ['with a note it does not hold is not', [A, at('/s/W/In', [at('/s/W/In/new.md')])], null],
    ['with a paper deeper down is not', [A, at('/s/W/In', [at('/s/W/In/paper.pdf')])], null],
    ['with a folder the listing did not read into is not', [A, at('/s/W/linked', [], { unlisted: true })], null],
    ['the listing could not read into itself is not', [], null, { unlisted: true }],
  ])('one %s', async (_which, children, held, more) => {
    const { sync } = await import('../../sync-store/src/api')
    const asked: HoldCheck[] = []
    const holds = vi.spyOn(sync, 'holds').mockImplementation((path, how) => {
      if (how) asked.push(how)
      return Promise.resolve(!path.endsWith('new.md'))
    })
    trees.set('/s/W', at('/s/W', children, more))
    expect(await accountHoldsAll('/s/W')).toEqual(held)
    holds.mockRestore()
    expect(asked.every((one) => one.modified === 7 && one.budget === asked[0]?.budget)).toBe(true)
  })
})
test("a replacement put back reads a closed note again in the file's turn", async () => {
  const [content, after] = ['alpha line\n', 'gamma line\n']
  const note = { path: '/s/a.md', content, after, edits: [{ from: 0, to: 5, insert: 'alpha' }] }
  disk.set('/s/a.md', after)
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
    const ws = store({ kind: 'replace', notes: [note] })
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
