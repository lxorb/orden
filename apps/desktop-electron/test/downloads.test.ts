import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cleanName, folderOf, freePath, Kept, partitionOf, said } from '../src/downloads'

describe("a web page's download", () => {
  it('gets a name every desktop can keep, as the CEF build names it', () => {
    expect(cleanName('a/b:c?.pdf')).toBe('a_b_c_.pdf')
    expect(cleanName('  ..report   final..  ')).toBe('report final')
    expect(cleanName('')).toBe('download')
    expect(cleanName('nul.txt')).toBe('_nul.txt')
    expect(cleanName('COM1')).toBe('_COM1')
    expect(cleanName('x'.repeat(300) + '.zip')).toBe('x'.repeat(196) + '.zip')
    expect(cleanName('a.' + 'b'.repeat(20))).toBe('a.' + 'b'.repeat(20))
  })
  it('never takes a file that is there, and counts past a tarball', () => {
    const taken = new Set([join('/d', 'a.tar.gz'), join('/d', 'a (1).tar.gz')])
    expect(freePath('/d', 'a.tar.gz', (one) => taken.has(one))).toBe(join('/d', 'a (2).tar.gz'))
    expect(freePath('/d', 'b.txt', (one) => taken.has(one))).toBe(join('/d', 'b.txt'))
  })
  it('goes to the folder named for drives, else the downloads folder', () => {
    expect(folderOf({ ORDEN_DOWNLOADS_DIR: '/x/y' }, '/home/d')).toBe('/x/y')
    expect(folderOf({ ORDEN_DOWNLOADS_DIR: 'relative' }, '/home/d')).toBe('/home/d')
    expect(folderOf({}, '/home/d')).toBe('/home/d')
  })
  it('is kept once it ends, and a cancelled one is forgotten', () => {
    const folder = mkdtempSync(join(tmpdir(), 'orden-downloads-'))
    const file = join(folder, 'downloads.json')
    const list = new Kept(file)
    const done = list.start('', 'https://a.test/f', join(folder, 'f.txt'), 10)
    writeFileSync(done.path, 'x')
    list.settle(done, 'done')
    const gone = list.start('', 'https://a.test/g', join(folder, 'g.txt'), null)
    list.settle(gone, 'cancelled')
    const again = new Kept(file)
    expect(again.list.map(said)).toEqual([
      { id: 1, tab: '', url: 'https://a.test/f', name: 'f.txt', state: 'done', received: 0, total: 10 },
    ])
    expect(again.start('', 'https://a.test/h', join(folder, 'h'), null).id).toBe(2)
  })
  it("names each web data store's session as the page does", () => {
    expect(partitionOf(null)).toBe('persist:web')
    expect(partitionOf('note one/x')).toBe('persist:web-note_one_x')
  })
})
