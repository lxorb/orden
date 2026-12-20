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
  `import { invoke, invokeArriving as arrive, writeArrived } from '../src/lib/platform/src/api'`,
  `const pick = (id: number) => invoke('web_menu_pick', { id })`,
  `const later = () => pick(1)`,
  `declare const c: boolean`,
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
    caught('a bare statement', `async function f() {\n  invoke('web_zoom')\n}`, `'web_zoom'`),
    caught('a then after it', `async function f() {\n  void invoke('web_zoom').then(() => 1)\n}`, `'web_zoom'`),
    caught('an arrow that hands back void', `const f = async () => void invoke('web_zoom')`, `'web_zoom'`),
    caught('a renamed import', `async function f() {\n  void arrive('web_zoom')\n}`, `'web_zoom'`),
    caught(
      'the api as a namespace',
      `async function f() {\n  const api = await import('../src/lib/platform/src/api')\n  void api.invoke('web_zoom')\n}`,
      `'web_zoom'`,
    ),
    caught(
      'a function that hands back a promise',
      `function f(): Promise<void> {\n  void invoke('web_zoom')\n  return Promise.resolve()\n}`,
      `'web_zoom'`,
    ),
    caught('after &&', `async function f() {\n  c && invoke('web_zoom')\n}`, `'web_zoom'`),
    caught('after ??', `async function f(p: Promise<void> | null) {\n  p ?? invoke('web_zoom')\n}`, `'web_zoom'`),
    caught('in a ternary', `async function f() {\n  void (c ? invoke('a') : invoke('b'))\n}`, `'a'`),
    caught('in a comma list', `async function f() {\n  void (c, invoke('web_zoom'))\n}`, `'web_zoom'`),
    caught(
      'an async callback inside',
      `async function f() {\n  ;[1].forEach(async () => {\n    void invoke('a')\n  })\n}`,
      `'a'`,
    ),
    caught('a wrapper of its own', `async function f() {\n  void pick(1)\n}`, 'pick()'),
    caught('a wrapper of a wrapper', `async function f() {\n  void later()\n}`, 'later()'),
    caught('a wrapper by another name', `const again = pick\nasync function f() {\n  void again(1)\n}`, 'again()'),
    caught(
      'a method that sends',
      `class Menu {\n  private picked() {\n    return invoke('web_menu_pick')\n  }\n  async show() {\n    void this.picked()\n  }\n}`,
      'picked()',
    ),
    caught(
      'an arrow of a class',
      `class Menu {\n  go = () => invoke('a')\n  async show() {\n    void this.go()\n  }\n}`,
      'go()',
    ),
    caught(
      'an arrow of an object',
      `const menu = { go: () => invoke('a') }\nasync function f() {\n  void menu.go()\n}`,
      'go()',
    ),
    caught(
      'a method of an object',
      `const menu = {\n  async go() {\n    return invoke('a')\n  },\n}\nasync function f() {\n  void menu.go()\n}`,
      'go()',
    ),
    {
      name: 'two that call each other, the second asked after the first',
      code: `${HEAD}function a(n: number): Promise<unknown> {\n  return n ? b(n - 1) : invoke('a')\n}\nfunction b(n: number): Promise<unknown> {\n  return a(n)\n}\nasync function f() {\n  void a(1)\n  void b(1)\n}`,
      filename,
      errors: [
        { messageId: 'floating', data: { what: 'a()' } },
        { messageId: 'floating', data: { what: 'b()' } },
      ],
    },
    caught(
      'a platform write, two calls deep and through its turn',
      `async function f() {\n  void writeArrived('a.md', '')\n}`,
      'writeArrived()',
    ),
  ],
  valid: [
    free('awaited', `async function f() {\n  await invoke('web_zoom')\n}`),
    free('handed back', `function f() {\n  return invoke('web_zoom')\n}`),
    free('a function nobody waits on', `function f() {\n  void invoke('web_zoom')\n}`),
    free('a listener inside', `async function f() {\n  addEventListener('blur', () => void invoke('web_zoom'))\n}`),
    free(
      'a function that only puts up a listener that sends',
      `function watch(): Promise<void> {\n  addEventListener('blur', () => void invoke('a'))\n  return Promise.resolve()\n}\nasync function f() {\n  void watch()\n}`,
    ),
    free('said to be meant', `async function f() {\n  unawaited(invoke('web_zoom').catch(() => undefined))\n}`),
    free('a promise that sends nothing', `async function f() {\n  void Promise.resolve(1)\n}`),
    free('kept to wait on later', `async function f() {\n  const sent = invoke('web_zoom')\n  await sent\n}`),
    free(
      'another object’s invoke',
      `const fn = { invoke: async () => 1 }\nasync function f() {\n  void fn.invoke()\n}`,
    ),
    free(
      'a port’s invoke of its own shape',
      `async function f(port: { invoke(command: string): Promise<unknown> }) {\n  void port.invoke('web_zoom')\n}`,
    ),
    free(
      'a local named invoke',
      `async function f() {\n  const invoke = async (s: string) => s\n  void invoke('x')\n}`,
    ),
    free(
      'invoke named only in a type',
      `function g(x?: typeof invoke): Promise<number> {\n  return Promise.resolve(x ? 1 : 2)\n}\nasync function f() {\n  void g()\n}`,
    ),
  ],
})
