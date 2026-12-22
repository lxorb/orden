import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Rule, RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'
import { describe, expect, test } from 'vitest'
import { privateReach } from '../../../scripts/private-reach.mjs'
import { Held } from './private-reach/held'

RuleTester.describe = describe
RuleTester.it = test
const ROOT = join(import.meta.dirname, '../../..')
const filename = join(import.meta.dirname, 'private-reach.test.ts')
const tester = new RuleTester({
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { projectService: true, tsconfigRootDir: join(import.meta.dirname, '..') },
  },
})
const HEAD = `import { vi } from 'vitest'\nimport { Held } from './private-reach/held'\nconst held = new Held()\n`
const caught = (name: string, code: string, member: string) => ({
  name,
  code: HEAD + code,
  filename,
  errors: [{ messageId: 'reach', data: { name: member, owner: Held.name } }],
})
const free = (name: string, code: string) => ({ name, code: HEAD + code, filename })

tester.run('private-reach', privateReach as Rule.RuleModule, {
  invalid: [
    caught('a cast through unknown to a literal shape', `const open = held as unknown as { kept: number }`, 'kept'),
    caught('a cast through never', `;(held as never as { kept: number }).kept = 1`, 'kept'),
    caught('angle casts', `;(<{ guarded: number }>(<unknown>held)).guarded = 1`, 'guarded'),
    caught(
      'a shape the test declares',
      `interface Open { hide(): number }\nconst open = held as unknown as Open`,
      'hide',
    ),
    caught('a read through any', `;(held as any).kept = 1`, 'kept'),
    caught('a variable cast to any, read later', `const open = held as any\nopen.hide()`, 'hide'),
    caught('a read through Record', `const kept = (held as unknown as Record<string, unknown>).kept`, 'kept'),
    caught('a keyed read through Record', `const kept = (held as unknown as Record<string, unknown>)['kept']`, 'kept'),
    caught(
      'a variable with an index signature, read later',
      `const open = held as unknown as { [key: string]: unknown }\nconst hide = open.hide`,
      'hide',
    ),
    caught('a direct read the checker refuses', `held.kept = 2`, 'kept'),
    caught('Object.assign', `Object.assign(held, { kept: 3 })`, 'kept'),
    caught('Object.assign with a later source', `Object.assign(held, { shown: 1 }, { kept: 2 })`, 'kept'),
    caught('vi.spyOn through never', `vi.spyOn(held as never, 'hide')`, 'hide'),
    caught('vi.spyOn with a literal-typed key', `const key = 'hide' as const\nvi.spyOn(held as never, key)`, 'hide'),
    caught('Object.defineProperty', `Object.defineProperty(held, 'kept', { value: 1 })`, 'kept'),
    caught('a keyed read', `const guarded = held['guarded']`, 'guarded'),
    caught('Reflect.set', `Reflect.set(held, 'kept', 1)`, 'kept'),
    caught(
      'a helper whose parameter names it',
      `function poke(one: { kept: number }) {\n  return one.kept\n}\npoke(held as never)`,
      'kept',
    ),
    caught('a helper that casts', `const open = (one: Held) => one as unknown as { kept: number }\nopen(held)`, 'kept'),
    caught('a spy on a cast, told once', `vi.spyOn(held as unknown as { hide(): number }, 'hide')`, 'hide'),
    caught(
      'a private read in a subclass',
      `class Probe extends Held {\n  peek() {\n    return this.kept\n  }\n}`,
      'kept',
    ),
    caught('a constructor parameter property', `const given = (held as unknown as { given: number }).given`, 'given'),
    caught('a single cast', `const kept = (held as { kept: number }).kept`, 'kept'),
    caught(
      'a single cast of a widened value',
      `const loose: object = held\nconst open = loose as { kept: number }`,
      'kept',
    ),
    caught(
      'a single angle cast of a widened value',
      `const loose: object = held\n;(<{ guarded: number }>loose).guarded = 1`,
      'guarded',
    ),
    caught(
      'a default fed by a later assignment',
      `let latest: object | null = null\nfunction settled(one = latest) {\n  return (one as { kept: number }).kept\n}\nlatest = held\nsettled()`,
      'kept',
    ),
    caught(
      'a parameter its callers feed',
      `const keptOf = (one: object) => (one as { kept: number }).kept\nkeptOf({})\nkeptOf(held)`,
      'kept',
    ),
    caught(
      'a declared function its callers feed',
      `function peek(one: unknown) {\n  return (one as { hide(): number }).hide()\n}\npeek(held)`,
      'hide',
    ),
    caught(
      'a widened value cast to any, read later',
      `const loose: object = held\nconst open = loose as any\nopen.hide()`,
      'hide',
    ),
    caught('a spy on a widened value', `const loose: object = held\nvi.spyOn(loose as never, 'hide')`, 'hide'),
  ],
  valid: [
    free('a fake made in place', `const locks = { request: () => undefined } as unknown as LockManager`),
    free('a native bridge', `const bridge = window as unknown as { __ordenInsets: () => void }`),
    free('a module namespace', `const loaded = (await import('./private-reach/held')) as unknown as { Held: unknown }`),
    free('a public field', `const open = held as unknown as { shown: number }\nopen.shown = 2`),
    free('a public field through Record', `const shown = (held as unknown as Record<string, unknown>).shown`),
    free('public members assigned and spied', `Object.assign(held, { shown: 2 })\nvi.spyOn(held, 'show')`),
    free('a narrowing', `const value: unknown = held\nconst one = (value as Held).show()`),
    free('a protected read in a subclass', `class Probe extends Held {\n  peek() {\n    return this.guarded\n  }\n}`),
    free(
      'a class the test owns',
      `class Own {\n  private x = 1\n}\nconst x = (new Own() as unknown as { x: number }).x`,
    ),
    free('a key held in a plain string', `const key: string = 'kept'\nReflect.get(held, key)`),
    free('a generic helper', `const as = <T,>(one: unknown) => one as T\nconst kept = as<{ kept: number }>(held).kept`),
    free('a cast of unknown', `const value: unknown = JSON.parse('{}')\nconst kept = (value as { kept: number }).kept`),
    free('a cast of JSON', `const kept = (JSON.parse('{"kept":1}') as { kept: number }).kept`),
    free(
      'a cast of a call a mock saw',
      `const spy = vi.fn()\nconst kept = (spy.mock.calls[0]?.[0] as { kept: number }).kept`,
    ),
    free(
      'a single cast to public members',
      `const loose: object = held\nconst shown = (loose as { shown: number }).shown`,
    ),
    free(
      'a parameter its callers feed plain shapes',
      `const keptOf = (one: object) => (one as { kept: number }).kept\nkeptOf({ kept: 1 })`,
    ),
    free(
      'a widened value fed plain shapes only',
      `let latest: object = {}\nlatest = { kept: 2 }\nconst kept = (latest as { kept: number }).kept`,
    ),
    free(
      'a public part taken out of the instance',
      `const { shown }: { shown: unknown } = held\nconst kept = (shown as { kept: number }).kept`,
    ),
    free(
      'a widened value of a class the test owns',
      `class Own {\n  private x = 1\n}\nconst loose: object = new Own()\nconst x = (loose as { x: number }).x`,
    ),
  ],
})

test('every file the suppressions name is still there, so no new file inherits a gone one’s reaches', () => {
  const named = Object.keys(JSON.parse(readFileSync(join(ROOT, 'eslint-suppressions.json'), 'utf8')) as object)
  expect(named.filter((path) => !existsSync(join(ROOT, path)))).toEqual([])
})
