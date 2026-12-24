import { type Rule, RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'
import { describe, test } from 'vitest'
import { handRetry } from '../../../scripts/hand-retry.mjs'

RuleTester.describe = describe
RuleTester.it = test
const tester = new RuleTester({ languageOptions: { parser: tseslint.parser } })
const caught = (messageId: string, code: string) => ({ code, errors: [{ messageId }] })
tester.run('hand-retry', handRetry as Rule.RuleModule, {
  valid: [
    'function go() { retry.again() }',
    'async function go() { for (const one of all) { await waited() } }',
    'async function go() { for (const one of all) setTimeout(one, 5) }',
    'function due() { setTimeout(due, next - Date.now()) }',
    'class A { read() { setTimeout(() => this.host.read(), 5) } }',
    'function rest(pages) { setTimeout(() => pages.rest(), 5) }',
    'function show() { setTimeout(hide, 5) } function hide() {}',
  ],
  invalid: [
    caught('interval', 'setInterval(send, 5)'),
    caught('interval', 'window.setInterval(send, 5)'),
    caught('loop', 'async function go() { while (!there()) await waited(5) }'),
    caught('loop', 'async function go() { for (;;) await new Promise((on) => setTimeout(on, wait)) }'),
    caught('loop', 'async function go() { do await Promise.race([look(), waited(5)]); while (!there()) }'),
    caught('timer', 'function go() { setTimeout(go, 5) }'),
    caught('timer', 'function go() { ask().catch(() => setTimeout(() => void go(), 5)) }'),
    caught('timer', 'class A { again() { setTimeout(() => this.go(), 5) } go() { this.again() } }'),
  ],
})
