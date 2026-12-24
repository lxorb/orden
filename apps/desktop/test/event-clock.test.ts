import { join } from 'node:path'
import { type Rule, RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'
import { describe, test } from 'vitest'
import { eventClock } from '../../../scripts/event-clock.mjs'

RuleTester.describe = describe
RuleTester.it = test
const tsconfigRootDir = join(import.meta.dirname, 'alone')
const filename = join(tsconfigRootDir, 'alone.ts')
const projectService = { allowDefaultProject: ['alone.ts'], defaultProject: 'tsconfig.json' }
const tester = new RuleTester({
  languageOptions: { parser: tseslint.parser, parserOptions: { projectService, tsconfigRootDir } },
})
const CAUGHT: [string, string][] = [
  ['a listener', 'const down = (event: KeyboardEvent) => performance.now()'],
  ['a listener given in place', `addEventListener('click', (click) => click.x + Date.now())`],
  ['a clock behind a name', 'const now = () => performance.now()\nfunction up(event: Event) { return now() }'],
]
const FREE: [string, string][] = [
  ['the time of the event', 'const down = (event: KeyboardEvent) => event.timeStamp'],
  ['a timer the event starts', 'const down = (event: Event) => setTimeout(() => performance.now())'],
  ['a message', 'const said = (event: MessageEvent) => performance.now()'],
  ['no event', 'const since = (at: number) => performance.now() - at'],
]
tester.run('event-clock', eventClock as Rule.RuleModule, {
  invalid: CAUGHT.map(([name, code]) => ({ name, code, filename, errors: [{ messageId: 'late' }] })),
  valid: FREE.map(([name, code]) => ({ name, code, filename })),
})
