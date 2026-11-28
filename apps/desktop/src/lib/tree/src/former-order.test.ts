import type { Entry } from '@orden/contracts'
import { describe, expect, test } from 'vitest'
import { byName } from './tree-order'
import { formerNames } from './former-order'
import { isFormerMode } from './arranged.svelte'

function file(name: string, times: { modified?: number; created?: number } = {}): Entry {
  return {
    name,
    path: `/s/${name}`,
    is_dir: false,
    modified: times.modified ?? 0,
    created: times.created ?? 0,
    children: [],
  }
}
function folder(name: string, children: Entry[] = []): Entry {
  return { ...file(name), path: `/s/${name}`, is_dir: true, children }
}
describe('the order a folder was drawn in before the tree was always arranged by hand', () => {
  const tree = [
    file('b.md', { modified: 30, created: 1 }),
    folder('Zed'),
    file('a.md', { modified: 10, created: 3 }),
    folder('Alpha'),
    file('c.md', { modified: 20, created: 2 }),
  ]
  test('puts the folders first, whatever the key', () => {
    for (const mode of ['name', 'name-desc', 'modified-desc', 'modified-asc', 'created-desc', 'created-asc'] as const) {
      const shown = formerNames(tree, mode)
      expect(shown.slice(0, 2).sort(byName), mode).toEqual(['Alpha', 'Zed'])
    }
  })
  test('by name, A to Z', () => {
    expect(formerNames(tree, 'name')).toEqual(['Alpha', 'Zed', 'a.md', 'b.md', 'c.md'])
  })
  test('by name, Z to A', () => {
    expect(formerNames(tree, 'name-desc')).toEqual(['Zed', 'Alpha', 'c.md', 'b.md', 'a.md'])
  })
  test('by the time it was last written in, newest first', () => {
    expect(formerNames(tree, 'modified-desc')).toEqual(['Alpha', 'Zed', 'b.md', 'c.md', 'a.md'])
  })
  test('and oldest first', () => {
    expect(formerNames(tree, 'modified-asc')).toEqual(['Alpha', 'Zed', 'a.md', 'c.md', 'b.md'])
  })
  test('by the time it was made, newest first', () => {
    expect(formerNames(tree, 'created-desc')).toEqual(['Alpha', 'Zed', 'a.md', 'c.md', 'b.md'])
  })
  test('and oldest first', () => {
    expect(formerNames(tree, 'created-asc')).toEqual(['Alpha', 'Zed', 'b.md', 'c.md', 'a.md'])
  })
  test('two files written in the same second fall back to their names', () => {
    const same = [file('z.md', { modified: 5 }), file('a.md', { modified: 5 })]
    expect(formerNames(same, 'modified-desc')).toEqual(['a.md', 'z.md'])
  })
  test('leaves the listing it was given alone', () => {
    const given = [...tree]
    formerNames(given, 'name-desc')
    expect(given).toEqual(tree)
  })
})
describe('reading a chosen order out of storage', () => {
  test('takes every order the menu used to offer', () => {
    for (const mode of [
      'name',
      'name-desc',
      'modified-desc',
      'modified-asc',
      'created-desc',
      'created-asc',
      'manual',
    ]) {
      expect(isFormerMode(mode), mode).toBe(true)
    }
  })
  test('and nothing else', () => {
    expect(isFormerMode('sideways')).toBe(false)
    expect(isFormerMode(7)).toBe(false)
    expect(isFormerMode(undefined)).toBe(false)
  })
})
