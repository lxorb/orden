import { join } from 'node:path'
import { type Rule, RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'
import { describe, test } from 'vitest'
import { floatingCommand } from '../../../scripts/floating-command.mjs'

RuleTester.describe = describe
RuleTester.it = test
const filename = join(import.meta.dirname, 'floating-command.test.ts')
const HEAD = `import { unawaited } from '@orden/contracts'
import { invoke, invokeArriving as arrive, writeNoteOver } from '../src/lib/platform/src/api'
const pick = (id: number) => invoke('web_menu_pick', { id })
const menu = { go: () => invoke('a') }
declare const c: boolean
`
const caught = ([name, body, what]: [string, string, string]) => ({
  name,
  code: `${HEAD}async function f() {\n  ${body}\n}`,
  filename,
  errors: [{ messageId: 'floating', data: { what } }],
})
const free = ([name, code]: [string, string]) => ({ name, code: HEAD + code, filename })
const tester = new RuleTester({
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { projectService: true, tsconfigRootDir: join(import.meta.dirname, '..') },
  },
})
const CAUGHT: [string, string, string][] = [
  ['a bare statement', `invoke('a')`, `'a'`],
  ['void with a catch', `void invoke('a').catch(() => undefined)`, `'a'`],
  ['a renamed import', `void arrive('a')`, `'a'`],
  ['after &&', `c && invoke('a')`, `'a'`],
  ['an async callback', `;[1].forEach(async () => {\n    void invoke('a')\n  })`, `'a'`],
  ['a wrapper', `void pick(1)`, 'pick()'],
  ['a method of an object', `void menu.go()`, 'go()'],
  ['a platform write', `void writeNoteOver('a.md', '', 'none')`, 'writeNoteOver()'],
]
const FREE: [string, string][] = [
  ['awaited', `async function f() {\n  await invoke('a')\n}`],
  ['handed back', `function f() {\n  return invoke('a')\n}`],
  ['a function nobody waits on', `function f() {\n  void invoke('a')\n}`],
  ['a listener inside', `async function f() {\n  addEventListener('blur', () => void invoke('a'))\n}`],
  ['said to be meant', `async function f() {\n  unawaited(invoke('a').catch(() => undefined))\n}`],
  ['another invoke', `async function f(port: { invoke(one: string): Promise<unknown> }) {\n  void port.invoke('a')\n}`],
]
tester.run('floating-command', floatingCommand as Rule.RuleModule, {
  invalid: CAUGHT.map(caught),
  valid: FREE.map(free),
})
