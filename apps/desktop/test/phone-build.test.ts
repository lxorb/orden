import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { BUILD_GATES, judge, unmeasured, watch } from '../../../scripts/phone-budget.mjs'
import budgets from '../phone-budgets.json'
import { ROOT } from './files'

const read = (path: string) => readFileSync(join(ROOT, path), 'utf8')
const workflow = read('.github/workflows/publish-mobile.yml')
const FOUR = ['notes', 'todo', 'chat', 'track']
const fresh = () => mkdtempSync(join(tmpdir(), 'orden-phone-'))

describe('a phone budget', () => {
  const table = {
    notes: { apkBytes: { most: 100, target: 80 }, framesInTime: { least: 90, target: 95 }, coldStart: { target: 9 } },
  }
  test.each([
    [{ apkBytes: 80 }, true, true],
    [{ apkBytes: 100 }, true, false],
    [{ apkBytes: 101 }, false, false],
    [{ framesInTime: 90 }, true, false],
    [{ framesInTime: 89.9 }, false, false],
  ])('judges %o: passed %s, target reached %s', (measured, passed, reached) => {
    expect(judge(table, 'notes', measured)[0]).toMatchObject({ passed, reached })
  })
  test('fails a measure nobody budgeted and an app with no budgets, and only watches one with a target alone', () => {
    expect(judge(table, 'notes', { memory: 1 })[0]).toMatchObject({ passed: false })
    expect(judge(table, 'chat', { apkBytes: 1 })[0]).toMatchObject({ passed: false })
    expect(watch(table, 'notes', { coldStart: 10, apkBytes: 900 })).toMatchObject([{ gate: 'coldStart', passed: true }])
  })
  test('is red for each gate a night did not measure, and for a drive that wrote nothing', () => {
    expect(unmeasured(table, 'notes', { apkBytes: 1 }).map((one: { gate: string }) => one.gate)).toEqual([
      'framesInTime',
    ])
    const script = join(ROOT, 'scripts/phone-budget.mjs')
    const ran = spawnSync('node', [script, 'notes', `--from=${join(fresh(), 'gates.json')}`], { encoding: 'utf8' })
    expect(ran.status).toBe(1)
    expect(ran.stdout).toContain('UNWRITTEN notes')
  })
  test('is held for the APK of every app, and each gate is one a build or a drive measures', () => {
    const drives = read('apps/desktop/test/e2e/phone_kit.py') + read('apps/desktop/test/e2e/notes-phone.py')
    const held = budgets as Record<string, Record<string, { most?: number; least?: number }>>
    for (const app of FOUR) expect(held[app]?.apkBytes?.most, app).toBeGreaterThan(0)
    const loose = Object.values(held)
      .flatMap((gates) => Object.entries(gates))
      .filter(([, bound]) => bound.most !== undefined || bound.least !== undefined)
      .filter(([gate]) => !BUILD_GATES.includes(gate) && !drives.includes(`gates["${gate}"]`))
    expect(loose).toEqual([])
  })
})

test('the version code rises with every build, past every one shipped before, or phones refuse the update', () => {
  const code = (ref: string, run: number) => {
    const out = join(fresh(), 'out')
    const env = {
      ...process.env,
      GITHUB_REF: ref,
      GITHUB_REF_NAME: ref.split('/').at(-1),
      GITHUB_RUN_NUMBER: String(run),
      GITHUB_OUTPUT: out,
    }
    execFileSync('bash', [join(ROOT, 'scripts/build-version.sh')], { cwd: ROOT, env })
    return Number(/^code=(\d+)$/m.exec(readFileSync(out, 'utf8'))?.[1])
  }
  const first = /^FIRST_WITH_OLDEST=(.+)$/m.exec(readFileSync(join(ROOT, 'scripts/build-version.sh'), 'utf8'))?.[1]
  const edge = code('refs/heads/unstable', 2553)
  expect(code('refs/heads/unstable', 1)).toBeGreaterThan(99_999)
  expect(code('refs/heads/unstable', 2554)).toBe(edge + 1)
  expect(code(`refs/tags/v${first}`, 2555)).toBe(edge + 2)
  expect(edge).toBeLessThan(2_100_000_000)
})
test('each APK is checked against the release key after it is built and before it leaves the job a publish waits for', () => {
  const job = workflow.slice(workflow.indexOf('\n  android:\n'), workflow.indexOf('\n  ios:\n'))
  const steps = [
    'echo "::error::ANDROID_KEY_ALIAS is not set',
    '- name: Build the app for arm64 phones',
    '- name: Each APK is signed with the key it was given, and only with it',
    'if [ "$got" != "$want" ]; then',
    '- uses: actions/upload-artifact@',
  ].map((step) => job.indexOf(step))
  expect(steps).not.toContain(-1)
  expect(steps).toEqual([...steps].sort((a, b) => a - b))
  expect(workflow).toMatch(/\n {2}publish:\n {4}needs: \[version, android, gates\]\n/)
})

describe.skipIf(process.platform === 'win32')('what a release and edge carry for Android', () => {
  const publish = /\n {2}publish:\n([\s\S]*?)(?=\n {2}[\w-]+:\n)/.exec(workflow)?.[1] ?? ''
  const released = /^ {2}RELEASED_APKS: '([^']*)'$/m.exec(workflow)?.[1] ?? ''
  const step = /- name: Name the downloads for humans\n {8}run: \|\n([\s\S]*?)(?=\n {6}- )/.exec(publish)?.[1] ?? ''
  function named(version: string, built: string[]) {
    const cwd = fresh()
    for (const app of built) {
      const file = join(cwd, `artifacts/orden-${app}-android/${app}-arm64-release.apk`)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, 'apk')
    }
    const env = { ...process.env, VERSION: version, RELEASED_APKS: released }
    const ran = spawnSync('bash', ['-e', '-c', step.replace(/^ {10}/gm, '')], { cwd, encoding: 'utf8', env })
    const uploads = join(cwd, 'uploads')
    return { status: ran.status, uploads: existsSync(uploads) ? readdirSync(uploads).sort() : [] }
  }
  test.each(['0.24.0', '0.24.1-2700'])(
    '%s: exactly the four phone apps, each named by its app and version',
    (version) => {
      const names = FOUR.map((app) => `Orden-${version}-${app}-android-arm64.apk`).sort()
      expect(named(version, [...FOUR, 'orden', 'later'])).toEqual({ status: 0, uploads: names })
    },
  )
  test('nothing at all when one of the four was not built', () => {
    expect(named('0.24.0', ['notes', 'todo', 'chat']).status).not.toBe(0)
  })
})
