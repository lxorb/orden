import { ChangedSince } from '@orden/contracts'
import { describe, expect, test, vi } from 'vitest'
import { type InternalBytes, InternalFolder, type InternalWorld } from './folder'
import { MemoryBytes, sharedWindows } from './memory'

function world(over: Partial<InternalWorld> = {}): InternalWorld {
  let keys = 0
  let clock = 1000
  return {
    now: () => (clock += 1),
    key: () => `k${String((keys += 1))}`,
    foldsCase: true,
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
  test('keeps a file under a key, with the folders above it', async () => {
    const bytes = new MemoryBytes()
    const folder = await opened(bytes)
    await folder.write('Work/Plan.md', 'ship it')
    const plan = await folder.at('Work/Plan.md')
    expect(plan?.key).toBe('k1.md')
    expect((await folder.at('Work'))?.key).toBeNull()
    expect(await folder.readText('work/plan.md')).toBe('ship it')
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
    const land = bytes.writeSlot.bind(bytes)
    let release = (): void => undefined
    const held = new Promise<void>((done) => (release = done))
    let reads = 0
    bytes.slot = async (at) => {
      const said = await read(at)
      if ((reads += 1) <= 2) await held
      return said
    }
    const looking = folder.list()
    bytes.writeSlot = async (...args) => {
      release()
      await looking
      return land(...args)
    }
    await folder.write('Plan.md', 'new')
    expect(await folder.readText('Plan.md')).toBe('new')
    expect(await (await opened(bytes)).readText('Plan.md')).toBe('new')
  })
  test('a slot read half new and half old is torn, so the other one counts', async () => {
    const bytes = new MemoryBytes()
    const folder = await opened(bytes)
    for (const name of ['A.md', 'B.md', 'C.md']) await folder.write(name, name)
    bytes.slots.splice(0, 2, ...bytes.slots.map((slot) => slot?.replace('"end":3', '"end":1') ?? null))
    expect((await (await opened(bytes)).list()).map((one) => one.path)).toEqual(['A.md', 'B.md'])
  })
  test('a slot that is never as it was read ends the write, and leaves no file of it', async () => {
    const bytes = new MemoryBytes()
    const folder = await opened(bytes)
    await folder.write('Plan.md', 'one')
    bytes.writeSlot = () => Promise.resolve(false)
    await expect(folder.write('Plan.md', 'two')).rejects.toThrow('changes each time it is written')
    expect(bytes.blobs.size).toBe(1)
  })
  test('files taken in are not said to be saved when the list had to be read again before the save', async () => {
    const bytes = new MemoryBytes()
    const folder = await opened(bytes)
    await folder.adopt('Plan.md', new TextEncoder().encode('one'))
    const land = bytes.writeSlot.bind(bytes)
    bytes.writeSlot = () => {
      bytes.writeSlot = land
      return Promise.resolve(false)
    }
    await expect(folder.save()).rejects.toThrow(ChangedSince)
    const again = await opened(bytes)
    await again.write('Gone.md', 'one')
    bytes.blobs.clear()
    await again.adopt('Plan.md', new TextEncoder().encode('one'))
    await again.read('Gone.md').catch(() => null)
    await expect(again.save()).rejects.toThrow(ChangedSince)
  })
  test('an index that landed though its write said it failed names a file that is there', async () => {
    const bytes = new MemoryBytes()
    const folder = await opened(bytes)
    await folder.write('Plan.md', 'one')
    const land = bytes.writeSlot.bind(bytes)
    bytes.writeSlot = async (...args) => {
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
  test('refuses a move onto something, into itself, or of nothing', async () => {
    const folder = await opened()
    await folder.write('A/x.md', 'x')
    await folder.write('B.md', 'b')
    await expect(folder.move('A', 'A/In')).rejects.toThrow('into itself')
    await expect(folder.move('B.md', 'A/x.md')).rejects.toThrow('already')
    await expect(folder.move('Nope.md', 'Yes.md')).rejects.toThrow('nothing')
    await folder.move('B.md', 'b.md')
    expect((await folder.list()).map((one) => one.path)).toEqual(['A', 'A/x.md', 'b.md'])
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
  test('deletes a path with everything under it, and the bytes after the index', async () => {
    const bytes = new MemoryBytes()
    const folder = await opened(bytes)
    await folder.write('Work/Plan.md', 'ship it')
    await folder.write('Work/x.png', new Uint8Array([1, 2]))
    await folder.remove('Work')
    expect(await folder.list()).toEqual([])
    expect(bytes.blobs.size).toBe(0)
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
    await expect(folder.fromTrash('internal-1', 'Taken.pdf')).rejects.toThrow('already')
    expect(await folder.readText('Taken.pdf.highlights.json')).toBe('theirs')
    await folder.remove('Taken.pdf.highlights.json')
    heard.splice(2)
    await folder.fromTrash('internal-1', 'Back/Paper 2.pdf')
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
    await again.fromTrash(binned?.id ?? '', 'Work/Old 2.md')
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
    const slow = Object.assign(new MemoryBytes(), { blobs: bytes.blobs, slots: bytes.slots })
    const two = await opened(slow, windows.world())
    const read = slow.slot.bind(slow)
    const answers: (() => void)[] = []
    slow.slot = async (at) => {
      const slot = await read(at)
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
    const slow = Object.assign(new MemoryBytes(), { blobs: bytes.blobs, slots: bytes.slots })
    const two = await opened(slow, windows.world())
    const read = slow.slot.bind(slow)
    let written = 0
    slow.slot = async (at) => {
      const slot = await read(at)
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
    const land = bytes.writeSlot.bind(bytes)
    bytes.writeSlot = async (...slot) => {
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
  test('an overwrite is in the index with its time and size once the write resolves, so a crash after it loses neither', async () => {
    const bytes = new MemoryBytes()
    const folder = await opened(bytes)
    await folder.write('Plan.md', 'one')
    await folder.write('Plan.md', 'three')
    expect((await opened(bytes)).atNow('Plan.md')).toMatchObject({ size: 5, modified: 1002 })
  })
})
