import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { expect, test } from 'vitest'
import { code, SOURCE, walk } from './files'

const READS = /\b(?:read_note|read_file|read_asset|fileBytes)\b/
const GATE = 'lib/reader-verbs/src/guarded.ts'
const KEPT: Record<string, string> = {
  'lib/agent-host/src/verbs.ts': 'read_note there is the name of the agent verb in the table, not the command',
  'lib/terminal/src/images.ts': 'reads a picture the person dropped or pasted on a terminal, for the terminal',
  'lib/terminal/src/online/source.ts': 'reads a terminal tab’s own session file to connect it, never for an agent',
}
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
function readsPastTheGate(source: (path: string) => string): string[] {
  return agentCode(source).filter((path) => path !== GATE && !(path in KEPT) && READS.test(source(path)))
}
test('an agent verb reads a file only through the gate that asks where the file really lies', () => {
  const source = (path: string) => readFileSync(join(SOURCE, path), 'utf8')
  expect(agentCode(source)).toEqual(expect.arrayContaining(['lib/time/src/agent.ts', 'lib/agent-host/src/canvas.ts']))
  expect(readsPastTheGate(source)).toEqual([])
  const planted = 'lib/time/src/agent.ts'
  const straight = (path: string) =>
    path === planted ? `${source(path)}\nconst bytes = fileBytes(path)` : source(path)
  expect(readsPastTheGate(straight)).toEqual([planted])
})
