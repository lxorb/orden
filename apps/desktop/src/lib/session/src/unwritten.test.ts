import { describe, expect, test, vi } from 'vitest'
import type { Absent } from '../../platform/src/api'
import type { Draft } from './session'
import { cameBack, mergedOver, wordsOnto } from './unwritten'

const BASE = '# Both\n\nbase line\n'
const OLD = `${BASE}OLD-FROM-A\n`
const draft = (fields: Partial<Draft> & { path?: string } = {}): Draft & { path: string } => ({
  kind: 'note',
  path: '/s/Both.md',
  name: 'Both.md',
  doc: OLD,
  dirty: true,
  cursor: 0,
  scroll: 0,
  base: BASE,
  ...fields,
})
function disk(says: string | null, gone = says === null) {
  const versionKept = vi.fn(() => Promise.resolve(true))
  return {
    versionKept,
    desk: {
      shown: true,
      read: () => Promise.resolve(says),
      versionKept,
      spaceOf: () => 'space-1',
      gone: () => Promise.resolve(gone ? ({} as Absent) : null),
    },
  }
}
const back = (says: string | null, fields: Parameters<typeof draft>[0] = {}, gone?: boolean) =>
  cameBack(draft(fields), disk(says, gone).desk)
describe('a tab with unwritten words', () => {
  test('where the file has not moved: as it was, and owed', async () => {
    expect(await back(BASE)).toEqual({
      path: '/s/Both.md',
      text: OLD,
      dirty: true,
      onDisk: BASE,
      home: null,
    })
  })
  test('where the file says them already: clean, nothing to write', async () => {
    expect(await back(OLD)).toMatchObject({ text: OLD, dirty: false, onDisk: OLD })
  })
  test('the same, with the file in CRLF', async () => {
    expect(await back(OLD.replace(/\n/g, '\r\n'))).toMatchObject({
      text: OLD,
      dirty: false,
      onDisk: OLD,
    })
  })
  test('where the file has moved on: both stay, and are owed against what it says', async () => {
    const newer = `${BASE}NEWER-IN-B\n`
    const came = await back(newer)
    expect(came.text).toContain('OLD-FROM-A')
    expect(came.text).toContain('NEWER-IN-B')
    expect(came).toMatchObject({ path: '/s/Both.md', dirty: true, onDisk: newer })
  })
  test('where both were rewritten: the words, and the file as a version', async () => {
    const newer = 'A note rewritten in another program, start to end, by its person.\n'
    const { desk, versionKept } = disk(newer)
    const words = {
      base: 'The plan is to ship on Monday, once the review is done and signed.\n',
      doc: 'Nothing ships at all this week, the whole board has said so twice.\n',
    }
    expect(await cameBack(draft(words), desk)).toMatchObject({ text: words.doc, dirty: true, onDisk: newer })
    expect(versionKept).toHaveBeenCalledWith('/s/Both.md', newer)
  })
  test('of a closed tab, where both were rewritten: the file, and the words as a version, or else as a draft', async () => {
    const newer = 'A note rewritten in another program, start to end, by its person.\n'
    const { desk, versionKept } = disk(newer)
    const closed = { ...desk, shown: false }
    const words = {
      base: 'The plan is to ship on Monday, once the review is done and signed.\n',
      doc: 'Nothing ships at all this week, the whole board has said so twice.\n',
    }
    for (const one of [words, { ...words, base: undefined }]) {
      const came = await cameBack(draft(one), closed)
      expect(came).toMatchObject({ text: newer, dirty: false })
      expect(versionKept.mock.calls).toEqual([['/s/Both.md', words.doc]])
      versionKept.mockClear()
    }
    versionKept.mockResolvedValue(false)
    expect(await cameBack(draft(words), closed)).toMatchObject({ path: null, text: words.doc, dirty: true })
  })
  test('where the file went on with those words in it: the file, clean', async () => {
    const newer = `${OLD}A PARAGRAPH FROM THE OTHER DEVICE\n`
    expect(await back(newer)).toMatchObject({
      text: newer,
      dirty: false,
      onDisk: newer,
    })
  })
  test('where a save on its way was refused and another program wrote the file: both stay', async () => {
    const mine = `${BASE}buy bread and butter\n`
    const theirs = `${BASE}buy bread and cheese\n`
    for (const base of [BASE, undefined]) {
      const came = await back(theirs, { doc: mine, base, next: [mine] })
      expect(came).toMatchObject({ path: '/s/Both.md', dirty: true, onDisk: theirs })
      expect(came.text).toContain('butter')
      expect(came.text).toContain('cheese')
    }
    const plane = (...ids: string[]) =>
      JSON.stringify({ nodes: ids.map((id) => ({ id, type: 'text', text: id, x: 0, y: 0, width: 200, height: 80 })) })
    for (const base of [plane('a'), undefined]) {
      const drawn = { kind: 'canvas' as const, doc: plane('a', 'mine'), base, next: [plane('a', 'mine')] }
      const came = await back(plane('a', 'theirs'), drawn)
      expect(came.text).toContain('mine')
      expect(came.text).toContain('theirs')
    }
  })
  test('where the words were taken out of the file later: not put back', async () => {
    const newer = `# Both\n\nsomething else\n`
    const came = await back(newer, { doc: BASE, base: BASE })
    expect(came).toMatchObject({ text: newer, dirty: false })
  })
  test('where the file is empty now: the words are whole, on their tab or as a draft', async () => {
    const { desk } = disk('')
    expect(await cameBack(draft(), desk)).toMatchObject({ path: '/s/Both.md', text: OLD, dirty: true, onDisk: '' })
    const apart = { ...desk, shown: false, versionKept: () => Promise.resolve(false) }
    expect(await cameBack(draft(), apart)).toMatchObject({ path: null, text: OLD, dirty: true })
    expect(await back('', { doc: BASE, next: [BASE] })).toMatchObject({ text: '', dirty: false })
  })
  test('where nothing but white space is left in the file: the same, and a file that never held more takes the words', async () => {
    for (const blank of ['\n', ' \n\n']) {
      expect(await back(blank)).toMatchObject({ path: '/s/Both.md', text: OLD, dirty: true, onDisk: blank })
      expect(wordsOnto(draft(), 'note', blank)).toBeNull()
      expect(mergedOver(blank, `${blank}typed\n`, blank)).toBe(`${blank}typed\n`)
    }
  })
  test('where the file has gone: a draft of its own, in the space it was in', async () => {
    expect(await back(null)).toEqual({
      path: null,
      text: OLD,
      dirty: true,
      onDisk: null,
      home: 'space-1',
    })
  })
  test('where the file will not read: the words stay on it, owed, and nothing is merged', async () => {
    expect(await back(null, {}, false)).toMatchObject({
      path: '/s/Both.md',
      text: OLD,
      dirty: true,
      onDisk: BASE,
    })
  })
  test('a plane keeps what both drew; one card moved in both: the newer file stays, and the words a draft', async () => {
    const card = (id: string, text: string, x = 0) => ({ id, type: 'text', text, x, y: 0, width: 200, height: 80 })
    const plane = (...nodes: object[]) => JSON.stringify({ nodes, edges: [] })
    const base = plane(card('a', 'one'))
    const added = await back(plane(card('a', 'one'), card('b', 'theirs')), {
      kind: 'canvas',
      base,
      doc: plane(card('a', 'mine')),
    })
    expect(added).toMatchObject({ path: '/s/Both.md', dirty: true })
    expect(added.text).toContain('mine')
    expect(added.text).toContain('theirs')
    const doc = plane(card('a', 'mine', 50))
    expect(await back(plane(card('a', 'theirs', 90)), { kind: 'canvas', base, doc })).toEqual({
      path: null,
      text: doc,
      dirty: true,
      onDisk: null,
      home: 'space-1',
    })
  })
  test('a plane whose file has not moved goes down', async () => {
    const before = '{"nodes":[]}'
    const { desk } = disk(before)
    expect(await cameBack(draft({ kind: 'canvas', doc: '{"nodes":[1]}', base: before }), desk)).toMatchObject({
      path: '/s/Both.md',
      dirty: true,
      onDisk: before,
    })
  })
})
describe('with no version to go by: a session of an older build, a note not yet written', () => {
  const none = { base: undefined }
  test('a file there is kept as a version before the words go down', async () => {
    const { desk, versionKept } = disk(`${BASE}OTHER\n`)
    expect(await cameBack(draft(none), desk)).toMatchObject({
      path: '/s/Both.md',
      text: OLD,
      dirty: true,
      onDisk: null,
    })
    expect(versionKept).toHaveBeenCalledWith('/s/Both.md', `${BASE}OTHER\n`)
  })
  test('no file: the words make it, as a note never written does', async () => {
    expect(await back(null, none)).toMatchObject({
      path: '/s/Both.md',
      dirty: true,
      onDisk: null,
    })
  })
  test('no file to be read, though a first write was begun or no tab shows the words: a draft, for the file may have been there', async () => {
    for (const gone of [true, false]) {
      const { desk } = disk(null, gone)
      expect(await cameBack(draft({ ...none, next: [OLD] }), desk)).toMatchObject({
        path: null,
        text: OLD,
        dirty: true,
      })
      expect(await cameBack(draft(none), { ...desk, shown: false })).toMatchObject({ path: null, text: OLD })
    }
  })
  test('the file says them: clean', async () => {
    const { desk, versionKept } = disk(OLD)
    expect(await cameBack(draft(none), desk)).toMatchObject({ dirty: false, onDisk: OLD })
    expect(versionKept).not.toHaveBeenCalled()
  })
})
describe('over a file that has gone on', () => {
  test('a few characters alike somewhere else are not the words typed', async () => {
    const came = await back('# T\nbody\n\n## To do\nx\n', {
      base: '# T\nbody\n',
      doc: '# To\nbody\n',
    })
    expect(came.dirty).toBe(true)
    expect(came.text).toContain('# To\nbody')
    expect(came.text).toContain('## To do')
  })
  test('words with long enough a run beside them are', async () => {
    const left = 'a line long enough to say where this was typed\n'
    const came = await back(`${left}typed\nand the rest\nNEWER\n`, {
      base: `${left}and the rest\n`,
      doc: `${left}typed\nand the rest\n`,
    })
    expect(came).toMatchObject({ dirty: false })
  })
  test('at the very end, with what followed since', async () => {
    const came = await back('# n\nmine\nmore\n', { base: '# n\n', doc: '# n\nmine\n' })
    expect(came).toMatchObject({ text: '# n\nmine\nmore\n', dirty: false })
  })
})
describe('a share not answering at the launch', () => {
  test('is no file gone: the words wait on the file, owed', async () => {
    expect(await back(null, {}, false)).toMatchObject({ path: '/s/Both.md', dirty: true, onDisk: BASE })
  })
})
describe('a file back at the version the words were typed on', () => {
  test('is kept as a version before they go down', async () => {
    const { desk, versionKept } = disk(BASE)
    await cameBack(draft(), desk)
    expect(versionKept).toHaveBeenCalledWith('/s/Both.md', BASE)
  })
})
