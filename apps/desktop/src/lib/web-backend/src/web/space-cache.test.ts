import { beforeEach, describe, expect, test, vi } from 'vitest'
import { parseQuery } from '@orden/scan/search/query'
import type { Reads } from './reads'
import { searchRows } from './search'
import { holdAtMost, space } from './space-cache'
import type { Row } from './store'

const disk = { files: new Map<string, Row & { turn: string }>(), version: 0 }
const worded = (path: string) => [disk.files.get(path)].flatMap((row) => (row && 'content' in row ? [row] : []))
const inOrder = () => [...disk.files.keys()].filter((path) => worded(path).length).sort()
const words = {
  paths: () => Promise.resolve(inOrder()),
  at: (paths: readonly string[]) => Promise.resolve(paths.flatMap(worded)),
}
const rows: Reads = {
  pictures: () => Promise.resolve([]),
  version: () => Promise.resolve(disk.version),
  stats: () =>
    Promise.resolve(
      [...disk.files.values()].map((row) => ({ created: 1, ...row })).sort((a, b) => (a.path < b.path ? -1 : 1)),
    ),
  words,
}
const ROOT = '/Space'
const kept = (row: Row) => disk.files.set(row.path, { ...row, turn: String((disk.version += 1)) })
const write = (name: string, content: string, root = ROOT) =>
  kept({ path: `${root}/${name}`, content, modified: 1, created: 1 })
const unread = (name: string) => kept({ path: `${ROOT}/${name}`, type: 'text/markdown', data: '//4AgA==', modified: 1 })
function drop(name: string) {
  disk.files.delete(`${ROOT}/${name}`)
  disk.version += 1
}
async function searched(text: string, root = ROOT): Promise<{ names: string[]; reads: number }> {
  const names: string[] = []
  const before = space.warmth().read
  await searchRows(rows, root, parseQuery(text), [], 50, (found) => {
    for (const hit of found.hits) {
      if (names.at(-1) !== hit.name) names.push(hit.name)
    }
  })
  return { names, reads: space.warmth().read - before }
}
beforeEach(() => {
  disk.files.clear()
  space.forget()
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
    await space.fill(rows, ROOT)
    expect((await searched('wind')).names).toEqual(['Kestrel.md', 'Plan.md'])
    write('.Inbox.md', '- [ ] wind the clock again')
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
    await space.fill(rows, ROOT)
    expect(space.warmth()).toMatchObject({ notes: 3, of: 3, read: 3, warm: true })
    const found = await searched('ink')
    expect(found.names).toEqual(['Ink.md'])
    expect(found.reads).toBe(0)
    await space.fill(rows, ROOT)
    expect(space.warmth().read).toBe(3)
  })
  test('says which note it is in before it searches it, cold or warm', async () => {
    for (const fill of [false, true]) {
      if (fill) await space.fill(rows, ROOT)
      const passed: string[] = []
      await searchRows(
        rows,
        ROOT,
        parseQuery('wind'),
        [],
        50,
        () => undefined,
        [],
        (relative) => passed.push(relative) > 0,
      )
      expect(passed.sort()).toEqual(['Ink.md', 'Kestrel.md', 'Plan.md'])
    }
  })
  test('a search while the warm pass runs leaves the whole space to it', async () => {
    for (let at = 0; at < 600; at++) write(`n${String(at).padStart(3, '0')}.md`, 'wind')
    const filling = space.fill(rows, ROOT)
    await vi.waitFor(() => expect(space.warmth().of).not.toBe(0))
    const first: string[] = []
    await searchRows(rows, ROOT, parseQuery('wind'), [], 5, (batch) => {
      for (const hit of batch.hits) first.push(hit.path)
    })
    await filling
    expect(first).toHaveLength(5)
    expect(space.warmth()).toMatchObject({ of: 603, warm: true })
    let all = 0
    await searchRows(rows, ROOT, parseQuery('wind'), [], 1000, (batch) => (all += batch.hits.length))
    expect(all).toBe(602)
  })
  test('a whole search beside the warm pass counts each note once', async () => {
    for (let at = 0; at < 600; at++) write(`n${String(at).padStart(3, '0')}.md`, 'wind')
    const filling = space.fill(rows, ROOT)
    await searchRows(rows, ROOT, parseQuery('wind'), [], 1000, () => undefined)
    await filling
    expect(space.warmth()).toMatchObject({ of: 603, warm: true })
  })
  test('a walk that stopped early leaves the space to the warm pass', async () => {
    const found: string[] = []
    await searchRows(rows, ROOT, parseQuery('the'), [], 1, (batch) => {
      for (const hit of batch.hits) found.push(hit.name)
    })
    expect(found.length).toBe(1)
    expect(space.warmth().warm).toBe(false)
    await space.fill(rows, ROOT)
    expect(space.warmth()).toMatchObject({ of: 3, warm: true })
    expect((await searched('wind')).reads).toBe(0)
  })
  test('a walk that stops early while the warm pass reads leaves every note to later searches', async () => {
    const reading = words.at
    let reached = (): void => undefined
    let resume = (): void => undefined
    const asked = new Promise<void>((done) => (reached = done))
    const held = new Promise<void>((done) => (resume = done))
    vi.spyOn(words, 'at').mockImplementationOnce(async (paths) => {
      reached()
      await held
      return reading(paths)
    })
    const filling = space.fill(rows, ROOT)
    await asked
    const stopped = space.each(rows, ROOT, () => false)
    resume()
    await Promise.all([filling, stopped])
    expect(space.warmth()).toMatchObject({ of: 3, warm: true })
    expect((await searched('wind')).names).toEqual(['Kestrel.md', 'Plan.md'])
  })
  test('two walks at once leave each note listed once', async () => {
    await Promise.all([space.each(rows, ROOT, () => true), space.each(rows, ROOT, () => true)])
    expect(space.warmth()).toMatchObject({ of: 3, warm: true })
    expect((await searched('wind')).names).toEqual(['Kestrel.md', 'Plan.md'])
  })
})
describe('keeping up with the store', () => {
  test('a note that was written answers from what was written, and it alone is read again', async () => {
    await space.fill(rows, ROOT)
    write('Plan.md', '# Plan\n\nThe quarter plan, and a kestrel in it.')
    const found = await searched('kestrel')
    expect(found.names).toEqual(['Kestrel.md', 'Plan.md'])
    expect(found.reads).toBe(1)
  })
  test('a note that has gone stops answering, and a new one starts', async () => {
    await space.fill(rows, ROOT)
    drop('Kestrel.md')
    let found = await searched('kestrel')
    expect(found.names).toEqual([])
    expect(found.reads).toBe(0)
    write('Bird.md', '# Bird\n\nA kestrel again.')
    found = await searched('kestrel')
    expect(found.names).toEqual(['Bird.md'])
    expect(found.reads).toBe(1)
    expect((await searched('a')).names[0]).toBe('Bird.md')
  })
  test('a note whose bytes are no longer text, or that went, stops answering', async () => {
    await space.fill(rows, ROOT)
    unread('Kestrel.md')
    drop('Plan.md')
    expect((await searched('wind')).names).toEqual([])
  })
  test('whatever is written, deleted or asked while the store still answers, the next search reads the store', async () => {
    const { version, stats } = rows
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
      Object.assign(rows, { version: late(version), stats: late(stats), words: { at: late(words.at) } })
      const asked: Promise<unknown>[] = []
      for (let left = 12; left || waiting.length;) {
        const name = ['Ink.md', 'Plan.md', 'Bird.md', 'Kestrel.md'][roll(4)]!
        const kind = left ? roll(6) : 5
        if (kind < 5) left--
        if (kind === 0) asked.push(space.fill(rows, ROOT))
        else if (kind === 1) asked.push(space.each(rows, ROOT, () => roll(4) > 0))
        else if (kind === 2) drop(name)
        else if (kind < 5) {
          if (roll(5)) write(name, `wind ${round} ${left}`)
          else unread(name)
        } else waiting.splice(roll(waiting.length), 1)[0]?.()
        await vi.dynamicImportSettled()
      }
      Object.assign(rows, { version, stats, words })
      const answered = Promise.all(asked).then(() => true)
      do {
        for (const go of waiting.splice(0)) go()
      } while (!(await Promise.race([answered, new Promise((go) => setTimeout(go, 0, false))])))
      const held: string[] = []
      await space.each(rows, ROOT, (note) => held.push(`${note.path} ${note.body}`) > 0)
      expect(held, `round ${round}`).toEqual(
        inOrder()
          .flatMap(worded)
          .map((row) => `${row.path} ${row.content}`),
      )
    }
  })
  test('another space is another question, and on the way back only what changed is read', async () => {
    await space.fill(rows, ROOT)
    write('Other.md', '# Other\n\nAnother wind entirely.', '/Elsewhere')
    expect(await searched('wind', '/Elsewhere')).toEqual({ names: ['Other.md'], reads: 1 })
    expect(space.warmth()).toMatchObject({ notes: 1, of: 1 })
    write('Plan.md', '# Plan\n\nThe wind, once more.')
    await space.fill(rows, ROOT)
    expect(space.warmth()).toMatchObject({ notes: 3, of: 3, read: 5, warm: true })
    expect(await searched('wind')).toEqual({ names: ['Kestrel.md', 'Plan.md'], reads: 0 })
    expect(await searched('wind', '/Elsewhere')).toEqual({ names: ['Other.md'], reads: 0 })
  })
  test('a search still walking when another space is asked about finds all of its own', async () => {
    for (let at = 0; at < 600; at++) write(`n${String(at).padStart(3, '0')}.md`, 'wind')
    write('Other.md', 'wind', '/Elsewhere')
    const seen: string[] = []
    const see = ({ path }: { path: string }) => seen.push(path) > 0
    await Promise.all([space.each(rows, ROOT, see), space.each(rows, '/Elsewhere', see)])
    expect(seen.sort()).toEqual(inOrder())
    expect((await searched('wind', '/Elsewhere')).names).toEqual(['Other.md'])
  })
})
describe('the cap', () => {
  test('is one for all spaces: the one used longest ago goes, whole, and no other', async () => {
    const roots = ['/A', '/B', '/C']
    for (const root of roots) for (const name of ['1.md', '2.md']) write(name, 'x'.repeat(100), root)
    const reads = async (root: string) => {
      const before = space.warmth().read
      await space.fill(rows, root)
      return space.warmth().read - before
    }
    holdAtMost(450)
    for (const root of ['/A', '/B', '/A']) await reads(root)
    expect([await reads('/C'), await reads('/A'), await reads('/B')]).toEqual([2, 0, 2])
  })
  test('is never reached for a space that is only indexed: it takes what room there is, or none', async () => {
    holdAtMost(250)
    await space.fill(rows, ROOT)
    for (const name of ['1.md', '2.md', '3.md']) write(name, 'x'.repeat(60), '/Elsewhere')
    const read = space.reader(rows, '/Elsewhere')
    for (const row of await rows.stats('/Elsewhere')) await read([row])
    const before = space.warmth()
    await space.fill(rows, ROOT)
    expect(space.warmth()).toEqual(before)
    expect(before.notes).toBe(3)
    holdAtMost(1000)
    await space.fill(rows, '/Elsewhere')
    expect(space.warmth()).toMatchObject({ notes: 3, read: before.read + 3 })
  })
  test('a note there is no room for is not held, and is read again when a search reaches it', async () => {
    write('Novel.md', `# Novel\n\n${'ink '.repeat(400)}`)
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
    holdAtMost(600)
    await searched('nothing at all')
    expect(space.warmth().dropped).toBe(1)
    drop('Ink.md')
    const found = await searched('the')
    expect(found.names).toEqual(['Deep.md', 'Kestrel.md', 'Plan.md'])
    expect(space.warmth().of).toBe(3)
  })
  describe('a space the folds alone put over it', () => {
    function tight() {
      const bodies = [...disk.files.values()].reduce((sum, row) => sum + ('content' in row ? row.content.length : 0), 0)
      holdAtMost(Math.round(bodies * 1.5))
      return bodies
    }
    test('lets the folds go and keeps every note', async () => {
      await space.fill(rows, ROOT)
      const bodies = tight()
      await searched('wind')
      const held = space.warmth()
      expect(held.notes).toBe(3)
      expect(held.dropped).toBe(0)
      expect(held.characters).toBeLessThanOrEqual(held.cap)
      expect(held.characters).toBeGreaterThanOrEqual(bodies)
    })
    test('so a second search still reads nothing at all', async () => {
      await space.fill(rows, ROOT)
      tight()
      expect((await searched('wind')).reads).toBe(0)
      expect((await searched('wind')).reads).toBe(0)
      expect((await searched('zzzq')).reads).toBe(0)
      expect(space.warmth()).toMatchObject({ notes: 3, of: 3, dropped: 0 })
    })
    test('and answers the same as a space with room to spare', async () => {
      await space.fill(rows, ROOT)
      const roomy = await searched('wind')
      space.forget()
      await space.fill(rows, ROOT)
      tight()
      const tightly = await searched('wind')
      expect(tightly.names).toEqual(roomy.names)
    })
  })
})
