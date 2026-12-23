import { join } from 'node:path'
import { type Rule, RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'
import { describe, test } from 'vitest'
import { droppedLoads } from '../../../scripts/dropped-loads.mjs'

RuleTester.describe = describe
RuleTester.it = test
const tsconfigRootDir = join(import.meta.dirname, '..')
const filename = join(tsconfigRootDir, 'alone.ts')
const projectService = { allowDefaultProject: ['alone.ts'], defaultProject: 'tsconfig.json' }
const tester = new RuleTester({
  languageOptions: { parser: tseslint.parser, parserOptions: { projectService, tsconfigRootDir } },
})
const HEAD = `declare const unawaited: (one: Promise<unknown>) => void
declare const untilLoaded: <T>(load: () => Promise<T>) => Promise<T>
const part = () => import('svelte')
const inner = () => import('svelte').then((one) => one.tick())
declare const turn: Promise<void>
`
const DROPPED = [
  `void import('svelte')`,
  `void import('svelte').then((one) => one.tick())`,
  `unawaited(import('svelte').finally(() => undefined))`,
  `void Promise.all([import('svelte'), turn])`,
  `void turn.then(() => import('svelte')).then((one) => one.tick())`,
  `void turn.then(async () => (await import('svelte')).tick())`,
  `void (async () => { const { tick } = await import('svelte'); await tick() })()`,
  `void part().then((one) => one.tick())`,
  `void inner()`,
]
const HEARD = [
  `void untilLoaded(() => import('svelte')).then((one) => one.tick())`,
  `void untilLoaded(part).then((one) => one.tick())`,
  `void turn.then(() => untilLoaded(() => import('svelte')))`,
  `void import('svelte').then((one) => one.tick()).catch(() => undefined)`,
  `void part().then((one) => one.tick(), () => undefined)`,
  `void (async () => { try { await import('svelte') } catch { console.warn('gone') } })()`,
  `export const later = () => import('svelte').then((one) => one.tick())`,
]
tester.run('dropped-loads', droppedLoads as Rule.RuleModule, {
  invalid: DROPPED.map((code) => ({ name: code, code: HEAD + code, filename, errors: [{ messageId: 'dropped' }] })),
  valid: HEARD.map((code) => ({ name: code, code: HEAD + code, filename })),
})
