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
const SYNC = {
  'services/sync/package.json': TESTED,
  [`${LIB}/b/src/y.test.ts`]: "readFileSync('../../../../../../scripts/modules.mjs')\n",
}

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
  test('neither runs nor lints a file that only unstable has', () => {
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

  test('runs the units of a deleted file, both sides of a moved one, and lints what is left', () => {
    const dir = fork({ ...TREE, ...SYNC })
    git(dir, 'mv', `${LIB}/a/src/x.ts`, `${LIB}/b/src/x.ts`)
    commit(dir, { 'packages/p/src/z.ts': null })
    const parts = plan(dir)
    expect(desktop(parts)).toEqual(['src/lib/a', 'src/lib/b'])
    expect(parts['packages/p']).toBe('pnpm --filter ./packages/p test')
    expect(linted(parts)).toEqual([`${LIB}/b/src/x.ts`])
  })

  test('runs and lints files whose names git and the shell would quote', () => {
    const dir = fork({ ...TREE, ...SYNC })
    const odd = [`${LIB}/a/src/grüße an x.ts`, `${LIB}/b/src/u"n\\s.ts`]
    commit(dir, Object.fromEntries(odd.map((file) => [file, 'export const g = 1\n'])))
    const parts = plan(dir)
    expect(desktop(parts)).toEqual(['src/lib/a', 'src/lib/b'])
    expect(linted(parts).sort()).toEqual(odd)
  })

  test('lints the whole tree when a file the lint config imports changes, and only the change for another script', () => {
    const config = `import js from '@eslint/js'\nimport { rule } from './scripts/rule.mjs'\n`
    const dir = fork({
      ...TREE,
      ...SYNC,
      'eslint.config.js': config,
      'scripts/rule.mjs': '\n',
      'scripts/other.mjs': '\n',
    })
    commit(dir, { 'scripts/other.mjs': '1\n' })
    expect(linted(plan(dir))).toEqual(['scripts/other.mjs'])
    commit(dir, { 'scripts/rule.mjs': '1\n' })
    expect(linted(plan(dir))).toEqual(['.'])
  })

  test.each(['list', 'packages', 'scans'])('fails when neighbour-tests %s fails', (mode) => {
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
  const READ = [
    `${TAURI}/gen/android/app/build.gradle.kts`,
    `${TAURI}/tauri.android.conf.json`,
    `${TAURI}/capabilities/mobile.json`,
    `${TAURI}/Cargo.lock`,
    'apps/desktop/.cargo/config.toml',
    'scripts/phone-manifest.mjs',
    'rust-toolchain.toml',
    '.github/workflows/android.yml',
    '.github/actions/rust/action.yml',
  ]
  const UNREAD = [
    `${LIB}/a/src/x.ts`,
    `${TAURI}/src/lib.rs`,
    `${TAURI}/tauri.linux.conf.json`,
    `${TAURI}/gen/androidx.txt`,
    '.github/workflows/phone.yml',
  ]
  test('builds it for each of them, and for nothing the build does not read', () => {
    const expected = [...READ.map((file) => [file, true]), ...UNREAD.map((file) => [file, false])]
    expect(built([...READ, ...UNREAD])).toEqual(Object.fromEntries(expected))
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
})
