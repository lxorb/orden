import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { explain, held, write, type Counts } from '../../../scripts/ratchet'

const roots: string[] = []
const BASELINE = 'apps/desktop/test/rule.baseline.json'
function repo(baseline: Counts | null, counted: Record<string, unknown> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'ratchet-'))
  roots.push(root)
  mkdirSync(join(root, 'apps/desktop/test'), { recursive: true })
  mkdirSync(join(root, 'scripts/ratchets'), { recursive: true })
  if (baseline) writeFileSync(join(root, BASELINE), JSON.stringify(baseline))
  const shown = Object.entries(counted).map(([path, count]) => `${JSON.stringify(path)}: ${String(count)}`)
  writeFileSync(join(root, 'scripts/ratchets/rule.ts'), `export function count() { return { ${shown.join(', ')} } }\n`)
  return root
}
const stored = (root: string) => (existsSync(join(root, BASELINE)) ? readFileSync(join(root, BASELINE), 'utf8') : null)
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function random(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648
    return state / 2147483648
  }
}
function someCounts(next: () => number): Counts {
  const out: Counts = {}
  for (const path of ['a.ts', 'b.ts', 'c.svelte', 'd/e.ts', 'f.css']) {
    const count = Math.floor(next() * 4)
    if (count > 0) out[path] = count
  }
  return out
}

describe('a rule counted per file only shrinks', () => {
  test('a file counted above its baseline is reported as grown', async () => {
    const found = await held('rule', repo({ 'a.ts': 2, 'b.ts': 1, 'c.ts': 4 }, { 'a.ts': 3, 'b.ts': 1, 'c.ts': 1 }))
    expect(found.grown).toEqual([{ path: 'a.ts', was: 2, now: 3 }])
    expect(explain('rule', found)).toContain('a.ts: 3, baseline 2: take out what was added')
    expect(explain('rule', found)).not.toContain('--write')
  })

  test('a counted file the baseline does not name is reported as fresh', async () => {
    const found = await held('rule', repo({ 'a.ts': 2 }, { 'a.ts': 2, 'new.ts': 1 }))
    expect(found).toEqual({ missing: false, grown: [], fresh: [{ path: 'new.ts', was: 0, now: 1 }], stale: [] })
    expect(explain('rule', found)).toContain('new.ts: 1, not in the baseline: take out what was added')
  })

  test('a rule without a baseline is told to create it, not to take out what it counts', async () => {
    const found = await held('rule', repo(null, { 'new.ts': 1 }))
    expect(found.fresh).toEqual([{ path: 'new.ts', was: 0, now: 1 }])
    expect(explain('rule', found)).toContain('create it with node scripts/ratchet.ts rule --write')
    expect(explain('rule', found)).not.toContain('take out')
  })

  test('a count below its baseline is stale until the baseline is written, then held', async () => {
    const root = repo({ 'a.ts': 3, 'gone.ts': 1 }, { 'a.ts': 1 })
    const found = await held('rule', root)
    expect(found.stale).toEqual([
      { path: 'a.ts', was: 3, now: 1 },
      { path: 'gone.ts', was: 1, now: 0 },
    ])
    expect(explain('rule', found)).toContain('run node scripts/ratchet.ts rule --write in the same commit')
    write('rule', { 'a.ts': 1 }, root)
    expect(explain('rule', await held('rule', root))).toBe('')
    expect(stored(root)).toBe('{\n  "a.ts": 1\n}\n')
  })

  test('writing never raises a count or adds a file, and leaves the baseline as it was while one is grown or fresh', () => {
    const next = random(2140)
    for (let round = 0; round < 200; round++) {
      const was = someCounts(next)
      const now = someCounts(next)
      const root = repo(was)
      const before = stored(root)
      const found = write('rule', now, root)
      const written = JSON.parse(stored(root) ?? '{}') as Counts
      for (const [path, count] of Object.entries(written)) expect(count).toBeLessThanOrEqual(was[path] ?? 0)
      if (found.grown.length + found.fresh.length > 0) expect(stored(root)).toBe(before)
    }
  })

  test('writing is refused while a count is grown or a file is fresh', () => {
    for (const now of [{ 'a.ts': 3 }, { 'a.ts': 1, 'new.ts': 1 }]) {
      const root = repo({ 'a.ts': 2, 'b.ts': 4 })
      const before = stored(root)
      const found = write('rule', now, root)
      expect(found.grown.length + found.fresh.length).toBe(1)
      expect(stored(root)).toBe(before)
    }
  })

  test('a missing baseline is written from the counts, sorted and without zeros', () => {
    const root = repo(null)
    write('rule', { 'z.ts': 2, 'a.ts': 1, 'm.ts': 0 }, root)
    expect(stored(root)).toBe('{\n  "a.ts": 1,\n  "z.ts": 2\n}\n')
  })

  test('a counter that gives anything but a whole count of zero or more is an error naming its file and value', async () => {
    for (const bad of ['NaN', '-1', '1.5', '"2"']) {
      await expect(held('rule', repo({ 'a.ts': 2 }, { 'a.ts': bad }))).rejects.toThrow(
        new RegExp(`rule\\.ts counts ${bad.replace(/"/g, '').replace('.', '\\.')} for a\\.ts`),
      )
    }
  })
})
