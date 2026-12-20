import { join } from 'node:path'
import { type Rule, RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'
import { describe, test } from 'vitest'
import { floatingCommand } from '../../../scripts/floating-command.mjs'

RuleTester.describe = describe
RuleTester.it = test
const filename = join(import.meta.dirname, 'probe-floating.test.ts')
const tester = new RuleTester({
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { projectService: true, tsconfigRootDir: join(import.meta.dirname, '..') },
  },
})
const HEAD = [
  `import { unawaited } from '@orden/contracts'`,
  `import { invoke } from '../src/lib/platform/src/api'`,
  `import { invoke as send } from '../src/lib/platform/src/api'`,
  `const pick = (id: number) => invoke('web_menu_pick', { id })`,
  `declare const c: boolean`,
  `declare function getPort(): Promise<{ invoke(command: string): Promise<unknown> }>`,
  `declare const port: { invoke(command: string): Promise<unknown> } | undefined`,
  '',
].join('\n')
const bad = (name: string, code: string, n = 1) => ({
  name: `SHOULD-REPORT ${name}`,
  code: HEAD + code,
  filename,
  errors: Array.from({ length: n }, () => ({ messageId: 'floating' })),
})
const ok = (name: string, code: string) => ({ name: `SHOULD-PASS ${name}`, code: HEAD + code, filename })

tester.run('probe', floatingCommand as Rule.RuleModule, {
  invalid: [
    bad('p01 void (await x).invoke', `async function f() {\n  void (await getPort()).invoke('x')\n}`),
    bad('p02 bare x.invoke().then()', `async function f(p: { invoke(c: string): Promise<unknown> }) {\n  p.invoke('x').then(() => 1)\n}`),
    bad('p03 void Promise.all([invoke])', `async function f() {\n  void Promise.all([invoke('a'), invoke('b')])\n}`),
    bad('p04 const p = invoke(); return', `async function f() {\n  const p = invoke('a')\n  return 1\n}`),
    bad('p05 comma', `async function f() {\n  void (c, invoke('a'))\n}`),
    bad('p06 ternary', `async function f() {\n  void (c ? invoke('a') : invoke('b'))\n}`),
    bad('p07 && statement', `async function f() {\n  c && invoke('a')\n}`),
    bad('p08 void port?.invoke', `async function f() {\n  void port?.invoke('x')\n}`),
    bad('p09 renamed import', `async function f() {\n  void send('x')\n}`),
    bad(
      'p10 mutual recursion, both',
      `function a(n: number): Promise<unknown> {\n  return n ? b(n - 1) : invoke('x')\n}\nfunction b(n: number): Promise<unknown> {\n  return a(n)\n}\nasync function f() {\n  void a(1)\n  void b(1)\n}`,
      2,
    ),
    bad('p11 object literal method', `const menu = { go: () => invoke('x') }\nasync function f() {\n  void menu.go()\n}`),
    bad('p12 class arrow property', `class M {\n  go = () => invoke('x')\n  async f() {\n    void this.go()\n  }\n}`),
    bad('p13 const alias of wrapper', `const p2 = pick\nasync function f() {\n  void p2(1)\n}`),
    bad('p14 sync wrapper that voids', `function nudge() {\n  void invoke('x')\n}\nasync function f() {\n  nudge()\n  await Promise.resolve()\n}`),
    bad('p15 async callback inside', `async function f() {\n  ;[1].forEach(async () => {\n    void invoke('x')\n  })\n}`),
    bad('p16 bare call statement no void', `async function f() {\n  invoke('x')\n}`),
    bad('p17 return void', `const f = async () => void invoke('x')`),
    bad('p18 method of a const object returning promise', `const api = {\n  async go() {\n    return invoke('x')\n  },\n}\nasync function f() {\n  void api.go()\n}`),
  ],
  valid: [
    ok('n01 other fn.invoke', `const fn = { invoke: async () => 1 }\nasync function f() {\n  void fn.invoke()\n}`),
    ok(
      'n02 fn that only registers a sending listener',
      `function watch(): Promise<void> {\n  addEventListener('x', () => void invoke('a'))\n  return Promise.resolve()\n}\nasync function f() {\n  void watch()\n}`,
    ),
    ok('n03 invoke only in a type', `function g(x?: typeof invoke): Promise<number> {\n  return Promise.resolve(x ? 1 : 2)\n}\nasync function f() {\n  void g()\n}`),
    ok('n04 sync function', `function f() {\n  void invoke('x')\n}`),
    ok('n05 unawaited', `async function f() {\n  unawaited(invoke('x'))\n}`),
    ok('n06 local var named invoke not a command', `async function f() {\n  const invoke = async (s: string) => s\n  void invoke('x')\n}`),
  ],
})
