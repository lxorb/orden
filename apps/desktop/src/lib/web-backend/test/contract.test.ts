import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import 'fake-indexeddb/auto'
import { describe, expect, test } from 'vitest'
import { internalInvoke, keptMounts, webMeta } from '../src/api'

const HERE = join(import.meta.dirname, '..')
const SRC = join(HERE, 'src')
function sources(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.(ts|svelte)$/.test(name) && !name.includes('.test.') ? [path] : []
  })
}
describe('the module stands on its own', () => {
  test('reaches only the modules it names', () => {
    const reached = sources(SRC).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/from '(?:\.\.\/)+([a-z-]+)\/src\/api'/g)].map((found) => found[1]),
    )
    expect([...new Set(reached)].sort()).toEqual([
      'away',
      'crate',
      'handoff',
      'held-database',
      'kept-for-good',
      'platform',
      'seeded',
      'snapshots',
      'ui-kit',
    ])
  })
})
describe('the backends for a browser and for spaces kept here', () => {
  test('the api names no backend file statically, so startup carries only its doors', () => {
    const api = readFileSync(join(SRC, 'api.ts'), 'utf8')
    const statics = [...api.matchAll(/^(?:import|export) (?!type )[^;]*? from '([^']+)'/gm)].map((found) => found[1])
    expect(statics).toEqual([])
    expect(api).toMatch(/import\('\.\/web\/commands'\)/)
    expect(api).toMatch(/import\('\.\/internal\/route'\)/)
  })
  test('what the browser keeps beside the notes changes together with what goes along, or not at all', async () => {
    const meta = await webMeta()
    const both = async () => [await meta.get('contract:list'), await meta.get('contract:one')]
    await meta.change('contract:list', () => 'one', { 'contract:one': 'kept' })
    expect(await both()).toEqual(['one', 'kept'])
    const refused = meta.change('contract:list', () => 'two', {
      'contract:one': (() => undefined) as unknown as string,
    })
    await expect(refused).rejects.toThrow()
    expect(await both()).toEqual(['one', 'kept'])
    await meta.change('contract:list', (was) => `${String(was)} gone`, { 'contract:one': null })
    expect(await both()).toEqual(['one gone', undefined])
  })
  test('with nothing mounted, a folder is no kept space and has no listing here', async () => {
    const mounts = await keptMounts()
    expect(await mounts.mountedFor('/spaces/Plans')).toBe(false)
    expect(await mounts.listedUnder('/spaces/Plans')).toBeNull()
    expect(mounts.hearInternal('/spaces/Plans', () => undefined)).toBeNull()
  })
  test('a question about a PDF twice on disk has no answer inside a kept space', async () => {
    expect(await internalInvoke('same_pdf', { space: '/spaces/Plans' })).toBeNull()
  })
})
