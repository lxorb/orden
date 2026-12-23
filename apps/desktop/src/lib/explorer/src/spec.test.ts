import { describe, expect, it } from 'vitest'
import { linearly } from '../../../../../../scripts/growth'
import { whereNow } from './follow'
import { readSpec, type Spec, specAt, steppedBack, steppedForward, wentTo, writeSpec } from './spec'

describe("a file explorer's words", () => {
  it('come back as they were written, and nothing else reads as one', () => {
    const spec = { folder: '/home/me', back: ['/'], ahead: ['/home/me/Music'] }
    expect(readSpec(writeSpec(spec))).toEqual(spec)
    expect(readSpec('')).toBeNull()
    expect(readSpec('{"folder": 3}')).toBeNull()
    expect(readSpec('{"folder": "/a", "back": "x"}')).toEqual({ folder: '/a', back: [], ahead: [] })
  })
  it('walk back and forward the way a browser does', () => {
    let spec: Spec = { folder: '/a', back: [], ahead: [] }
    spec = wentTo(spec, '/a/b')
    spec = wentTo(spec, '/a/b/c')
    expect(spec.back).toEqual(['/a', '/a/b'])
    const back = steppedBack(spec)
    expect(back).toEqual({ folder: '/a/b', back: ['/a'], ahead: ['/a/b/c'] })
    expect(back && steppedForward(back)).toEqual(spec)
    expect(back && wentTo(back, '/x').ahead).toEqual([])
    expect(steppedBack({ folder: '/a', back: [], ahead: [] })).toBeNull()
    expect(steppedForward(spec)).toBeNull()
  })
  it('take no step for the folder already on screen', () => {
    const spec = { folder: '/a', back: ['/'], ahead: [] }
    expect(wentTo(spec, '/a')).toBe(spec)
  })
})
describe('a move', () => {
  it('carries the folder and the way back and ahead along, and leaves the rest', () => {
    const spec: Spec = { folder: '/a/b/c', back: ['/a', '/a/b'], ahead: ['/ab', '/a/b/c/d'] }
    expect(specAt(spec, whereNow([{ from: '/a/b', to: '/x' }]))).toEqual({
      folder: '/x/c',
      back: ['/a', '/x'],
      ahead: ['/ab', '/x/c/d'],
    })
  })
  it('is followed through every one after it, and to nowhere once it went to the trash', () => {
    const now = whereNow([
      { from: '/a/one', to: '/a/aside' },
      { from: '/a/two', to: '/a/one' },
      { from: '/a/aside', to: '/a/two' },
      { from: '/a/three', to: null },
    ])
    expect(['/a/one', '/a/two/in', '/a/three/in', '/a/four'].map(now)).toEqual(['/a/two', '/a/one/in', null, '/a/four'])
  })
  it('of ten thousand files is worked out once a file', () => {
    const all = Array.from({ length: 10_000 }, (_, at) => ({ from: `/a/${at}`, to: `/b/${at}` }))
    const moved = linearly((count) => {
      const some = all.slice(0, count)
      const now = whereNow(some)
      return some.map(({ from }) => now(from))
    }, 10_000)
    expect(moved.at(-1)).toBe('/b/9999')
  })
})
