import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import type { Reach } from '@orden/contracts'
import { expect, expectTypeOf, test } from 'vitest'
import type { Writing } from '../src/lib/agent-host/src/api'
import type { Reached } from '../src/lib/platform/src/api'
import { code, SOURCE, walk } from './files'

const READS =
  /\b(?:read_note|read_file|read_asset|read_snapshot|read_highlights|read_paper_text|fileBytes|workspace\.noteText|forReader|EVERYWHERE)\b|\bimport\s*\{[^}]*\b(?:readText|look|lookThrough)\b[^}]*\}\s*from\s*['"](?:\.\.\/)+platform\/src\/api['"]|\bimport\s*\*\s*as\s+\w+\s+from\s*['"](?:\.\.\/)+platform\/src\/api['"]|from\s*['"](?:\.\.\/)+platform\/src\/note-files['"]/
const GATE = 'lib/reader-verbs/src/guarded.ts'
const KEPT = [
  {
    file: 'lib/terminal/src/online/source.ts',
    line: "import { toBase64, isDesktop, isNative, readText } from '../../../platform/src/api'",
    why: 'a terminal tab’s own session file is read to connect it, never for an agent',
  },
  {
    file: 'lib/agent-host/src/verbs.ts',
    line: '  read_note: readNote,',
    why: 'the name of the agent verb in the table, not the command',
  },
  {
    file: 'lib/chats-client/src/view/host-here.ts',
    line: '  noteText: (path) => workspace.noteText(path),',
    why: 'the card of a note linked in a chat is drawn for the person',
  },
  {
    file: 'lib/terminal/src/images.ts',
    line: "import { fileBytes } from '../../platform/src/api'",
    why: 'a picture the person dropped or pasted on a terminal is read for the terminal',
  },
  {
    file: 'lib/terminal/src/images.ts',
    line: '  return kind && { kind, bytes: () => fileBytes(path) }',
    why: 'a picture the person dropped or pasted on a terminal is read for the terminal',
  },
]
const VERBS = /import\s*\{[^}]*\b(?:verbsOf|gatedBy)\b[^}]*\}\s*from\s*'[^']*agent-verbs\/src\/api'/
const IMPORTS = /(?:from\s*|import\(\s*)'(\.{1,2}\/[^']+)'/g
const moduleOf = (path: string) => path.split('/').slice(0, 3).join('/')
function resolved(from: string, name: string): string | null {
  const base = join(dirname(from), name)
  return ['.ts', '.svelte.ts', '/index.ts', ''].map((end) => `${base}${end}`).find((one) => code(one)) ?? null
}
function agentCode(source: (path: string) => string): string[] {
  const all = walk(join(SOURCE, 'lib'), code, ['node_modules']).map((path) => relative(SOURCE, path))
  const known = new Set(all)
  const exists = (path: string) => known.has(path) || existsSync(join(SOURCE, path))
  const verbFiles = all.filter((path) => VERBS.test(source(path)))
  const definer = all.find((path) => /export function verbsOf\b/.test(source(path)))
  const starts = [...verbFiles, ...[definer, GATE].flatMap((one) => (one ? [`${moduleOf(one)}/api.ts`] : []))]
  const found = new Set<string>()
  const go = (path: string) => {
    if (found.has(path) || !exists(path)) return
    found.add(path)
    for (const match of source(path).matchAll(IMPORTS)) {
      const next = resolved(path, match[1] ?? '')
      if (next && moduleOf(next) === moduleOf(path)) go(next)
    }
  }
  for (const one of starts) go(one)
  return [...found].sort()
}
const WRITES = /\.(?:writeNote|editNote)\(|\b(?:writeFile|writeBytes|writeTaking)\(|\b(?:write_note|write_bytes)\b/
const WRITE_GATE = 'lib/agent-host/src/written.ts'
const WRITTEN = [
  {
    file: 'lib/agent-host/src/verbs.ts',
    line: '  write_note: writeNote,',
    why: 'the name of the agent verb in the table, not the command',
  },
  {
    file: 'lib/agent-host/src/reader-view.ts',
    line: "  readersView(call, 'showing the scratchpad (write to it with write_note, tab scratchpad)')",
    why: 'the verb named in a refusal, not the command',
  },
  {
    file: 'lib/agent-host/src/tabs.ts',
    line: "      if (words) await notes.writeNote(writerOf(call), { path: '', tab: made.id }, words)",
    why: 'the words an agent gave a tab it has just opened, before it has any file',
  },
  {
    file: 'lib/terminal/src/online/source.ts',
    line: "        await writeFile(path, text, 'there')",
    why: 'a terminal tab’s own session file is written to connect it, never for an agent',
  },
  {
    file: 'lib/terminal/src/online/source.ts',
    line: "        write: (text) => writeFile(path, text, 'there'),",
    why: 'a terminal tab’s own session file is written to connect it, never for an agent',
  },
]
const DOUBLE_CASTS = /\bas\s+unknown\s+as\b/
const DOUBLE_KEPT = [
  {
    file: 'lib/agent-host/src/settings.ts',
    line: '  const one = field as unknown as { get(): unknown; set(value: unknown): void }',
    why: 'a setting row read as a field with get and set, no gate’s answer',
  },
]
const CASTS = /\bas\s+(?:Writing|Reached)\b|(?<![\w$.)\]])<(?:Writing|Reached)>/
interface Kept {
  file: string
  line: string
  why: string
}
function past(source: (path: string) => string, gates: string[], names: RegExp, kept: Kept[]): string[] {
  return agentCode(source).filter((path) => {
    if (gates.includes(path)) return false
    const lines = kept.filter((one) => one.file === path).map((one) => one.line.trim())
    return names.test(
      source(path)
        .split('\n')
        .filter((line) => !lines.includes(line.trim()))
        .join('\n'),
    )
  })
}
const readsPastTheGate = (source: (path: string) => string) => past(source, [GATE], READS, KEPT)
const writesPastTheGate = (source: (path: string) => string) => past(source, [WRITE_GATE], WRITES, WRITTEN)
const castsPastTheGates = (source: (path: string) => string) => past(source, [GATE, WRITE_GATE], CASTS, [])
test('an agent verb reads a file only through the gate that asks where the file really lies', () => {
  const source = (path: string) => readFileSync(join(SOURCE, path), 'utf8')
  expect(agentCode(source)).toEqual(expect.arrayContaining(['lib/time/src/agent.ts', 'lib/agent-host/src/canvas.ts']))
  expect(readsPastTheGate(source)).toEqual([])
  const planted = 'lib/time/src/agent.ts'
  const straight = (path: string) =>
    path === planted ? `${source(path)}\nconst bytes = fileBytes(path)` : source(path)
  expect(readsPastTheGate(straight)).toEqual([planted])
  const host = 'lib/agent-host/src/canvas.ts'
  for (const brought of [
    `import { readText } from '../../platform/src/api'`,
    `import * as platform from '../../platform/src/api'`,
    `import { look } from '../../platform/src/note-files'`,
    'const words = await workspace.noteText(path)',
    'const held = await openDocument(forReader(path))',
    'const real = await reachedAt(EVERYWHERE, path)',
  ]) {
    const looked = (path: string) => (path === host ? `${brought}\n${source(path)}` : source(path))
    expect(readsPastTheGate(looked)).toEqual([host])
  }
})
const REGISTERED = /registerAgentVerbs\(/g
const REGISTERED_FROM = /registerAgentVerbs\([^\n]*?import\(\s*'(\.{1,2}\/[^']+)'\s*\)/g
function registered(source: (path: string) => string): { modules: string[]; unnamed: string[] } {
  const modules: string[] = []
  const unnamed: string[] = []
  for (const file of walk(join(SOURCE, 'lib'), code, ['node_modules'])) {
    const path = relative(SOURCE, file)
    const text = source(path)
    const named = [...text.matchAll(REGISTERED_FROM)].map((one) => moduleOf(join(dirname(path), one[1] ?? '')))
    if ([...text.matchAll(REGISTERED)].length !== named.length) unnamed.push(path)
    modules.push(...named)
  }
  return { modules: [...new Set(modules)].sort(), unnamed }
}
test('every module whose agent verbs are registered is in the gates’ scan', () => {
  const source = (path: string) => readFileSync(join(SOURCE, path), 'utf8')
  const missed = (read: (path: string) => string) => {
    const scanned = new Set(agentCode(read).map(moduleOf))
    return registered(source).modules.filter((one) => !scanned.has(one))
  }
  expect(registered(source).modules).toContain(moduleOf(WRITE_GATE))
  expect(registered(source).unnamed).toEqual([])
  expect(missed(source)).toEqual([])
  const verbs = 'lib/time/src/agent.ts'
  const hidden = (path: string) =>
    path === verbs ? source(path).replace(/'(?:\.\.\/)+agent-verbs\/src\/api'/, "'./verbs-elsewhere'") : source(path)
  expect(missed(hidden)).toEqual([moduleOf(verbs)])
  const features = 'lib/features.ts'
  const passed = (path: string) =>
    path === features ? `${source(path)}\nregisterAgentVerbs(loadedElsewhere)` : source(path)
  expect(registered(passed).unnamed).toEqual([features])
})
test('a read of a person’s file refuses a plain path', () => {
  type Pdf = typeof import('../src/lib/pdf/src/api')
  type History = typeof import('../src/lib/history/src/api')
  type Docs = Awaited<ReturnType<(typeof import('../src/lib/agent-docs/src/api'))['agentDocs']>>['notes']
  expectTypeOf<Parameters<Docs['readNote']>[1]>().toEqualTypeOf<Reached | null>()
  expectTypeOf<Parameters<Pdf['openDocument']>[0]>().toEqualTypeOf<Reached>()
  expectTypeOf<Parameters<Pdf['loadHighlights']>[0]>().toEqualTypeOf<Reached>()
  expectTypeOf<Parameters<Pdf['editHighlights']>[0]>().toEqualTypeOf<Reached>()
  expectTypeOf<Parameters<Pdf['paperText']>[0]>().toEqualTypeOf<Reached>()
  expectTypeOf<Parameters<History['versionText']>[1]>().toEqualTypeOf<Reached>()
  expectTypeOf<Parameters<Pdf['paperBytesOf']>[1]>().toEqualTypeOf<Reach>()
})
test('an agent verb writes over a file only through the gate that asks where the file really lies', () => {
  const source = (path: string) => readFileSync(join(SOURCE, path), 'utf8')
  expect(writesPastTheGate(source)).toEqual([])
  const planted = 'lib/agent-host/src/canvas.ts'
  const straight = (path: string) => (path === planted ? `${source(path)}\nawait writeFile(path, words)` : source(path))
  expect(writesPastTheGate(straight)).toEqual([planted])
})
test('every line kept from the gates is still there', () => {
  const source = (path: string) => readFileSync(join(SOURCE, path), 'utf8')
  const gone = [...KEPT, ...WRITTEN, ...DOUBLE_KEPT].filter(
    (one) =>
      !source(one.file)
        .split('\n')
        .some((line) => line.trim() === one.line.trim()),
  )
  expect(gone).toEqual([])
})
test('no agent code makes a gate’s answer by itself', () => {
  const source = (path: string) => readFileSync(join(SOURCE, path), 'utf8')
  expect(castsPastTheGates(source)).toEqual([])
  const planted = 'lib/agent-host/src/log.ts'
  for (const forged of ['const note = { place, relative } as Writing', 'const note = <Writing>{ place, relative }']) {
    const made = (path: string) => (path === planted ? `${source(path)}\n${forged}` : source(path))
    expect(castsPastTheGates(made), forged).toEqual([planted])
  }
})
test('a gate’s answer cannot be written out by hand, nor changed by a copy', () => {
  const note = { place: null, relative: 'x.md', reached: null, judged: { relative: 'x.md' } }
  expectTypeOf(note).not.toExtend<Writing>()
  expectTypeOf<{ [Key in keyof Writing]: Writing[Key] } & { relative: string }>().not.toExtend<Writing>()
  expectTypeOf('/s/Work/x.md').not.toExtend<Reached>()
  expect(note.relative).toBe('x.md')
})
test('no code in the gates’ own modules casts through unknown, but the lines kept for their reason', () => {
  const source = (path: string) => readFileSync(join(SOURCE, path), 'utf8')
  const modules = [GATE, WRITE_GATE].map(moduleOf)
  const own = walk(join(SOURCE, 'lib'), code, ['node_modules'])
    .map((path) => relative(SOURCE, path))
    .filter((path) => modules.includes(moduleOf(path)))
  const past = (read: (path: string) => string) =>
    own.filter((path) => {
      const kept = DOUBLE_KEPT.filter((one) => one.file === path).map((one) => one.line.trim())
      return DOUBLE_CASTS.test(
        read(path)
          .split('\n')
          .filter((line) => !kept.includes(line.trim()))
          .join('\n'),
      )
    })
  expect(past(source)).toEqual([])
  const planted = 'lib/agent-host/src/log.ts'
  const made = (path: string) =>
    path === planted ? `${source(path)}\nconst note = { place, relative } as unknown as Writing` : source(path)
  expect(past(made)).toEqual([planted])
})
