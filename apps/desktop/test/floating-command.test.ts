import { join } from 'node:path'
import { type Rule, RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'
import { describe, test } from 'vitest'
import { floatingCommand } from '../../../scripts/floating-command.mjs'

RuleTester.describe = describe
RuleTester.it = test
const filename = join(import.meta.dirname, 'floating-command.test.ts')
const HEAD = `import { unawaited } from '@orden/contracts'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { afterQuiet, invoke } from '../src/lib/platform/src/api'
const pick = (id: number) => invoke('web_menu_pick', { id })
const menu = { go: () => invoke('a') }
declare const c: boolean
declare const port: { invoke(one: string): Promise<unknown> }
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
  ['a bare statement', `invoke('a')`, 'invoke'],
  ['void with a catch', `void invoke('a').catch(() => undefined)`, 'invoke'],
  ['after &&', `c && invoke('a')`, 'invoke'],
  ['chosen by a ternary', `const go = c ? pick : port.invoke.bind(port, '')\n  void go(1)`, 'go'],
  ['through call()', `void pick.call(null, 1)`, 'pick.call'],
  ['a method of an object', `void menu.go()`, 'menu.go'],
  ['a port', `void port.invoke('a')`, 'port.invoke'],
  ['a call of the shell itself', `void getCurrentWindow().setFocus()`, 'getCurrentWindow().setFocus'],
  [
    'out of an import at run time',
    `const { writeNoteOver } = await import('../src/lib/platform/src/api')\n  void writeNoteOver('a.md', '', 'none')`,
    'writeNoteOver',
  ],
  ['an import at run time', `void import('svelte').then(() => undefined)`, `import('svelte')`],
  ['each of a list', `;[1].forEach(async () => {\n    await invoke('a')\n  })`, 'async () => {'],
  ['a list of them', `;[1].map(pick)`, '[1].map'],
  ['in a callback asked for its promise', `afterQuiet(() => void invoke('a'), 1)`, 'invoke'],
]
const FREE: [string, string][] = [
  ['awaited', `async function f() {\n  await invoke('a')\n}`],
  ['a list awaited', `async function f() {\n  await Promise.all([1].map(pick))\n}`],
  ['handed back', `function f() {\n  return invoke('a')\n}`],
  ['a function nobody waits on', `function f() {\n  void invoke('a')\n}`],
  ['a listener inside', `async function f() {\n  addEventListener('blur', () => void invoke('a'))\n}`],
  ['said to be meant', `async function f() {\n  unawaited(invoke('a').catch(() => undefined))\n}`],
  ['kept in a const', `async function f() {\n  const made = invoke('a')\n  await made\n}`],
]
tester.run('floating-command', floatingCommand as Rule.RuleModule, {
  invalid: CAUGHT.map(caught),
  valid: FREE.map(free),
})
