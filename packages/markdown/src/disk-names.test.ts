import { describe, expect, test } from 'vitest'
import { diskName, diskPath, ordenName, ordenPath } from './disk-names'
import { isReserved } from './note-name'

const NAMES = [
  'Plan.md',
  'What? Now.md',
  'Q1: costs',
  'a<b>c|d*e"f.md',
  'Wait...',
  'Trip.',
  'CON',
  'con.md',
  'NUL.old',
  'COM¹',
  'Console.md',
  'Ünïcødé 🙂.md',
  '202611281557.md',
]
describe('a name on its way to a disk, the one place it is turned', () => {
  test.each(NAMES)('%j becomes a name every disk takes, and comes back as it was', (name) => {
    const there = diskName(name)
    expect(there).not.toMatch(/[\\/:*?"<>|]/)
    expect(there).not.toMatch(/\.$/)
    expect(isReserved(there)).toBe(false)
    expect(ordenName(there)).toBe(name)
  })
  test('a name a disk takes already is left exactly as it is, both ways', () => {
    for (const name of ['Plan.md', 'Console.md', 'Ünïcødé 🙂.md']) {
      expect(diskName(name)).toBe(name)
      expect(ordenName(name)).toBe(name)
    }
  })
  test('looks like the name it stands for', () => {
    expect(diskName('What? Now.md')).toBe('What？ Now.md')
    expect(diskName('Q1: costs')).toBe('Q1： costs')
    expect(diskName('Trip.')).toBe('Trip．')
    expect(diskName('CON')).toBe('ＣON')
  })
  test('a whole path is turned part by part, its slashes kept', () => {
    expect(diskPath('Work: 2026/What? Now.md')).toBe('Work： 2026/What？ Now.md')
    expect(ordenPath(diskPath('Work: 2026/Trip./CON.md'))).toBe('Work: 2026/Trip./CON.md')
  })
})
