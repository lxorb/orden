import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { ROOT, walk } from './files'

const SRC = join(ROOT, 'apps', 'desktop', 'src')
const TRACE = readFileSync(join(SRC, 'lib', 'platform', 'src', 'trace.ts'), 'utf8')
const PREFIX = /performance\.mark\(`([^`$]*)\$\{step\}`\)/.exec(TRACE)?.[1] ?? ''
const marking = walk(SRC, (path) => /\.(ts|svelte)$/.test(path) && !path.includes('.test.'))
  .map((path) => readFileSync(path, 'utf8'))
  .filter((text) =>
    /import \{[^}]*\bmark(?:Painted)?\b[^}]*\} from '[./]*(?:lib\/)?(?:platform\/src\/api|trace)'/.test(text),
  )
const STEPS = new Set(
  marking.flatMap((text) => [...text.matchAll(/\bmark(?:Painted)?\('([^']+)'\)/g)].map((found) => found[1] ?? '')),
)
const DRIVES = [
  ...walk(join(ROOT, 'apps', 'desktop', 'test', 'e2e'), (path) => path.endsWith('.py')),
  ...walk(join(ROOT, 'scripts'), (path) => /\.(py|mjs|ts|sh)$/.test(path)),
].map((path) => ({ path: path.slice(ROOT.length), text: readFileSync(path, 'utf8') }))
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
describe('the launch marks a drive waits for', () => {
  test('come from one prefix in trace.ts', () => {
    expect(PREFIX).toMatch(/^\w+: $/)
    expect(STEPS).toContain('launch order finished')
    expect(STEPS).toContain('start')
  })
  test('are named with the prefix the app marks them with', () => {
    const steps = [...STEPS].map(escaped).join('|')
    const named = new RegExp(`(?:getEntriesByName\\(|marks\\.get\\(|LAUNCHED = )(['"])(\\w+): (${steps})\\1`, 'g')
    const wrong = DRIVES.flatMap(({ path, text }) =>
      [...text.matchAll(named)].filter((found) => `${found[2]}: ` !== PREFIX).map((found) => `${path}: ${found[0]}`),
    )
    expect(wrong).toEqual([])
  })
})
