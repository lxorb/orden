import { join } from 'node:path'
import { type Rule, RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'
import { describe, test } from 'vitest'
import { floatingCommand } from '../../../scripts/floating-command.mjs'

RuleTester.describe = describe
RuleTester.it = test
const filename = join(import.meta.dirname, 'floating-command.test.ts')
const tester = new RuleTester({
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { projectService: true, tsconfigRootDir: join(import.meta.dirname, '..') },
  },
})
const HEAD = [
  `import { unawaited } from '@orden/contracts'`,
  `import { invoke, writeArrived } from '../src/lib/platform/src/api'`,
  `const pick = (id: number) => invoke('web_menu_pick', { id })`,
  `const later = () => pick(1)`,
  '',
].join('\n')
const caught = (name: string, code: string, what: string) => ({
  name,
  code: HEAD + code,
  filename,
  errors: [{ messageId: 'floating', data: { what } }],
})
const free = (name: string, code: string) => ({ name, code: HEAD + code, filename })

tester.run('floating-command', floatingCommand as Rule.RuleModule, {
  invalid: [
    caught('void in an async function', `async function f() {\n  void invoke('web_zoom')\n}`, `'web_zoom'`),
    caught(
      'void with a catch after it',
      `async function f() {\n  void invoke('web_zoom').catch(() => undefined)\n}`,
      `'web_zoom'`,
    ),
    caught(
      'a bare statement with a catch',
      `const f = async () => {\n  invoke('web_zoom').catch(() => undefined)\n}`,
      `'web_zoom'`,
    ),
    caught('a then after it', `async function f() {\n  void invoke('web_zoom').then(() => 1)\n}`, `'web_zoom'`),
    caught(
      'a function that hands back a promise',
      `function f(): Promise<void> {\n  void invoke('web_zoom')\n  return Promise.resolve()\n}`,
      `'web_zoom'`,
    ),
    caught('a wrapper of its own', `async function f() {\n  void pick(1)\n}`, 'pick()'),
    caught('a wrapper of a wrapper', `async function f() {\n  void later()\n}`, 'later()'),
    caught(
      'a method that sends',
      `class Menu {\n  private picked() {\n    return invoke('web_menu_pick')\n  }\n  async show() {\n    void this.picked()\n  }\n}`,
      'picked()',
    ),
    caught(
      'a platform write, two calls deep',
      `async function f() {\n  void writeArrived('a.md', '')\n}`,
      'writeArrived()',
    ),
    caught(
      'a port’s invoke',
      `async function f(port: { invoke(command: string): Promise<unknown> }) {\n  void port.invoke('web_zoom')\n}`,
      `'web_zoom'`,
    ),
  ],
  valid: [
    free('awaited', `async function f() {\n  await invoke('web_zoom')\n}`),
    free('handed back', `function f() {\n  return invoke('web_zoom')\n}`),
    free('a function nobody waits on', `function f() {\n  void invoke('web_zoom')\n}`),
    free('a listener inside', `async function f() {\n  addEventListener('blur', () => void invoke('web_zoom'))\n}`),
    free('said to be meant', `async function f() {\n  unawaited(invoke('web_zoom').catch(() => undefined))\n}`),
    free('a promise that sends nothing', `async function f() {\n  void Promise.resolve(1)\n}`),
    free('kept to wait on later', `async function f() {\n  const sent = invoke('web_zoom')\n  await sent\n}`),
  ],
})
