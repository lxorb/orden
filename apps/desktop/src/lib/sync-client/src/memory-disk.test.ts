import { describe, expect, test } from 'vitest'
import { MemoryDisk } from './memory-disk'

describe('the memory disk refuses what a real disk refuses (lxorb/orden-issues#2043)', () => {
  test('on a Mac or Windows, names that differ only in case are one file or folder', async () => {
    const disk = new MemoryDisk('mac')
    await disk.write('/r/Work/a.md', 'a')
    await disk.write('/r/work/b.md', 'b')
    expect([...disk.files.keys()].sort()).toEqual(['/r/Work/a.md', '/r/Work/b.md'])
    await disk.move('/r/Work', '/r/work')
    expect([...disk.files.keys()].sort()).toEqual(['/r/work/a.md', '/r/work/b.md'])
    await expect(disk.move('/r/work/a.md', '/r/work/B.md')).rejects.toThrow()
    expect(await disk.read('/r/WORK/A.md')).toBe('a')
  })
  test('on Linux, names that differ only in case are two', async () => {
    const disk = new MemoryDisk('other')
    await disk.write('/r/Work/a.md', 'a')
    await disk.write('/r/work/a.md', 'b')
    expect(await disk.read('/r/Work/a.md')).toBe('a')
    expect(await disk.exists('/r/WORK')).toBe(false)
  })
  test('a folder is not made where a file is, nor a file where a folder is', async () => {
    const disk = new MemoryDisk('other')
    await disk.write('/r/Old', 'a note')
    await expect(disk.mkdir('/r/Old/Plan')).rejects.toThrow()
    await expect(disk.write('/r/Old/Plan.md', 'x')).rejects.toThrow()
    await disk.mkdir('/r/New')
    await expect(disk.write('/r/New', 'x')).rejects.toThrow()
  })
  test('on Windows, names Windows forbids are refused', async () => {
    const disk = new MemoryDisk('windows')
    for (const name of ['a:b.md', 'CON.md', 'end.', 'end ', 'why?.md']) {
      await expect(disk.write(`/r/${name}`, 'x')).rejects.toThrow()
    }
    await expect(new MemoryDisk('mac').write('/r/a:b.md', 'x')).resolves.toBeUndefined()
  })
})
