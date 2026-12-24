import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, test } from 'vitest'
import { ROOT } from './files'

const TEMP = mkdtempSync(join(tmpdir(), 'orden-deploy-worker-'))
afterAll(() => rmSync(TEMP, { recursive: true, force: true }))
const UNKNOWN = 'An unknown error has occurred. [code: 10013]'
function deploys(...answers: string[]) {
  const at = mkdtempSync(join(TEMP, 'run-'))
  answers.forEach((answer, index) => writeFileSync(join(at, `answer-${String(index + 1)}`), answer))
  writeFileSync(join(at, 'sleep'), `#!/bin/sh\necho "$1" >>"${at}/waits"\n`, { mode: 0o755 })
  const deploy = `echo x >>"${at}/runs"; answer="${at}/answer-$(wc -l <"${at}/runs" | tr -d ' ')"; cat "$answer" >&2; ! [ -s "$answer" ] || exit 7`
  const { status } = spawnSync('bash', [join(ROOT, 'scripts/deploy-worker.sh'), 'bash', '-c', deploy], {
    env: { ...process.env, PATH: `${at}:${process.env.PATH ?? ''}` },
  })
  const lines = (name: string) =>
    existsSync(join(at, name)) ? readFileSync(join(at, name), 'utf8').trim().split('\n') : []
  return { status, runs: lines('runs').length, waits: lines('waits') }
}
test('a deploy Cloudflare did not answer in time is tried twice more, and then fails as it did', () => {
  expect(deploys('POST /assets -> 502 Bad Gateway', UNKNOWN, '')).toEqual({ status: 0, runs: 3, waits: ['20', '60'] })
  expect(deploys(UNKNOWN, UNKNOWN, UNKNOWN, '')).toEqual({ status: 7, runs: 3, waits: ['20', '60'] })
})
test('a deploy that worked, or was refused, runs once', () => {
  expect(deploys('')).toEqual({ status: 0, runs: 1, waits: [] })
  expect(deploys('Authentication error [code: 10000]', '')).toEqual({ status: 7, runs: 1, waits: [] })
})
test('both workflows that deploy app.orden.so try the deploy again, and never the migration', () => {
  for (const name of ['web-unstable.yml', 'check.yml']) {
    const workflow = readFileSync(join(ROOT, '.github/workflows', name), 'utf8')
    const again = [...workflow.matchAll(/scripts\/deploy-worker\.sh"? (.*)/g)].map(([, command]) => command)
    expect(again, name).toEqual([expect.stringMatching(/^pnpm --filter \S+sync run deploy \\$/)])
    expect(workflow.match(/run deploy\b/g), name).toHaveLength(1)
  }
})
