import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Row } from './store'

const disk = vi.hoisted(() => ({ files: new Map<string, Row>() }))
const worded = (path: string) => [disk.files.get(path)].flatMap((row) => (row && 'content' in row ? [row] : []))
const inOrder = () => [...disk.files.keys()].filter((path) => worded(path).length).sort()
const words = {
  paths: () => Promise.resolve(inOrder()),
  between: (from: string, to: string) =>
    Promise.resolve(
      inOrder()
        .filter((path) => path >= from && path <= to)
        .flatMap(worded),
    ),
}
const rows = { at: (path: string) => Promise.resolve(disk.files.get(path)), words }
vi.mock('./store', () => ({ unmarked: (text: string) => text, rowsAt: () => rows }))
const { holdAtMost, space } = await import('./space-cache')
const { searchRows } = await import('./search')
const { parseQuery } = await import('@orden/scan/search/query')
const ROOT = '/Space'
function write(name: string, content: string, root = ROOT) {
  const path = `${root}/${name}`
  disk.files.set(path, { path, content, modified: 1, created: 1 })
  return path
}
async function searched(text: string, root = ROOT): Promise<{ names: string[]; reads: number }> {
  const names: string[] = []
  const before = space.warmth().read
  await searchRows(root, parseQuery(text), [], 50, (found) => {
    for (const hit of found.hits) {
      if (names.at(-1) !== hit.name) names.push(hit.name)
    }
  })
  return { names, reads: space.warmth().read - before }
}
beforeEach(() => {
  disk.files.clear()
  space.forget(null)
  holdAtMost(24_000_000)
  write('Plan.md', '# Plan\n\nThe quarter plan, and the wind above the field.')
  write('Ink.md', '# Ink\n\nA study of ink on paper.')
  write('Kestrel.md', '# Kestrel\n\nA kestrel hangs on the wind.')
})
describe('the space a search holds', () => {
  test("leaves the app's own notes out, warm or cold, as the crate's walk does", async () => {
    write('.Inbox.md', '- [ ] wind the clock')
    write('.orden/Draft.md', 'wind')
    expect((await searched('wind')).names).toEqual(['Kestrel.md', 'Plan.md'])
    await space.fill(ROOT)
    expect((await searched('wind')).names).toEqual(['Kestrel.md', 'Plan.md'])
    await space.rewritten(`${ROOT}/.Inbox.md`)
    expect((await searched('wind')).names).toEqual(['Kestrel.md', 'Plan.md'])
  })
  test('the first search reads the store and the next reads nothing', async () => {
    const cold = await searched('wind')
    expect(cold.names).toEqual(['Kestrel.md', 'Plan.md'])
    expect(cold.reads).toBe(3)
    const warm = await searched('wind')
    expect(warm.names).toEqual(cold.names)
    expect(warm.reads).toBe(0)
  })
  test('a query that found nothing still leaves the space warm', async () => {
    expect((await searched('zzzq')).reads).toBe(3)
    expect((await searched('zzzq')).reads).toBe(0)
    expect(space.warmth()).toMatchObject({ notes: 3, of: 3, warm: true })
  })
  test('the warm pass reads the space once and a search after it reads nothing', async () => {
    await space.fill(ROOT)
    expect(space.warmth()).toMatchObject({ notes: 3, of: 3, read: 3, warm: true })
    const found = await searched('ink')
    expect(found.names).toEqual(['Ink.md'])
    expect(found.reads).toBe(0)
    await space.fill(ROOT)
    expect(space.warmth().read).toBe(3)
  })
  test('says which note it is in before it searches it, cold or warm', async () => {
    for (const fill of [false, true]) {
      if (fill) await space.fill(ROOT)
      const passed: string[] = []
      await searchRows(
        ROOT,
        parseQuery('wind'),
        [],
        50,
        () => undefined,
        [],
        (relative) => passed.push(relative),
      )
      expect(passed.sort()).toEqual(['Ink.md', 'Kestrel.md', 'Plan.md'])
    }
  })
  test('a search while the warm pass runs leaves the whole space to it', async () => {
    for (let at = 0; at < 600; at++) write(`n${String(at).padStart(3, '0')}.md`, 'wind')
    const filling = space.fill(ROOT)
    await vi.waitFor(() => expect(space.warmth().of).not.toBe(0))
    const first: string[] = []
    await searchRows(ROOT, parseQuery('wind'), [], 5, (batch) => {
      for (const hit of batch.hits) first.push(hit.path)
    })
    await filling
    expect(first).toHaveLength(5)
    expect(space.warmth()).toMatchObject({ of: 603, warm: true })
    let all = 0
    await searchRows(ROOT, parseQuery('wind'), [], 1000, (batch) => (all += batch.hits.length))
    expect(all).toBe(602)
  })
  test('a whole search beside the warm pass counts each note once', async () => {
    for (let at = 0; at < 600; at++) write(`n${String(at).padStart(3, '0')}.md`, 'wind')
    const filling = space.fill(ROOT)
    await searchRows(ROOT, parseQuery('wind'), [], 1000, () => undefined)
    await filling
    expect(space.warmth()).toMatchObject({ of: 603, warm: true })
  })
  test('a walk that stopped early leaves the space to the warm pass', async () => {
    const found: string[] = []
    await searchRows(ROOT, parseQuery('the'), [], 1, (batch) => {
      for (const hit of batch.hits) found.push(hit.name)
    })
    expect(found.length).toBe(1)
    expect(space.warmth().warm).toBe(false)
    await space.fill(ROOT)
    expect(space.warmth()).toMatchObject({ of: 3, warm: true })
    expect((await searched('wind')).reads).toBe(0)
  })
  test('a walk that stops early while the warm pass reads leaves every note to later searches', async () => {
    const reading = words.between
    let reached = (): void => undefined
    let resume = (): void => undefined
    const asked = new Promise<void>((done) => (reached = done))
    const held = new Promise<void>((done) => (resume = done))
    vi.spyOn(words, 'between').mockImplementationOnce(async (from, to) => {
      reached()
      await held
      return reading(from, to)
    })
    const filling = space.fill(ROOT)
    await asked
    await space.each(ROOT, () => false)
    resume()
    await filling
    expect(space.warmth()).toMatchObject({ of: 3, warm: true })
    expect((await searched('wind')).names).toEqual(['Kestrel.md', 'Plan.md'])
  })
  test('two walks at once leave each note listed once', async () => {
    await Promise.all([space.each(ROOT, () => true), space.each(ROOT, () => true)])
    expect(space.warmth()).toMatchObject({ of: 3, warm: true })
    expect((await searched('wind')).names).toEqual(['Kestrel.md', 'Plan.md'])
  })
})
describe('keeping up with the store', () => {
  test('a note that was written answers from what was written', async () => {
    await space.fill(ROOT)
    const path = write('Plan.md', '# Plan\n\nThe quarter plan, and a kestrel in it.')
    await space.rewritten(path)
    const found = await searched('kestrel')
    expect(found.names).toEqual(['Kestrel.md', 'Plan.md'])
    expect(found.reads).toBe(0)
  })
  test('a note that has gone stops answering, and a new one starts', async () => {
    await space.fill(ROOT)
    disk.files.delete(`${ROOT}/Kestrel.md`)
    space.gone(`${ROOT}/Kestrel.md`)
    let found = await searched('kestrel')
    expect(found.names).toEqual([])
    expect(found.reads).toBe(0)
    const path = write('Bird.md', '# Bird\n\nA kestrel again.')
    await space.rewritten(path)
    found = await searched('kestrel')
    expect(found.names).toEqual(['Bird.md'])
    expect(found.reads).toBe(0)
    expect((await searched('a')).names[0]).toBe('Bird.md')
  })
  test('a note whose bytes are no longer text, or that went before it was read again, stops answering', async () => {
    await space.fill(ROOT)
    const path = `${ROOT}/Kestrel.md`
    disk.files.set(path, { path, type: 'text/markdown', data: '//4AgA==', modified: 2 })
    disk.files.delete(`${ROOT}/Plan.md`)
    await space.rewritten(path)
    await space.rewritten(`${ROOT}/Plan.md`)
    expect((await searched('wind')).names).toEqual([])
  })
  test('a note written into a space nobody has read yet is not held twice', async () => {
    const path = write('Bird.md', '# Bird\n\nA kestrel again.')
    await space.rewritten(path)
    await space.fill(ROOT)
    expect(space.warmth()).toMatchObject({ notes: 4, of: 4 })
    expect((await searched('kestrel')).names).toEqual(['Bird.md', 'Kestrel.md'])
  })
  test('whatever is written, deleted or asked while the store still answers, the next search reads the store', async () => {
    const { at: one, words: many } = rows
    const waiting: (() => void)[] = []
    const late =
      <Args extends unknown[], Said>(ask: (...args: Args) => Promise<Said>) =>
      async (...args: Args) => {
        const said = await ask(...args)
        await new Promise<void>((go) => waiting.push(go))
        return said
      }
    let state = 7
    const roll = (most: number) => (state = (state * 48271) % 2147483647) % most
    for (let round = 0; round < 60; round++) {
      rows.at = late(one)
      rows.words = { paths: late(many.paths), between: late(many.between) }
      const asked: Promise<unknown>[] = []
      for (let left = 12; left || waiting.length;) {
        const path = `${ROOT}/${['Ink.md', 'Plan.md', 'Bird.md', 'Kestrel.md'][roll(4)]!}`
        const kind = left ? roll(6) : 5
        if (kind < 5) left--
        if (kind === 0) asked.push(space.fill(ROOT))
        else if (kind === 1) asked.push(space.each(ROOT, () => roll(4) > 0))
        else if (kind === 2) {
          disk.files.delete(path)
          space.gone(path)
        } else if (kind < 5) {
          if (roll(5)) write(path.slice(ROOT.length + 1), `wind ${round} ${left}`)
          else disk.files.set(path, { path, type: 'text/markdown', data: '//4AgA==', modified: 1 })
          asked.push(space.rewritten(path))
        } else waiting.splice(roll(waiting.length), 1)[0]?.()
        await vi.dynamicImportSettled()
      }
      await Promise.all(asked)
      Object.assign(rows, { at: one, words: many })
      const held: string[] = []
      await space.each(ROOT, (note) => held.push(`${note.path} ${note.body}`) > 0)
      expect(held, `round ${round}`).toEqual(
        inOrder()
          .flatMap(worded)
          .map((row) => `${row.path} ${row.content}`),
      )
    }
  })
  test('another space is another question, and the one before it is let go', async () => {
    await space.fill(ROOT)
    write('Other.md', '# Other\n\nAnother wind entirely.', '/Elsewhere')
    const found = await searched('wind', '/Elsewhere')
    expect(found.names).toEqual(['Other.md'])
    expect(space.warmth()).toMatchObject({ notes: 1, of: 1 })
    expect((await searched('wind')).names).toEqual(['Kestrel.md', 'Plan.md'])
    expect(space.warmth()).toMatchObject({ notes: 3, of: 3, read: 3 })
  })
  test('a search still walking when another space is asked about finds all of its own', async () => {
    for (let at = 0; at < 600; at++) write(`n${String(at).padStart(3, '0')}.md`, 'wind')
    write('Other.md', 'wind', '/Elsewhere')
    const seen: string[] = []
    const see = ({ path }: { path: string }) => seen.push(path) > 0
    await Promise.all([space.each(ROOT, see), space.each('/Elsewhere', see)])
    expect(seen.sort()).toEqual(inOrder())
    expect((await searched('wind', '/Elsewhere')).names).toEqual(['Other.md'])
  })
})
describe('the cap', () => {
  test('the largest notes go first, and are read again when a search reaches them', async () => {
    write('Novel.md', `# Novel\n\n${'ink '.repeat(400)}`)
    await space.fill(ROOT)
    const full = space.warmth()
    expect(full.notes).toBe(4)
    holdAtMost(600)
    await searched('nothing at all')
    const held = space.warmth()
    expect(held.notes).toBe(3)
    expect(held.of).toBe(4)
    expect(held.dropped).toBe(1)
    expect(held.characters).toBeLessThanOrEqual(600)
    const found = await searched('Novel')
    expect(found.names).toEqual(['Novel.md'])
    expect(found.reads).toBe(1)
  })
  test('and the notes after one the store has lost still answer', async () => {
    write('Deep.md', '# Deep\n\nThe first of them.')
    write('Ink.md', `# Ink\n\n${'ink '.repeat(400)}`)
    await space.fill(ROOT)
    holdAtMost(600)
    await searched('nothing at all')
    expect(space.warmth().dropped).toBe(1)
    disk.files.delete(`${ROOT}/Ink.md`)
    const found = await searched('the')
    expect(found.names).toEqual(['Deep.md', 'Kestrel.md', 'Plan.md'])
    expect(space.warmth().of).toBe(3)
  })
  test('a note the cap let go of and the store no longer holds is forgotten', async () => {
    write('Novel.md', `# Novel\n\n${'ink '.repeat(400)}`)
    await space.fill(ROOT)
    holdAtMost(600)
    await searched('nothing at all')
    disk.files.delete(`${ROOT}/Novel.md`)
    expect((await searched('Novel')).names).toEqual([])
    expect(space.warmth().of).toBe(3)
  })
  describe('a space the folds alone put over it', () => {
    function tight() {
      const bodies = [...disk.files.values()].reduce((sum, row) => sum + ('content' in row ? row.content.length : 0), 0)
      holdAtMost(Math.round(bodies * 1.5))
      return bodies
    }
    test('lets the folds go and keeps every note', async () => {
      await space.fill(ROOT)
      const bodies = tight()
      await searched('wind')
      const held = space.warmth()
      expect(held.notes).toBe(3)
      expect(held.dropped).toBe(0)
      expect(held.characters).toBeLessThanOrEqual(held.cap)
      expect(held.characters).toBeGreaterThanOrEqual(bodies)
    })
    test('so a second search still reads nothing at all', async () => {
      await space.fill(ROOT)
      tight()
      expect((await searched('wind')).reads).toBe(0)
      expect((await searched('wind')).reads).toBe(0)
      expect((await searched('zzzq')).reads).toBe(0)
      expect(space.warmth()).toMatchObject({ notes: 3, of: 3, dropped: 0 })
    })
    test('and answers the same as a space with room to spare', async () => {
      await space.fill(ROOT)
      const roomy = await searched('wind')
      space.forget(null)
      await space.fill(ROOT)
      tight()
      const tightly = await searched('wind')
      expect(tightly.names).toEqual(roomy.names)
    })
  })
})
