import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { PICTURES, typesOf } from './choose-files'

const LIB = join(import.meta.dirname, '..', '..')
function sources(folder = LIB): { path: string; text: string }[] {
  const found: { path: string; text: string }[] = []
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') found.push(...sources(path))
    } else if (/\.(?:ts|svelte)$/.test(entry.name) && !entry.name.includes('.test.')) {
      found.push({ path, text: readFileSync(path, 'utf8') })
    }
  }
  return found
}
function asked(): string[] {
  const found = new Set<string>()
  for (const { text } of sources()) {
    for (const call of text.matchAll(/chooseFiles\(\{([^}]*)\}/g)) {
      const accept = /accept: (?:'([^']*)'|([A-Z_]+))/.exec(call[1] ?? '')
      if (accept?.[1] !== undefined) found.add(accept[1])
      else if (accept?.[2] === 'PICTURES') found.add(PICTURES)
    }
  }
  return [...found]
}
describe('what a phone is asked to offer', () => {
  test('an ending becomes its type, and a type stays as it is', () => {
    expect(typesOf('.json,application/json')).toBe('application/json')
    expect(typesOf('.md')).toBe('text/markdown')
    expect(typesOf('image/*')).toBe('image/*')
    expect(typesOf(PICTURES)?.split(',')).toEqual([
      'image/*',
      'image/png',
      'image/jpeg',
      'image/gif',
      'image/webp',
      'image/avif',
      'image/svg+xml',
      'image/bmp',
    ])
  })
  test('an ending with no known type asks for any file, so nothing is greyed out', () => {
    expect(typesOf('.fit')).toBeUndefined()
    expect(typesOf('.fit,.zip')).toBeUndefined()
    expect(typesOf('')).toBeUndefined()
  })
  test('every caller gives the phone types it can match, never a bare ending', () => {
    const accepts = asked()
    expect(accepts.length).toBeGreaterThan(1)
    for (const accept of accepts) {
      const types = typesOf(accept)
      expect(types?.split(',').filter((one) => !one.includes('/')) ?? [], accept).toEqual([])
    }
  })
  test('every file input is chooseFiles, so a phone gets types it can match', () => {
    const raw = sources()
      .filter(
        ({ path, text }) =>
          !path.endsWith('choose-files.ts') && /<input\b[^>]*\btype=["']file["']|\.type = ["']file["']/.test(text),
      )
      .map(({ path }) => path.slice(LIB.length + 1))
    expect(raw).toEqual([])
  })
})
