import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, test } from 'vitest'
import { ROOT, walk } from './files'

const SHARED = 'scripts/native_app.py'
const AFTER_2088 = ['apps/desktop/test/agents/run.py']
const WORKFLOWS = join(ROOT, '.github', 'workflows')
const DRIVE =
  /(?:scripts|test\/e2e|test\/agents|desktop-electron\/test)\/[\w-]*(?:drive|probe|e2e|run-all|launch|suite|parity|measure|check|soak|run)[\w-]*\.(?:py|ts|sh|mjs)\b/
const SWALLOWED = /\|\|\s*(?:true|echo|:|exit 0)\b/
function waitsByItself(source: string): boolean {
  return source
    .split(/^(?=[ \t]*def )/m)
    .some(
      (block) =>
        /\b(?:while|for)\b/.test(block) &&
        /\.read_text\(|\bopen\(/.test(block) &&
        /\.get\(["']port["']\)|\[["']port["']\]/.test(block),
    )
}
function swallowed(workflow: string): string[] {
  const steps = workflow.split(
    /^(?=\s+- (?:name|uses|id|if|run|shell|env|with|continue-on-error|timeout-minutes|working-directory):)/m,
  )
  return steps.flatMap((step) => {
    const lines = step.split('\n').filter((line) => DRIVE.test(line))
    if (!lines.length) return []
    if (/^\s+continue-on-error:\s*true\b/m.test(step)) return [lines[0]?.trim() ?? '']
    return lines.filter((line) => SWALLOWED.test(line)).map((line) => line.trim())
  })
}
const SAMPLE = `def endpoint(identifier):
    path = config_dir(identifier) / "automation.json"
    while time.monotonic() < until:
        said = json.loads(path.read_text())
        if said.get("port"):
            return said["port"]
`
const ENDED = `
import json, pathlib, subprocess, sys, tempfile, time
sys.path.insert(0, sys.argv[1])
import native_app
config = pathlib.Path(tempfile.mkdtemp())
(config / "automation.json").write_text(json.dumps({"port": 0, "secret": "s", "eval": True, "pid": 0}))
app = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(0.5)"])
began = time.monotonic()
try:
    native_app.endpoint(config, app.pid, "s", seconds=60)
    said = "returned"
except SystemExit as why:
    said = str(why)
up = config / "automation.json"
up.write_text(json.dumps({"port": 4321, "secret": "kept", "eval": False, "pid": 7}))
found = native_app.endpoint(config, seconds=5)
print(json.dumps({"said": said, "took": time.monotonic() - began, "port": found.port, "secret": found.secret, "pid": found.pid}))
`
describe('a drive waits for the app through native_app.endpoint (lxorb/orden-issues#2096)', () => {
  const sources = [
    ...walk(join(ROOT, 'scripts'), (path) => path.endsWith('.py')),
    ...walk(join(ROOT, 'apps', 'desktop', 'test'), (path) => path.endsWith('.py'), ['node_modules', 'shots']),
  ].map((path) => relative(ROOT, path).replaceAll('\\', '/'))
  test('the check finds a wait of its own', () => {
    expect(waitsByItself(SAMPLE)).toBe(true)
    expect(waitsByItself(readFileSync(join(ROOT, SHARED), 'utf8'))).toBe(true)
  })
  test('no drive keeps a wait for automation.json of its own', () => {
    const own = sources.filter((path) => path !== SHARED && !AFTER_2088.includes(path))
    expect(own.filter((path) => waitsByItself(readFileSync(join(ROOT, path), 'utf8')))).toEqual([])
  })
  test('the shared wait stops when the app ends and says what it saw, and takes the secret the app wrote', () => {
    const said = JSON.parse(execFileSync('python3', ['-c', ENDED, join(ROOT, 'scripts')], { encoding: 'utf8' })) as {
      said: string
      took: number
      port: number
      secret: string
      pid: number
    }
    expect(said.said).toMatch(/^the app never wrote .*automation\.json: it (?:ended|is gone)/)
    expect(said.said).toContain('automation.json is still the one written before the launch')
    expect(said.took).toBeLessThan(30)
    expect([said.port, said.secret, said.pid]).toEqual([4321, 'kept', 7])
  })
})
describe('a workflow fails when a drive fails (lxorb/orden-issues#2096)', () => {
  test('the check finds a swallowed drive', () => {
    expect(swallowed('      - name: A\n        run: python scripts/web-tab-drive.py || true\n')).toHaveLength(1)
    expect(
      swallowed('      - name: A\n        continue-on-error: true\n        run: python scripts/web-tab-drive.py\n'),
    ).toHaveLength(1)
    expect(swallowed('      - name: A\n        run: . scripts/stop-app.sh && stop_app x || true\n')).toEqual([])
  })
  test('no drive step passes with || true, || echo or continue-on-error', () => {
    const found = readdirSync(WORKFLOWS)
      .filter((name) => /\.ya?ml$/.test(name))
      .flatMap((name) => swallowed(readFileSync(join(WORKFLOWS, name), 'utf8')).map((line) => `${name}: ${line}`))
    expect(found).toEqual([])
  })
  test('a drive that fails once is a failure, not a pass on a second try', () => {
    const runAll = readFileSync(join(ROOT, 'apps', 'desktop', 'test', 'e2e', 'run-all.py'), 'utf8')
    expect(runAll).not.toMatch(/--retries|flaky/)
    expect(readFileSync(join(ROOT, 'scripts', 'failed-drives.py'), 'utf8')).not.toContain('flaky')
  })
})
