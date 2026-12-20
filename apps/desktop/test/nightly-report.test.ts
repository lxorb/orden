import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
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
test('a failed phone job whose budgets were never judged says so (lxorb/orden-issues#2321)', () => {
  const bin = mkdtempSync(join(tmpdir(), 'orden-report-'))
  const step = (name: string, conclusion: string) => ({ name, conclusion })
  const budgets = "What was measured is within the app's budgets"
  const drive = 'The main path on an emulator, with no crash, ANR or panic'
  const job = (name: string, budget: string) => ({
    name,
    conclusion: 'failure',
    steps: [step(drive, 'failure'), step(budgets, budget)],
  })
  const jobs = { jobs: [job('gates / notes-android', 'skipped'), job('gates / todo-android', 'failure')] }
  const run = { name: 'publish-mobile', html_url: 'url', run_attempt: 1, head_branch: 'unstable', head_sha: 'sha' }
  writeFileSync(join(bin, 'jobs.json'), JSON.stringify(jobs))
  writeFileSync(join(bin, 'run.json'), JSON.stringify(run))
  writeFileSync(
    join(bin, 'gh'),
    `#!/usr/bin/env bash\nfor one in "$@"; do [ "\${last:-}" = --jq ] && filter=$one; last=$one; done\ncase $2 in *jobs*) at=jobs ;; *) at=run ;; esac\njq -r "$filter" "${bin}/$at.json"\n`,
    { mode: 0o755 },
  )
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, ISSUE: '1528', ISSUES_TOKEN: '' }
  const script = join(import.meta.dirname, '../../../scripts/report-failed-run.sh')
  const said = spawnSync('bash', [script, '1'], { encoding: 'utf8', env: { ...env, GITHUB_STEP_SUMMARY: '' } })
  expect(said.status).toBe(0)
  expect(said.stdout).toContain(`- gates / notes-android (failure): ${drive}; its budgets were not judged`)
  expect(said.stdout).toContain(`- gates / todo-android (failure): ${drive}, ${budgets}`)
})
