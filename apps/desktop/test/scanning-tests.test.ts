import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'

interface Module {
  dir: string
  lang: string
}
const { scanningTests, testFiles } = await import('../../../scripts/neighbour-tests.mjs')
const { findModules } = (await import('../../../scripts/modules.mjs')) as unknown as {
  findModules: (root: string) => Module[]
}

const ROOT = resolve(import.meta.dirname, '../../..')
const LIB = 'apps/desktop/src/lib'
const read = (file: string) => readFileSync(resolve(ROOT, file), 'utf8')
const listed = read('scripts/scanning-tests.txt').split('\n').filter(Boolean)

describe('the tests the landing check runs whatever changed', () => {
  test('list every test that reads sources outside its own module', () => {
    const modules = findModules(ROOT).filter((one) => one.lang === 'ts')
    const found: string[] = scanningTests(testFiles(ROOT), modules, read)
    expect(found.filter((one) => !listed.includes(one))).toEqual([])
  })

  test('name only tests that exist', () => {
    expect(listed.filter((one) => !testFiles(ROOT).includes(one))).toEqual([])
  })

  test('count a read of another module, and not a read of its own files or an import', () => {
    const modules = [{ dir: `${LIB}/a` }, { dir: `${LIB}/b` }]
    const files: Record<string, string> = {
      [`${LIB}/a/test/other.test.ts`]: "readFileSync(join(import.meta.dirname, '../../b/src/api.ts'))",
      [`${LIB}/a/test/glob.test.ts`]: "import.meta.glob('/src/lib/**/*.svelte')",
      [`${LIB}/a/test/rust.test.ts`]:
        "readFileSync(join(import.meta.dirname, '..', '..', '..', '..', 'src-tauri', 'x.rs'))",
      [`${LIB}/a/test/lib.test.ts`]:
        "const HERE = join(import.meta.dirname, '..')\nconst LIB = join(HERE, '..')\nreaddirSync(LIB, { recursive: true })",
      [`${LIB}/a/test/root.test.ts`]:
        "import { ROOT } from '../../../../../test/files'\nconst at = join(ROOT, 'apps', 'desktop')\nreaddirSync(at)",
      [`${LIB}/a/test/template.test.ts`]:
        "const HERE = join(import.meta.dirname, '..')\nreadFileSync(`${HERE}/../b/src/api.ts`)",
      [`${LIB}/a/test/own.test.ts`]: "readFileSync(join(import.meta.dirname, '../src/a.ts'))",
      [`${LIB}/a/test/expected.test.ts`]:
        "const SRC = join(import.meta.dirname, '../src')\nexpect(readdirSync(SRC)).toEqual(['../../b/src/api'])",
      [`${LIB}/a/test/imports.test.ts`]: "import { b } from '../../b/src/api'\nreadFileSync(here)",
      'apps/desktop/test/guard.test.ts': "readdirSync('src/lib')",
    }
    expect(scanningTests(Object.keys(files), modules, (file: string) => files[file])).toEqual([
      `${LIB}/a/test/other.test.ts`,
      `${LIB}/a/test/glob.test.ts`,
      `${LIB}/a/test/rust.test.ts`,
      `${LIB}/a/test/lib.test.ts`,
      `${LIB}/a/test/root.test.ts`,
      `${LIB}/a/test/template.test.ts`,
    ])
  })
})
