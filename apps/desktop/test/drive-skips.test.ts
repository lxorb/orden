import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

const ROOT = join(import.meta.dirname, '..', '..', '..')
const E2E = join(import.meta.dirname, 'e2e')
const SAID = `
import importlib.util, json, pathlib, sys, types

api = types.ModuleType("playwright.sync_api")
api.Page = type("Page", (), {"on": lambda self, event, handler: None})
sys.modules["playwright"] = types.ModuleType("playwright")
sys.modules["playwright.sync_api"] = api
sys.path.insert(0, sys.argv[1])
spec = importlib.util.spec_from_file_location("run_all", pathlib.Path(sys.argv[1]) / "run-all.py")
run_all = importlib.util.module_from_spec(spec)
spec.loader.exec_module(run_all)
run_all.LOGS = pathlib.Path(sys.argv[2])
print(json.dumps([run_all.said_skipped(pathlib.Path(name)) for name in sys.argv[3:]]))
`
function skipsOf(logs: Record<string, string>, names: string[]): string[] {
  const folder = mkdtempSync(join(tmpdir(), 'drive-skips-'))
  for (const [name, text] of Object.entries(logs)) writeFileSync(join(folder, name), text)
  return JSON.parse(execFileSync('python3', ['-c', SAID, E2E, folder, ...names], { encoding: 'utf8' })) as string[]
}
function skippedDrives(drives: { drive: string; status: string; note: string }[], only: string) {
  const folder = mkdtempSync(join(tmpdir(), 'drive-skips-'))
  const results = join(folder, 'results.json')
  writeFileSync(results, JSON.stringify({ summary: '', drives }))
  const env: Record<string, string | undefined> = { ...process.env, ONLY: only }
  delete env.GITHUB_STEP_SUMMARY
  return spawnSync('python3', [join(ROOT, 'scripts', 'skipped-drives.py'), results], { encoding: 'utf8', env })
}
const PHONE = {
  drive: 'notes-phone.py',
  status: 'skipped',
  note: 'no Android device or emulator answers adb',
}
describe('a drive that skips itself is a skip, not a pass (lxorb/orden-issues#1866)', () => {
  test('run-all reads the SKIPPED line a drive prints before it exits 0', () => {
    const logs = {
      'notes-phone.log': 'starting\n  SKIPPED: no Android device or emulator answers adb\n',
      'launch.log': 'launched\nall good\n',
    }
    expect(skipsOf(logs, ['notes-phone.py', 'launch.py', 'never-ran.py'])).toEqual([
      'no Android device or emulator answers adb',
      '',
      '',
    ])
  })
  test('a phone drive with no emulator says where it runs', () => {
    expect(readFileSync(join(E2E, 'phone_kit.py'), 'utf8')).toContain('phone drives run in .github/workflows/phone.yml')
  })
  test('a skipped drive that was asked for by name fails the run and names phone.yml', () => {
    const run = skippedDrives([PHONE, { drive: 'launch.py', status: 'pass', note: '' }], 'notes-phone')
    expect(run.status).toBe(1)
    expect(run.stdout).toContain('SKIP notes-phone.py: no Android device or emulator answers adb')
    expect(run.stdout).toContain('gh workflow run phone.yml --ref <branch> -f app=notes')
    expect(run.stdout).toContain('a skip is not a pass')
  })
  test('in a run of every drive a skip is listed but does not fail it', () => {
    const run = skippedDrives([PHONE], '')
    expect(run.status).toBe(0)
    expect(run.stdout).toContain('SKIP notes-phone.py')
  })
  test('nothing skipped, nothing said', () => {
    const run = skippedDrives([{ drive: 'launch.py', status: 'pass', note: '' }], 'launch')
    expect(run.status).toBe(0)
    expect(run.stdout).toContain('nothing skipped')
  })
})
