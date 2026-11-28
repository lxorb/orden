import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { outsFor } from '../src/outs'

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
  test('reaches only the modules it declares', () => {
    const reached = sources(SRC).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/from '\.\.\/\.\.\/([a-z-]+)\/src\/api'/g)].map((found) => found[1]),
    )
    const declared = JSON.parse(readFileSync(join(HERE, 'module.json'), 'utf8')).dependsOn as string[]
    for (const one of new Set(reached)) expect(declared).toContain(one)
  })
  test('the api holds nothing statically and leaves the head behind a door', () => {
    const api = readFileSync(join(SRC, 'api.ts'), 'utf8')
    expect(api).not.toMatch(/^export \{/m)
    expect(api).toMatch(/import\('\.\/NoteHead\.svelte'\)/)
  })
})
describe('the export tab', () => {
  test('a Markdown note offers PDF and Markdown first, then HTML, Word and PNG, the rest behind More formats', () => {
    const { first, rest } = outsFor('note')
    expect(first).toEqual(['pdf', 'md', 'html', 'docx', 'png'])
    expect(rest).toContain('epub')
    expect(rest).not.toContain('copy')
  })
  test('a canvas and a page note offer only their drawing formats', () => {
    expect(outsFor('canvas')).toEqual({ first: ['png', 'svg', 'pdf'], rest: [] })
    expect(outsFor('pages')).toEqual({ first: ['pdf', 'png', 'svg'], rest: [] })
  })
  test('a database offers no drawing or note format', () => {
    expect(outsFor('view')).toEqual({ first: [], rest: [] })
  })
})
