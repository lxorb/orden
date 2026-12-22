import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { outsFor } from '../src/outs'
import { saidOf, whenOf, wordsIn } from '../src/said'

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
  test('a canvas and a notebook offer only their drawing formats', () => {
    expect(outsFor('canvas')).toEqual({ first: ['png', 'svg', 'pdf'], rest: [] })
    expect(outsFor('pages')).toEqual({ first: ['pdf', 'png', 'svg'], rest: [] })
  })
  test('a database offers no drawing or note format', () => {
    expect(outsFor('view')).toEqual({ first: [], rest: [] })
    expect(outsFor('waiting')).toEqual({ first: [], rest: [] })
  })
})
describe('the last edit and the activity', () => {
  type Update = Parameters<typeof saidOf>[0]
  const update = (kind: Update['kind'], more: Partial<Update> = {}): Update => ({
    at: 0,
    kind,
    who: 'Ana Silva',
    avatar: null,
    person: null,
    changes: 1,
    ...more,
  })
  test('say who did what, and someone when nobody is known', () => {
    expect(saidOf(update('edited'))).toBe('Edited by Ana Silva')
    expect(saidOf(update('created', { who: '' }))).toBe('Created by Someone')
    expect(saidOf(update('renamed', { from: 'Lisbon trip' }))).toBe('Renamed from Lisbon trip')
    expect(saidOf(update('shared', { to: 'Tom Baker' }))).toBe('Shared with Tom Baker')
    expect(saidOf(update('shared', { to: 'link' }))).toBe('Link shared by Ana Silva')
  })
  test('say today, yesterday or the date, with the time', () => {
    const now = new Date(2026, 10, 28, 18, 0)
    expect(whenOf(new Date(2026, 10, 28, 16, 50).getTime(), now)).toBe('Today at 4:50 PM')
    expect(whenOf(new Date(2026, 10, 27, 9, 5).getTime(), now)).toBe('Yesterday at 9:05 AM')
    expect(whenOf(new Date(2026, 0, 30, 19, 14).getTime(), now)).toBe('Jan 30 at 7:14 PM')
  })
  test('count words without the front matter', () => {
    expect(wordsIn('---\ntitle: x\n---\n# Trip to Lisbon\n\nFour days in May.')).toBe(7)
  })
})
