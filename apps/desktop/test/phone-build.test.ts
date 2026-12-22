import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { BUILD_GATES, judge, unmeasured, watch } from '../../../scripts/phone-budget.mjs'
import budgets from '../phone-budgets.json'
import { ORDEN_APPS } from '../app-build'

const ROOT = join(import.meta.dirname, '..', '..', '..')
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), 'utf8')
const workflow = read('.github', 'workflows', 'publish-mobile.yml')
const MB = 1024 * 1024
const APK_TARGETS: Record<string, number> = { notes: 30 * MB, track: 22 * MB, todo: 22 * MB, chat: 25 * MB }
interface Budget {
  most?: number
  least?: number
  target: number
}
const held = budgets as Record<string, Record<string, Budget>>
interface Row {
  gate: string
  passed: boolean
  reached?: boolean
  said: string
}
const judged = (table: unknown, app: string, measured: Record<string, number>, how = judge): Row[] =>
  how(table, app, measured)
function versionOf(ref: string, run: string): Record<string, string> {
  const out = join(mkdtempSync(join(tmpdir(), 'orden-version-')), 'out')
  execFileSync('bash', [join(ROOT, 'scripts', 'build-version.sh')], {
    cwd: ROOT,
    env: {
      ...process.env,
      GITHUB_REF: ref,
      GITHUB_REF_NAME: ref.split('/').at(-1) ?? '',
      GITHUB_RUN_NUMBER: run,
      GITHUB_OUTPUT: out,
    },
  })
  const said = readFileSync(out, 'utf8')
  return Object.fromEntries(
    said
      .trim()
      .split('\n')
      .map((line) => line.split('=') as [string, string]),
  )
}
describe('a phone budget (#2286)', () => {
  const table = { notes: { apkBytes: { most: 100, target: 80 }, framesInTime: { least: 90, target: 95 } } }
  test('passes at the bound, fails past it, and says when the target is not reached', () => {
    const [size, frames] = judged(table, 'notes', { apkBytes: 100, framesInTime: 90 })
    expect(size).toMatchObject({ passed: true, reached: false })
    expect(frames).toMatchObject({ passed: true, reached: false })
    expect(size?.said).toContain('target 80 not reached')
    expect(judged(table, 'notes', { apkBytes: 101 })[0]?.passed).toBe(false)
    expect(judged(table, 'notes', { framesInTime: 89.9 })[0]?.passed).toBe(false)
    expect(judged(table, 'notes', { apkBytes: 80 })[0]).toMatchObject({ passed: true, reached: true })
  })
  test('fails a measure nobody budgeted, and an app with no budgets', () => {
    expect(judged(table, 'notes', { coldStart: 1 })[0]).toMatchObject({ passed: false })
    expect(judged(table, 'chat', { apkBytes: 1 })[0]?.said).toContain('no budget')
  })
  test('a measure with only a target is watched and said, never a gate', () => {
    const watched = { track: { coldStartP50: { target: 1500 }, memoryPss: { most: 185, target: 220 } } }
    const [total, ...rest] = judged(watched, 'track', { coldStartP50: 1700, memoryPss: 300 }, watch)
    expect(rest).toEqual([])
    expect(total).toMatchObject({ gate: 'coldStartP50', passed: true, reached: false })
    expect(total?.said).toBe('coldStartP50 1,700, watched and not a gate, target 1,500 not reached')
    expect(judged(watched, 'track', { coldStartP50: 1400 }, watch)[0]?.reached).toBe(true)
    expect(judged(watched, 'track', { coldStartP50: 1400 })[0]).toMatchObject({ passed: false })
  })
  test('is held for everything a drive measures, in every app that has a drive', () => {
    const kit = readFileSync(join(ROOT, 'apps', 'desktop', 'test', 'e2e', 'phone_kit.py'), 'utf8')
    const gates = [...new Set([...kit.matchAll(/self\.gates\["(\w+)"\]/g)].map((one) => one[1] ?? ''))]
    expect(gates.sort()).toEqual(
      [
        'backgroundCpu',
        'backgroundRequests',
        'backgroundWakeLocks',
        'coldStartOverShownP50',
        'flingsWithLongFrame',
        'framesInTime',
        'memoryGrowth',
        'memoryPss',
        'textScaleFollowed',
        'warmP95',
      ].sort(),
    )
    const TARGETS: Record<string, number> = {
      warmP95: 600,
      framesInTime: 90,
      flingsWithLongFrame: 0,
      textScaleFollowed: 1,
      memoryPss: 220,
      memoryGrowth: 2,
      backgroundRequests: 0,
      backgroundCpu: 1,
      backgroundWakeLocks: 0,
    }
    const LOOSE = ['flingsWithLongFrame', 'backgroundRequests']
    const NOT_REACHED: Record<string, string[]> = {
      notes: ['memoryPss'],
    }
    const RELATIVE = ['coldStartOverShownP50']
    const WATCHED: Record<string, number> = { coldStartP50: 1500, coldStartP95: 2500 }
    for (const app of ORDEN_APPS) {
      if (!existsSync(join(ROOT, 'apps', 'desktop', 'test', 'e2e', `${app}-phone.py`))) continue
      for (const [note, target] of Object.entries(WATCHED)) {
        expect(held[app]?.[note], `${app} ${note}`).toEqual({ target })
        expect(kit, note).toContain(`self.notes["${note}"]`)
      }
      expect(held[app]?.coldStartOverShownP95, `${app} coldStartOverShownP95`).toEqual({
        target: expect.any(Number),
      })
      expect(kit).toContain('self.notes["coldStartOverShownP95"]')
      for (const gate of gates) {
        const budget = held[app]?.[gate]
        if (RELATIVE.includes(gate)) {
          expect(budget?.most, `${app} ${gate}`).toBeGreaterThan(1)
          expect(budget?.target, `${app} ${gate}`).toBe(budget?.most)
          continue
        }
        expect(budget?.target, `${app} ${gate}`).toBe(TARGETS[gate])
        const floor = budget?.least !== undefined
        const bound = floor ? budget.least : budget?.most
        expect(bound, `${app} ${gate}`).toBeDefined()
        if (NOT_REACHED[app]?.includes(gate)) {
          expect(floor ? Number(bound) < TARGETS[gate]! : Number(bound) > TARGETS[gate]!, `${app} ${gate}`).toBe(true)
        } else if (!LOOSE.includes(gate)) {
          expect(floor ? Number(bound) >= TARGETS[gate]! : Number(bound) <= TARGETS[gate]!, `${app} ${gate}`).toBe(true)
        }
      }
    }
  })
  test('a night names each gate it did not measure, and is red for it even after the drive failed (lxorb/orden-issues#2321)', () => {
    const night = { notes: { apkBytes: { most: 1, target: 1 }, memoryPss: { most: 235, target: 220 } } }
    expect(unmeasured(night, 'notes', {})).toEqual([
      { gate: 'memoryPss', passed: false, said: 'memoryPss not measured this night, so not judged' },
    ])
    expect(unmeasured(night, 'notes', { memoryPss: 270 })).toEqual([])
    const shots = mkdtempSync(join(tmpdir(), 'orden-gates-'))
    const script = join(ROOT, 'scripts', 'phone-budget.mjs')
    const env = { ...process.env, GITHUB_STEP_SUMMARY: '' }
    const budget = (...more: string[]) =>
      spawnSync('node', [script, 'notes', `--from=${join(shots, 'gates.json')}`, ...more], { encoding: 'utf8', env })
    const told = budget('--night')
    expect(told.status).toBe(1)
    expect(told.stdout).toContain('UNMEASURED notes memoryPss not measured this night, so not judged')
    expect(told.stdout).toMatch(/^::error title=notes not measured::.*\bmemoryPss\b/m)
    expect(told.stdout).not.toContain('apkBytes')
    const pushed = budget()
    expect(pushed.status).toBe(1)
    expect(pushed.stdout).toBe(`UNWRITTEN notes no gates were written to ${join(shots, 'gates.json')}\n`)
    const most = held.notes?.memoryPss?.most ?? 0
    writeFileSync(join(shots, 'gates.json'), JSON.stringify({ memoryPss: most + 1 }))
    expect(budget().stdout).toBe(
      `::error::OVER notes memoryPss ${most + 1}, at most ${most} allowed, target 220 not reached\n`,
    )
    const step = /- name: What was measured is within the app's budgets\n([\s\S]*?)(?=\n {6}- )/.exec(
      read('.github', 'workflows', 'phone.yml'),
    )?.[1]
    expect(step).toContain('if: ${{ !cancelled() }}')
    expect(step).toContain("NIGHT: ${{ inputs.night && '--night' || '' }}")
    expect(step).toContain('measured.json" $NIGHT')
    const drives = ['phone_kit.py', 'notes-phone.py'].map((one) => read('apps', 'desktop', 'test', 'e2e', one)).join()
    for (const [app, gates] of Object.entries(held))
      for (const [gate, bound] of Object.entries(gates))
        if ('most' in bound || 'least' in bound)
          expect(BUILD_GATES.includes(gate) || drives.includes(`gates["${gate}"]`), `${app} ${gate}`).toBe(true)
  })
  test('is held for the APK of every app that has an overlay, against the size the plan asks for', () => {
    for (const app of ORDEN_APPS) {
      if (app === 'orden' || !existsSync(join(ROOT, 'apps', 'desktop', 'src-tauri', `tauri.${app}.conf.json`))) continue
      const budget = held[app]?.apkBytes
      expect(budget, app).toBeDefined()
      expect(budget?.target, app).toBe(APK_TARGETS[app])
      expect(budget?.most, app).toBeGreaterThan(MB)
    }
  })
})
describe('what a push to unstable builds for phones (#2286)', () => {
  const job = workflow.slice(workflow.indexOf('\n  android:\n'), workflow.indexOf('\n  ios:\n'))
  test('only the four phone apps a release carries, each with its overlay, and not the whole Orden (owner 2026-11-29)', () => {
    expect(workflow).toMatch(/^ {2}RELEASED_APKS: 'notes todo chat track'$/m)
    expect(workflow).toContain(`node scripts/phone-apps.mjs --built | jq -c '["orden"] + .'`)
    expect(workflow).toContain(
      `echo "android=$(jq -c --arg released "$RELEASED_APKS" '. - (. - ($released | split(" ")))' <<<"$apps")" >>"$GITHUB_OUTPUT"`,
    )
    expect(job).toContain('app: ${{ fromJson(needs.version.outputs.android) }}')
    expect(job).toContain("if: ${{ needs.version.outputs.android != '[]' && ")
    expect(job).toContain('ORG_GRADLE_PROJECT_ordenApp: ${{ matrix.app }}')
    const builds = [...job.matchAll(/tauri android build --apk((?:[^\n]*\\\n)*[^\n]*)/g)].map((one) => one[1] ?? '')
    expect(builds).toHaveLength(1)
    expect(builds[0]).toContain('--target aarch64 \\')
    expect(builds[0]).not.toContain('x86_64')
    expect(builds[0]).toContain('--config "src-tauri/tauri.$APP.conf.json"')
    expect(job).not.toMatch(/tauri\.(notes|todo|chat|track)\.conf\.json/)
    expect(job).not.toContain("'orden'")
    for (const app of ['notes', 'todo', 'chat', 'track']) {
      expect(existsSync(join(ROOT, 'apps', 'desktop', 'src-tauri', `tauri.${app}.conf.json`)), app).toBe(true)
    }
  })
  test('each app measured against its APK budget', () => {
    expect(job).toContain('node scripts/phone-budget.mjs "$APP" "apkBytes=$(stat -c %s "out/$APP-arm64-release.apk")"')
  })
  test('with one version and one version code for all of them, higher with every build', () => {
    expect(job).toContain('"version":"${{ needs.version.outputs.version }}"')
    expect(job).toContain('"versionCode":${{ needs.version.outputs.code }}')
    expect(job.match(/--config "\$VERSIONED"/g)).toHaveLength(1)
    const earlier = versionOf('refs/heads/unstable', '2553')
    const later = versionOf('refs/heads/unstable', '2554')
    const tagged = versionOf('refs/tags/v0.22.6', '2555')
    expect(Number(later.code)).toBe(Number(earlier.code) + 1)
    expect(Number(tagged.code)).toBe(Number(later.code) + 1)
    const old = (version: string) => {
      const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number)
      return major * 1_000_000 + minor * 1000 + patch
    }
    expect(old('0.22.5')).toBe(22_005)
    const first = Number(versionOf('refs/heads/unstable', '1').code)
    for (const shipped of ['0.22.5', '0.22.6', '0.99.999']) expect(first, shipped).toBeGreaterThan(old(shipped))
    expect(versionOf('refs/heads/unstable', '2553').code).toBe(earlier.code)
    expect(new Set([earlier.code, later.code, tagged.code]).size).toBe(3)
    expect(Number(tagged.code)).toBeLessThan(2_100_000_000)
    expect(tagged.version).toBe('0.22.6')
  })
  test('signed with the release key, found by its alias or the build fails (#367)', () => {
    expect(job).toContain('if [ -z "$KEYSTORE" ] && [ "$REPOSITORY" = lxorb/orden ]; then')
    expect(job).toMatch(/if \[ -z "\$KEY_ALIAS" \]; then\s+echo "::error::ANDROID_KEY_ALIAS is not set[^\n]*\s+exit 1/)
  })
  test('each APK checked against that key after it is built and before it leaves the job, which a publish waits for', () => {
    const at = (text: string) => job.indexOf(text)
    const key = at('- name: A key to sign with')
    const built = at('- name: Build the app for arm64 phones')
    const checked = at('- name: Each APK is signed with the key it was given, and only with it')
    const handed = at('- uses: actions/upload-artifact@')
    expect([key, built, checked, handed].every((one) => one >= 0)).toBe(true)
    expect([key, built, checked, handed]).toEqual([key, built, checked, handed].sort((a, b) => a - b))
    const check = job.slice(checked, job.indexOf('\n      - ', checked))
    expect(check).toContain('-storepass:env STOREPASS')
    expect(check).toContain('verify --print-certs "$apk"')
    expect(check).toContain('if [ "$got" != "$want" ]; then')
    expect(check).not.toMatch(/^ +if: /m)
    expect(/\n {2}publish:\n {4}needs: \[version, android, gates\]\n/.test(workflow)).toBe(true)
  })
})
const publishJob = /\n {2}publish:\n([\s\S]*?)(?=\n {2}[\w-]+:\n)/.exec(workflow)?.[1] ?? ''
const releasedApks = /^ {2}RELEASED_APKS: '([^']*)'$/m.exec(workflow)?.[1] ?? ''
function named(version: string, built: string[]) {
  const step = /- name: Name the downloads for humans\n {8}run: \|\n([\s\S]*?)(?=\n {6}- )/.exec(publishJob)?.[1] ?? ''
  const script = step.replace(/^ {10}/gm, '')
  const at = mkdtempSync(join(tmpdir(), 'orden-apks-'))
  for (const file of built) {
    const [folder = '', name = ''] = file.split('/')
    mkdirSync(join(at, 'artifacts', folder), { recursive: true })
    writeFileSync(join(at, 'artifacts', folder, name), 'apk')
  }
  mkdirSync(join(at, 'artifacts'), { recursive: true })
  const ran = spawnSync('bash', ['-e', '-c', script], {
    cwd: at,
    encoding: 'utf8',
    env: { ...process.env, VERSION: version, RELEASED_APKS: releasedApks },
  })
  const uploads = existsSync(join(at, 'uploads')) ? readdirSync(join(at, 'uploads')).sort() : []
  return { status: ran.status, uploads, said: ran.stdout + ran.stderr }
}
const FOUR = ['notes', 'todo', 'chat', 'track']
const BUILT = [
  ...FOUR.map((app) => `orden-${app}-android/${app}-arm64-release.apk`),
  'orden-android/app-universal-release.apk',
  'orden-android/app-arm64-release.apk',
  'orden-android/app-x86_64-release.apk',
  'orden-orden-android/orden-arm64-release.apk',
  'orden-later-android/later-arm64-release.apk',
]
describe.skipIf(process.platform === 'win32')('what a release and edge carry for Android (owner 2026-11-29)', () => {
  test('a release: exactly the four phone apps, by the names v0.23.2 carried by hand, and no whole Orden', () => {
    expect(releasedApks).toBe('notes todo chat track')
    const { status, uploads } = named('0.24.0', BUILT)
    expect(status).toBe(0)
    expect(uploads).toEqual(FOUR.map((app) => `Orden-0.24.0-${app}-android-arm64.apk`).sort())
  })
  test('edge: the same four, named by its version and build, so edge is the next release as it will ship', () => {
    const { status, uploads } = named('0.24.1-2700', BUILT)
    expect(status).toBe(0)
    expect(uploads).toEqual(FOUR.map((app) => `Orden-0.24.1-2700-${app}-android-arm64.apk`).sort())
  })
  test('a build that lacks one of the four fails before anything is uploaded', () => {
    const { status, said } = named(
      '0.24.0',
      BUILT.filter((file) => !file.includes('track')),
    )
    expect(status).not.toBe(0)
    expect(said).toContain('no APK of track was built')
  })
  test('the release step uploads the named files and edge drops every other APK', () => {
    expect(publishJob).toContain('run: gh release upload "$TAG" uploads/* --clobber')
    expect(publishJob).toContain('bash scripts/prune-edge.sh "$TAG" android')
    expect(publishJob).toContain("pattern: 'orden-*android'")
  })
})
