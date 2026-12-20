import { execFileSync } from 'node:child_process'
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
const ON_UNSTABLE =
  "github.ref == 'refs/heads/unstable' && (github.event_name == 'push' || github.event_name == 'schedule')"
const CACHES: Record<string, { says: RegExp; none?: string[] }> = {
  'Swatinem/rust-cache': { says: /^(?:save-if|lookup-only):/, none: ['save-if: false'] },
  'actions/setup-node': { says: /^(?:cache|package-manager-cache):/, none: ['package-manager-cache: false'] },
  'actions/setup-java': { says: /^cache:/, none: [] },
  'gradle/actions/setup-gradle': { says: /^cache-[\w-]+:/ },
  'actions/cache': { says: /^if:/ },
  'actions/cache/save': { says: /^if:/ },
}
const SAVERS: Record<string, string[]> = {
  'check.yml rust Swatinem/rust-cache': [
    "lookup-only: ${{ env.WARM == 'true' && github.event_name == 'push' }}",
    'save-if: ${{ env.WARM }}',
  ],
  'android.yml build Swatinem/rust-cache': [`save-if: \${{ ${ON_UNSTABLE} }}`],
  'android.yml build gradle/actions/setup-gradle': [
    'cache-provider: basic',
    `cache-read-only: \${{ !(${ON_UNSTABLE}) }}`,
  ],
  'node/action.yml actions/cache/save': [
    `if: ${ON_UNSTABLE} && inputs.cache == 'true' && steps.restore.outputs.cache-hit != 'true'`,
  ],
  'web-unstable.yml deploy actions/cache/save': [`if: ${ON_UNSTABLE} && steps.release.outputs.cache-hit != 'true'`],
  'phone.yml android gradle/actions/setup-gradle': [
    'cache-provider: basic',
    `cache-read-only: \${{ !(${ON_UNSTABLE}) }}`,
  ],
}
const cacheSteps = () => {
  const actions = join(ROOT, '.github/actions')
  const files = [
    ...readdirSync(WORKFLOWS).map((name) => ({ name, file: join(WORKFLOWS, name) })),
    ...readdirSync(actions).map((name) => ({ name: `${name}/action.yml`, file: join(actions, name, 'action.yml') })),
  ]
  const indent = (line: string) => line.length - line.trimStart().length
  return files.flatMap(({ name, file }) => {
    const lines = readFileSync(file, 'utf8').split('\n')
    return lines.flatMap((line, at) => {
      if (!line.trimStart().startsWith('- ')) return []
      const end = lines.findIndex((next, i) => i > at && next.trim() !== '' && indent(next) <= indent(line))
      const block = [line.trim().slice(2), ...lines.slice(at + 1, end < 0 ? undefined : end).map((next) => next.trim())]
      const action = block.map((next) => /^uses: ([^@\s]+)@/.exec(next)?.[1] ?? '').find((uses) => CACHES[uses])
      const cache = action && CACHES[action]
      if (!action || !cache) return []
      const jobs = lines.indexOf('jobs:')
      const job = lines
        .slice(jobs < 0 ? at : jobs, at)
        .reverse()
        .find((next) => /^ {2}[\w-]+:$/.test(next))
      return [{ who: [name, job?.trim().slice(0, -1), action].filter(Boolean).join(' '), action, cache, block }]
    })
  })
}
test('a cache is saved only by a push to unstable or its nightly run, whose caches every branch reads, and only where it is listed (lxorb/orden-issues#2316)', () => {
  const steps = cacheSteps().map(({ who, action, cache, block }) => ({
    who,
    action,
    none: cache.none,
    saves: block.filter((line) => cache.says.test(line)),
  }))
  expect(
    steps
      .filter(({ who }) => SAVERS[who])
      .map(({ who }) => who)
      .sort(),
  ).toEqual(Object.keys(SAVERS).sort())
  expect(steps).toEqual(
    steps.map(({ who, action, none }) => ({
      who,
      action,
      none,
      saves: SAVERS[who] ?? none ?? ['a cache this step saves, listed in SAVERS'],
    })),
  )
  const check = readFileSync(join(WORKFLOWS, 'check.yml'), 'utf8')
  expect(check).toContain(
    '          fi\n          if [ "$GITHUB_EVENT_NAME" != workflow_dispatch ] && git cat-file -e "$BASE^{commit}" 2>/dev/null; then\n            android=$(bash scripts/android-touched.sh "$BASE" "$GITHUB_SHA")\n',
  )
})
test('after the jobs of a push to unstable or its nightly run save, only the newest cache of each kind they save is kept (lxorb/orden-issues#2316)', () => {
  const check = readFileSync(join(WORKFLOWS, 'check.yml'), 'utf8')
  const prune = check.slice(check.indexOf('\n  prune:\n'), check.indexOf('\n  report:\n'))
  expect(prune).toContain('needs: [rust, android-check]\n')
  expect(prune).toContain(`if: \${{ !cancelled() && ${ON_UNSTABLE} }}\n`)
  expect(prune).toContain('run: bash scripts/prune-caches.sh "$GITHUB_REF"\n')
  const program = /jq -rs '([^']*)'/.exec(readFileSync(join(ROOT, 'scripts/prune-caches.sh'), 'utf8'))?.[1] ?? ''
  const caches = [
    ['v0-rust-check-Linux-x64-oldimage-locka', 10],
    ['v0-rust-check-Linux-x64-newimage-locka', 11],
    ['v0-rust-check-Linux-x64-oldimage-lockb', 12],
    ['v0-rust-android-Linux-x64-oldimage-locka', 10],
    ['v0-rust-android-Linux-x64-oldimage-lockb', 12],
    ['node-cache-Linux-x64-pnpm-locka', 10],
    ['node-cache-Linux-x64-pnpm-lockb', 12],
    ['v0-rust-other-Linux-x64-oldimage-locka', 10],
  ].map(([key, day]) => JSON.stringify({ id: day, key, created_at: `2026-12-${day}T00:00:00Z` }))
  const pruned = execFileSync('jq', ['-rs', program], { input: caches.join('\n'), encoding: 'utf8' })
  expect(
    pruned
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split('\t')[1])
      .sort(),
  ).toEqual([
    'node-cache-Linux-x64-pnpm-locka',
    'v0-rust-android-Linux-x64-oldimage-locka',
    'v0-rust-check-Linux-x64-oldimage-locka',
  ])
  expect(readFileSync(join(ROOT, '.github/actions/node/action.yml'), 'utf8')).toContain(
    'echo "key=node-cache-$RUNNER_OS-',
  )
  expect(
    cacheSteps()
      .filter(({ who, action }) => SAVERS[who] && action === 'Swatinem/rust-cache')
      .map(({ block }) => block.find((line) => line.startsWith('shared-key: ')))
      .sort(),
  ).toEqual(['shared-key: android', 'shared-key: check'])
})
test('every Rust cache is shared by its key and kept only from a build that passed, and the check saves its own from a push to unstable or its nightly run, which still tests (lxorb/orden-issues#2306)', () => {
  const caches = cacheSteps().filter(({ action }) => action === 'Swatinem/rust-cache')
  expect(caches.length).toBeGreaterThan(0)
  expect(
    caches.map(({ who, block }) => ({
      who,
      shared: block.some((line) => line.startsWith('shared-key: ')),
      onFailure: block.some((line) => line.startsWith('cache-on-failure:')),
    })),
  ).toEqual(caches.map(({ who }) => ({ who, shared: true, onFailure: false })))
  const check = readFileSync(join(WORKFLOWS, 'check.yml'), 'utf8')
  expect(check).toMatch(/push:\n {4}branches: \[[^\]]*\bunstable\b/)
  expect(check).toContain(
    "cancel-in-progress: ${{ github.ref != 'refs/heads/main' && github.ref != 'refs/heads/unstable' }}\n",
  )
  expect(check).toContain(
    'if [ "$GITHUB_EVENT_NAME" = push ] && [ "$GITHUB_REF" = refs/heads/unstable ]; then\n            jobs="rust-linux rust-windows rust-macos"\n',
  )
  const rust = check.slice(check.indexOf('\n  rust:\n'), check.indexOf('\n  windows-probe:\n'))
  expect(rust).toContain(`WARM: \${{ ${ON_UNSTABLE} }}\n`)
  expect(rust).toContain('if [ "$WARM" != true ] || [ "$GITHUB_EVENT_NAME" != push ]; then\n            need=check\n')
  const after = rust
    .slice(rust.indexOf('- id: need\n'))
    .split(/\n(?= {6}- )/)
    .slice(1)
  const need = /\n {8}if: .*steps\.need\.outputs\.need [!=]= '(?:none|check)'/
  expect(after.length).toBeGreaterThan(0)
  expect(after.filter((step) => !need.test(step))).toEqual([])
})
test('every night check.yml runs each of its jobs on unstable, and a red night is reported through report-failed-run (lxorb/orden-issues#2316)', () => {
  const check = readFileSync(join(WORKFLOWS, 'check.yml'), 'utf8')
  expect(check).toMatch(/\n {2}schedule:\n {4}- cron: '[\d *]+'\n/)
  expect(check).toContain('echo "nothing to compare against; running every job"\n            jobs=$ALL\n')
  const jobs = [...check.slice(check.indexOf('\njobs:\n')).matchAll(/^ {2}([\w-]+):$/gm)].map(([, job]) => job)
  const report = check.slice(check.indexOf('\n  report:\n'))
  expect(report).toContain("if: ${{ failure() && github.event_name == 'schedule' }}\n")
  expect(report).toContain('uses: ./.github/workflows/nightly-report.yml\n')
  expect((/needs: \[([^\]]*)\]/.exec(report)?.[1] ?? '').split(', ').sort()).toEqual(
    jobs.filter((job) => job !== 'report' && job !== 'deploy').sort(),
  )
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
