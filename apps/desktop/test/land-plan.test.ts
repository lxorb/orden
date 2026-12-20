import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'

const ROOT = resolve(import.meta.dirname, '../../..')
const LIB = 'apps/desktop/src/lib'
const TESTED = '{ "scripts": { "test": "vitest run" } }\n'
const TREE: Record<string, string> = {
  'scripts/modules.mjs': readFileSync(join(ROOT, 'scripts/modules.mjs'), 'utf8'),
  [`${LIB}/a/module.json`]: '{ "name": "a" }\n',
  [`${LIB}/a/src/x.ts`]: 'export const x = 1\n',
  [`${LIB}/b/module.json`]: '{ "name": "b" }\n',
  [`${LIB}/b/src/y.ts`]: 'export const y = 1\n',
  [`${LIB}/b/src/y.test.ts`]: '\n',
  'apps/desktop/test/guard.test.ts': '\n',
  'packages/p/package.json': TESTED,
  'packages/p/src/z.ts': 'export const z = 1\n',
}
const SYNC = { 'services/sync/package.json': TESTED, 'scripts/scanning-tests.txt': `${LIB}/b/src/y.test.ts\n` }

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
const git = (dir: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    cwd: dir,
    env,
    encoding: 'utf8',
  }).trim()

function commit(dir: string, files: Record<string, string | null>) {
  for (const [file, text] of Object.entries(files)) {
    if (text === null) git(dir, 'rm', '-q', file)
    else {
      mkdirSync(dirname(join(dir, file)), { recursive: true })
      writeFileSync(join(dir, file), text)
      git(dir, 'add', file)
    }
  }
  git(dir, 'commit', '-qm', 'c')
  return git(dir, 'rev-parse', 'HEAD')
}

function fork(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'orden-land-plan-'))
  made.push(dir)
  git(dir, 'init', '-q', '-b', 'unstable')
  commit(dir, files)
  for (let i = 0; i < 30; i++) git(dir, 'commit', '-q', '--allow-empty', '-m', 'e')
  git(dir, 'checkout', '-q', '-b', 'branch')
  return dir
}

function unstable(dir: string, files: Record<string, string>) {
  git(dir, 'checkout', '-q', 'unstable')
  const base = commit(dir, files)
  git(dir, 'checkout', '-q', 'branch')
  return base
}

function planned(dir: string, base = git(dir, 'rev-parse', 'unstable'), script = join(ROOT, 'scripts/land-plan.sh')) {
  const out = join(dir, '.git', 'plan.json')
  execFileSync('bash', [script, base, out], { cwd: dir, env, encoding: 'utf8', stdio: 'pipe' })
  return JSON.parse(readFileSync(out, 'utf8')) as { parts: { name: string; cmd: string }[]; android: boolean }
}

function plan(dir: string, base?: string, script?: string) {
  return Object.fromEntries(planned(dir, base, script).parts.map((one) => [one.name, one.cmd]))
}

const words = (quoted = '') =>
  execFileSync('bash', ['-c', `printf '%s\\n' ${quoted}`], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
const desktop = (parts: Record<string, string>) => words(/--passWithNoTests (.*)$/.exec(parts.desktop ?? '')?.[1])
const linted = (parts: Record<string, string>) => words(/pnpm exec eslint (.*?)\|\|/.exec(parts.budgets ?? '')?.[1])

describe('the landing plan reads the tree that lands, whatever it lacks (lxorb/orden-issues#2151)', () => {
  test('skips a file unstable added that the branch does not have yet', () => {
    const dir = fork({ ...TREE, ...SYNC })
    commit(dir, { [`${LIB}/a/src/x.ts`]: 'export const x = 2\n' })
    const parts = plan(dir, unstable(dir, { 'zz.ts': 'export const zz = 1\n' }))
    expect(Object.keys(parts)).toEqual([
      'desktop',
      'desktop guards',
      'desktop neighbours 1/1',
      'services/sync',
      'check',
      'budgets',
    ])
    expect(linted(parts)).toEqual([`${LIB}/a/src/x.ts`])
  })

  test('runs nothing the branch lacks that unstable reads by name, and lints nothing when nothing is there', () => {
    const dir = fork(TREE)
    commit(dir, { [`${LIB}/a/src/look.css`]: 'a {}\n' })
    const parts = plan(dir, unstable(dir, SYNC))
    expect(Object.keys(parts)).toEqual(['desktop', 'desktop guards', 'check', 'budgets'])
    expect(linted(parts)).toEqual([])
  })

  test('runs the units of a file the branch deletes and lints none of it', () => {
    const dir = fork({ ...TREE, ...SYNC })
    commit(dir, { [`${LIB}/a/src/x.ts`]: null, 'packages/p/src/z.ts': null })
    const parts = plan(dir)
    expect(desktop(parts)).toEqual(['src/lib/a'])
    expect(parts['packages/p']).toBe('pnpm --filter ./packages/p test')
    expect(linted(parts)).toEqual([])
  })

  test('runs both sides of a file the branch moves and lints where it went', () => {
    const dir = fork({ ...TREE, ...SYNC })
    git(dir, 'mv', `${LIB}/a/src/x.ts`, `${LIB}/b/src/x.ts`)
    commit(dir, {})
    const parts = plan(dir)
    expect(desktop(parts)).toEqual(['src/lib/a', 'src/lib/b'])
    expect(linted(parts)).toEqual([`${LIB}/b/src/x.ts`])
  })

  test('runs and lints a file whose name git would quote', () => {
    const q = { 'packages/q/package.json': TESTED, 'packages/q/src/grüße.ts': "import { z } from '@orden/p'\n" }
    const dir = fork({ ...TREE, ...SYNC, ...q })
    const base = unstable(dir, { [`${LIB}/b/src/u"n\\s.ts`]: 'export const u = 1\n' })
    git(dir, 'rebase', '-q', 'unstable')
    commit(dir, {
      [`${LIB}/a/src/grüße an x.ts`]: 'export const g = 1\n',
      'apps/desktop/src/odd/q"uote.ts': 'export const q = 1\n',
      'apps/desktop/src/odd/back\\slash.ts': 'export const b = 1\n',
      'packages/p/src/z.ts': 'export const z = 2\n',
    })
    const parts = plan(dir, base)
    expect(desktop(parts).sort()).toEqual(['src/lib/a', 'src/odd/back\\slash', 'src/odd/q"uote'].sort())
    expect(parts['packages/q']).toBe('pnpm --filter ./packages/q test')
    expect(linted(parts).sort()).toEqual(
      [
        `${LIB}/a/src/grüße an x.ts`,
        `${LIB}/b/src/u"n\\s.ts`,
        'apps/desktop/src/odd/q"uote.ts',
        'apps/desktop/src/odd/back\\slash.ts',
        'packages/p/src/z.ts',
      ].sort(),
    )
  })

  test.each(['list', 'packages'])('fails when neighbour-tests %s fails', (mode) => {
    const dir = fork({ ...TREE, ...SYNC })
    commit(dir, { [`${LIB}/a/src/x.ts`]: 'export const x = 2\n' })
    const tools = mkdtempSync(join(tmpdir(), 'orden-land-plan-tools-'))
    made.push(tools)
    writeFileSync(join(tools, 'land-plan.sh'), readFileSync(join(ROOT, 'scripts/land-plan.sh')))
    writeFileSync(join(tools, 'neighbour-tests.mjs'), `if (process.argv[2] === '${mode}') process.exit(1)\n`)
    expect(() => plan(dir, undefined, join(tools, 'land-plan.sh'))).toThrow()
  })
})

describe('the landing builds the Android app when a file the build reads changes (lxorb/orden-issues#2174)', () => {
  const TAURI = 'apps/desktop/src-tauri'
  const built = (files: string[]) => {
    const dir = fork(TREE)
    return Object.fromEntries(
      files.map((file) => {
        git(dir, 'checkout', '-q', '-B', 'branch', 'unstable')
        commit(dir, { [file]: 'changed\n' })
        return [file, planned(dir).android]
      }),
    )
  }
  const all = (files: string[], android: boolean) => Object.fromEntries(files.map((file) => [file, android]))
  const READ = [
    `${TAURI}/gen/android/app/src/main/AndroidManifest.xml`,
    `${TAURI}/gen/android/app/src/main/java/so/orden/Orden/MainActivity.kt`,
    `${TAURI}/gen/android/app/build.gradle.kts`,
    `${TAURI}/gen/android/gradle/wrapper/gradle-wrapper.properties`,
    `${TAURI}/tauri.conf.json`,
    `${TAURI}/tauri.android.conf.json`,
    `${TAURI}/capabilities/mobile.json`,
    `${TAURI}/Cargo.toml`,
    `${TAURI}/Cargo.lock`,
    'apps/desktop/.cargo/config.toml',
    'scripts/phone-manifest.mjs',
    'scripts/phone-icons.py',
    'scripts/android-touched.sh',
    'rust-toolchain.toml',
    '.github/workflows/android.yml',
    '.github/actions/rust/action.yml',
  ]
  const UNREAD = [
    `${LIB}/a/src/x.ts`,
    `${TAURI}/src/lib.rs`,
    `${TAURI}/crates/base/Cargo.toml`,
    `${TAURI}/tauri.linux.conf.json`,
    `${TAURI}/tauri.notes.conf.json`,
    `${TAURI}/gen/schemas/mobile-schema.json`,
    'scripts/phone-apps.mjs',
    '.github/workflows/phone.yml',
    `${TAURI}/gen/androidx.txt`,
  ]
  test('builds it for each of them', () => {
    expect(built(READ)).toEqual(all(READ, true))
  })
  test('and for none of what the build does not read', () => {
    expect(built(UNREAD)).toEqual(all(UNREAD, false))
  })
  test('and for a change of the Tauri it builds with, not of another package', () => {
    const manifest = (tauri: string, vite: string) =>
      `{\n  "devDependencies": {\n    "@tauri-apps/cli": "${tauri}",\n    "vite": "${vite}"\n  }\n}\n`
    const dir = fork({ ...TREE, 'apps/desktop/package.json': manifest('2.1.0', '7.0.0') })
    commit(dir, { 'apps/desktop/package.json': manifest('2.1.0', '7.1.0') })
    expect(planned(dir).android).toBe(false)
    commit(dir, { 'apps/desktop/package.json': manifest('2.2.0', '7.1.0') })
    expect(planned(dir).android).toBe(true)
  })
  test('the check of a pull request asks the same script, and nothing else there plans the Android build', () => {
    const read = (file: string) => readFileSync(join(ROOT, file), 'utf8')
    const check = read('.github/workflows/check.yml')
    expect(check).toContain('android=$(bash scripts/android-touched.sh "$BASE" "$GITHUB_SHA")')
    expect(check.match(/jobs="\$jobs[^"]*android-check/g)).toEqual(['jobs="$jobs android-check'])
    expect(read('scripts/land-plan.sh')).toContain('android=$(bash "$tools/android-touched.sh" "$base...HEAD")')
    expect(read('.github/workflows/landcheck.yml')).toMatch(/for f in [^;]*\bandroid-touched\.sh\b[^;]*; do/)
  })
})
