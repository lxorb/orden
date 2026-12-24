import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, test } from 'vitest'

test('a test file that never ends turns the run red under its name, and the others still run', () => {
  const vitest = join(import.meta.dirname, '../node_modules/vitest/vitest.mjs')
  const config = join(import.meta.dirname, 'test-ends/ends.config.ts')
  const ran = spawnSync(process.execPath, [vitest, 'run', '--config', config], { encoding: 'utf8' })
  const said = ran.stdout + ran.stderr
  expect(said.match(/[\w-]+\.ts did not end within/g)?.sort()).toEqual([
    'never-loads.ts did not end within',
    'never-returns.ts did not end within',
  ])
  expect(said).toContain('1 passed')
  expect(ran.status).toBe(1)
}, 120_000)
