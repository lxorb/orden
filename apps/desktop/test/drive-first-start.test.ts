import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { ROOT } from './files'

const SCRIPTS = join(ROOT, 'scripts')
const WORKFLOWS = join(ROOT, '.github', 'workflows')
const read = (...parts: string[]) => readFileSync(join(...parts), 'utf8')
const SURFACES = read(ROOT, 'apps', 'desktop', 'src', 'lib', 'surfaces', 'src', 'api.ts')
const ASK = read(ROOT, 'apps', 'desktop', 'src', 'lib', 'crash-reports', 'src', 'CrashAsk.svelte')
const TOLD = read(SCRIPTS, 'crash_told.py')
const constant = (name: string) => new RegExp(`export const ${name} = '([^']+)'`).exec(SURFACES)?.[1] ?? ''
const run = new Set(
  readdirSync(WORKFLOWS)
    .filter((name) => /\.ya?ml$/.test(name))
    .flatMap((name) => [...read(WORKFLOWS, name).matchAll(/scripts\/([\w-]+\.py)\b/g)].map((found) => found[1] ?? '')),
)
const script = (name: string) => read(SCRIPTS, name)
const launchers = [...run]
  .filter((name) => readdirSync(SCRIPTS).includes(name))
  .filter((name) => script(name).includes('automation.json'))
  .sort()
function answers(name: string, seen = new Set<string>()): boolean {
  if (seen.has(name)) return false
  seen.add(name)
  const text = script(name)
  if (/\bcrash_told\.told\(/.test(text)) return true
  if (/\bnative_app\.endpoint\((?![^)]*tell=False)/.test(text)) return true
  return [...text.matchAll(/import_module\("([\w-]+)"\)|^from ([\w]+) import [^\n]*\bendpoint\b/gm)].some((found) =>
    answers(`${found[1] ?? found[2] ?? ''}.py`, seen),
  )
}
describe('a drive CI runs on a fresh profile', () => {
  test('is found', () => {
    expect(launchers).toContain('native_app.py')
  })
  test('answers the first-start crash-report question as soon as the app answers', () => {
    expect(launchers.filter((name) => !answers(name))).toEqual([])
  })
  test('ends the app through fresh_app, so the whole process tree goes on Windows', () => {
    const bare = /\b(?:process|app|self\.process)\.(?:kill|terminate)\(\)/
    expect(launchers.filter((name) => bare.test(script(name)))).toEqual([])
  })
  test('clears its config folder through fresh_app, which waits for it to go', () => {
    const bare = /rmtree\((?:config|config_dir\([^)]*\))\b|\bconfig\.mkdir\(parents=True\)/
    expect(launchers.filter((name) => bare.test(script(name)))).toEqual([])
  })
})
describe('what crash_told answers', () => {
  test('is the question the app asks, under the keys it keeps the answer in', () => {
    expect(TOLD).toContain(`TOLD = "${constant('CRASHES_ASKED')}"`)
    expect(TOLD).toContain(`REPORTS = "${constant('CRASH_REPORTS')}"`)
    expect(constant('CRASHES_ASKED')).not.toBe('')
    expect(constant('CRASH_REPORTS')).not.toBe('')
  })
  test('ends the setup under the key the app keeps it in, and never loads the app again under a drive', () => {
    const gate = read(ROOT, 'apps', 'desktop', 'src', 'lib', 'onboarding', 'src', 'gate.svelte.ts')
    expect(TOLD).toContain(`SETUP = "${/^const KEY = '([^']+)'/m.exec(gate)?.[1] ?? 'no key'}"`)
    expect(TOLD).not.toContain('location.reload')
    expect(TOLD).toContain("?.startsWith('{{')")
    const covers = ['Setup', 'SetupShell'].map((name) =>
      read(ROOT, 'apps', 'desktop', 'src', 'lib', 'onboarding', 'src', `${name}.svelte`),
    )
    for (const one of covers) expect(one).toMatch(/data-covers="all"[^>]*aria-label="Orden"/)
    expect(read(SCRIPTS, 'native_app.py')).toContain('[data-covers=all][aria-label=Orden]')
  })
  test('finds the sheet, its box and its button as the app draws them', () => {
    expect(TOLD).toContain(`.orden-screen.sheet[role="dialog"]`)
    expect(ASK).toMatch(/class="orden-screen[^"]*\bsheet\b[^"]*"[\s\S]{0,80}role="dialog"/)
    expect(TOLD).toContain('input.orden-checkbox')
    expect(ASK).toMatch(/<input type="checkbox" class="orden-checkbox"/)
    expect(TOLD).toContain('button[data-lands]')
    expect(ASK).toMatch(/<button[^>]*\bdata-lands\b/)
  })
})
