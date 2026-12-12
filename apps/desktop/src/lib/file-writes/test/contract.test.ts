import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const disk = vi.hoisted(() => new Map<string, string>())
const told = vi.hoisted(() => [] as string[])
const asked = vi.hoisted(() => [] as { command: string; args: Record<string, unknown> }[])
const ears = vi.hoisted(() => new Set<(path: string) => void>())
const answers = vi.hoisted(() => new Map<string, string>())
vi.mock('../../platform/src/api', () => ({
  hearNoteWrites: (ear: (path: string) => void) => {
    ears.add(ear)
    return () => ears.delete(ear)
  },
  onDisk: (path: string) => Promise.resolve(disk.has(path)),
  invoke: (command: string, args: Record<string, unknown>) => {
    asked.push({ command, args })
    return Promise.resolve(
      command === 'save_asset' ? `${String(args.folder)}/${String(args.name)}` : answers.get(String(args.fresh)),
    )
  },
  writeNoteNew: (path: string) => Promise.resolve(answers.get(path) ?? path),
  landedAt: (fresh: string, landed: unknown) => {
    if (typeof landed !== 'string') throw new Error(`${fresh} was not said to be made`)
    return `${fresh.slice(0, fresh.lastIndexOf('/'))}/${landed}`
  },
  oneWriteAt: <T>(_path: string, run: (turn: { write: (work: () => unknown) => unknown }) => Promise<T>) =>
    run({ write: (work) => work() }),
  writeInTurn: (path: string, words: string) => void disk.set(path, words),
  writeTaking: (path: string, words: string) => void disk.set(path, words),
}))
vi.mock('../../link-index/src/api', () => ({
  links: {
    noteSaved: (path: string) => told.push(`index ${path}`),
    cameBack: (path: string) => told.push(`back ${path}`),
  },
}))
vi.mock('../../documents/src/api', () => ({
  wroteHere: (path: string) => told.push(`across ${path}`),
}))
const {
  hearWrites,
  saveAsset,
  writeBy,
  writeBytes,
  writeFile,
  writeFresh,
  writeHighlights,
  writeIfAbsent,
  writeNewNote,
} = await import('../src/api')
beforeEach(() => {
  answers.clear()
  disk.clear()
  told.length = 0
  asked.length = 0
})
const listening = () =>
  hearWrites({
    there: (path) => Promise.resolve(disk.has(path)),
    made: (path) => {
      told.push(`made ${path}`)
      return Promise.resolve()
    },
    wrote: (path, content) => void told.push(`wrote ${path} ${content}`),
    changed: (path) => {
      told.push(`changed ${path}`)
      return Promise.resolve()
    },
  })
test('the module stands on its own reads the index, the documents, the platform and the sidecar name through their apis only', () => {
  const text = readFileSync(join(import.meta.dirname, '../src/api.ts'), 'utf8')
  expect([...text.matchAll(/from '([^']*)'/g)].map((found) => found[1]).sort()).toEqual([
    '../../documents/src/api',
    '../../link-index/src/api',
    '../../platform/src/api',
    '@orden/markdown/links',
  ])
})
test('only this module writes a file by save_asset, write_bytes or write_highlights, so every such file reaches sync', () => {
  const lib = join(import.meta.dirname, '../..')
  const writers = [
    'file-writes/src/',
    'web-backend/src/',
    'sync-client/src/',
    'crate/src/native.ts',
    'platform/src/pictures-out.ts',
  ]
  const found = readdirSync(lib, { recursive: true, encoding: 'utf8' })
    .map((path) => path.split('\\').join('/'))
    .filter((path) => /\.(ts|svelte)$/.test(path) && !path.endsWith('.test.ts') && !path.includes('/test/'))
    .filter((path) => !writers.some((one) => path.startsWith(one)))
    .filter((path) => /['"`](save_asset|write_bytes|write_highlights)['"`]/.test(readFileSync(join(lib, path), 'utf8')))
  expect(found).toEqual([])
})
test('a free name is only a first try: no file both picks a name and writes plainly, but those named here, each for its reason (a ratchet: it only narrows)', () => {
  const lib = join(import.meta.dirname, '../..')
  const allowed: Record<string, string> = {
    'agent-host/src/tasks.ts':
      'makes its row through writeIfAbsent, exact or refused; writeFile rewrites a note that is there',
    'files-out/src/save.ts':
      'exports outside the spaces; not cured: files beside an export and the phone Exports folder',
    'views/src/new-database.ts': 'not cured: the browser store does not know fresh_folder yet',
    'views/src/running.ts': 'reads the list for a name; writeFile rewrites the template that is there',
    'web-backend/src/web/commands.ts': 'is the browser store, whose claim is the one this rule leans on',
    'web-tab/src/convert.ts': 'writeFile rewrites the note that became a website',
    'workspace/src/composing.ts': 'writeFile rewrites the note a part was taken out of',
    'workspace/src/copying.ts': 'writeInTurn rewrites the links of copied notes that are there',
    'workspace/src/placing.ts': 'writeFile rewrites a same-site shortcut on purpose (over)',
    'workspace/src/saving.svelte.ts':
      'not cured: a draft claims its name and is written later by the save of the editor',
    'workspace/src/undoing.ts':
      'renames with rename_note, which never replaces; its writes rewrite notes that are there',
  }
  const picks = /\bfreeNameOnDisk\(|\bfreePath\(|\bfreeBeside\(|\.freeName\(/
  const writes = /\bwrite(File|Bytes|InTurn|Taking)\(|invoke(<[^>]*>)?\(\s*['"`]write_(note|bytes)['"`]/
  const found = readdirSync(lib, { recursive: true, encoding: 'utf8' })
    .map((path) => path.split('\\').join('/'))
    .filter((path) => /\.(ts|svelte)$/.test(path) && !path.endsWith('.test.ts') && !path.includes('/test/'))
    .filter((path) => {
      const text = readFileSync(join(lib, path), 'utf8')
      return picks.test(text) && writes.test(text)
    })
    .sort()
  expect(found).toEqual(Object.keys(allowed).sort())
})
test('a note written anywhere outside the open editor is written in its turn, so sync hears it', () => {
  const lib = join(import.meta.dirname, '../..')
  const writers = [
    'platform/src/note-files.ts',
    'documents/src/in-turn.ts',
    'workspace/src/saving.svelte.ts',
    'web-backend/src/',
    'sync-client/src/',
    'demo/src/',
  ]
  const found = readdirSync(lib, { recursive: true, encoding: 'utf8' })
    .map((path) => path.split('\\').join('/'))
    .filter((path) => /\.(ts|svelte)$/.test(path) && !path.endsWith('.test.ts') && !path.includes('/test/'))
    .filter((path) => !writers.some((one) => path.startsWith(one)))
    .filter((path) => /invoke(<[^>]*>)?\(\s*['"`]write_note['"`]/.test(readFileSync(join(lib, path), 'utf8')))
  expect(found).toEqual([])
})
describe('a note written by the app in its turn', () => {
  test('is told to sync as changed while sync listens, and to nobody after', async () => {
    const stop = listening()
    for (const ear of ears) ear('/s/Plan.md')
    stop()
    expect(ears.size).toBe(0)
    expect(told.splice(0)).toEqual(['changed /s/Plan.md'])
  })
})
describe('writing a file', () => {
  test('tells the index, the ear that listens and sync, a new file as made', async () => {
    const stop = listening()
    await writeFile('/s/Plan.md', 'one')
    await writeFile('/s/Plan.md', 'two')
    stop()
    expect(disk.get('/s/Plan.md')).toBe('two')
    expect(told.splice(0)).toEqual([
      'index /s/Plan.md',
      'made /s/Plan.md',
      'across /s/Plan.md',
      'index /s/Plan.md',
      'wrote /s/Plan.md two',
      'across /s/Plan.md',
    ])
  })
  test('only if nothing is there yet', async () => {
    disk.set('/s/Kept.md', 'kept')
    expect(await writeIfAbsent('/s/Kept.md', 'new')).toBe(false)
    expect(await writeIfAbsent('/s/New.md', 'new')).toBe(true)
    expect(disk.get('/s/Kept.md')).toBe('kept')
    expect(told.splice(0)).toEqual(['index /s/New.md', 'across /s/New.md'])
  })
  test('by any command, a new file is told as made and a file that was there as written', async () => {
    const stop = listening()
    const write = (words: string) => () => {
      disk.set('/s/paper.pdf.highlights.json', words)
      return Promise.resolve()
    }
    await writeBy('/s/paper.pdf.highlights.json', 'one', write('one'))
    await writeBy('/s/paper.pdf.highlights.json', 'two', write('two'))
    stop()
    expect(told.splice(0)).toEqual(['made /s/paper.pdf.highlights.json', 'wrote /s/paper.pdf.highlights.json two'])
  })
})
describe('every write tells sync', () => {
  test('a picture written new is made and written again is changed', async () => {
    const stop = listening()
    disk.delete('/s/p.png')
    await writeBytes('/s/p.png', new Uint8Array([1]))
    disk.set('/s/p.png', '')
    await writeBytes('/s/p.png', new Uint8Array([2]))
    stop()
    expect(told.splice(0).filter((one) => !one.startsWith('back '))).toEqual(['made /s/p.png', 'changed /s/p.png'])
    expect(asked.splice(0).map((one) => one.command)).toEqual(['write_bytes', 'write_bytes'])
  })
  test('highlights written new are made and written again are written with their words', async () => {
    const stop = listening()
    await writeHighlights('/s/q.pdf', 'one')
    disk.set('/s/q.pdf.highlights.json', 'one')
    await writeHighlights('/s/q.pdf', 'two')
    stop()
    expect(told.splice(0)).toEqual(['made /s/q.pdf.highlights.json', 'wrote /s/q.pdf.highlights.json two'])
    expect(asked.splice(0).map((one) => one.command)).toEqual(['write_highlights', 'write_highlights'])
  })
})
describe('a new file', () => {
  test('is named by where the disk made it, and the index, the ear and sync hear that path', async () => {
    const stop = listening()
    answers.set('/s/Trip', 'Trip 2/a.md')
    answers.set('/s/plan.md', '/s/plan 2.md')
    expect(await writeFresh('/s/Trip/a.md', new Uint8Array([1]), '/s/Trip')).toBe('/s/Trip 2/a.md')
    expect(await writeNewNote('/s/plan.md', 'words')).toBe('/s/plan 2.md')
    stop()
    expect(asked.splice(0).map((one) => [one.command, one.args.path, one.args.fresh])).toEqual([
      ['write_bytes', '/s/Trip/a.md', '/s/Trip'],
    ])
    expect(told.splice(0)).toEqual([
      'back /s/Trip 2/a.md',
      'made /s/Trip 2/a.md',
      'index /s/plan 2.md',
      'made /s/plan 2.md',
      'across /s/plan 2.md',
    ])
  })
  test('a store that does not say where it made the file fails the write rather than guess', async () => {
    await expect(writeFresh('/s/a.png', new Uint8Array([1]))).rejects.toThrow()
  })
})
describe('saving a file beside a note', () => {
  test('returns where the note links it and tells the ear the whole path, out of the folder too', async () => {
    const stop = listening()
    const bytes = new Uint8Array([1, 2])
    expect(await saveAsset('/s/ideas/Plan.md', 'assets', 'p.png', bytes)).toBe('assets/p.png')
    expect(await saveAsset('/s/ideas/deep/Plan.md', '../../assets', 'minutes.pdf', bytes)).toBe(
      '../../assets/minutes.pdf',
    )
    expect(await saveAsset('/s/ideas/Plan.md', '../assets', 'q.png', bytes)).toBe('../assets/q.png')
    stop()
    expect(told.splice(0)).toEqual(['made /s/ideas/assets/p.png', 'made /s/assets/minutes.pdf', 'made /s/assets/q.png'])
    expect(asked.splice(0).map((one) => one.command)).toEqual(['save_asset', 'save_asset', 'save_asset'])
  })
  test('never shares a file that is edited in place with another of the same bytes, so ink in one board stays out of the other', async () => {
    const bytes = new Uint8Array([1, 2])
    for (const name of [
      'Board.canvas',
      'Plan.md',
      'Old.mkd',
      'Tasks.base',
      'Deck.pages',
      'site.url',
      'p.png',
      'minutes.pdf',
    ]) {
      await saveAsset('/s/Plan.md', 'assets', name, bytes)
    }
    expect(asked.splice(0).map((one) => one.args.fresh)).toEqual([true, true, true, true, true, true, false, false])
  })
  test('tells nothing where nobody listens', async () => {
    expect(await saveAsset('/s/Plan.md', 'assets', 'p.png', new Uint8Array([1]))).toBe('assets/p.png')
    expect(told.splice(0)).toEqual([])
  })
})
