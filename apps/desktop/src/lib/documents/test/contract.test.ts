import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { providePort } from '@orden/contracts'
import {
  type Across,
  draftFile,
  hasWords,
  holdsWords,
  isDraft,
  meetAcross,
  NoteDoc,
  Tab,
  unixLines,
  writeEdited,
} from '../src/api'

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
  test('with no writer met, words are not written another way, and stay in the note', async () => {
    vi.resetModules()
    const ports = await import('@orden/contracts')
    const asked: string[] = []
    ports.providePort('backend.web', {
      invoke: <T>(command: string) => {
        asked.push(command)
        return Promise.resolve(null as T)
      },
    })
    ports.providePort('writes.gate', { refuses: () => null, holdsSpaceAt: () => false })
    const fresh = await import('../src/api')
    const doc = note('words', '/s/Plan.md')
    expect(await fresh.writeEdited(doc, '/s/Plan.md', null)).toBeNull()
    expect(asked.filter((command) => command === 'write_note')).toEqual([])
    expect(doc.dirty).toBe(true)
    expect(doc.text).toBe('words')
  })
  test('a writer that failed to load is fetched again for the next write, and one that loaded is fetched once', async () => {
    vi.resetModules()
    const fresh = await import('../src/api')
    let tries = 0
    fresh.fetchAcross(() => {
      tries += 1
      if (tries === 1) return Promise.reject(new Error('the chunk did not load'))
      return Promise.resolve({
        wroteHere: () => undefined,
        owe: () => undefined,
        listed: () => undefined,
        writing: (one: NoteDoc) => Promise.resolve({ words: one.text, revision: one.revision }),
      })
    })
    const doc = note('words', '/s/Plan.md')
    expect(await fresh.writeEdited(doc, '/s/Plan.md', null)).toBeNull()
    expect(await fresh.writeEdited(doc, '/s/Plan.md', null)).toBe('words')
    expect(await fresh.writeEdited(doc, '/s/Plan.md', null)).toBe('words')
    expect(tries).toBe(2)
  })
  test('words go through sync while it writes across, and a write that fails before is owed', async () => {
    const owed: string[] = []
    const through: string[] = []
    const across: Across = {
      wroteHere: () => undefined,
      owe: (one) => owed.push(one.text),
      listed: () => undefined,
      writing: (one, path) => {
        through.push(path)
        return Promise.resolve({ words: one.text, revision: one.revision })
      },
    }
    meetAcross(across)
    const doc = note('words', '/s/Plan.md')
    expect(await writeEdited(doc, '/s/Plan.md', null)).toBe('words')
    expect(through).toEqual(['/s/Plan.md'])
    expect(doc.dirty).toBe(false)
    const refused = await writeEdited(doc, '/s/Plan.md', null, () => Promise.reject(new Error('locked')))
    expect(refused).toBeNull()
    expect(owed).toEqual(['words'])
  })
  test('words of a note in a space shared to read are not written, nor owed to be written again, and stay in the note', async () => {
    const owed: string[] = []
    meetAcross({
      wroteHere: () => undefined,
      owe: (one) => owed.push(one.text),
      listed: () => undefined,
      writing: (one, _path, write) => write(one.text).then(() => ({ words: one.text, revision: one.revision })),
    })
    const gate = providePort('writes.gate', {
      refuses: (path) => (path.startsWith('/Theirs/') ? 'read' : null),
      holdsSpaceAt: () => false,
    })
    const doc = note('my words', '/Theirs/Plan.md')
    const said = await writeEdited(doc, '/Theirs/Plan.md', null)
    gate()
    providePort('writes.gate', { refuses: () => null, holdsSpaceAt: () => false })
    expect(said).toBeNull()
    expect(owed).toEqual([])
    expect(doc.text).toBe('my words')
    expect(doc.dirty).toBe(true)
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
