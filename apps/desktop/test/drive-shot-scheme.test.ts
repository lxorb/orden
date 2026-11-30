import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

const E2E = join(import.meta.dirname, 'e2e')
const SHOOT = `
import json, sys, types

class Page:
    drawn = ""
    def on(self, event, handler):
        return None
    def evaluate(self, script):
        return self.drawn
    def screenshot(self, **options):
        return "shot"
class Locator:
    def __init__(self, page):
        self.page = page
    def screenshot(self, **options):
        return "shot"
api = types.ModuleType("playwright.sync_api")
api.Page = Page
api.Locator = Locator
sys.modules["playwright"] = types.ModuleType("playwright")
sys.modules["playwright.sync_api"] = api
sys.path.insert(0, sys.argv[1])
import harness
said = []
for drawn, path, on in json.loads(sys.argv[2]):
    page = Page()
    page.drawn = drawn
    target = Locator(page) if on == "locator" else page
    try:
        said.append(target.screenshot(path=path))
    except SystemExit as stop:
        said.append(str(stop))
print(json.dumps(said))
`
function shots(cases: [drawn: string, path: string | null, on: 'page' | 'locator'][]): string[] {
  return JSON.parse(
    execFileSync('python3', ['-c', SHOOT, E2E, JSON.stringify(cases)], { encoding: 'utf8' }),
  ) as string[]
}
describe('a drive shot named dark or light shows that scheme (lxorb/orden-issues#1866)', () => {
  test('a dark shot of a page drawn light fails the drive, and says why', () => {
    const [said] = shots([['light', 'shots/status-menu-online-dark.png', 'page']])
    expect(said).toContain('status-menu-online-dark.png is named dark but the page draws light')
    expect(said).toContain('set the scheme to system')
  })
  test('so does a light shot of a dark page, and a locator shot', () => {
    expect(shots([['dark', 'shots/light_menu.png', 'locator']])[0]).toContain('is named light but the page draws dark')
  })
  test('shots that match, name no scheme, name both, or a page with no theme are taken', () => {
    expect(
      shots([
        ['dark', 'shots/menu-dark.png', 'page'],
        ['light dark', 'shots/menu.light.png', 'page'],
        ['light', 'shots/highlight-lightbox.png', 'page'],
        ['light', 'shots/light-vs-dark.png', 'page'],
        ['normal', 'shots/site-dark.png', 'page'],
        ['light', null, 'locator'],
      ]),
    ).toEqual(['shot', 'shot', 'shot', 'shot', 'shot', 'shot'])
  })
})
