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
test('every Rust a workflow builds with is the one rust-toolchain.toml names, by its exact version (lxorb/orden-issues#2174)', () => {
  expect(readFileSync(join(ROOT, 'rust-toolchain.toml'), 'utf8')).toMatch(/^channel = "\d+\.\d+\.\d+"$/m)
  const actions = join(ROOT, '.github/actions')
  const installer = join(actions, 'rust', 'action.yml')
  expect(readFileSync(installer, 'utf8')).toContain('rustup toolchain install --no-self-update\n')
  const files = [
    ...readdirSync(WORKFLOWS).map((name) => join(WORKFLOWS, name)),
    ...readdirSync(actions).map((name) => join(actions, name, 'action.yml')),
  ].filter((file) => file !== installer)
  const named =
    /dtolnay\/rust-toolchain|\btoolchain:|\brustup (?:install|toolchain|default|override|update|set)\b|RUSTUP_TOOLCHAIN|\b(?:cargo|rustc|rustup) \+/
  const own = files.flatMap((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => named.test(line))
      .map((line) => `${file.slice(ROOT.length + 1)}: ${line.trim()}`),
  )
  expect(own).toEqual([])
})
test('check.yml takes the jobs asked as words, so one shaped like an option of echo is refused and none asked fails (lxorb/orden-issues#2174)', () => {
  const check = readFileSync(join(WORKFLOWS, 'check.yml'), 'utf8')
  expect(check).toContain('read -ra asked <<<"$ASKED"\n            jobs=${asked[*]}\n')
  expect(check).toContain('if [ -z "$jobs" ]; then echo "::error::no job asked')
  expect(check).not.toMatch(/\$\((?:echo|printf)[^)]*\$ASKED/)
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
