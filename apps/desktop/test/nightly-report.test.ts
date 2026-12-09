import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const WORKFLOWS = join(import.meta.dirname, '../../../.github/workflows')
const REPORTS = /uses: \.\/\.github\/workflows\/nightly-report\.yml|bash scripts\/report-failed-run\.sh/
const workflows = readdirSync(WORKFLOWS)
  .filter((name) => name.endsWith('.yml'))
  .map((name) => ({ name, text: readFileSync(join(WORKFLOWS, name), 'utf8') }))
test('every nightly workflow says a failed night on lxorb/orden-issues#1528', () => {
  const nightly = workflows.filter(({ text }) => /^on:[\s\S]*?^ {2}schedule:/m.test(text))
  expect(nightly.map(({ name }) => name)).toContain('agents.yml')
  expect(nightly.filter(({ text }) => !REPORTS.test(text)).map(({ name }) => name)).toEqual([])
})
test('no workflow writes to the issues of lxorb/orden, which has none since they moved to lxorb/orden-issues', () => {
  expect(
    workflows.filter(({ text }) => /repos\/\$\{?GITHUB_REPOSITORY\}?\/issues/.test(text)).map(({ name }) => name),
  ).toEqual([])
})
