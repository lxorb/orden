import { beforeEach, describe, expect, test, vi } from 'vitest'
import { freshAnswer, memoryStorage } from './disk'
import { tokenOf, withLook } from './look'

const files = new Map<string, string>()
const readOf = (path: string) => {
  const text = files.get(path) ?? ''
  return { kind: 'text' as const, text, token: tokenOf(text) }
}
const asked: string[] = []
const readOnly = vi.hoisted(() => new Set<string>())
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const ROOTS = ['/theirs', '/mine']
function listing(root: string) {
  const children = [...files.keys()]
    .filter((one) => one.startsWith(`${root}/`))
    .map((one) => ({
      name: one.split('/').pop() ?? one,
      path: one,
      is_dir: false,
      modified: 0,
      created: 0,
      children: [],
    }))
  return { name: root.slice(1), path: root, is_dir: true, modified: 0, created: 0, children }
}
vi.mock('../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: withLook(async (command: string, args?: Record<string, unknown>) => {
    asked.push(command)
    const path = text(args?.path)
    switch (command) {
      case 'read_note': {
        const held = files.get(path)
        if (held === undefined) throw new Error(`no such note: ${path}`)
        return held
      }
      case 'write_note':
        files.set(path, text(args?.content))
        return freshAnswer(args)
      case 'write_bytes':
        files.set(path, new TextDecoder().decode(args?.bytes as Uint8Array))
        return freshAnswer(args)
      case 'rename_note': {
        const from = text(args?.from)
        const held = files.get(from)
        if (held === undefined) throw new Error(`no such note: ${from}`)
        files.delete(from)
        files.set(text(args?.to), held)
        return undefined
      }
      case 'read_file': {
        const held = files.get(path)
        if (held === undefined) throw new Error(`no such file: ${path}`)
        return new TextEncoder().encode(held).buffer
      }
      case 'copy_path': {
        const held = files.get(text(args?.from))
        if (held !== undefined) files.set(text(args?.to), held)
        return undefined
      }
      case 'delete_note':
        files.delete(path)
        return undefined
      case 'trash_item':
        files.delete(path)
        return { id: 't' }
      case 'read_tree': {
        const root = text(args?.root)
        if (!ROOTS.includes(root)) throw new Error('root is not a directory')
        return listing(root)
      }
      case 'file_stamp':
        return files.has(path) ? { modified: 1, len: 1 } : null
      default:
        return undefined
    }
  }),
}))
vi.mock('../src/lib/sharing/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/sharing/src/sharing.svelte')>()),
  canWriteAt: (path: string) => ![...readOnly].some((root) => path === root || path.startsWith(`${root}/`)),
}))
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('../src/lib/workspace/src/api')
await (await (await import('../src/lib/workspace/src/api')).acrossStarting()).startAcross()
const { providePort } = await import('@orden/contracts')
providePort('writes.gate', {
  refuses: (path) => ([...readOnly].some((root) => path === root || path.startsWith(`${root}/`)) ? 'read' : null),
  holdsSpaceAt: (path) => path === '/theirs' || path === '/mine',
})
await import('../src/lib/sync-client/src/api')
const { needPort } = await import('@orden/contracts')
const arrivedLane = needPort('writes.arrived')
const { downFor } = await import('../src/lib/documents/src/api')
const { mergedOn } = await import('@orden/sync-core')
const { prompt } = await import('../src/lib/ui-kit/src/api')
const WRITES = /write|rename|delete|trash|copy|create|move|snapshot|bring|remove/
const writes = () => asked.filter((command) => WRITES.test(command))
beforeEach(async () => {
  files.clear()
  files.set('/theirs/Plan.md', '# Plan')
  files.set('/mine/Mine.md', '# Mine')
  readOnly.clear()
  workspace.changeSpaces(() => [
    { id: 'theirs', name: 'Theirs', root: '/theirs' },
    { id: 'mine', name: 'Mine', root: '/mine' },
  ])
  workspace.activeSpaceId = 'theirs'
  workspace.tabs = []
  await workspace.loadTree()
  asked.length = 0
})
const before = () => [...files.entries()].sort()
describe('in a space that may be written in', () => {
  test('a note is made, renamed and deleted', async () => {
    await workspace.createNote('/theirs', 'New.md')
    expect(files.has('/theirs/New.md')).toBe(true)
    await workspace.rename('/theirs/New.md', 'Other.md')
    expect(files.has('/theirs/Other.md')).toBe(true)
    await workspace.loadTree()
    await workspace.remove('/theirs/Other.md', false)
    expect(files.has('/theirs/Other.md')).toBe(false)
  })
})
describe('in a space shared to be read', () => {
  beforeEach(() => {
    readOnly.add('/theirs')
  })
  test('no note or canvas is made, named or not', async () => {
    const was = before()
    await workspace.createNote()
    await workspace.createNote('/theirs')
    await workspace.createNote('/theirs', 'New.md')
    await workspace.createCanvas('/theirs', 'Board.canvas')
    await workspace.createCanvas()
    expect(before()).toEqual(was)
    expect(writes()).toEqual([])
    expect(workspace.naming).toBeNull()
    expect(workspace.tabs).toEqual([])
  })
  test('no note is made inside another', async () => {
    const was = before()
    await workspace.createInside('/theirs/Plan.md')
    expect(before()).toEqual(was)
    expect(writes()).toEqual([])
  })
  test('nothing is renamed, deleted or duplicated', async () => {
    const was = before()
    await workspace.rename('/theirs/Plan.md', 'Other.md')
    await workspace.remove('/theirs/Plan.md', false)
    await workspace.removeMany(['/theirs/Plan.md'])
    await workspace.duplicate('/theirs/Plan.md')
    await workspace.duplicateMany(['/theirs/Plan.md'])
    expect(before()).toEqual(was)
    expect(writes()).toEqual([])
    expect(workspace.entryAt('/theirs/Plan.md')).not.toBeNull()
  })
  test('nothing moves out of it, nor into it', async () => {
    const was = before()
    const out = workspace.moveMany(['/theirs/Plan.md'], '/mine')
    await vi.waitFor(() => expect(prompt.open).toBe(true))
    expect(prompt.title).toBe('Make your own copy of Plan?')
    prompt.dismiss()
    await out
    await workspace.move('/theirs/Plan.md', '/mine')
    await workspace.moveMany(['/mine/Mine.md'], '/theirs')
    await workspace.move('/mine/Mine.md', '/theirs')
    await workspace.copyMany(['/mine/Mine.md'], '/theirs')
    expect(before()).toEqual(was)
    expect(writes()).toEqual([])
  })
  test('carried into the reader’s own space, it asks to make their own copy, and the copy is theirs', async () => {
    const out = workspace.moveMany(['/theirs/Plan.md'], '/mine')
    await vi.waitFor(() => expect(prompt.open).toBe(true))
    prompt.submit()
    await out
    expect(files.get('/theirs/Plan.md')).toBe('# Plan')
    expect(files.get('/mine/Plan.md')).toBe('# Plan')
  })
  test('its tab dropped in the reader’s own list asks the same, and copies what it holds', async () => {
    await workspace.open('/theirs/Plan.md')
    const note = workspace.tabs.find((one) => one.path === '/theirs/Plan.md')?.note
    expect(note).toBeDefined()
    if (!note) return
    const out = workspace.copyOwn(note, '/mine')
    await vi.waitFor(() => expect(prompt.open).toBe(true))
    expect(prompt.title).toBe('Make your own copy of Plan?')
    prompt.submit()
    await out
    expect(files.get('/theirs/Plan.md')).toBe('# Plan')
    expect(files.get('/mine/Plan.md')).toBe('# Plan')
  })
})
const front = () => workspace.active
describe('a tab saved into a space shared to be read', () => {
  beforeEach(() => {
    readOnly.add('/theirs')
  })
  test('writes no draft, where it was asked to or in its own space', async () => {
    await workspace.newCanvas()
    const tab = workspace.active
    if (!tab) throw new Error('no draft')
    expect(await workspace.save(tab, '/theirs', 'Board.canvas')).toBeNull()
    expect(await workspace.save(tab)).toBeNull()
    expect(tab.path).toBeNull()
    expect(writes()).toEqual([])
  })
  test('keeps no web tab as a web page there', async () => {
    workspace.openWebsite()
    const tab = workspace.active
    if (!tab) throw new Error('no web tab')
    tab.address = 'https://example.com/'
    expect(await workspace.save(tab, '/theirs')).toBeNull()
    expect(tab.path).toBeNull()
    expect(writes()).toEqual([])
  })
  test('nor do the two ways a tab is given a file, asked on their own', async () => {
    const { keepWeb } = await import('../src/lib/workspace/src/placing')
    workspace.openWebsite()
    const web = workspace.active
    if (!web) throw new Error('no web tab')
    web.address = 'https://example.com/'
    expect(await keepWeb(workspace, (_path, run) => run(), web, '/theirs')).toBeNull()
    expect(writes()).toEqual([])
    workspace.openBlank('Board', '# Board', 'theirs')
    const draft = front()
    if (!draft) throw new Error('no draft')
    workspace.openBlank('Board', '# Board', 'mine')
    await vi.waitFor(() => expect(files.get('/mine/Board.md')).toBe('# Board'))
    expect(draft.path).toBeNull()
    expect(before().filter(([path]) => path.startsWith('/theirs/'))).toEqual([['/theirs/Plan.md', '# Plan']])
  })
  test('while one saved into the reader’s own space is written', async () => {
    await workspace.newCanvas()
    const tab = workspace.active
    if (!tab) throw new Error('no draft')
    expect(await workspace.save(tab, '/mine', 'Board.canvas')).toBe('/mine/Board.canvas')
  })
})
describe('a link to a note the space has not got', () => {
  const unresolved = { path: null, target: 'Missing', heading: null, block: null, page: null }
  test('makes the note in a space that may be written in', async () => {
    await workspace.followLink(unresolved)
    expect(files.has('/theirs/Missing.md')).toBe(true)
  })
  test('makes nothing in a space shared to be read, followed or aside', async () => {
    readOnly.add('/theirs')
    const was = before()
    await workspace.followLink(unresolved)
    await workspace.followLink(unresolved, 'aside')
    expect(before()).toEqual(was)
    expect(writes()).toEqual([])
    expect(workspace.tabs).toEqual([])
  })
})
const elapse = (ms: number) => vi.advanceTimersByTimeAsync(ms)
async function settle() {
  await elapse(3000)
  await workspace.writesSettled()
}
describe('an open note in a space shared to be read', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await workspace.open('/theirs/Plan.md')
    readOnly.add('/theirs')
    asked.length = 0
    return () => vi.useRealTimers()
  })
  test('takes no version put back from its history', async () => {
    const tab = workspace.active
    if (!tab) throw new Error('Plan.md did not open')
    await workspace.restoreVersion('# An old plan', tab)
    await settle()
    expect(files.get('/theirs/Plan.md')).toBe('# Plan')
    expect(tab.note.text).toBe('# Plan')
    expect(writes()).toEqual([])
  })
  test('still writes what the owner changed to its file', async () => {
    const tab = workspace.active
    if (!tab) throw new Error('Plan.md did not open')
    tab.note.live.arrived([{ from: 6, to: 6, insert: ' for May' }])
    await settle()
    expect(files.get('/theirs/Plan.md')).toBe('# Plan for May')
  })
  test('writes nothing of the person’s own words, nor what arrived with them, and keeps both in the note', async () => {
    const tab = workspace.active
    if (!tab) throw new Error('Plan.md did not open')
    tab.note.replace('# Plan, mine', true)
    tab.note.live.arrived([{ from: 0, to: 0, insert: 'Theirs. ' }])
    await settle()
    expect(files.get('/theirs/Plan.md')).toBe('# Plan')
    expect(tab.note.latest).toBe('Theirs. # Plan, mine')
    expect(tab.note.dirty).toBe(true)
  })
  test('takes what arrived after the words on disk were taken in, too', async () => {
    const tab = workspace.active
    if (!tab) throw new Error('Plan.md did not open')
    tab.note.live.arrived([{ from: 6, to: 6, insert: ' for May' }])
    tab.note.tookWhole('# Plan for June')
    tab.note.live.arrived([{ from: 15, to: 15, insert: '!' }])
    await settle()
    expect(files.get('/theirs/Plan.md')).toBe('# Plan for June!')
  })
  test('writes nothing when the person changed it after what arrived', async () => {
    const tab = workspace.active
    if (!tab) throw new Error('Plan.md did not open')
    tab.note.live.arrived([{ from: 6, to: 6, insert: ' for May' }])
    tab.note.replace('MINE # Plan for May', true)
    await settle()
    expect(files.get('/theirs/Plan.md')).toBe('# Plan')
    expect(tab.note.latest).toBe('MINE # Plan for May')
  })
  test('writes the person’s words caught before an arrival never through sync’s lane', async () => {
    const tab = workspace.active
    if (!tab) throw new Error('Plan.md did not open')
    tab.note.replace('MINE # Plan', true)
    const caught = tab.note.latest
    tab.note.live.arrived([{ from: 11, to: 11, insert: ' for May' }])
    await downFor(tab.note, '/theirs/Plan.md')(caught, readOf('/theirs/Plan.md')).catch(() => null)
    expect(files.get('/theirs/Plan.md')).toBe('# Plan')
  })
  test('writes nothing of a change taken in by a tool whose own write was refused, even after an arrival', async () => {
    const tab = workspace.active
    if (!tab) throw new Error('Plan.md did not open')
    tab.note.edited([{ from: 0, to: 0, insert: 'MINE ' }], 'MINE # Plan')
    await workspace.saveNow(tab.note, '/theirs/Plan.md')
    tab.note.live.arrived([{ from: 11, to: 11, insert: ' A' }])
    await settle()
    expect(files.get('/theirs/Plan.md')).toBe('# Plan')
  })
  test('writes nothing when the person changes it and changes it back to what arrived', async () => {
    const tab = workspace.active
    if (!tab) throw new Error('Plan.md did not open')
    tab.note.live.arrived([{ from: 6, to: 6, insert: ' A1' }])
    tab.note.replace('MINE # Plan A1', true)
    tab.note.replace('# Plan A1', true)
    await settle()
    expect(files.get('/theirs/Plan.md')).toBe('# Plan')
  })
  test('a save of words that arrived earlier lands nothing over what arrived since', async () => {
    const tab = workspace.active
    if (!tab) throw new Error('Plan.md did not open')
    tab.note.live.arrived([{ from: 6, to: 6, insert: ' A1' }])
    const caught = tab.note.latest
    tab.note.live.arrived([{ from: 9, to: 9, insert: ' A2' }])
    await settle()
    await downFor(tab.note, '/theirs/Plan.md')(caught, readOf('/theirs/Plan.md')).catch(() => null)
    expect(files.get('/theirs/Plan.md')).toBe('# Plan A1 A2')
  })
  test('takes the words read from disk in place of its own before what arrives next is written', async () => {
    const tab = workspace.active
    if (!tab) throw new Error('Plan.md did not open')
    tab.note.replace('MINE words', false)
    tab.note.readFromDisk('# Plan')
    tab.note.live.arrived([{ from: 6, to: 6, insert: ' A' }])
    await settle()
    expect(files.get('/theirs/Plan.md')).toBe('# Plan A')
  })
  test('reads it again from disk after links are retargeted, so what arrives next is written', async () => {
    const tab = workspace.active
    if (!tab) throw new Error('Plan.md did not open')
    tab.note.replace('stale words', false)
    await workspace.retarget('/theirs/Gone.md', '/theirs/Here.md')
    tab.note.live.arrived([{ from: 6, to: 6, insert: ' A' }])
    await settle()
    expect(files.get('/theirs/Plan.md')).toBe('# Plan A')
  })
  test('in any order of arrivals, the person’s changes, takings in and saves, the file only ever holds what arrived, in order', async () => {
    let seed = 2264
    let reachedRuns = 0
    const next = (below: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed % below
    }
    for (let run = 0; run < 300; run++) {
      const path = `/theirs/Run ${String(run)}.md`
      files.set(path, '# Plan')
      await workspace.open(path)
      const note = workspace.active?.note
      if (!note) throw new Error(`${path} did not open`)
      const allowed = ['# Plan']
      const caught: string[] = []
      const log: string[] = []
      let reached = 0
      const check = () => {
        const at = allowed.indexOf(files.get(path) ?? '')
        expect(at >= reached ? 'kept' : `run ${String(run)}: ${files.get(path) ?? ''} after ${log.join(' ')}`).toBe(
          'kept',
        )
        reached = at
      }
      for (let step = 0, n = 1; step < 1 + next(12); step++, n++) {
        const end = note.latest.length
        const kind = next(12)
        log.push(String(kind))
        switch (kind) {
          case 0:
          case 1:
          case 2:
            note.live.arrived([{ from: end, to: end, insert: ` A${String(n)}` }])
            allowed.push(`${allowed.at(-1) ?? ''} A${String(n)}`)
            break
          case 3:
            note.replace(`MINE${String(n)} ${note.latest}`, true)
            break
          case 4: {
            note.edited([{ from: 0, to: 0, insert: `MINE${String(n)} ` }], `MINE${String(n)} ${note.latest}`)
            void workspace.saveNow(note, path)
            break
          }
          case 5:
            note.replace(note.latest.replace(/ A\d+/, ''), true)
            break
          case 6: {
            const disk = allowed.at(-1) ?? ''
            files.set(path, disk)
            const base = note.onDisk ?? ''
            const mine = note.latest
            note.tookWhole(mine === base ? disk : mergedOn(base, mine, disk))
            break
          }
          case 7:
            await settle()
            break
          case 9:
            caught.push(note.latest)
            break
          case 10:
            await downFor(note, path)(caught[next(caught.length)] ?? note.latest, readOf(path)).catch(() => null)
            break
          case 11:
            if (!note.dirty) {
              files.set(path, allowed.at(-1) ?? '')
              note.readFromDisk(allowed.at(-1) ?? '')
            }
            break
          default:
            await elapse(next(2000))
        }
        check()
      }
      await settle()
      check()
      if (reached > 0) reachedRuns++
    }
    expect(reachedRuns).toBeGreaterThan(60)
  }, 120_000)
  test('without the sync lane at hand goes the person’s way, which writes nothing and loses nothing', async () => {
    const tab = workspace.active
    if (!tab) throw new Error('Plan.md did not open')
    const gone = providePort('writes.arrived', arrivedLane)
    gone()
    try {
      tab.note.live.arrived([{ from: 6, to: 6, insert: ' for May' }])
      await settle()
    } finally {
      providePort('writes.arrived', arrivedLane)
    }
    expect(files.get('/theirs/Plan.md')).toBe('# Plan')
    expect(tab.note.latest).toBe('# Plan for May')
  })
})
describe('an open note in a space that may be written in', () => {
  test('takes what another changed in one write', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      await workspace.open('/mine/Mine.md')
      const tab = workspace.active
      if (!tab) throw new Error('Mine.md did not open')
      asked.length = 0
      tab.note.live.arrived([{ from: 6, to: 6, insert: ' and more' }])
      await settle()
      expect(files.get('/mine/Mine.md')).toBe('# Mine and more')
      expect(asked.filter((one) => one === 'write_note')).toEqual(['write_note'])
    } finally {
      vi.useRealTimers()
    }
  })
})
describe('a PDF opened with the app from outside', () => {
  test('is not saved into a space shared to be read', async () => {
    const { asDraft } = await import('../src/lib/pages/src/from-pdf')
    const sizes = () => Promise.resolve([{ width: 794, height: 1123 }])
    const tab = workspace.openUnsaved('pages', await asDraft('/elsewhere/paper.pdf', sizes))
    readOnly.add('/theirs')
    const was = before()
    expect(await workspace.save(tab, '/theirs')).toBeNull()
    expect(before()).toEqual(was)
    expect(writes()).toEqual([])
  })
})
