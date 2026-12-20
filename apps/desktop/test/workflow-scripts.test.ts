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
const SIGN_STEPS = [
  /^uses: actions\/checkout@[0-9a-f]{40}\n\s+with:\n\s+persist-credentials: false$/,
  /^uses: actions\/setup-node@[0-9a-f]{40}\n\s+with:\n\s+node-version: \d+\n\s+package-manager-cache: false$/,
  /^uses: actions\/download-artifact@[0-9a-f]{40}\n\s+with: \{ path: bundles, pattern: 'orden-\*' \}$/,
  /^name: The signer, as its lock pins it\n\s+working-directory: scripts\/signer\n\s+run: npm ci --ignore-scripts --no-audit --no-fund$/,
  /^name: Sign the updates\n\s+env:\n\s+TAURI_SIGNING_PRIVATE_KEY: \$\{\{ secrets\.TAURI_SIGNING_PRIVATE_KEY \}\}\n\s+TAURI_SIGNING_PRIVATE_KEY_PASSWORD: ''\n\s+run: node scripts\/updater-sign\.mjs sign bundles "[^"\n]+"$/,
  /^uses: actions\/upload-artifact@[0-9a-f]{40}\n\s+with:\n\s+name: signatures\n\s+if-no-files-found: error\n\s+path: bundles\/\*\*\/\*\.sig$/,
]
test('the update signing key reaches only the sign job, on its own runner, which builds nothing and runs nothing but the signer (lxorb/orden-issues#2310)', () => {
  const keyed = readdirSync(WORKFLOWS)
    .filter((name) => name.endsWith('.yml'))
    .flatMap((name) =>
      readFileSync(join(WORKFLOWS, name), 'utf8')
        .split(/\n(?= {2}[\w-]+:\s*$)/m)
        .filter((job) => job.includes('secrets.TAURI_SIGNING_PRIVATE_KEY'))
        .map((job) => ({ name, job: job.trimStart() })),
    )
  expect(keyed.map(({ name, job }) => `${name}: ${job.split(':')[0]}`)).toEqual(['release.yml: sign'])
  const sign = keyed[0]?.job ?? ''
  expect([...sign.matchAll(/^ {4}([\w-]+):/gm)].map(([, key]) => key)).toEqual([
    'needs',
    'if',
    'runs-on',
    'permissions',
    'steps',
  ])
  const steps = sign.split(/\n {6}- /).slice(1)
  expect(steps.map((step) => SIGN_STEPS.findIndex((shape) => shape.test(step.trimEnd())))).toEqual([0, 1, 2, 3, 4, 5])
})
test('publish waits for the sign job, drops every signature a build made, and takes only the sign job’s once they all hold, before it writes latest.json or uploads (lxorb/orden-issues#2310)', () => {
  const publish =
    readFileSync(join(WORKFLOWS, 'release.yml'), 'utf8')
      .split(/\n(?= {2}[\w-]+:\s*$)/m)
      .find((job) => job.trimStart().startsWith('publish:')) ?? ''
  expect(publish).toMatch(/^ {4}needs: \[[^\]\n]*\bsign\b[^\]\n]*\]$/m)
  expect(publish).toMatch(/^ {4}if: \$\{\{[^\n]*needs\.sign\.result == 'success'/m)
  const steps = publish.split(/\n {6}- /).slice(1)
  const at = (...parts: string[]) => steps.findIndex((step) => parts.every((part) => step.includes(part)))
  const order = [
    at("pattern: 'orden-*'"),
    at("find artifacts -name '*.sig' -delete"),
    at('name: signatures'),
    at('diff "$RUNNER_TEMP/signed" -', 'node scripts/updater-sign.mjs check artifacts'),
    at('scripts/update-manifest.mjs'),
    at('gh release upload'),
  ]
  expect(order.every((index) => index >= 0)).toBe(true)
  expect([...order].sort((a, b) => a - b)).toEqual(order)
})
