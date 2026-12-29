import { describe, expect, test, vi } from 'vitest'
import { brokeAsMeant } from '../../../../../test/invariants'
import { type InternalBytes, InternalFolder, type InternalWorld } from './folder'
import { MemoryBytes, sharedWindows, spotsAt } from './memory'

function world(over: Partial<InternalWorld> = {}): InternalWorld {
  let keys = 0
  let clock = 1000
  return {
    now: () => (clock += 1),
    key: () => `k${String((keys += 1))}`,
    foldsCase: true,
    formerGoes: () => Promise.resolve(true),
    ...over,
  }
}
async function opened(bytes: InternalBytes = new MemoryBytes(), over: Partial<InternalWorld> = {}) {
  return InternalFolder.open('/spaces/.orden/one', bytes, world(over))
}
describe('a folder Orden keeps', () => {
  test('the store kept in memory reads words as the app reads a note: past its byte order mark, and none for bytes that are not words', async () => {
    const bytes = new MemoryBytes()
    await bytes.write('a', new TextEncoder().encode('\uFEFF# A\n'))
    await bytes.write('b', new Uint8Array([0x23, 0x20, 0xe9, 0x0a]))
    expect(await bytes.readText('a')).toBe('# A\n')
    expect(await bytes.readText('b')).toBeNull()
    expect(await bytes.read('a')).toEqual(new TextEncoder().encode('\uFEFF# A\n'))
  })
  test('writes a file anew under another key, so its old bytes stand until the index names the new ones', async () => {
    const bytes = new MemoryBytes()
    const folder = await opened(bytes)
    await folder.write('Plan.md', 'one\r\n')
    const heard: unknown[] = []
    folder.heard((changes) => heard.push(...changes.map(({ kind, id }) => [kind, id])))
    await folder.write('Plan.md', 'two\n')
    await folder.write('Plan.md', 'three\n')
    expect(await (await opened(bytes)).readText('Plan.md')).toBe('three\r\n')
    expect(bytes.blobs.size).toBe(1)
    expect(heard).toEqual([
      ['modified', 'k1.md'],
      ['modified', 'k1.md'],
    ])
    bytes.failSlots = true
    await expect(folder.write('Plan.md', 'lost')).rejects.toThrow()
    bytes.failSlots = false
    expect(await (await opened(bytes)).readText('Plan.md')).toBe('three\r\n')
    await folder.write('Plan.md', '')
    expect(await folder.readText('Plan.md')).toBe('')
    expect(bytes.blobs.size).toBe(1)
  })
  test.each([[['B.md']], [['B.md', 'C.md']], [['B.md', 'C.md', 'D.md']]])(
    'a write loses nothing, its own or theirs, and leaves nothing unnamed when a window writes %j between any two of its steps with no lock (lxorb/orden-issues#2176)',
    async (theirs) => {
      let calls = 1
      for (let step = 1; step <= calls; step += 1) {
        calls = 0
        const bytes = new MemoryBytes()
        let keys = 0
        const own = { key: () => `k${String((keys += 1))}` }
        const other = await opened(bytes, own)
        await other.write('Plan.md', 'old')
        const between = new Proxy(bytes, {
          get:
            (on, name) =>
            async (...args: unknown[]) => {
              if ((calls += 1) === step) for (const one of theirs) await other.write(one, one)
              return (Reflect.get(on, name) as (...args: unknown[]) => unknown).apply(on, args)
            },
        })
        await (await opened(between, own)).write('Plan.md', 'new')
        const after = await opened(bytes)
        expect([step, await after.readText('Plan.md')]).toEqual([step, 'new'])
        for (const one of theirs) expect(await after.readText(one)).toBe(one)
        expect(bytes.blobs.size).toBe(1 + theirs.length)
      }
      expect(calls).toBeGreaterThan(5)
    },
  )
  test('a list read before a change and answered in the middle of it is not taken for the new one', async () => {
    const bytes = new MemoryBytes()
    await (await opened(bytes)).write('Plan.md', 'old')
    bytes.locked.add(0)
    const folder = await opened(bytes, { key: () => 'new' })
    bytes.locked.clear()
    const read = bytes.slot.bind(bytes)
    const land = bytes.land.bind(bytes)
    let release = (): void => undefined
    const held = new Promise<void>((done) => (release = done))
    let reads = 0
    bytes.slot = async (at) => {
      const said = await read(at)
      if ((reads += 1) <= 2) await held
      return said
    }
    const looking = folder.list()
    bytes.land = async (...args) => {
      release()
      await looking
      return land(...args)
    }
    await folder.write('Plan.md', 'new')
    expect(await folder.readText('Plan.md')).toBe('new')
    expect(await (await opened(bytes)).readText('Plan.md')).toBe('new')
  })
  test('a power cut between any two steps, or at any byte of a line, leaves the folder as it was before the change or after it', async () => {
    const acts: ((folder: InternalFolder) => Promise<unknown>)[] = [
      (folder) => folder.write('Work/Plan.md', 'new'),
      (folder) => folder.move('Work', 'work'),
      (folder) => folder.toTrash('Work', { id: 't', kind: 'folder', name: 'Work', trashedAt: 1 }),
      (folder) => folder.fromTrash('old', spotsAt('Back.md')),
    ]
    const said = async (bytes: MemoryBytes) => {
      const folder = await opened(bytes)
      const paths = (await folder.list()).map((one) => one.path)
      const words = await Promise.all(paths.map((path) => folder.readText(path)))
      return JSON.stringify([paths, words, (await folder.trash()).map((one) => one.id)])
    }
    const start = async () => {
      const bytes = new MemoryBytes()
      let keys = 0
      const folder = await opened(bytes, { key: () => `s${String((keys += 1))}` })
      await folder.write('Gone.md', 'gone')
      await folder.toTrash('Gone.md', { id: 'old', kind: 'note', name: 'Gone.md', trashedAt: 1 })
      await folder.write('Work/Plan.md', 'old')
      return bytes
    }
    for (const act of acts) {
      const before = await said(await start())
      const landed = await start()
      const had = landed.index?.length ?? 0
      await act(await opened(landed))
      const after = await said(landed)
      expect(after).not.toBe(before)
      const line = landed.index?.slice(had) ?? ''
      for (let cut = 0; cut <= line.length; cut += 1) {
        const bytes = await start()
        for (const [key, blob] of landed.blobs) bytes.blobs.set(key, blob)
        bytes.index = `${bytes.index ?? ''}${line.slice(0, cut)}`
        expect([cut, await said(bytes)]).toEqual([cut, cut === line.length ? after : before])
        await (await opened(bytes)).write('Next.md', 'next')
        expect(await (await opened(bytes)).readText('Next.md')).toBe('next')
      }
      let calls = Infinity
      for (let step = 1; step <= calls; step += 1) {
        const bytes = await start()
        let done = 0
        const dying = new Proxy(bytes, {
          get:
            (on, name) =>
            (...args: unknown[]) =>
              (done += 1) >= step
                ? Promise.reject(new Error('the power went'))
                : (Reflect.get(on, name) as (...args: unknown[]) => unknown).apply(on, args),
        })
        await act(await opened(dying)).catch(() => undefined)
        if (done < step) calls = 0
        expect([before, after]).toContain(await said(bytes))
      }
    }
  })
  test('a line that is damaged with later ones behind it, or a later build wrote, is told of, and nothing is written over it', async () => {
    const bytes = new MemoryBytes()
    const folder = await opened(bytes)
    for (const name of ['A.md', 'B.md', 'C.md']) await folder.write(name, name)
    const held = (bytes.index = bytes.index?.replace('"B.md"', '"b.md"') ?? null)
    const again = await opened(bytes)
    expect(again.now.kind).toBe('unreadable')
    await expect(again.write('D.md', 'd')).rejects.toThrow('an index this build can read')
    brokeAsMeant('a kept space has an index this build can read')
    expect(bytes.index).toBe(held)
    bytes.index = '{"index":3,"gen":1,"paths":{}}\n'
    const later = await opened(bytes)
    expect(later.now.kind).toBe('unreadable')
    await expect(later.write('D.md', 'd')).rejects.toThrow('cannot be read')
    expect(bytes.index).toContain('"index":3')
  })
  test('a save writes what it changed, however many files the folder holds, and its index does not grow without end', async () => {
    const saved = async (count: number) => {
      const bytes = new MemoryBytes()
      const folder = await opened(bytes)
      const coming = Array.from({ length: count }, (_, at) => ({
        rest: `Folder/Note ${String(at)}.md`,
        take: () => Promise.resolve({ bytes: new Uint8Array(1) }),
      }))
      await folder.bring('', coming)
      const land = bytes.land.bind(bytes)
      const lines: number[] = []
      bytes.land = (line, ...rest) => {
        lines.push(line.length)
        return land(line, ...rest)
      }
      for (let at = 0; at < 600; at += 1) await folder.write('Folder/Note 7.md', 'words')
      await folder.list()
      return { lines, held: bytes.index?.length ?? 0 }
    }
    const [few, many] = [await saved(50), await saved(10_000)]
    expect(Math.max(...many.lines)).toBeLessThan(300)
    expect(few.lines.filter((one) => one > 300).length).toBe(1)
    expect(few.held).toBeLessThan(100_000)
  })
  test('a line another window left half written while a grown index waits to be written anew is not written on', async () => {
    const bytes = new MemoryBytes()
    let turns = 0
    const folder = await opened(bytes, {
      exclusive: (_name, then) => {
        turns += 1
        if (turns === 3) bytes.index = `${bytes.index ?? ''}{"index":2,"gen":3,"pa`
        return then()
      },
    })
    await folder.write('Plan.md', 'plan')
    const take = () => Promise.resolve({ bytes: new Uint8Array(1) })
    await folder.bring(
      'Many',
      Array.from({ length: 1000 }, (_, at) => ({ rest: `/${String(at)}.md`, take })),
    )
    await folder.write('Mine.md', 'mine')
    expect(turns).toBeGreaterThan(3)
    expect(await (await opened(bytes)).readText('Mine.md')).toBe('mine')
  })
  describe('the two files an earlier build kept its index in', () => {
    const slot = (gen: number, ...names: string[]) => {
      const entry = (name: string) => [name, { key: `${name}.${String(gen)}`, made: 1, modified: 1, size: 1 }]
      const paths = Object.fromEntries(names.map(entry)) as unknown
      return JSON.stringify({ index: 1, gen, paths, trash: [], end: gen }).padEnd(200_000)
    }
    const listed = async (bytes: MemoryBytes) => (await (await opened(bytes)).list()).map((one) => one.path)
    test('stay as they are until the first change, and then go, the newer last, wherever the power is cut', async () => {
      for (const slots of [
        [slot(3, 'Old.md'), slot(4, 'New.md')],
        [slot(4, 'New.md'), slot(3, 'Old.md')],
        [null, slot(4, 'New.md')],
      ]) {
        for (const steps of [0, 1, 2]) {
          const bytes = new MemoryBytes()
          bytes.slots.splice(0, 2, ...slots)
          bytes.blobs.set('New.md.4', new Uint8Array(1))
          expect(await listed(bytes)).toEqual(['New.md'])
          expect([bytes.index, bytes.slots]).toEqual([null, slots])
          const folder = await opened(bytes)
          const drop = bytes.drop.bind(bytes)
          let done = 0
          bytes.drop = (at) => ((done += 1) > steps ? Promise.reject(new Error('the power went')) : drop(at))
          const moved = folder.move('New.md', 'Named.md')
          await (steps < 2 ? expect(moved).rejects.toThrow('the power went') : moved)
          bytes.drop = drop
          if (steps < 2) expect(bytes.slots).toContain(slot(4, 'New.md'))
          else expect(bytes.slots).toEqual([null, null])
          expect(await listed(bytes)).toEqual(['Named.md'])
          await (await opened(bytes)).write('A.md', 'a')
          expect(bytes.slots).toEqual([null, null])
          expect(await listed(bytes)).toEqual(['A.md', 'Named.md'])
        }
      }
    })
    test('are written as they were while an older Orden may still have a record, and one form alone holds the space', async () => {
      const bytes = new MemoryBytes()
      bytes.slots.splice(0, 2, slot(3, 'Old.md'), slot(4, 'Gone.md', 'New.md'))
      for (const key of ['Gone.md.4', 'New.md.4']) bytes.blobs.set(key, new Uint8Array(1))
      let goes = false
      const world = { formerGoes: () => Promise.resolve(goes) }
      const turns = [
        async (folder: InternalFolder) => {
          await folder.write('New.md', 'one')
          await folder.remove('Gone.md')
        },
        (folder: InternalFolder) => folder.move('New.md', 'Named.md'),
      ]
      for (const act of turns) {
        await act(await opened(bytes, world))
        expect([bytes.index, bytes.slots[0]]).toEqual([null, slot(3, 'Old.md')])
        const said = JSON.parse(bytes.slots[1] ?? '') as { index: number; gen: number; end: number }
        expect([said.index, said.end]).toEqual([1, said.gen])
      }
      goes = true
      await (await opened(bytes, world)).write('Then.md', 'two')
      expect(bytes.slots).toEqual([null, null])
      expect([await listed(bytes), bytes.blobs.size]).toEqual([['Named.md', 'Then.md'], 2])
      bytes.slots[0] = slot(1, 'Theirs.md')
      goes = false
      const drop = bytes.drop.bind(bytes)
      bytes.drop = () => Promise.reject(new Error('the power went'))
      await expect((await opened(bytes, world)).remove('Then.md')).rejects.toThrow('the power went')
      bytes.drop = drop
      expect(bytes.index).not.toBeNull()
      expect(await listed(bytes)).toEqual(['Named.md', 'Theirs.md'])
      await (await opened(bytes, world)).remove('Theirs.md')
      expect([bytes.index, await listed(bytes)]).toEqual([null, ['Named.md']])
    })
    test('written by an older Orden since are taken in once, with a new mark for the folder, and what they cover goes to its trash', async () => {
      const bytes = new MemoryBytes()
      const folder = await opened(bytes)
      await folder.write('Mine.md', 'mine')
      await folder.write('Both.md', 'here')
      await folder.write('Same.pdf', new Uint8Array([7, 8]))
      await folder.write('Lost.md', 'only here')
      const before = await folder.identity()
      bytes.blobs.set('Both.md.1', new TextEncoder().encode('there'))
      bytes.blobs.set('Same.pdf.1', new Uint8Array([7, 8]))
      bytes.slots[0] = slot(1, 'Both.md', 'Lost.md', 'Same.pdf', 'Theirs.md')
      const again = await opened(bytes)
      expect((await again.list()).map((one) => one.path)).toEqual([
        'Both.md',
        'Lost.md',
        'Mine.md',
        'Same.pdf',
        'Theirs.md',
      ])
      expect(await again.readText('Both.md')).toBe('there')
      expect(await again.identity()).not.toBe(before)
      expect(bytes.slots).toEqual([null, null])
      expect(await again.readText('Lost.md')).toBe('only here')
      await again.remove('Theirs.md')
      const last = await opened(bytes)
      const trash = await last.trash()
      expect(trash.map((one) => one.from)).toEqual(['Both.md'])
      await last.fromTrash(trash[0]?.id ?? '', spotsAt('Both 2.md'))
      expect(await last.readText('Both 2.md')).toBe('here')
      await last.remove('Both 2.md')
      expect(await listed(bytes)).toEqual(['Both.md', 'Lost.md', 'Mine.md', 'Same.pdf'])
      expect([...bytes.blobs.keys()].filter((key) => key.endsWith('.pdf.1') || key.endsWith('.pdf'))).toEqual([
        'Same.pdf.1',
      ])
      bytes.slots[0] = '{"index":1,"gen":1,"pa'
      expect(await listed(bytes)).toEqual(['Both.md', 'Lost.md', 'Mine.md', 'Same.pdf'])
    })
    test('written by an older Orden since, naming a file that is gone: the first change is made on ours, and none is undone', async () => {
      const acts: [(folder: InternalFolder) => Promise<unknown>, [string, string | null][]][] = [
        [(folder) => folder.remove('Lost.md'), []],
        [(folder) => folder.move('Lost.md', 'Named.md'), [['Named.md', 'ours']]],
        [(folder) => folder.write('Lost.md', 'new'), [['Lost.md', 'new']]],
        [(folder) => folder.write('Lost.md', 'new', () => Promise.resolve(false)), [['Lost.md', 'ours']]],
      ]
      for (const [act, left] of acts) {
        const bytes = new MemoryBytes()
        await (await opened(bytes, { key: () => 'first' })).write('Lost.md', 'ours')
        bytes.slots[0] = slot(1, 'Lost.md')
        const again = await opened(bytes)
        await act(again)
        await again.write('Then.md', 'then')
        const last = await opened(bytes)
        const read = (await last.list()).map(async ({ path }) => [path, await last.readText(path)])
        expect(await Promise.all(read)).toEqual([...left, ['Then.md', 'then']])
        expect(await last.trash()).toEqual([])
      }
    })
    test('written by an older Orden since, with a folder where a file of ours is or the other way round: the folder stays', async () => {
      const bytes = new MemoryBytes()
      const folder = await opened(bytes)
      await folder.write('Plan', 'ours')
      await folder.write('Work/In.md', 'in')
      const read = bytes.read.bind(bytes)
      bytes.read = (key, piece) => (key ? read(key, piece) : Promise.reject(new Error('a folder is no file')))
      const file = { key: 'theirs', made: 1, modified: 1, size: 1 }
      const paths = { Plan: { ...file, key: null }, 'Plan/Inner.md': { ...file, key: 'inner' }, Work: file }
      bytes.slots[0] = JSON.stringify({ index: 1, gen: 1, paths, trash: [], end: 1 })
      const again = await opened(bytes)
      await again.write('Plan', 'not wanted', () => Promise.resolve(false))
      await again.write('Then.md', 'then')
      const last = await opened(bytes)
      expect((await last.list()).map((one) => [one.path, !one.entry.key])).toEqual([
        ['Plan', true],
        ['Plan/Inner.md', false],
        ['Then.md', false],
        ['Work', true],
        ['Work/In.md', false],
      ])
      expect((await last.trash()).map((one) => one.from).sort()).toEqual(['Plan', 'Work'])
    })
  })
  test('a slot that is never as it was read ends the write, and leaves no file of it', async () => {
    const bytes = new MemoryBytes()
    const folder = await opened(bytes)
    await folder.write('Plan.md', 'one')
    bytes.land = () => Promise.resolve(false)
    await expect(folder.write('Plan.md', 'two')).rejects.toThrow('changes each time it is written')
    expect(bytes.blobs.size).toBe(1)
  })
  test('an index that landed though its write said it failed names a file that is there', async () => {
    const bytes = new MemoryBytes()
    const folder = await opened(bytes)
    await folder.write('Plan.md', 'one')
    const land = bytes.land.bind(bytes)
    bytes.land = async (...args) => {
      await land(...args)
      throw new Error('no answer')
    }
    await expect(folder.write('Plan.md', 'two')).rejects.toThrow('no answer')
    expect(await (await opened(bytes)).readText('Plan.md')).toBe('two')
  })
  test('a read under way while its file is written anew, here or in another window, reads the new bytes', async () => {
    let meanwhile: (() => Promise<unknown>) | null = null
    class Slow extends MemoryBytes {
      override async read(key: string) {
        const now = meanwhile
        meanwhile = null
        await now?.()
        return super.read(key)
      }
    }
    const bytes = new Slow()
    const windows = sharedWindows(true)
    const one = await InternalFolder.open('one', bytes, world(windows.world()))
    await one.write('Plan.md', 'old')
    const two = await InternalFolder.open('one', bytes, world(windows.world()))
    for (const writer of [one, two]) {
      meanwhile = () => writer.write('Plan.md', `new ${String(writer === one)}`)
      expect(new TextDecoder().decode((await one.read('Plan.md')) ?? undefined)).toBe(`new ${String(writer === one)}`)
    }
  })
  test('takes the times a file is handed, and keeps them when opened again', async () => {
    const bytes = new MemoryBytes()
    const folder = await opened(bytes)
    await folder.write('Old.md', 'one')
    await folder.write('Old.md', 'two')
    await folder.stamp('old.md', 1_600_000_000_000, 1_500_000_000_000)
    expect(await folder.at('Old.md')).toMatchObject({ modified: 1_600_000_000_000, made: 1_500_000_000_000 })
    const again = await opened(bytes)
    expect(await again.at('Old.md')).toMatchObject({ modified: 1_600_000_000_000, made: 1_500_000_000_000 })
    await expect(folder.stamp('Gone.md', 1)).rejects.toThrow('no file at Gone.md')
  })
  test('writes that wait for the one before them land as one, each whole; one that cannot be made fails alone, and one over words that went is refused', async () => {
    const bytes = new MemoryBytes()
    const folder = await opened(bytes)
    await folder.mkdir('Held')
    const plan = await folder.write('Plan.md', 'plan')
    const land = bytes.land.bind(bytes)
    let open = (): void => undefined
    const gate = new Promise<void>((done) => (open = done))
    let landings = 0
    bytes.land = async (...line) => {
      landings += 1
      await gate
      return land(...line)
    }
    const first = folder.write('First.md', 'first')
    await vi.waitFor(() => expect(landings).toBe(1))
    const names = Array.from({ length: 50 }, (_, at) => `Note ${String(at)}.md`)
    const others = names.map((name) => folder.write(name, name))
    const twice = [folder.write('Plan.md', 'one', plan?.modified), folder.write('Plan.md', 'two', plan?.modified)]
    const above = async () => folder.atNow('New') !== null
    const under = [folder.write('New/a.md', 'a'), folder.write('New/b.md', 'b', above)]
    const refused = expect(folder.write('Held', 'words')).rejects.toThrow('is a folder')
    open()
    await Promise.all([first, ...others, ...twice, ...under, refused])
    expect(landings).toBe(2)
    const after = await opened(bytes)
    for (const name of names) expect(await after.readText(name)).toBe(name)
    expect([await after.readText('Plan.md'), await twice[1]]).toEqual(['one', null])
    expect(await after.readText('New/b.md')).toBe('b')
    expect(bytes.blobs.size).toBe(names.length + 4)
  })
  test('moves, deletions and returns asked for together land as one, and one that cannot be made fails alone (lxorb/orden-issues#3244)', async () => {
    const bytes = new MemoryBytes()
    const folder = await opened(bytes)
    const names = Array.from({ length: 50 }, (_, at) => `Note ${String(at)}.md`)
    for (const name of [...names, 'Taken.md', 'Said.md', 'Mine.md']) await folder.write(name, name)
    const land = bytes.land.bind(bytes)
    let landings = 0
    bytes.land = (...line) => {
      landings += 1
      return land(...line)
    }
    const once = async (act: (name: string) => Promise<unknown>, ...beside: Promise<unknown>[]) => {
      landings = 0
      await Promise.all([...names.map(act), ...beside])
      expect(landings).toBe(1)
    }
    const item = (name: string) => ({ id: name, kind: 'note', name, trashedAt: 1 })
    const words = (name: string, said: string) => async (there: { key: string | null } | null) =>
      (await bytes.readText(there?.key ?? '')) === said && name !== ''
    await once(
      (name) => folder.move(name, `Into/${name}`),
      expect(folder.move('Mine.md', 'Taken.md')).rejects.toThrow('already'),
    )
    expect((await folder.list()).filter(({ path }) => path.startsWith('Into/'))).toHaveLength(names.length)
    const stale = folder.toTrash('Said.md', item('Said.md'), [], words('Said.md', 'something else'))
    await once(
      (name) => folder.toTrash(`Into/${name}`, item(name), [], words(name, name)),
      expect(stale).resolves.toBe(false),
    )
    expect([(await folder.trash()).length, await folder.readText('Said.md')]).toEqual([names.length, 'Said.md'])
    await once(
      (name) => folder.fromTrash(name, spotsAt(name)),
      expect(folder.fromTrash('Said.md', spotsAt('Said 2.md'))).rejects.toThrow('nothing to restore'),
    )
    const after = await opened(bytes)
    for (const name of [...names, 'Taken.md', 'Said.md', 'Mine.md']) expect(await after.readText(name)).toBe(name)
    expect([await after.trash(), after.atNow('Into')?.key]).toEqual([[], null])
  })
  test('a folder that is handed over ends the write under way and takes no change after it', async () => {
    const bytes = new MemoryBytes()
    const folder = await opened(bytes)
    const writing = folder.write('Plan.md', 'one')
    await folder.retire()
    expect(await (await opened(bytes)).readText('Plan.md')).toBe('one')
    await writing
    await expect(folder.write('Plan.md', 'two')).rejects.toThrow('has moved or gone')
    expect(await (await opened(bytes)).readText('Plan.md')).toBe('one')
  })
  test('a write that lands while its note is renamed goes into the renamed note and leaves no second name on it', async () => {
    let release = (): void => undefined
    const held = new Promise<void>((done) => (release = done))
    class Slow extends MemoryBytes {
      override async rewrite(from: string, key: string, text: string) {
        await held
        return super.rewrite(from, key, text)
      }
    }
    const folder = await opened(new Slow())
    await folder.write('A.md', 'one')
    const both = [folder.write('A.md', 'two'), folder.move('A.md', 'B.md')]
    release()
    await Promise.all(both)
    expect(await folder.at('A.md')).toBeNull()
    expect(await folder.readText('B.md')).toBe('two')
    expect((await folder.list()).map((one) => one.path)).toEqual(['B.md'])
  })
  test('moves a folder named in another Unicode spelling with everything inside it', async () => {
    const folder = await opened()
    await folder.write('Caf\u00e9/Menu.md', 'soup')
    await folder.move('Cafe\u0301', 'Bistro')
    expect(await folder.readText('Bistro/Menu.md')).toBe('soup')
    expect(await folder.at('BistroMenu.md')).toBeNull()
  })
  test('moves a folder by its index alone: every key stays and no byte is written', async () => {
    const bytes = new MemoryBytes()
    const folder = await opened(bytes)
    await folder.write('Work/Plan.md', 'ship it')
    await folder.write('Work/Deep/Eggs.md', 'eggs')
    const written = bytes.writes
    await folder.move('Work', 'Done/Work')
    expect(bytes.writes).toBe(written)
    expect((await folder.at('Done/Work/Plan.md'))?.key).toBe('k1.md')
    expect((await folder.at('Done/Work/Deep/Eggs.md'))?.key).toBe('k2.md')
    expect(await folder.at('Work/Plan.md')).toBeNull()
    expect(await folder.readText('Done/Work/Deep/Eggs.md')).toBe('eggs')
  })
  test('spells a name in another case where the disk takes the two for one', async () => {
    const folder = await opened()
    await folder.write('B.md', 'b')
    await folder.move('B.md', 'b.md')
    expect((await folder.list()).map((one) => one.path)).toEqual(['b.md'])
  })
  test('what is asked for together ends as it does one after another (lxorb/orden-issues#3244)', async () => {
    const bytes = new MemoryBytes()
    const folder = await opened(bytes)
    await folder.mkdir('Away')
    await folder.mkdir('Gone')
    await folder.write('Mine.md', 'mine')
    const unread = { rest: '', take: () => Promise.reject(new Error('cannot be read')) }
    const inGone = async () => folder.atNow('Gone') !== null
    const asked = [
      folder.move('Away', 'There'),
      folder.write('Away', 'words'),
      folder.removeFolder('Gone', { '': 1 }),
      folder.write('Gone/New.md', 'new', inGone),
      expect(folder.bring('Brought.md', [unread], ['Mine.md'])).rejects.toThrow('cannot be read'),
      folder.move('Mine.md', 'Kept.md'),
      folder.write('Twice.md', 'one'),
      folder.write('Twice.md', 'two'),
    ]
    await Promise.all(asked)
    const all = await folder.list()
    expect(all.map(({ path }) => path)).toEqual(['Away', 'Kept.md', 'There', 'Twice.md'])
    for (const [path, words] of Object.entries({ Away: 'words', 'Kept.md': 'mine', 'Twice.md': 'two' }))
      expect(await folder.readText(path)).toBe(words)
    expect([...bytes.blobs.keys()].sort()).toEqual(all.flatMap(({ entry }) => entry.key ?? []).sort())
  })
  test('lands nothing while bytes nobody wants any more are still being written, and leaves none of them (lxorb/orden-issues#3244)', async () => {
    const bytes = new MemoryBytes()
    const folder = await opened(bytes)
    await folder.mkdir('Gone')
    const [land, write] = [bytes.land.bind(bytes), bytes.write.bind(bytes)]
    let open = (): void => undefined
    const gate = new Promise<void>((done) => (open = done))
    let landings = 0
    bytes.land = (...line) => {
      landings += 1
      return land(...line)
    }
    bytes.write = async (...one) => {
      await gate
      await write(...one)
    }
    const asks: boolean[] = []
    const inGone = async () => asks.push(folder.atNow('Gone') !== null) > 0 && asks.at(-1) === true
    const both = Promise.all([folder.removeFolder('Gone', { '': 1 }), folder.write('Gone/New.md', 'new', inGone)])
    await vi.waitFor(() => expect(asks).toEqual([true, false]))
    expect(landings).toBe(0)
    open()
    await both
    expect([landings, bytes.blobs.size]).toEqual([1, 0])
  })
  test('a folder made and removed in one landing takes nothing written into it (lxorb/orden-issues#3244)', async () => {
    const folder = await opened(new MemoryBytes())
    const [, , , wrote] = await Promise.all([
      folder.mkdir('Brief'),
      folder.write('Other.md', 'other'),
      folder.removeFolder('Brief', { '': 1 }),
      folder.write('Brief/New.md', 'new', async () => folder.atNow('Brief') !== null),
    ])
    expect(wrote).toBeNull()
    expect((await folder.list()).map(({ path }) => path)).toEqual(['Other.md'])
  })
  test('reads its index back as it was written, and the newer slot where one was cut short', async () => {
    const bytes = new MemoryBytes()
    const first = await opened(bytes)
    await first.write('Plan.md', 'ship it')
    await first.mkdir('Empty')
    await first.move('Plan.md', 'Ship.md')
    const again = await opened(bytes)
    expect((await again.list()).map((one) => [one.path, one.entry.key])).toEqual([
      ['Empty', null],
      ['Ship.md', 'k1.md'],
    ])
    bytes.slots[1] = '{"index":1,"gen":4,"pa'
    const after = await opened(bytes)
    expect((await after.at('Ship.md'))?.key).toBe('k1.md')
  })
  test('takes a thing into its trash with what goes with it, and puts it back under its keys', async () => {
    const bytes = new MemoryBytes()
    const folder = await opened(bytes)
    await folder.write('Paper.pdf', new Uint8Array([9]))
    await folder.write('Paper.pdf.highlights.json', '[]')
    const item = { id: 'internal-1', kind: 'note', name: 'Paper.pdf', trashedAt: 5 }
    const heard: string[] = []
    folder.heard((changes) => heard.push(...changes.map(({ kind, path }) => `${kind} ${path}`)))
    expect(await folder.toTrash('Paper.pdf', item, ['.highlights.json'])).toBe(true)
    expect(await folder.list()).toEqual([])
    expect(bytes.blobs.has('k1.pdf')).toBe(true)
    await folder.write('Taken.pdf.highlights.json', 'theirs')
    heard.splice(2)
    const spots = (counter: number) => ({
      path: ['Taken.pdf', 'Back/Paper 2.pdf'][counter - 1] ?? 'Late.pdf',
      clear: [],
    })
    expect(await folder.fromTrash('internal-1', spots)).toBe('Back/Paper 2.pdf')
    expect(await folder.readText('Taken.pdf.highlights.json')).toBe('theirs')
    expect(heard).toEqual([
      'removed Paper.pdf',
      'removed Paper.pdf.highlights.json',
      'created Back',
      'created Back/Paper 2.pdf',
      'created Back/Paper 2.pdf.highlights.json',
    ])
    expect((await folder.at('Back/Paper 2.pdf'))?.key).toBe('k1.pdf')
    expect((await folder.at('Back/Paper 2.pdf.highlights.json'))?.key).toBe('k2.json')
    expect(await folder.trash()).toEqual([])
    await folder.toTrash('Back', { ...item, id: 'internal-2', kind: 'folder', name: 'Back' })
    await folder.purge('internal-2')
    await folder.remove('Taken.pdf.highlights.json')
    expect(bytes.blobs.size).toBe(0)
  })
  test('puts a note whose bytes cannot take new words into its trash by name, and writes them beside it', async () => {
    const bytes = new MemoryBytes()
    const folder = await opened(bytes)
    const latin = new Uint8Array([0x43, 0x61, 0x66, 0xe9])
    await folder.write('Work/Old.md', latin)
    await folder.write('Work/Old.md', 'words')
    const again = await opened(bytes)
    expect(await again.readText('Work/Old.md')).toBe('words')
    const [binned] = await again.trash()
    expect(binned).toMatchObject({ name: 'Old.md', from: 'Work/Old.md' })
    await again.fromTrash(binned?.id ?? '', spotsAt('Work/Old 2.md'))
    expect(await again.read('Work/Old 2.md')).toEqual(latin)
    expect(await again.readText('Work/Old.md')).toBe('words')
  })
  test('says every change exactly, as a watcher that is never wrong would', async () => {
    const folder = await opened()
    const heard: unknown[] = []
    folder.heard((changes) => heard.push(...changes))
    await folder.write('Plan.md', 'one')
    await folder.write('Plan.md', 'two')
    await folder.move('Plan.md', 'Ship.md')
    await folder.remove('Ship.md')
    expect(heard).toEqual([
      { kind: 'created', path: 'Plan.md', dir: false, size: 3, mtime: 1001, id: 'k1.md' },
      { kind: 'modified', path: 'Plan.md', dir: false, size: 3, mtime: 1002, id: 'k1.md' },
      {
        kind: 'renamed',
        from: 'Plan.md',
        path: 'Ship.md',
        dir: false,
        size: 3,
        mtime: 1002,
        id: 'k1.md',
      },
      { kind: 'removed', path: 'Ship.md', dir: false, id: 'k1.md' },
    ])
  })
  test('two windows on one folder each see what the other did', async () => {
    const bytes = new MemoryBytes()
    const windows = sharedWindows()
    const one = await opened(bytes, windows.world())
    const two = await opened(bytes, windows.world())
    const heard: string[] = []
    two.heard((changes) => heard.push(...changes.map((change) => change.kind)))
    await one.write('Plan.md', 'ship it')
    await windows.settled()
    expect((await two.at('Plan.md'))?.key).toBe('k1.md')
    await two.move('Plan.md', 'Ship.md')
    await windows.settled()
    expect(await one.at('Plan.md')).toBeNull()
    expect((await one.at('Ship.md'))?.key).toBe('k1.md')
    await one.write('More.md', 'more')
    expect((await opened(bytes)).atNow('Ship.md')).not.toBeNull()
    expect(heard).toContain('created')
  })
  test('a window whose index will not read for a moment hears what another window did once it reads', async () => {
    const bytes = new MemoryBytes()
    const windows = sharedWindows()
    const one = await opened(bytes, windows.world())
    const two = await opened(bytes, windows.world())
    const heard: string[] = []
    two.heard((changes) => heard.push(...changes.map((change) => change.path)))
    bytes.locked.add(1)
    await one.write('Plan.md', 'ship it')
    await windows.settled()
    expect(heard).toEqual([])
    bytes.locked.clear()
    expect((await two.list()).map((named) => named.path)).toEqual(['Plan.md'])
    expect(heard).toEqual(['Plan.md'])
  })
  test('a window that hears of a change while it still reads the one before reads that change too', async () => {
    const bytes = new MemoryBytes()
    const windows = sharedWindows()
    const one = await opened(bytes, windows.world())
    const slow = Object.create(bytes) as MemoryBytes
    const two = await opened(slow, windows.world())
    const read = slow.log.bind(slow)
    const answers: (() => void)[] = []
    slow.log = async () => {
      const slot = await read()
      await new Promise<void>((done) => answers.push(done))
      return slot
    }
    await one.write('Plan.md', 'first')
    await one.write('Goals.md', 'second')
    const listed = vi.fn()
    void two.list().then((list) => {
      listed(list.map((named) => named.path))
    })
    await vi.waitFor(() => {
      answers.shift()?.()
      expect(listed).toHaveBeenCalledWith(['Goals.md', 'Plan.md'])
    })
  })
  test('a window that is asked for its list while another one writes on and on answers before that ends', async () => {
    const bytes = new MemoryBytes()
    const windows = sharedWindows()
    const one = await opened(bytes, windows.world())
    const slow = Object.create(bytes) as MemoryBytes
    const two = await opened(slow, windows.world())
    const read = slow.log.bind(slow)
    let written = 0
    slow.log = async () => {
      const slot = await read()
      if (written < 50) await one.write(`${String((written += 1))}.md`, 'x')
      return slot
    }
    await one.write('Plan.md', 'first')
    expect((await two.list()).map((named) => named.path)).toContain('Plan.md')
    expect(written).toBeLessThan(50)
    await vi.waitFor(async () => expect(await two.list()).toHaveLength(51))
  })
  test('a window that takes its turn before word of the last change reaches it reads and tells that change first', async () => {
    const bytes = new MemoryBytes()
    const windows = sharedWindows(true)
    const one = await opened(bytes, windows.world())
    const two = await opened(bytes, windows.world())
    const heard: string[] = []
    two.heard((changes) => heard.push(...changes.map((change) => change.path)))
    await one.write('Plan.md', 'from one')
    const land = bytes.land.bind(bytes)
    bytes.land = async (...slot) => {
      await windows.settled()
      return land(...slot)
    }
    await two.write('Goals.md', 'from two')
    expect(heard).toEqual(['Plan.md', 'Goals.md'])
    const after = await opened(bytes)
    expect(after.atNow('Plan.md')).not.toBeNull()
    expect(after.atNow('Goals.md')).not.toBeNull()
  })
  test('a write from a window that has not yet heard of a remove or a rename is kept, under the name it was given', async () => {
    const bytes = new MemoryBytes()
    const windows = sharedWindows(true)
    const one = await opened(bytes, windows.world())
    const two = await opened(bytes, windows.world())
    await one.write('Gone.md', 'one')
    await one.write('Moved.md', 'one')
    await two.remove('Gone.md')
    await two.move('Moved.md', 'Here.md')
    await one.write('Gone.md', 'two')
    await one.write('Moved.md', 'two')
    const after = await opened(bytes)
    expect(await after.readText('Gone.md')).toBe('two')
    expect(await after.readText('Moved.md')).toBe('two')
    expect(await after.readText('Here.md')).toBe('one')
    expect((await after.list()).map((named) => named.path)).toEqual(['Gone.md', 'Here.md', 'Moved.md'])
  })
})
