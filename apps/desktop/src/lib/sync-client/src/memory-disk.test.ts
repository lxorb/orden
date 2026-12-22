import { describe, expect, test } from 'vitest'
import { MemoryDisk } from './memory-disk'

describe('the memory disk refuses what a real disk refuses (lxorb/orden-issues#2043)', () => {
  test('on a Mac or Windows, names that differ only in case are one file or folder', async () => {
    const disk = new MemoryDisk('mac')
    await disk.typed('/r/Work/a.md', 'a')
    await disk.typed('/r/work/b.md', 'b')
    expect([...disk.files.keys()].sort()).toEqual(['/r/Work/a.md', '/r/Work/b.md'])
    await disk.move('/r/Work', '/r/work')
    expect([...disk.files.keys()].sort()).toEqual(['/r/work/a.md', '/r/work/b.md'])
    await expect(disk.move('/r/work/a.md', '/r/work/B.md')).rejects.toThrow()
    expect(await disk.read('/r/WORK/A.md')).toBe('a')
  })
  test('on Linux, names that differ only in case are two', async () => {
    const disk = new MemoryDisk('other')
    await disk.typed('/r/Work/a.md', 'a')
    await disk.typed('/r/work/a.md', 'b')
    expect(await disk.read('/r/Work/a.md')).toBe('a')
    expect(await disk.exists('/r/WORK')).toBe(false)
  })
  test('a folder is not made where a file is, nor a file where a folder is', async () => {
    const disk = new MemoryDisk('other')
    await disk.typed('/r/Old', 'a note')
    await expect(disk.mkdir('/r/Old/Plan')).rejects.toThrow()
    await expect(disk.typed('/r/Old/Plan.md', 'x')).rejects.toThrow()
    await disk.mkdir('/r/New')
    await expect(disk.typed('/r/New', 'x')).rejects.toThrow()
  })
  test('on Windows, names Windows forbids are refused', async () => {
    const disk = new MemoryDisk('windows')
    for (const name of ['a:b.md', 'CON.md', 'end.', 'end ', 'why?.md']) {
      await expect(disk.typed(`/r/${name}`, 'x')).rejects.toThrow()
    }
    await expect(new MemoryDisk('mac').typed('/r/a:b.md', 'x')).resolves.toBeUndefined()
  })
})
describe('the memory disk removes a file as the app does (app-world.ts remove)', () => {
  test('a note that reads is kept as a version and removed, one that does not, a picture and a folder go to Recently deleted as they are', async () => {
    const disk = new MemoryDisk()
    const latin = new Uint8Array([0x23, 0x20, 0xe9, 0x0a])
    const picture = new Uint8Array([0x89, 0x50])
    await disk.typed('/s/Plan.md', '# Plan\n')
    await disk.writeBytes('/s/Latin.md', latin)
    await disk.writeBytes('/s/cat.png', picture)
    await disk.mkdir('/s/Old')
    for (const path of ['/s/Plan.md', '/s/Latin.md', '/s/cat.png']) await disk.remove(path, await disk.look(path))
    await disk.remove('/s/Old', 'folder')
    expect(disk.kept).toEqual([{ path: '/s/Plan.md', text: '# Plan\n' }])
    expect(disk.trashed.map((gone) => [gone.path, gone.bytes])).toEqual([
      ['/s/Latin.md', latin],
      ['/s/cat.png', picture],
      ['/s/Old', undefined],
    ])
    expect(await disk.exists('/s/Old')).toBe(false)
    expect(await disk.exists('/s/Plan.md')).toBe(false)
  })
})
describe('the memory disk looks at a file as read_note and file_there do (notes.rs words_of, there_or_unsure)', () => {
  const said = (read: Awaited<ReturnType<MemoryDisk['look']>>) => {
    switch (read.kind) {
      case 'text':
        return read.text
      case 'gone':
        return 'gone'
      case 'unread':
        return 'unread'
      default: {
        const left: never = read
        return left
      }
    }
  }
  test('words past a byte order mark, nothing for nothing there, and unread for bytes that are not words or a folder', async () => {
    const disk = new MemoryDisk()
    await disk.typed('/s/Plan.md', '\uFEFF# Plan\n')
    await disk.writeBytes('/s/Words.md', new TextEncoder().encode('# Words\n'))
    await disk.writeBytes('/s/Latin.md', new Uint8Array([0x23, 0x20, 0xe9, 0x0a]))
    await disk.mkdir('/s/Folder.md')
    await disk.typed('/s/Empty.md', '')
    const looked = await Promise.all(
      ['/s/Plan.md', '/s/Words.md', '/s/Latin.md', '/s/Folder.md', '/s/Gone.md', '/s/Empty.md'].map(async (path) =>
        said(await disk.look(path)),
      ),
    )
    expect(looked).toEqual(['# Plan\n', '# Words\n', 'unread', 'unread', 'gone', ''])
  })
  test('refuses to remove what is not there, as delete_note and trash_item do', async () => {
    const disk = new MemoryDisk()
    await expect(disk.remove('/s/Gone.md', { kind: 'gone' })).rejects.toThrow('nothing is at /s/Gone.md')
  })
})
