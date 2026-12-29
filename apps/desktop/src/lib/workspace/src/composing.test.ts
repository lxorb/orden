import { SpaceRoles } from '../../../../test/roles'
import { memoryStorage } from '../../../../test/storage'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { freshAnswer } from '../../../../test/disk'
import { withLook } from '../../../../test/look'
const power = { left: Infinity, off: false }
function step() {
  if (power.off) throw new Error('the power is off')
  if (power.left-- > 0) return
  power.off = true
  throw new Error('the power went')
}
const written = new Map<string, string>()
const storage = memoryStorage(written)
written.set = (key, text) => {
  if (key === 'orden:composing') step()
  return Map.prototype.set.call(written, key, text) as typeof written
}
vi.stubGlobal('localStorage', storage)
const readOnly = new SpaceRoles()

const sent: string[] = []
const told: string[] = []
const kept: string[] = []
const buried: string[] = []
const disk = new Map<string, string>()
vi.mock('../../platform/src/tauri', () => ({
  isNative: false,
  platform: () => 'linux',
  invoke: withLook((command: string, args?: Record<string, unknown>) => {
    const path = typeof args?.path === 'string' ? args.path : ''
    const content = typeof args?.content === 'string' ? args.content : ''
    sent.push(`${command} ${path}`)
    if (power.off) return Promise.reject(new Error('the power is off'))
    if (command === 'write_note' || command === 'delete_note') step()
    if (command === 'file_there') return Promise.resolve(disk.has(path))
    if (command === 'read_note') {
      const held = disk.get(path)
      return held === undefined ? Promise.reject(new Error('no such note')) : Promise.resolve(held)
    }
    if (command === 'write_note') {
      disk.set(path, content)
      return Promise.resolve(freshAnswer(args) ?? null)
    }
    if (command === 'delete_note') disk.delete(path)
    return Promise.resolve('')
  }),
  joinPath: (dir: string, relative: string) => `${dir}/${relative}`,
}))
const taking = new Set<string>()
vi.mock('../../link-index/src/api', () => ({
  links: {
    takesOver: (path: string) => taking.has(path),
    noteSaved: (path: string) => void told.push(`saved ${path}`),
    rebased: (text: string) => (text.includes('[[x/Plan]]') ? text.replace('[[x/Plan]]', '[[a/x/Plan]]') : null),
  },
}))
const { freePath } = await import('@orden/markdown/paths')
const started = () => import('./composing')
const undoing = () => import('./undoing')
const composing = await started()
const { mergeInto } = composing
const { FileActions } = await import('../../file-undo/src/api')
type Whole = Parameters<typeof composing.splitAtCaret>[1]
type Composes = Parameters<typeof composing.mergeInto>[0] & { active: Whole }
const splitAtCaret = (ws: Composes, at: number) => composing.splitAtCaret(ws, ws.active, at)
const extractSelection = (ws: Composes, from: number, to: number) => composing.extractSelection(ws, ws.active, from, to)
const SPACE = '/space'
const OTHER = '/other'
function space(notes: Record<string, string>, openAt?: string) {
  disk.clear()
  for (const [path, text] of Object.entries(notes)) disk.set(path, text)
  const tab = openAt ? { id: 't1', path: openAt, doc: notes[openAt] ?? '' } : null
  const ws = {
    activeSpace: { id: 's1', name: 'space', root: SPACE },
    active: tab,
    tabs: tab ? [tab] : [],
    undone: new FileActions(),
    documentAt: () => null,
    fileGone: async (path: string, _kind: string, back?: string) => {
      told.push(`gone ${path}`)
      if (back) buried.push(back)
    },
    retarget: (from: string, to: string, how: Retargeting = {}) => {
      told.push(`retargeted ${from} -> ${to}`)
      if (how.part !== undefined) partsMoved(from, to, how)
      return Promise.resolve(1)
    },
    open: async (path: string) => void told.push(`opened ${path}`),
    freeNameOnDisk: (dir: string, wanted: string, spoken: (name: string) => boolean) =>
      Promise.resolve(freePath(wanted, (candidate) => spoken(candidate) || disk.has(`${dir}/${candidate}`))),
    loadTree: () => Promise.resolve(),
    rootHolding: (path: string | null) => [SPACE, OTHER].find((root) => path?.startsWith(`${root}/`)) ?? null,
    protection: {
      copied: (from: string, to: string, root: string | null, into: string | null) =>
        void kept.push(`${from} -> ${to} in ${String(root)} -> ${String(into)}`),
    },
  }
  return ws as unknown as Composes
}
type Retargeting = import('../../link-index/src/api').Retargeting
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1, -'.md'.length)
function partsMoved(from: string, to: string, how: Retargeting) {
  const part = how.part ?? ''
  for (const [path, text] of [...disk]) {
    if (path === from || path === to) continue
    const after = text.replace(/\[\[([^\]#|]+)#([^\]|]+)\]\]/g, (link, note: string, fragment: string) => {
      const inPart = fragment.startsWith('^') ? part.includes(` ${fragment}`) : part.includes(`# ${fragment}\n`)
      return note === nameOf(from) && inPart ? `[[${nameOf(to)}#${fragment}]]` : link
    })
    if (after === text) continue
    disk.set(path, after)
    how.touched?.push(path)
    how.wrote?.push({ path, before: text, after })
  }
}
beforeEach(() => {
  sent.length = 0
  told.length = 0
  kept.length = 0
  buried.length = 0
  readOnly.clear()
})
describe('a note merged into another', () => {
  const A = `${SPACE}/a.md`
  const B = `${SPACE}/b.md`
  test('appends, moves the links before the note goes, and opens the one that is left', async () => {
    const ws = space({ [A]: '# a\n\nfirst\n', [B]: '# b\n\nsecond\n' })
    await mergeInto(ws, A, B)
    expect(disk.get(B)).toContain('first')
    expect(disk.has(A)).toBe(false)
    expect(sent).toEqual([
      `read_note ${A}`,
      `read_note ${B}`,
      `snapshot_note ${A}`,
      `read_note ${B}`,
      `snapshot_note ${B}`,
      `write_note ${B}`,
      `read_note ${B}`,
      `read_note ${A}`,
      `delete_note ${A}`,
    ])
    expect(told).toEqual([`saved ${B}`, `retargeted ${A} -> ${B}`, `gone ${A}`, `opened ${B}`])
  })
  test('takes the words of an open note as they stand, typing not yet written included', async () => {
    const ws = space({ [A]: '# a\n\nfirst\n', [B]: '# b\n\nsecond\n' }, A)
    const typed = { text: '# a\n\nfirst\ntyped not saved\n' }
    await mergeInto({ ...ws, documentAt: (path: string) => (path === A ? typed : null) } as unknown as Composes, A, B)
    expect(disk.get(B)).toContain('typed not saved')
  })
  test('pastes the words relinked for the folder they arrive in', async () => {
    const ws = space({ [A]: 'see [[x/Plan]]\n', [B]: '# b\n' })
    await mergeInto(ws, A, B)
    expect(disk.get(B)).toContain('see [[a/x/Plan]]')
  })
  test('is one thing to undo, holding both notes as they were', async () => {
    const ws = space({ [A]: '# a\n', [B]: '# b\n' })
    await mergeInto(ws, A, B)
    expect(ws.undone.stack).toEqual([
      {
        kind: 'merge',
        from: A,
        fromContent: '# a\n',
        into: B,
        intoContent: '# b\n',
        intoAfter: disk.get(B),
        relinked: [],
        relinks: [],
        back: buried[0],
      },
    ])
    expect(buried).toEqual([expect.any(String)])
  })
  test('and a note merged into itself does nothing at all', async () => {
    const ws = space({ [A]: '# a\n' })
    await mergeInto(ws, A, A)
    expect(sent).toEqual([])
    expect(ws.undone.stack).toEqual([])
  })
  test('and a note that cannot be read is left alone', async () => {
    const ws = space({ [A]: '# a\n' })
    await mergeInto(ws, A, `${SPACE}/gone.md`)
    expect(disk.get(A)).toBe('# a\n')
    expect(ws.undone.stack).toEqual([])
  })
})
describe('a merge that may not be made', () => {
  const A = `${SPACE}/a.md`
  const B = `${SPACE}/b.md`
  test('leaves both notes alone in a space shared to be read', async () => {
    readOnly.add(SPACE)
    const ws = space({ [A]: '# a\n', [B]: '# b\n' })
    await mergeInto(ws, A, B)
    expect(sent).toEqual([])
    expect(disk.get(A)).toBe('# a\n')
    expect(ws.undone.stack).toEqual([])
  })
  test('leaves a note of another space where it is', async () => {
    const away = `${OTHER}/a.md`
    const ws = space({ [away]: '# a\n', [B]: '# b\n' })
    await mergeInto(ws, away, B)
    expect(sent).toEqual([])
    expect(disk.get(away)).toBe('# a\n')
    expect(disk.get(B)).toBe('# b\n')
  })
  test('and does not reach into another space either', async () => {
    const away = `${OTHER}/b.md`
    const ws = space({ [A]: '# a\n', [away]: '# b\n' })
    await mergeInto(ws, A, away)
    expect(sent).toEqual([])
    expect(disk.has(A)).toBe(true)
  })
  test('leaves a notebook and its paper alone', async () => {
    const page = `${SPACE}/Lecture.pages`
    const ws = space({ [page]: '{"pages":[]}', [B]: '# b\n' })
    await mergeInto(ws, page, B)
    expect(sent).toEqual([])
    expect(disk.get(page)).toBe('{"pages":[]}')
    expect(disk.get(B)).toBe('# b\n')
    expect(ws.undone.stack).toEqual([])
  })
  test('and does not write words into a canvas either', async () => {
    const board = `${SPACE}/Board.canvas`
    const ws = space({ [A]: '# a\n', [board]: '{"nodes":[]}' })
    await mergeInto(ws, A, board)
    expect(sent).toEqual([])
    expect(disk.get(board)).toBe('{"nodes":[]}')
    expect(disk.has(A)).toBe(true)
  })
  test('nor into a chat, whose pointer would no longer say where the chat is', async () => {
    const chat = `${SPACE}/Team.chat`
    const pointer = '{"chat":"c1"}'
    const ws = space({ [A]: '# a\n', [chat]: pointer })
    await mergeInto(ws, A, chat)
    expect(sent).toEqual([])
    expect(disk.get(chat)).toBe(pointer)
    expect(disk.get(A)).toBe('# a\n')
    expect(ws.undone.stack).toEqual([])
  })
})
describe('a note split at the caret', () => {
  const NOTE = `${SPACE}/plan.md`
  const DOC = '# Plan\n\nfirst\n\n## Later\n\nsecond\n'
  test('writes the new note, then what is left of this one', async () => {
    const ws = space({ [NOTE]: DOC }, NOTE)
    await splitAtCaret(ws, DOC.indexOf('## Later'))
    const made = [...disk.keys()].find((path) => path !== NOTE)
    expect(made).toBeDefined()
    expect(disk.get(made ?? '')).toContain('second')
    expect(disk.get(NOTE)).toContain('first')
    expect(disk.get(NOTE)).not.toContain('second')
  })
  test('is one thing to undo, holding the note as it was', async () => {
    const ws = space({ [NOTE]: DOC }, NOTE)
    await splitAtCaret(ws, DOC.indexOf('## Later'))
    expect(ws.undone.stack).toHaveLength(1)
    expect(ws.undone.stack[0]).toMatchObject({ kind: 'split', from: NOTE, fromContent: DOC })
  })
  test('and steps the new name aside from one that would take over links to a namesake', async () => {
    const ws = space({ [NOTE]: DOC }, NOTE)
    taking.add(`${SPACE}/Later.md`)
    await splitAtCaret(ws, DOC.indexOf('## Later'))
    taking.clear()
    expect(disk.has(`${SPACE}/Later.md`)).toBe(false)
    expect(disk.has(`${SPACE}/Later 2.md`)).toBe(true)
    expect(disk.get(NOTE)).toContain('[[Later 2]]')
  })
  test('and steps the new name aside from one the folder already has', async () => {
    const ws = space({ [NOTE]: DOC, [`${SPACE}/Later.md`]: '# taken' }, NOTE)
    await splitAtCaret(ws, DOC.indexOf('## Later'))
    expect(disk.has(`${SPACE}/Later 2.md`)).toBe(true)
    expect(disk.get(`${SPACE}/Later.md`)).toBe('# taken')
  })
  test('and the link left behind names the stepped-aside note, not the one it stepped from', async () => {
    const ws = space({ [NOTE]: DOC, [`${SPACE}/Later.md`]: '# taken' }, NOTE)
    await splitAtCaret(ws, DOC.indexOf('## Later'))
    expect(disk.get(NOTE)).toContain('[[Later 2]]')
    expect(disk.get(NOTE)).not.toContain('[[Later]]')
  })
  test('moves the links to a heading or block it carried along, leaves the rest, and keeps them to undo', async () => {
    const BETA = `${SPACE}/Beta.md`
    const ALPHA = `${SPACE}/Alpha.md`
    const beta = '# Beta\n\nintro\n\n## Later\n\npara ^blk\n'
    const alpha = '[[Beta#Later]] and [[Beta#^blk]] and [[Beta#Beta]]\n'
    const ws = space({ [BETA]: beta, [ALPHA]: alpha }, BETA)
    await splitAtCaret(ws, beta.indexOf('## Later'))
    expect(disk.get(ALPHA)).toBe('[[Later#Later]] and [[Later#^blk]] and [[Beta#Beta]]\n')
    expect(ws.undone.stack[0]).toMatchObject({
      kind: 'split',
      relinks: [{ path: ALPHA, before: alpha, after: disk.get(ALPHA) }],
    })
  })
  test('and a link in the part it moved to a heading left behind names the note it came from', async () => {
    const BETA = `${SPACE}/Beta.md`
    const beta = '# Beta\n\n## Intro\n\nintro\n\n## Later\n\nsee [[#Intro]]\n'
    const ws = space({ [BETA]: beta }, BETA)
    await splitAtCaret(ws, beta.indexOf('## Later'))
    expect(disk.get(`${SPACE}/Later.md`)).toContain('[[Beta#Intro]]')
    expect(disk.get(BETA)).not.toContain('see ')
  })
  test('and nothing happens where there is nothing after the caret', async () => {
    const ws = space({ [NOTE]: DOC }, NOTE)
    await splitAtCaret(ws, DOC.length)
    expect(sent).toEqual([])
    expect(ws.undone.stack).toEqual([])
  })
})
describe('a selection made into a note of its own', () => {
  const NOTE = `${SPACE}/plan.md`
  const DOC = '# Plan\n\nkeep this\n\ntake this\n'
  test('leaves a link where the words were', async () => {
    const ws = space({ [NOTE]: DOC }, NOTE)
    const from = DOC.indexOf('take this')
    await extractSelection(ws, from, from + 'take this'.length)
    expect(disk.get(NOTE)).toContain('keep this')
    expect(disk.get(NOTE)).toMatch(/\[\[.+]]/)
    expect(ws.undone.stack[0]).toMatchObject({ kind: 'extract', from: NOTE })
  })
  test('and links to the note by the name it was stepped aside to', async () => {
    const doc = '# Plan\n\nkeep this\n\nLater\n'
    const ws = space({ [NOTE]: doc, [`${SPACE}/Later.md`]: '# taken' }, NOTE)
    const from = doc.indexOf('Later')
    await extractSelection(ws, from, from + 'Later'.length)
    expect(disk.has(`${SPACE}/Later 2.md`)).toBe(true)
    expect(disk.get(NOTE)).toContain('[[Later 2|Later]]')
  })
  test('and a link in what it took to a heading left behind names the note it came from', async () => {
    const BETA = `${SPACE}/Beta.md`
    const beta = '# Beta\n\n## Intro\n\nintro\n\nsee [[#Intro]]\n'
    const ws = space({ [BETA]: beta }, BETA)
    const from = beta.indexOf('see')
    await extractSelection(ws, from, beta.length - 1)
    const made = [...disk.keys()].find((one) => one !== BETA) ?? ''
    expect(disk.get(made)).toContain('[[Beta#Intro]]')
  })
  test('and the links to what it took follow it there', async () => {
    const BETA = `${SPACE}/Beta.md`
    const ALPHA = `${SPACE}/Alpha.md`
    const beta = '# Beta\n\nintro\n\n## Later\n\npara ^blk\n'
    const ws = space({ [BETA]: beta, [ALPHA]: '[[Beta#Later]] and [[Beta#Beta]]\n' }, BETA)
    await extractSelection(ws, beta.indexOf('## Later'), beta.length)
    expect(disk.get(ALPHA)).toBe('[[Later#Later]] and [[Beta#Beta]]\n')
    expect(ws.undone.stack[0]).toMatchObject({ kind: 'extract', relinks: [{ path: ALPHA }] })
  })
  test('and nothing happens where nothing is selected', async () => {
    const ws = space({ [NOTE]: DOC }, NOTE)
    await extractSelection(ws, 4, 4)
    expect(sent).toEqual([])
  })
})
describe('a file that is not a note of the open space', () => {
  const JSON_FILE = `${SPACE}/snippets.json`
  const DOC = '{\n  "a": 1\n}\n'
  test('is not split', async () => {
    const ws = space({ [JSON_FILE]: DOC }, JSON_FILE)
    await splitAtCaret(ws, 1)
    expect(sent).toEqual([])
    expect([...disk.keys()]).toEqual([JSON_FILE])
    expect(disk.get(JSON_FILE)).toBe(DOC)
  })
  test('nor has a selection extracted', async () => {
    const ws = space({ [JSON_FILE]: DOC }, JSON_FILE)
    await extractSelection(ws, 0, 1)
    expect(sent).toEqual([])
    expect(disk.get(JSON_FILE)).toBe(DOC)
  })
  test('while a note of another space is still split, beside it', async () => {
    const note = `${OTHER}/plan.md`
    const ws = space({ [note]: '# Plan\n\nfirst\n\n## Later\n\nsecond\n' }, note)
    await splitAtCaret(ws, 10)
    expect([...disk.keys()].some((path) => path.startsWith(`${OTHER}/`) && path !== note)).toBe(true)
  })
  test('nor a note of a space shared to be read', async () => {
    readOnly.add(SPACE)
    const note = `${SPACE}/plan.md`
    const ws = space({ [note]: '# Plan\n\nfirst\n\n## Later\n\nsecond\n' }, note)
    await splitAtCaret(ws, 10)
    expect(sent).toEqual([])
  })
})
describe('words carved from or merged out of a protected note', () => {
  const A = `${SPACE}/a.md`
  const B = `${SPACE}/b.md`
  test('keep its protection where they land, split, extracted or merged', async () => {
    const doc = '# a\n\nfirst\n\nsecond\n'
    await splitAtCaret(space({ [A]: doc }, A), doc.indexOf('second'))
    await extractSelection(space({ [A]: doc }, A), doc.indexOf('first'), doc.indexOf('first') + 5)
    await mergeInto(space({ [A]: '# a\n\nfirst\n', [B]: '# b\n' }), A, B)
    expect(kept).toHaveLength(3)
    expect(kept[0]).toMatch(new RegExp(`^${A} -> ${SPACE}/.+\\.md in ${SPACE} -> ${SPACE}$`))
    expect(kept[1]).toMatch(new RegExp(`^${A} -> ${SPACE}/.+\\.md in ${SPACE} -> ${SPACE}$`))
    expect(kept[2]).toBe(`${A} -> ${B} in ${SPACE} -> ${SPACE}`)
  })
})
describe('a step cut short by a quit', () => {
  const [A, B, INDEX] = [`${SPACE}/a.md`, `${SPACE}/b.md`, `${SPACE}/Index.md`]
  const TEXT = '# A\n\nfirst, see [[a]]\n\n## Later\n\nsecond\n'
  const NOTES = { [A]: TEXT, [B]: '# B\n\nsee [[a]]\n', [INDEX]: '[[a]] and [[a#Later]] and [[b]]\n' }
  const at = TEXT.indexOf('## Later')
  async function start(notes?: Record<string, string>) {
    vi.resetModules()
    const { changeText } = await import('../../file-writes/src/api')
    const ws: Composes = {
      ...space(notes ?? Object.fromEntries(disk)),
      async retarget(from, to, { part, touched, wrote } = {}) {
        const link = `[[${nameOf(from)}${part === undefined ? '' : '#Later'}`
        for (const path of [...disk.keys()]) {
          if (path === from) continue
          const now = link.replace(nameOf(from), nameOf(to))
          const { before, after } = await changeText(ws, path, (text) => text.replaceAll(link, now))
          if (before === after) continue
          touched?.push(path)
          wrote?.push({ path, before, after })
        }
        return 1
      },
      missing: () => Promise.resolve({ root: SPACE, now: 'disk' }),
    }
    const whole = { path: A, doc: TEXT }
    const undoes = {
      ...ws,
      puttingBack: (was: string, _: string, __: string | null, run: (path: string) => Promise<string | null>) =>
        run(was),
      fileCame: () => Promise.resolve(),
      tabsBack: () => Promise.resolve(),
      takesWritesAt: () => Promise.resolve(true),
      takesWordsAt: () => Promise.resolve(true),
    } as unknown as Parameters<Awaited<ReturnType<typeof undoing>>['undoLastFileAction']>[0]
    return {
      undo: async () => (await undoing()).undoLastFileAction(undoes),
      'a merge': async () => (await started()).mergeInto(ws, A, B),
      'a split': async () => (await started()).splitAtCaret(ws, whole, at),
      finish: async () => (await started()).finishHalves(ws),
    }
  }
  async function cutAt(left: number, run: () => Promise<void>): Promise<boolean> {
    Object.assign(power, { left, off: false })
    await run().catch(() => undefined)
    const whole = !power.off
    Object.assign(power, { left: Infinity, off: false })
    return whole
  }
  const notes = () => Object.fromEntries([...disk].sort())
  async function everyEnd(begin: () => Promise<() => Promise<void>>) {
    const ends: Record<string, string>[] = []
    for (let first = 0, whole = false; !whole; first++) {
      storage.clear()
      whole = await cutAt(first, await begin())
      const [left, record] = [notes(), storage.getItem('orden:composing')]
      for (let second = 0, finished = false; !finished; second++) {
        storage.clear()
        if (record !== null) storage.setItem('orden:composing', record)
        finished = await cutAt(second, (await start(left)).finish)
        if (!finished) await (await start()).finish()
        expect(storage.getItem('orden:composing') ?? '{}').toBe('{}')
        ends.push(notes())
      }
    }
    return ends
  }
  test.each(['a merge', 'a split'] as const)(
    '%s and its undo, cut at any write, and their finishing at any write too, are done or never began',
    async (name) => {
      storage.clear()
      await (await start(NOTES))[name]()
      const done = notes()
      expect(done).not.toEqual(NOTES)
      const does = await everyEnd(async () => (await start(NOTES))[name])
      const undoes = await everyEnd(async () => {
        const now = await start(NOTES)
        await now[name]()
        return now.undo
      })
      for (const ends of [does, undoes]) {
        for (const end of ends) expect([NOTES, done]).toContainEqual(end)
        expect(ends).toContainEqual(NOTES)
        expect(ends).toContainEqual(done)
      }
    },
  )
  test.each([
    ['a merge', B],
    ['a split', `${SPACE}/Later.md`],
  ] as const)(
    'leaves the words where they were if %s was cut and its other note no longer says them',
    async (name, to) => {
      storage.clear()
      await (await start(NOTES))[name]()
      const writes = sent.filter((one) => /^(write|delete)_note/.test(one)).length
      let twice = 0
      for (let left = 0; left < writes * 2 + 3; left++) {
        storage.clear()
        await cutAt(left, (await start(NOTES))[name])
        if (disk.get(A) !== TEXT || !disk.get(to)?.includes('second')) continue
        twice++
        disk.set(to, 'something else\n')
        await (await start()).finish()
        expect(disk.get(A)).toBe(TEXT)
      }
      expect(twice).toBeGreaterThan(0)
    },
  )
  test('leaves a note that was written in since the cut', async () => {
    storage.clear()
    await cutAt(3, (await start(NOTES))['a merge'])
    expect(disk.get(B)).toContain('second')
    disk.set(A, `${TEXT}new\n`)
    kept.length = 0
    await (await start()).finish()
    expect(disk.get(A)).toBe(`${TEXT}new\n`)
    expect(kept).toEqual([`${A} -> ${B} in ${SPACE} -> ${SPACE}`])
  })
})
