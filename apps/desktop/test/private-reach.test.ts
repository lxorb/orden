import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Rule, RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'
import { describe, expect, test } from 'vitest'
import { privateReach } from '../../../scripts/private-reach.mjs'
import { ROOT } from './files'
import { Held } from './private-reach/held'

RuleTester.describe = describe
RuleTester.it = test
const filename = join(import.meta.dirname, 'private-reach.test.ts')
const tester = new RuleTester({
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { projectService: true, tsconfigRootDir: join(import.meta.dirname, '..') },
  },
})
const HEAD = `import { vi } from 'vitest'\nimport { Held } from './private-reach/held'\nconst held = new Held()\n`
const caught = (name: string, code: string) => ({
  name,
  code: HEAD + code,
  filename,
  errors: [{ messageId: 'reach', data: { name: 'kept', owner: Held.name } }],
})
const free = (name: string, code: string) => ({ name, code: HEAD + code, filename })
tester.run('private-reach', privateReach as Rule.RuleModule, {
  invalid: [
    caught('a cast through unknown', `const open = held as unknown as { kept: number }`),
    caught('a read through any', `const open = held as any\nopen.kept`),
    caught('a keyed read through Record', `const kept = (held as unknown as Record<string, unknown>)['kept']`),
    caught('a direct read', `held.kept = 2`),
    caught('Object.assign', `Object.assign(held, { shown: 1 }, { kept: 3 })`),
    caught('Object.defineProperty', `Object.defineProperty(held, 'kept', { value: 1 })`),
    caught('Reflect.set', `Reflect.set(held, 'kept', 1)`),
    caught('a spy', `const key = 'kept' as const\nvi.spyOn(held as never, key)`),
    caught('a subclass', `class Probe extends Held {\n  peek() {\n    return this.kept\n  }\n}`),
    caught('a widened value', `const loose: object = held\nconst kept = (loose as { kept: number }).kept`),
    caught('a helper', `const keptOf = (one: object) => (one as { kept: number }).kept\nkeptOf({})\nkeptOf(held)`),
  ],
  valid: [
    free('a fake made in place', `const locks = { request: () => undefined } as unknown as LockManager`),
    free('a public member', `Object.assign(held, { shown: 2 })\n;(held as unknown as { shown: number }).shown = 2`),
    free('a protected read in a subclass', `class Probe extends Held {\n  peek() {\n    return this.guarded\n  }\n}`),
    free('a class of the test', `class Own {\n  private x = 1\n}\nconst x = (new Own() as unknown as { x: number }).x`),
    free('a cast of JSON', `const kept = (JSON.parse('{"kept":1}') as { kept: number }).kept`),
  ],
})
test('every file the suppressions name is there, so no new file inherits the reaches of one that is gone', () => {
  const named = Object.keys(JSON.parse(readFileSync(join(ROOT, 'eslint-suppressions.json'), 'utf8')) as object)
  expect(named.filter((path) => !existsSync(join(ROOT, path)))).toEqual([])
})
