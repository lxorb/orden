import { describe, expect, test } from 'vitest'
import { decoded, sha256, toBase64, textIn } from './bytes'

describe('the hash', () => {
  test('is the digest of the bytes, so the same file is the same hash', async () => {
    const bytes = new Uint8Array([1, 2, 3, 4])
    const same = await sha256(bytes)
    expect(same).toMatch(/^[0-9a-f]{64}$/)
    expect(await sha256(new Uint8Array([1, 2, 3, 4]))).toBe(same)
    expect(await sha256(new Uint8Array([1, 2, 3, 5]))).not.toBe(same)
  })
  test('of text is the digest of its UTF-8, whichever shape the bytes came in', async () => {
    const abc = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    expect(await sha256('abc')).toBe(abc)
    expect(await sha256(new TextEncoder().encode('abc'))).toBe(abc)
    expect(await sha256(new TextEncoder().encode('abc').buffer)).toBe(abc)
  })
})
describe('a data URI read back', () => {
  test('is its bytes, base64 or not', async () => {
    const bytes = new Uint8Array(70_000).map((_unused, at) => (at * 7) % 256)
    expect(await decoded(`data:application/pdf;base64,${toBase64(bytes)}`)).toEqual(bytes)
    expect(await decoded('data:text/plain; base64,aGk%3D')).toEqual(new TextEncoder().encode('hi'))
    expect(await decoded('data:text/plain,a%20b')).toEqual(new TextEncoder().encode('a b'))
    expect(await decoded("data:image/svg+xml;charset=utf-8,<svg fill='%23f00'>100% ü</svg>")).toEqual(
      new TextEncoder().encode("<svg fill='#f00'>100% ü</svg>"),
    )
  })
  test('is nothing when it is not a data URI at all', async () => {
    expect(await decoded('not a uri')).toEqual(new Uint8Array())
  })
})
test('bytes are text when they are UTF-8 or marked UTF-16 without a zero, and nothing else is (lxorb/orden-issues#3135)', () => {
  const wide = (words: string, big: boolean) => {
    const units = Uint16Array.from({ length: words.length + 1 }, (_, at) => (at ? words.charCodeAt(at - 1) : 0xfeff))
    return new Uint8Array(units.buffer).map((_, at, all) => all[at ^ Number(big)] ?? 0)
  }
  const utf8 = new TextEncoder().encode('Käuzchen')
  for (const bytes of [utf8, wide('Käuzchen', false), wide('Käuzchen', true)]) expect(textIn(bytes)).toBe('Käuzchen')
  for (const bytes of [
    [97, 0, 98],
    [0x89, 80, 78, 71],
    [100, 0xe9, 106],
  ])
    expect(textIn(new Uint8Array(bytes))).toBeNull()
})
