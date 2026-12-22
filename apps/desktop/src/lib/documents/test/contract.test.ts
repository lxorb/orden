import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { type Across, draftFile, hasWords, holdsWords, isDraft, NoteDoc, Tab, unixLines } from '../src/api'

const HERE = join(import.meta.dirname, '..')
const SRC = join(HERE, 'src')
const ROOT = join(HERE, '../../../../..')
const ENDINGS = ['', '.ts', '.svelte.ts', '.svelte', '/index.ts']
function sources(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.(ts|svelte)$/.test(name) && !name.includes('.test.') ? [path] : []
  })
}
const note = (text: string, path: string | null = null) =>
  new NoteDoc({ kind: 'note', path, name: 'Untitled', text, dirty: false }, () => undefined)
test('the module stands on its own nothing under src reaches past a module api, and no workspace file at all', () => {
  const reaching = sources(SRC).flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(/(?:from |import\()'(\.[^']*)'/g)].flatMap((found) => {
      const target = resolve(dirname(file), found[1] ?? '')
      if (target.startsWith(SRC)) return []
      if (/\/[a-z-]+\/src\/api$/.test(target)) return []
      const path = ENDINGS.map((one) => target + one).find((one) => existsSync(one))
      return [`${relative(SRC, file)}: ${path === undefined ? target : relative(ROOT, path)}`]
    }),
  )
  expect(reaching).toEqual([])
})
describe('an open document', () => {
  test('a draft holds words of its own and no file, and its file is named by them', () => {
    expect(isDraft(note('# Plan\n'))).toBe(true)
    expect(isDraft(note('# Plan\n', '/s/Plan.md'))).toBe(false)
    expect(hasWords(note(' \n'))).toBe(false)
    expect(draftFile(note('# Plan\n'))).toBe('Plan.md')
  })
  test('a tab shows one document in one pane, and only some kinds hold words', () => {
    const tab = new Tab(note('words'), 'pane')
    expect(tab.paneId).toBe('pane')
    expect(tab.note.text).toBe('words')
    expect(holdsWords('note')).toBe(true)
    expect(holdsWords('terminal')).toBe(false)
    expect(unixLines('a\r\nb\rc')).toBe('a\nb\nc')
  })
  test('with no writer met, there is no writer to write with', async () => {
    vi.resetModules()
    const fresh = await import('../src/api')
    await expect(fresh.writer()).rejects.toThrow('no writer for open notes')
  })
  test('a writer that failed to load is fetched again for the next write, and one that loaded is fetched once', async () => {
    vi.resetModules()
    const fresh = await import('../src/api')
    let tries = 0
    const found: Across = {
      wroteHere: () => Promise.resolve(),
      listed: () => undefined,
      writing: (one: NoteDoc) => Promise.resolve({ words: one.text, revision: one.revision }),
    }
    fresh.fetchAcross(() => {
      tries += 1
      if (tries === 1) return Promise.reject(new Error('the chunk did not load'))
      return Promise.resolve(found)
    })
    await expect(fresh.writer()).rejects.toThrow('the chunk did not load')
    await expect(fresh.writer()).resolves.toBe(found)
    await expect(fresh.writer()).resolves.toBe(found)
    expect(tries).toBe(2)
  })
  test('a change taken in by a tool is not taken for written until it is', () => {
    const doc = note('words', '/s/Plan.md')
    doc.onDisk = 'words'
    doc.edited([{ from: 0, to: 0, insert: 'new ' }], 'new words')
    expect(doc.dirty).toBe(true)
    expect(doc.onDisk).toBe('words')
    doc.take([{ from: 0, to: 4, insert: '' }], 'new words', 'words')
    expect(doc.dirty).toBe(false)
    expect(doc.onDisk).toBe('words')
  })
  test('a note is unsaved exactly when its revision is not the last one landed, and its own words are always unsaved', () => {
    const broken: string[] = []
    for (let seed = 1; seed <= 200; seed++) {
      let state = seed
      const pick = (n: number) => {
        state = (state * 1103515245 + 12345) % 2147483648
        return state % n
      }
      const doc = note('words', '/s/Plan.md')
      let landed: number | null = doc.revision
      let own = false
      for (let step = 0; step < 25; step++) {
        const move = pick(6)
        if (move === 0) {
          doc.live.edit([{ from: 0, to: 0, insert: 'x' }])
          own = true
        } else if (move === 1) doc.live.arrived([{ from: 0, to: 0, insert: 'y' }])
        else if (move === 2 || move === 3) {
          landed = move === 2 ? doc.revision : pick(doc.revision + 1)
          doc.landedAt(landed)
          if (landed === doc.revision) own = false
        } else if (move === 4) {
          doc.unlanded()
          landed = null
        } else {
          doc.letGo()
          landed = doc.revision
          own = false
        }
        if (doc.dirty !== (doc.revision !== landed) || doc.holdsOwn !== own || (doc.holdsOwn && !doc.dirty))
          broken.push(`seed ${String(seed)} step ${String(step)}`)
      }
    }
    expect(broken).toEqual([])
  })
  test('an open note’s file is written by nothing but Saving', async () => {
    const LIB = join(HERE, '..')
    const all = sources(LIB).map((path) => ({ at: relative(LIB, path), text: readFileSync(path, 'utf8') }))
    expect(all.filter((one) => /\.writing\(\w+, /.test(one.text)).map((one) => one.at)).toEqual([
      'workspace/src/saving.svelte.ts',
    ])
    const writers = all
      .filter((one) => /^(documents|link-index|workspace|scratchpad)\//.test(one.at))
      .filter((one) => /\b(writeFile|writeInTurn|writeTaking)\(/.test(one.text))
      .map((one) => one.at)
      .sort()
    expect(writers).toEqual([
      'link-index/src/links.svelte.ts',
      'link-index/src/retarget.ts',
      'scratchpad/src/pad.ts',
      'workspace/src/copying.ts',
      'workspace/src/note-text.ts',
      'workspace/src/placing.ts',
      'workspace/src/undoing.ts',
      'workspace/src/write-at.ts',
    ])
    const api = await import('../src/api')
    expect(Object.keys(api).filter((name) => /^write(Edited|To)$/.test(name))).toEqual([])
    expect('writeTo' in NoteDoc.prototype || 'wroteAs' in NoteDoc.prototype).toBe(false)
  })
  test('the writer of open notes has one holder, met in one place', () => {
    const LIB = join(HERE, '..')
    const all = sources(LIB).map((path) => ({ at: relative(LIB, path), text: readFileSync(path, 'utf8') }))
    const calling = (name: string) =>
      all.filter((one) => one.text.includes(`${name}(`) && !one.at.startsWith('documents/')).map((one) => one.at)
    expect(calling('meetAcross')).toEqual(['workspace/src/across.ts'])
    expect(calling('fetchAcross')).toEqual(['start.ts'])
    const holders = all
      .filter((one) => /:\s*(Across \| null|\(\) => Promise<Across>)/.test(one.text))
      .map((one) => one.at)
    expect(holders).toEqual(['documents/src/in-turn.ts'])
  })
})
