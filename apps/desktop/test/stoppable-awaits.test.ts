import { join } from 'node:path'
import { type Rule, RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'
import { describe, test } from 'vitest'
import { stoppableAwaits } from '../../../scripts/stoppable-awaits.mjs'

RuleTester.describe = describe
RuleTester.it = test
const filename = join(import.meta.dirname, '../src/lib/ai-chat/src/chat/engine.ts')
const HEAD = `import { each, ending, until } from './stopping'
import { request } from './request'
import { tools } from './tools'
async function listed() {
  await tools.list()
}
async function kept(signal: AbortSignal) {
  await until(signal, tools.list())
}
`
const turn = (body: string) => `${HEAD}async function send(signal: AbortSignal) {\n  ${body}\n}`
const deaf = ([name, body]: [string, string]) => ({
  name,
  code: turn(body),
  filename,
  errors: [{ messageId: 'deaf' }],
})
const heard = ([name, body]: [string, string]) => ({ name, code: turn(body), filename })
new RuleTester({ languageOptions: { parser: tseslint.parser } }).run(
  'stoppable-awaits',
  stoppableAwaits as Rule.RuleModule,
  {
    invalid: [
      ...(
        [
          ['a bare wait', 'await tools.list()'],
          ['a wait that only passes signal on to somebody else', 'await tools.list(signal)'],
          ['a function here that cannot hear Stop', 'await listed()'],
          ['a race of its own', 'await Promise.race([tools.list(), new Promise(() => signal)])'],
          [
            'a catch around the wait, which takes Stop for a failure',
            'await until(signal, tools.list()).catch(() => 0)',
          ],
          [
            'a wait in a function inside',
            'await until(signal, [1].map(async () => {\n    await tools.list()\n  })[0])',
          ],
          ['a stream', 'for await (const one of tools.stream()) void one'],
        ] satisfies [string, string][]
      ).map(deaf),
      {
        name: 'a signal that may be missing or goes by another name',
        code: 'function a(signal?: AbortSignal) {}\nfunction b(halt: AbortSignal) {}',
        filename,
        errors: [{ messageId: 'named' }, { messageId: 'named' }],
      },
    ],
    valid: (
      [
        ['until', 'await until(signal, tools.list())'],
        ['ending', 'await ending(signal, tools.list(), () => undefined, () => 0)'],
        ['a stream through each', 'for await (const one of each(signal, tools.stream())) void one'],
        ['a function here that hears it', 'await kept(signal)'],
        ['a function of an engine given it', 'await request(signal)'],
        ['a function inside', 'const inside = async () => {\n    await kept(signal)\n  }\n  await inside()'],
      ] satisfies [string, string][]
    ).map(heard),
  },
)
