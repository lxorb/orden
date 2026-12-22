import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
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
const UNSEEN_AT_NIGHT: Record<string, Record<string, string>> = {
  'agents.yml': {
    watch:
      "${{ github.event_name != 'schedule' && (github.event_name != 'pull_request' || !github.event.pull_request.draft) }}",
  },
  'check.yml': { deploy: "github.event_name == 'push' && github.ref == 'refs/heads/main'" },
}
const jobsOf = (text: string) => {
  const section = text.slice(text.indexOf('\njobs:\n') + 7)
  return new Map(
    section.split(/^(?= {2}[\w-]+:\n)/m).map((job) => {
      const needs = /^ {4}needs: \[?([^\]\n]*)\]?$/m.exec(job)?.[1]?.split(', ') ?? []
      return [job.trimStart().split(':')[0] ?? '', { needs, when: /^ {4}if: (.*)$/m.exec(job)?.[1] ?? '', text: job }]
    }),
  )
}
test('the job that says a failed run waits for every job that can fail in it (lxorb/orden-issues#2299)', () => {
  const reporting = workflows.filter(({ name, text }) => name !== 'nightly-report.yml' && REPORTS.test(text))
  expect(reporting.map(({ name }) => name)).toContain('publish-mobile.yml')
  for (const { name, text } of reporting) {
    const jobs = jobsOf(text)
    const reports = [...jobs].filter(([, job]) => REPORTS.test(job.text)).map(([job]) => job)
    expect(reports, name).toHaveLength(1)
    const waited = new Set<string>()
    const next = [...jobs.get(reports[0]!)!.needs]
    while (next.length) {
      const job = next.pop()!
      if (!waited.has(job)) next.push(...(jobs.get(job)?.needs ?? []))
      waited.add(job)
    }
    const unseen = [...jobs.keys()].filter((job) => job !== reports[0] && !waited.has(job))
    const never = UNSEEN_AT_NIGHT[name] ?? {}
    expect(unseen, name).toEqual(Object.keys(never))
    for (const [job, when] of Object.entries(never)) expect(jobs.get(job)!.when, `${name} ${job}`).toBe(when)
  }
  const mobile = jobsOf(workflows.find(({ name }) => name === 'publish-mobile.yml')!.text)
  const night = /^\$\{\{ (.*) \}\}$/.exec(mobile.get('gates')!.when)?.[1]
  expect(night).toContain("github.event_name == 'workflow_dispatch'")
  expect(mobile.get('told')!.when).toBe(`\${{ failure() && ${night} }}`)
})
test('no workflow writes to the issues of lxorb/orden, which has none since they moved to lxorb/orden-issues', () => {
  expect(
    workflows.filter(({ text }) => /repos\/\$\{?GITHUB_REPOSITORY\}?\/issues/.test(text)).map(({ name }) => name),
  ).toEqual([])
})
const STUB = `#!/usr/bin/env bash
set -e
for one in "$@"; do
  case $one in */logs) cat "$BIN/$(basename "$(dirname "$one")").log"; exit ;; esac
  [ "$last" != --jq ] || filter=$one
  last=$one
done
case $2 in
  */comments) printf '%s\\n' "$GH_TOKEN" "$2" "$4" >"$BIN/comment" ;;
  */runs/*/jobs*) jq -r "$filter" "$BIN/$(basename "$(dirname "$2")").json" ;;
  */workflows/*) jq -r "$filter" "$BIN/runs.json" ;;
  *) jq -r "$filter" "$BIN/run.json" ;;
esac
`
const report = (before: Record<string, string[]> | null, now: Record<string, string[]>, issuesToken: string) => {
  const bin = mkdtempSync(join(tmpdir(), 'orden-report-'))
  const put = (name: string, what: unknown) => writeFileSync(join(bin, name), JSON.stringify(what))
  const night = (run: number, failed: Record<string, string[]>) => {
    const steps = [{ name: 'the drive', conclusion: 'failure' }]
    const jobs = Object.keys(failed).map((name, at) => ({ id: run * 10 + at, name, conclusion: 'failure', steps }))
    put(`${run}.json`, { jobs: [...jobs, { id: 99, name: 'apps', conclusion: 'success', steps: [] }] })
    for (const { id, name } of jobs)
      writeFileSync(
        join(bin, `${id}.log`),
        [...failed[name]!, 'Process completed with exit code 1.'].map((said) => `2026Z ##[error]${said}\r\n`).join(''),
      )
  }
  night(2, now)
  if (before) night(1, before)
  put('runs.json', { workflow_runs: before ? [{ id: 1, html_url: 'last-url', conclusion: 'failure' }] : [] })
  put('run.json', { name: 'publish-mobile', html_url: 'url', run_attempt: 1, head_branch: 'unstable', head_sha: 'sha' })
  for (const name of ['gh', 'curl']) writeFileSync(join(bin, name), STUB, { mode: 0o755 })
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, BIN: bin, GH_TOKEN: 'run-token', ISSUE: '1528' }
  const script = join(import.meta.dirname, '../../../scripts/report-failed-run.sh')
  const said = spawnSync('bash', [script, '2'], {
    encoding: 'utf8',
    env: { ...env, ISSUES_TOKEN: issuesToken, GITHUB_STEP_SUMMARY: join(bin, 'summary') },
  })
  const comment = existsSync(join(bin, 'comment')) ? readFileSync(join(bin, 'comment'), 'utf8') : ''
  return { said, comment, summary: readFileSync(join(bin, 'summary'), 'utf8') }
}
test('a failure the run before did not have is told apart from one it had, whatever the numbers in it (lxorb/orden-issues#2299)', () => {
  const { said, comment } = report(
    { notes: ['OVER notes memoryGrowth 4, at most 2 allowed'], todo: ['the timeline never came'], chat: [] },
    {
      notes: ['OVER notes memoryGrowth 8.5, at most 2 allowed', 'OVER notes memoryPss 271, at most 270 allowed'],
      todo: ['the reminder never rang'],
      chat: [],
    },
    'issues-token',
  )
  expect(said.status, said.stderr).toBe(0)
  expect(comment).toBe(`issues-token
repos/lxorb/orden-issues/issues/1528/comments
body=publish-mobile run url (attempt 1) on unstable at sha failed.

New since the run before (last-url):
- notes: OVER notes memoryPss 271, at most 270 allowed
- todo: the reminder never rang
- chat: its log gives no reason

Failed in the run before too:
- notes (failure): the drive
- notes: OVER notes memoryGrowth 8.5, at most 2 allowed
- todo (failure): the drive
- chat (failure): the drive

`)
})
test('a report that reaches nobody fails, after the run has said it (lxorb/orden-issues#2299)', () => {
  const { said, comment, summary } = report(null, { notes: ['it stopped'] }, '')
  expect(said.status).not.toBe(0)
  expect(said.stderr).toContain('NIGHTLY_ISSUES_TOKEN is not set')
  expect(comment).toBe('')
  expect(summary).toContain('New since the run before (none):\n- notes (failure): the drive\n- notes: it stopped\n')
})
