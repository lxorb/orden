import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const WORKFLOWS = join(import.meta.dirname, '../../../.github/workflows')
const REPORTS = /uses: \.\/\.github\/workflows\/nightly-report\.yml|bash scripts\/nightly-report\.sh/
test('every nightly workflow says a failed night on lxorb/orden-issues#1528', () => {
  const nightly = readdirSync(WORKFLOWS).filter(
    (name) => name.endsWith('.yml') && /^on:[\s\S]*?^ {2}schedule:/m.test(readFileSync(join(WORKFLOWS, name), 'utf8')),
  )
  expect(nightly).toContain('agents.yml')
  expect(nightly.filter((name) => !REPORTS.test(readFileSync(join(WORKFLOWS, name), 'utf8')))).toEqual([])
})
