import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ESLint, Linter, type Rule } from 'eslint'
import tseslint from 'typescript-eslint'
import { expect, test } from 'vitest'
import { syntaxBroken, syntaxRules } from '../../../scripts/syntax-laws.mjs'
import { ROOT } from './files'

const AT = ['apps/desktop/src/lib/a/src/a.ts', 'services/sync/src/a.ts', 'apps/desktop/src/lib/a/src/a.test.ts']
test.each(syntaxBroken)('the law $name is heard over $code', ({ name, code }) => {
  const rules = syntaxRules as Record<string, Rule.RuleModule>
  const said = new Linter().verify(code, {
    plugins: { orden: { rules } },
    languageOptions: { parser: tseslint.parser },
    rules: { [`orden/${name}`]: 'error' },
  })
  expect(said.map((one) => one.ruleId)).toEqual([`orden/${name}`])
})
test('every law is on for the files it names, whatever other laws the same files have', async () => {
  const eslint = new ESLint({ cwd: ROOT })
  const on = async (path: string) => {
    const { rules } = (await eslint.calculateConfigForFile(path)) as { rules: Record<string, [number]> }
    return Object.keys(syntaxRules).filter((name) => rules[`orden/${name}`]?.[0] === 2)
  }
  expect(await Promise.all(AT.map(on))).toEqual([
    ['note-writes', 'account-token', 'ime-keys', 'typed-surfaces'],
    ['stored-fetch'],
    ['read-by-path', 'empty-passes'],
  ])
})
test('no list of forbidden forms is given twice, since the second would replace the first', async () => {
  const { default: blocks } = (await import(pathToFileURL(join(ROOT, 'eslint.config.js')).href)) as {
    default: { rules?: Record<string, unknown> }[]
  }
  const lists = blocks.flatMap(({ rules = {} }) =>
    Object.keys(rules).filter((rule) => rule.startsWith('no-restricted-')),
  )
  expect(lists).toEqual([...new Set(lists)])
})
