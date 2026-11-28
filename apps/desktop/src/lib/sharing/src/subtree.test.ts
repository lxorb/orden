import { describe, expect, test } from 'vitest'
import { covers, coveringRoots, headsFolder, subnotesOf } from './subtree'

describe('a shared note covers the notes below it', () => {
  test('a folder note heads its folder, any other note heads nothing', () => {
    expect(headsFolder('/s/A/A.md')).toBe('/s/A')
    expect(headsFolder('/s/A/index.md')).toBe('/s/A')
    expect(headsFolder('/s/A/B.md')).toBeNull()
    expect(headsFolder('/s/A.md')).toBeNull()
    expect(headsFolder('/s/A/A.canvas')).toBeNull()
  })
  test('covers itself, its subnotes and theirs, and notes added below later', () => {
    expect(covers('/s/A/A.md', '/s/A/A.md')).toBe(true)
    expect(covers('/s/A/A.md', '/s/A/B.md')).toBe(true)
    expect(covers('/s/A/A.md', '/s/A/C/C.md')).toBe(true)
    expect(covers('/s/A/A.md', '/s/A/C/deep/new.md')).toBe(true)
    expect(covers('/s/A/index.md', '/s/A/B.md')).toBe(true)
  })
  test('never covers a folder that only starts with the same letters', () => {
    expect(covers('/s/A/A.md', '/s/AB/AB.md')).toBe(false)
    expect(covers('/s/A/A.md', '/s/AB.md')).toBe(false)
    expect(covers('/s/A/A.md', '/s/A')).toBe(false)
  })
  test('never covers a sibling, a parent or another space', () => {
    expect(covers('/s/A/A.md', '/s/B.md')).toBe(false)
    expect(covers('/s/A/C/C.md', '/s/A/A.md')).toBe(false)
    expect(covers('/s/A/C/C.md', '/s/A/B.md')).toBe(false)
    expect(covers('/s/A/A.md', '/t/A/B.md')).toBe(false)
  })
  test('a note that heads nothing covers only itself', () => {
    expect(covers('/s/A/B.md', '/s/A/B.md')).toBe(true)
    expect(covers('/s/A/B.md', '/s/A/B/C.md')).toBe(false)
    expect(covers('/s/A.md', '/s/A/B.md')).toBe(false)
  })
  test('lists the roots above a note and the subnotes below one', () => {
    const roots = ['/s/A/A.md', '/s/A/C/C.md', '/s/B.md']
    expect(coveringRoots('/s/A/C/x.md', roots)).toEqual(['/s/A/A.md', '/s/A/C/C.md'])
    expect(coveringRoots('/s/B/x.md', roots)).toEqual([])
    expect(subnotesOf('/s/A/A.md', ['/s/A/A.md', '/s/A/B.md', '/s/AB/AB.md', '/s/A/C/C.md'])).toEqual([
      '/s/A/B.md',
      '/s/A/C/C.md',
    ])
  })
})
