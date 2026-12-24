import { join } from 'node:path'
import { type Rule, RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'
import { describe, test } from 'vitest'
import { deepLists } from '../../../scripts/deep-lists.mjs'

RuleTester.describe = describe
RuleTester.it = test
const tsconfigRootDir = join(import.meta.dirname, 'alone')
const filename = join(tsconfigRootDir, 'alone.ts')
const projectService = { allowDefaultProject: ['alone.ts'], defaultProject: 'tsconfig.json' }
const tester = new RuleTester({
  languageOptions: { parser: tseslint.parser, parserOptions: { projectService, tsconfigRootDir } },
})
const DEEP = `let list = $state<{ id: string }[]>([])
let record = $state<Record<string, Record<string, string>>>({})
let one = $state<{ id: string } | null>(null)`
const FREE = `let raw = $state.raw<{ id: string }[]>([])
let words = $state<string[]>([])
let draft = $state<{ id: string }>({ id: '' })
let input = $state<HTMLInputElement | null>(null)`

tester.run('deep-lists', deepLists as Rule.RuleModule, {
  invalid: [
    {
      name: 'an object put into a deep list, record or object-or-nothing state',
      code: DEEP,
      filename,
      errors: [1, 2, 3].map((line) => ({ messageId: 'deep', line })),
    },
  ],
  valid: [{ name: 'raw state, words, a draft and an element of the page', code: FREE, filename }],
})
