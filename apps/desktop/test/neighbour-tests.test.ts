import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'

interface Module {
  dir: string
}
const { neighbourTests, desktopTests } = await import('../../../scripts/neighbour-tests.mjs')
const { findModules } = (await import('../../../scripts/modules.mjs')) as unknown as { findModules: () => Module[] }

const LIB = 'apps/desktop/src/lib'
const modules = [{ dir: `${LIB}/accounts` }, { dir: `${LIB}/sharing` }]
const near = (changed: string, text: string, at = `${LIB}/sharing/src/a.test.ts`) =>
  neighbourTests([changed], { [at]: text }, modules).length === 1

describe('the tests a landing runs beside those of the modules it touches', () => {
  test('are those that import, type or mock a touched module', () => {
    const changed = `${LIB}/accounts/src/usage.ts`
    expect(near(changed, "import { a } from '../../accounts/src/api'")).toBe(true)
    expect(near(changed, "await import('../../accounts/src/account.svelte')")).toBe(true)
    expect(near(changed, "let a: typeof import('../../accounts/src/api').a")).toBe(true)
    expect(near(changed, "vi.mock('../../accounts/src/client', () => ({}))")).toBe(true)
    expect(near(changed, "import { a } from '../../accounts-else/src/api'")).toBe(false)
    expect(near(changed, "import { a } from './joining'")).toBe(false)
  })
  test('are those that name a touched package or a touched file outside every module', () => {
    expect(near('packages/editor/src/a/b.ts', "import { a } from '@orden/editor'")).toBe(true)
    expect(near('packages/editor/src/a/b.ts', "import { a } from '@orden/editor/a'")).toBe(true)
    expect(near('packages/editor/src/a/b.ts', "import { a } from '@orden/editor-else'")).toBe(false)
    expect(near(`${LIB}/ports.ts`, "await import('../../ports')")).toBe(true)
    expect(near(`${LIB}/ports.svelte.ts`, "await import('../../ports.svelte')")).toBe(true)
    expect(near(`${LIB}/Ports.svelte`, "await import('../../Ports.svelte')")).toBe(true)
  })
  test('leave out the touched module, which runs whole, and a change to tests alone', () => {
    const named = "import { a } from '../../accounts/src/api'"
    expect(near(`${LIB}/accounts/src/usage.ts`, named, `${LIB}/accounts/src/a.test.ts`)).toBe(false)
    expect(near(`${LIB}/accounts/src/usage.test.ts`, named)).toBe(false)
  })
  test('hold joining.test.ts when the account changes (lxorb/orden-issues#2030)', () => {
    const tests = desktopTests(resolve(import.meta.dirname, '../../..'))
    const found = neighbourTests([`${LIB}/accounts/src/account.svelte.ts`], tests, findModules())
    expect(found).toContain(`${LIB}/sharing/src/joining.test.ts`)
  })
})

describe('the static checks a landing runs', () => {
  test('are the one list the release runs, and every landing runs it (lxorb/orden-issues#2156)', () => {
    const workflow = (name: string) =>
      readFileSync(resolve(import.meta.dirname, '../../../.github/workflows', name), 'utf8')
    expect(workflow('fulltest.yml')).toContain('run: bash scripts/static.sh\n')
    expect(workflow('check.yml').match(/run: bash scripts\/static\.sh\n/g)).toHaveLength(2)
    expect(readFileSync(resolve(import.meta.dirname, '../../../scripts/land-plan.sh'), 'utf8')).toContain(
      `budgets='f=\nbash scripts/static.sh || f="$f static"\n`,
    )
  })
})
