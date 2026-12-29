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
  'check.yml rust actions/cache/save': [
    `if: ${ON_UNSTABLE} && steps.need.outputs.need == 'check' && steps.opencode.outputs.cache-hit != 'true'`,
  ],
  'android.yml build Swatinem/rust-cache': [`save-if: \${{ ${ON_UNSTABLE} }}`],
  'android.yml build actions/cache/save': [`if: ${ON_UNSTABLE} && steps.gradle.outputs.hit != 'true'`],
  'node/action.yml actions/cache/save': [
    `if: ${ON_UNSTABLE} && inputs.cache == 'true' && steps.restore.outputs.cache-hit != 'true'`,
  ],
  'web-unstable.yml deploy actions/cache/save': [`if: ${ON_UNSTABLE} && steps.release.outputs.cache-hit != 'true'`],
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
test('the update signing key reaches only the sign job, on its own runner, from the environment only a release may use, and it builds nothing and runs nothing but the signer (lxorb/orden-issues#2310)', () => {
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
    'environment',
    'permissions',
    'steps',
  ])
  expect(sign).toMatch(/^ {4}environment: update-signing$/m)
  expect(sign).toMatch(
    /^ {4}if: \$\{\{ !cancelled\(\) && \(github\.ref == 'refs\/heads\/unstable' \|\| startsWith\(github\.ref, 'refs\/tags\/v'\)\) && /m,
  )
  const steps = sign.split(/\n {6}- /).slice(1)
  expect(steps.map((step) => SIGN_STEPS.findIndex((shape) => shape.test(step.trimEnd())))).toEqual([0, 1, 2, 3, 4, 5])
})
test('a step of the release build that is given a secret hands it to no later step (lxorb/orden-issues#2319)', () => {
  const steps = readFileSync(join(WORKFLOWS, 'release.yml'), 'utf8').split(/\n(?= {6}- )/)
  const secret = steps.filter((step) => step.includes('secrets.'))
  expect(secret.length).toBeGreaterThan(1)
  expect(secret.filter((step) => step.includes('GITHUB_ENV') || step.includes('GITHUB_OUTPUT'))).toEqual([])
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
const MAY_BE_EMPTY = new Set(['workflow_dispatch', 'workflow_call', 'merge_group'])
function indentOf(line: string): number {
  return line.length - line.trimStart().length
}
function emptyMappings(text: string): string[] {
  const lines = text.split('\n')
  const found: string[] = []
  lines.forEach((line, index) => {
    const key = /^(\s*)(?:- )?([\w-]+):\s*$/.exec(line)
    if (!key || MAY_BE_EMPTY.has(key[2] ?? '')) return
    const next = lines
      .slice(index + 1)
      .find((candidate) => candidate.trim() !== '' && !candidate.trim().startsWith('#'))
    if (next === undefined || indentOf(next) <= indentOf(line)) found.push(`${index + 1}: ${line.trim()}`)
  })
  return found
}
test('no workflow has a key left without a value, which GitHub refuses to run', () => {
  const empty = readdirSync(WORKFLOWS).flatMap((name) =>
    emptyMappings(readFileSync(join(WORKFLOWS, name), 'utf8')).map((line) => `${name}: ${line}`),
  )
  expect(empty).toEqual([])
  expect(emptyMappings('env:\n\njobs:\n  a:\n    runs-on: x\n')).toEqual(['1: env:'])
})
