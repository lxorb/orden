import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const STUB = `#!/usr/bin/env bash
set -e
for one in "$@"; do
  case $one in */logs) cat "$BIN/$(basename "$(dirname "$one")").log"; exit ;; esac
  [ "$last" != --jq ] || filter=$one
  last=$one
done
case $2 in
  */check-runs/*) file=$(basename "$(dirname "$2")") ;;
  */runs/*/jobs*) file=jobs-$(basename "$(dirname "$2")") ;;
  */runs/this) file=this ;;
  */workflows/failed-runs.yml/*) file=looks ;;
  */workflows/*) file=before ;;
  *status=*) file=\${2#*status=} file=\${file%%&*} ;;
esac
jq -r "$filter" "$BIN/$file.json"
`
interface Run {
  jobs: Record<string, string[]>
  conclusion?: string
  because?: string
  more?: object
}
const look = (now: Run | null, before: Run[] = [], looks: [conclusion: string, at: string][] = [['success', '02']]) => {
  const bin = mkdtempSync(join(tmpdir(), 'orden-failed-runs-'))
  const put = (name: string, what: unknown) => writeFileSync(join(bin, `${name}.json`), JSON.stringify(what))
  const run = (id: number, { jobs, conclusion = 'failure', because = '', more = {} }: Run) => {
    const steps = [{ name: 'the drive', conclusion }]
    const bad = Object.entries(jobs).map(([name, said], at) => ({ id: id * 10 + at, name, conclusion, steps, said }))
    put(`jobs-${id}`, { jobs: [...bad, { id: 99, name: 'apps', conclusion: 'success', steps: [] }] })
    for (const { id, said } of bad) {
      put(`${id}`, [{ message: because }, { message: 'The operation was canceled.' }])
      const lines = [...said, 'Process completed with exit code 1.'].map((one) => `2026Z ##[error]${one}\r\n`)
      writeFileSync(join(bin, `${id}.log`), lines.join(''))
    }
    return {
      ...{ id, name: 'phone', html_url: `url-${id}`, run_attempt: 1, head_branch: 'unstable', head_sha: 'sha' },
      ...{ conclusion, event: 'push', path: '.github/workflows/phone.yml', workflow_id: 7 },
      ...{ created_at: '2026-12-30T01:00:00Z', updated_at: '2026-12-30T02:30:00Z', ...more },
    }
  }
  for (const end of ['failure', 'cancelled', 'timed_out', 'startup_failure']) put(end, { workflow_runs: [] })
  if (now) put(now.conclusion ?? 'failure', { workflow_runs: [run(9, now)] })
  put('before', { workflow_runs: before.map((one, at) => run(8 - at, one)) })
  put('this', { created_at: '2026-12-30T03:00:00Z' })
  put('looks', { workflow_runs: looks.map(([conclusion, at]) => ({ conclusion, created_at: `2026-12-30T${at}:00:00Z` })) })
  for (const name of ['gh', 'curl']) writeFileSync(join(bin, name), STUB, { mode: 0o755 })
  const script = join(import.meta.dirname, '../../../scripts/failed-runs.sh')
  const { GITHUB_STEP_SUMMARY: _, ...env } = process.env
  const { status, stdout, stderr } = spawnSync('bash', [script], {
    encoding: 'utf8',
    env: { ...env, PATH: `${bin}:${env.PATH}`, BIN: bin, GH_TOKEN: 'run-token', GITHUB_RUN_ID: 'this' },
  })
  return { status, stderr, said: stdout.replaceAll('%0A', '\n') }
}
const LIMIT = 'The job has exceeded the maximum execution time of 30m0s'
const PUSHED = 'Canceling since a higher priority waiting request for phone-refs/heads/unstable-push exists'
const cancelled = (because: string): Run => ({ jobs: { test: [] }, conclusion: 'cancelled', because })
test('a failure the run before did not have is told apart from one it had, whatever the numbers in it (lxorb/orden-issues#2299)', () => {
  const { status, stderr, said } = look(
    {
      jobs: {
        notes: ['OVER notes memoryGrowth 8.5, at most 2 allowed', 'OVER notes memoryPss 271, at most 270 allowed'],
        todo: ['the reminder never rang'],
        chat: [],
      },
    },
    [
      cancelled(PUSHED),
      { jobs: { notes: ['OVER notes memoryGrowth 4, at most 2 allowed'], todo: ['the timeline never came'], chat: [] } },
    ],
  )
  expect(status, stderr).toBe(1)
  expect(said).toContain(`phone run url-9 (attempt 1) on unstable at sha failed.

New since the run before (url-7):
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
test('a job cut off by its limit is told, one cancelled by a newer push is not (lxorb/orden-issues#3440)', () => {
  const cut = look(cancelled(LIMIT))
  expect(cut.status, cut.stderr).toBe(1)
  expect(cut.said).toContain(`- test (cancelled): the drive\n- test: ${LIMIT}\n`)
  const pushed = look(cancelled(PUSHED))
  expect(pushed.status, pushed.stderr).toBe(0)
  expect(pushed.said).not.toContain('::error')
})
test('only a run nobody started by hand is told, and once (lxorb/orden-issues#3440)', () => {
  const told = (more: object) => look({ jobs: { notes: ['it stopped'] }, more }).status
  const by = (login: string) => ({ event: 'workflow_dispatch', triggering_actor: { login } })
  expect(told(by('github-actions[bot]'))).toBe(1)
  expect(told(by('somebody'))).toBe(0)
  expect(told({ event: 'pull_request_target' })).toBe(0)
  expect(told({ head_branch: 'v1.0.0' })).toBe(1)
  expect(told({ head_branch: 'pl-1-one' })).toBe(0)
  expect(told({ updated_at: '2026-12-30T02:00:00Z' })).toBe(0)
  expect(told({ updated_at: '2026-12-30T03:00:00Z' })).toBe(1)
})
test('what a look that was itself cut off should have told, the next one tells (lxorb/orden-issues#3440)', () => {
  const early = { jobs: { notes: ['it stopped'] }, more: { updated_at: '2026-12-30T01:30:00Z' } }
  expect(look(early).status).toBe(0)
  const looks: [string, string][] = [
    ['cancelled', '02'],
    ['failure', '01'],
  ]
  expect(look(early, [], looks).status).toBe(1)
})
test('a look GitHub does not answer is red, never a quiet green (lxorb/orden-issues#3440)', () => {
  expect(look(null).status).toBe(0)
  const { status, stderr } = look({ jobs: {}, conclusion: 'cancelled', more: { head_branch: 7 } })
  expect(status).not.toBe(0)
  expect(stderr).toContain('jq: error')
})
