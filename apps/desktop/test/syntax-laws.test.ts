import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ESLint, Linter, type Rule } from 'eslint'
import svelte from 'eslint-plugin-svelte'
import tseslint from 'typescript-eslint'
import { expect, test } from 'vitest'
import { syntaxBroken, syntaxRules } from '../../../scripts/syntax-laws.mjs'
import { ROOT } from './files'

const AT = [
  'apps/desktop/src/lib/a/src/a.ts',
  'apps/desktop/src/lib/a/src/A.svelte',
  'services/sync/src/a.ts',
  'apps/desktop/src/lib/a/src/a.test.ts',
  'apps/desktop/src/lib/a/test/fakes.ts',
]
test.each(syntaxBroken)('the law $name is heard over $code', ({ name, code }) => {
  const rules = syntaxRules as Record<string, Rule.RuleModule>
  const { parser } = tseslint
  const heard = (path: string, text: string) =>
    new Linter()
      .verify(
        text,
        [
          ...svelte.configs.base,
          { files: ['*.ts'], languageOptions: { parser } },
          { files: ['*.svelte'], languageOptions: { parserOptions: { parser } } },
          { files: ['*'], plugins: { orden: { rules } }, rules: { [`orden/${name}`]: 'error' } },
        ],
        path,
      )
      .map((one) => one.ruleId ?? one.message)
  const markup = code.startsWith('<')
  if (!markup) expect(heard('a.ts', code)).toEqual([`orden/${name}`])
  const inside = markup ? code : `<script lang="ts">\n${code}\n</script>\n`
  expect(heard('A.svelte', inside)).toEqual([`orden/${name}`])
})
test('every law is on for the files it names, whatever other laws the same files have', async () => {
  const eslint = new ESLint({ cwd: ROOT })
  const on = async (path: string) => {
    const { rules } = (await eslint.calculateConfigForFile(path)) as { rules: Record<string, [number]> }
    return Object.keys(syntaxRules).filter((name) => rules[`orden/${name}`]?.[0] === 2)
  }
  expect(await Promise.all(AT.map(on))).toEqual([
    [
      'one-clock',
      'one-note-reader',
      'one-copy',
      'line-lead',
      'front-takes',
      'one-window',
      'note-writes',
      'swallowed',
      'account-in-time',
      'one-storage',
      'account-token',
      'ime-keys',
      'one-wheel',
      'typed-surfaces',
      'front-fallback',
      'top-await',
      'sought-words',
      'lost-in-then',
    ],
    [
      'one-clock',
      'one-note-reader',
      'one-copy',
      'line-lead',
      'front-takes',
      'one-window',
      'note-writes',
      'swallowed',
      'account-in-time',
      'one-storage',
      'account-token',
      'ime-keys',
      'bare-ears',
      'one-wheel',
      'typed-surfaces',
      'front-fallback',
      'top-await',
      'sought-words',
      'lost-in-then',
    ],
    ['one-note-reader', 'one-copy', 'line-lead', 'one-storage', 'stored-fetch', 'sought-words'],
    ['stand-ins', 'own-storage', 'read-by-path', 'empty-passes'],
    ['stand-ins', 'own-storage', 'read-by-path', 'fakes-api'],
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
