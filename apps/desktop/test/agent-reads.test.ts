import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import type { Reach } from '@orden/contracts'
import { expect, expectTypeOf, test } from 'vitest'
import type { Writing } from '../src/lib/agent-host/src/api'
import type { Reached } from '../src/lib/platform/src/api'
import { code, SOURCE, walk } from './files'

type Source = (path: string) => string
type Kept = [file: string, line: string, why: string]
const READ_GATE = 'lib/reader-verbs/src/guarded.ts'
const WRITE_GATE = 'lib/agent-host/src/written.ts'
const texts = new Map<string, string>()
const source: Source = (path) => {
  const held = texts.get(path) ?? readFileSync(join(SOURCE, path), 'utf8')
  texts.set(path, held)
  return held
}
const ALL = walk(join(SOURCE, 'lib'), code, ['node_modules']).map((path) => relative(SOURCE, path))
const moduleOf = (path: string) => path.split('/').slice(0, 3).join('/')
const VERBS = /import\s*\{[^}]*\b(?:verbsOf|gatedBy)\b[^}]*\}\s*from\s*'[^']*agent-verbs\/src\/api'/
const IMPORTS = /(?:from\s*|import\(\s*)'(\.{1,2}\/[^']+)'/g
function agentCode(read: Source): string[] {
  const known = new Set(ALL)
  const definer = ALL.find((path) => /export function verbsOf\b/.test(read(path)))
  const gates = [definer, READ_GATE].flatMap((one) => (one ? [`${moduleOf(one)}/api.ts`] : []))
  const found = new Set<string>()
  const go = (path: string) => {
    if (found.has(path) || !(known.has(path) || existsSync(join(SOURCE, path)))) return
    found.add(path)
    for (const [, name = ''] of read(path).matchAll(IMPORTS)) {
      const base = join(dirname(path), name)
      const next = ['.ts', '.svelte.ts', '/index.ts', ''].map((end) => `${base}${end}`).find((one) => code(one))
      if (next && moduleOf(next) === moduleOf(path)) go(next)
    }
  }
  for (const one of [...ALL.filter((path) => VERBS.test(read(path))), ...gates]) go(one)
  return [...found].sort()
}
const SESSION = 'a terminal tab’s own session file is read and written to connect it, never for an agent'
const TERMINAL = 'a picture the person dropped or pasted on a terminal is read for the terminal'
const NAME = 'the name of the agent verb, not the command'
interface Law {
  names: RegExp
  gates: string[]
  kept: Kept[]
  planted: string[]
  within?: string[]
}
const LAWS: Record<string, Law> = {
  'reads a file only through the gate that asks where the file really lies': {
    names:
      /\b(?:read_note|read_file|read_asset|read_snapshot|read_highlights|read_paper_text|fileBytes|workspace\.noteText|forReader|EVERYWHERE)\b|\bimport\s*\{[^}]*\b(?:readText|look|lookThrough)\b[^}]*\}\s*from\s*['"](?:\.\.\/)+platform\/src\/api['"]|\bimport\s*\*\s*as\s+\w+\s+from\s*['"](?:\.\.\/)+platform\/src\/api['"]|from\s*['"](?:\.\.\/)+platform\/src\/note-files['"]/,
    gates: [READ_GATE],
    kept: [
      [
        'lib/terminal/src/online/source.ts',
        "import { toBase64, isDesktop, isNative, readText } from '../../../platform/src/api'",
        SESSION,
      ],
      ['lib/agent-host/src/verbs.ts', 'read_note: readNote,', NAME],
      [
        'lib/chats-client/src/view/host-here.ts',
        'noteText: (path) => workspace.noteText(path),',
        'the card of a note linked in a chat is drawn for the person',
      ],
      ['lib/terminal/src/images.ts', "import { fileBytes } from '../../platform/src/api'", TERMINAL],
      ['lib/terminal/src/images.ts', 'return kind && { kind, bytes: () => fileBytes(path) }', TERMINAL],
    ],
    planted: [
      'const bytes = fileBytes(path)',
      `import { readText } from '../../platform/src/api'`,
      `import * as platform from '../../platform/src/api'`,
      `import { look } from '../../platform/src/note-files'`,
      'const words = await workspace.noteText(path)',
      'const held = await openDocument(forReader(path))',
      'const real = await reachedAt(EVERYWHERE, path)',
    ],
  },
  'writes over a file only through the gate that asks where the file really lies': {
    names: /\.(?:writeNote|editNote|changeNote)\(|\b(?:writeFile|writeBytes|writeTaking)\(|\b(?:write_note|write_bytes)\b/,
    gates: [WRITE_GATE],
    kept: [
      ['lib/agent-host/src/verbs.ts', 'write_note: writeNote,', NAME],
      [
        'lib/agent-host/src/reader-view.ts',
        "readersView(call, 'showing the scratchpad (write to it with write_note, tab scratchpad)')",
        NAME,
      ],
      [
        'lib/agent-host/src/tabs.ts',
        "if (words) await notes.writeNote(writerOf(call), { path: '', tab: made.id }, words)",
        'the words an agent gave a tab it has just opened, before it has any file',
      ],
      ['lib/terminal/src/online/source.ts', "await writeFile(path, text, 'there')", SESSION],
      ['lib/terminal/src/online/source.ts', "write: (text) => writeFile(path, text, 'there'),", SESSION],
    ],
    planted: ['await writeFile(path, words)', 'await notes.writeNote(who, place, words)'],
  },
  'makes no gate’s answer by itself': {
    names: /\bas\s+(?:Writing|Reached)\b|(?<![\w$.)\]])<(?:Writing|Reached)>/,
    gates: [READ_GATE, WRITE_GATE],
    kept: [],
    planted: ['const note = { place, relative } as Writing', 'const note = <Writing>{ place, relative }'],
  },
  'casts through unknown nowhere in the gates’ own modules': {
    names: /\bas\s+unknown\s+as\b/,
    gates: [],
    kept: [
      [
        'lib/agent-host/src/settings.ts',
        'const one = field as unknown as { get(): unknown; set(value: unknown): void }',
        'a setting row read as a field with get and set, no gate’s answer',
      ],
    ],
    planted: ['const note = { place, relative } as unknown as Writing'],
    within: ALL.filter((path) => [READ_GATE, WRITE_GATE].map(moduleOf).includes(moduleOf(path))),
  },
}
test.each(Object.entries(LAWS))('agent code %s', (_name, { names, gates, kept, planted, within }) => {
  const lines = (read: Source, path: string) =>
    read(path)
      .split('\n')
      .map((line) => line.trim())
  const past = (read: Source) =>
    (within ?? agentCode(read)).filter((path) => {
      const allowed = kept.filter(([file]) => file === path).map(([, line]) => line)
      const rest = lines(read, path).filter((line) => !allowed.includes(line))
      return !gates.includes(path) && names.test(rest.join('\n'))
    })
  expect(past(source)).toEqual([])
  expect(kept.filter(([file, line]) => !lines(source, file).includes(line))).toEqual([])
  const host = 'lib/agent-host/src/canvas.ts'
  for (const line of planted) {
    const forged: Source = (path) => (path === host ? `${line}\n${source(path)}` : source(path))
    expect(past(forged), line).toEqual([host])
  }
})
test('every module whose agent verbs are registered is in that scan', () => {
  const registered = (read: Source) => {
    const calls = ALL.flatMap((path) => read(path).match(/registerAgentVerbs\(/g) ?? []).length
    const modules = ALL.flatMap((path) =>
      [...read(path).matchAll(/registerAgentVerbs\([^\n]*?import\(\s*'(\.{1,2}\/[^']+)'\s*\)/g)].map(([, name = '']) =>
        moduleOf(join(dirname(path), name)),
      ),
    )
    return { modules, unnamed: calls - modules.length }
  }
  const missed = (read: Source) => {
    const scanned = new Set(agentCode(read).map(moduleOf))
    return registered(source).modules.filter((one) => !scanned.has(one))
  }
  expect(registered(source).modules).toContain(moduleOf(WRITE_GATE))
  expect([registered(source).unnamed, missed(source)]).toEqual([0, []])
  const verbs = 'lib/time/src/agent.ts'
  const elsewhere = source(verbs).replace(/'(?:\.\.\/)+agent-verbs\/src\/api'/, "'./verbs-elsewhere'")
  expect(missed((path) => (path === verbs ? elsewhere : source(path)))).toEqual([moduleOf(verbs)])
})
test('a gate’s answer is asked for by every read of a person’s file, and cannot be written by hand', () => {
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
  const note = { place: null, relative: 'x.md', reached: null, judged: { relative: 'x.md' } }
  expectTypeOf(note).not.toExtend<Writing>()
  expectTypeOf<{ [Key in keyof Writing]: Writing[Key] } & { relative: string }>().not.toExtend<Writing>()
  expectTypeOf('/s/Work/x.md').not.toExtend<Reached>()
})
