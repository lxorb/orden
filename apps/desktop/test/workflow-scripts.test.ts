import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const ROOT = join(import.meta.dirname, '../../..')
const WORKFLOWS = join(ROOT, '.github/workflows')
const RUN = /(?:apps\/desktop\/test\/e2e|scripts)\/[\w./-]+\.(?:py|mjs|sh|ts)\b/g
test('every drive and script a workflow runs is still in the repo', () => {
  const gone = readdirSync(WORKFLOWS)
    .filter((name) => name.endsWith('.yml'))
    .flatMap((name) =>
      [...readFileSync(join(WORKFLOWS, name), 'utf8').matchAll(RUN)]
        .map(([path]) => path)
        .filter((path) => !existsSync(join(ROOT, path)))
        .map((path) => `${name}: ${path}`),
    )
  expect(gone).toEqual([])
})
const REAL_UPDATES = new Set(['release.yml', 'upgrade.yml'])
const NOWHERE = 'https://127.0.0.1:9/latest.json'
test('every app a workflow builds to drive looks for updates nowhere, so no real release lands a notice over what a drive checks', () => {
  const looking = readdirSync(WORKFLOWS)
    .filter((name) => name.endsWith('.yml') && !REAL_UPDATES.has(name))
    .flatMap((name) =>
      readFileSync(join(WORKFLOWS, name), 'utf8')
        .split(/\n(?= {2}[\w-]+:\s*$)/m)
        .filter((job) => /\btauri build\b/.test(job) && !job.includes(NOWHERE))
        .map((job) => `${name}: ${job.trimStart().split(':')[0]}`),
    )
  expect(looking).toEqual([])
})
