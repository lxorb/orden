import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const E2E = join(import.meta.dirname, 'e2e')
const LISTED = `
import importlib.util, pathlib, sys, types

api = types.ModuleType("playwright.sync_api")
api.Page = type("Page", (), {"on": lambda self, event, handler: None})
sys.modules["playwright"] = types.ModuleType("playwright")
sys.modules["playwright.sync_api"] = api
sys.path.insert(0, sys.argv[1])
spec = importlib.util.spec_from_file_location("run_all", pathlib.Path(sys.argv[1]) / "run-all.py")
run_all = importlib.util.module_from_spec(spec)
spec.loader.exec_module(run_all)
sys.argv = ["run-all.py", "--list", "--only", sys.argv[2]]
run_all.main()
`
const TIMED = ['ink-frames.py', 'canvas-pan-steady.py', 'pages-scroll.py', 'overview-many-tabs.py']
test('a drive judged by how long frames take runs alone, with no other drive beside it on the runner', () => {
  const listed = execFileSync('python3', ['-c', LISTED, E2E, [...TIMED, 'pen-bar.py'].join(',')], {
    encoding: 'utf8',
  })
  const alone = listed
    .split('\n')
    .filter((line) => / alone\b/.test(line))
    .map((line) => line.trim().split(/\s+/)[0])
    .sort()
  expect(alone).toEqual([...TIMED].sort())
})
