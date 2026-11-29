import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test } from 'vitest'
import { BASE } from '../../accounts/src/api'
import type { Face } from '../../accounts/src/api'
import Avatar from './Avatar.svelte'

const SMALL = 'a'.repeat(64)
const LARGE = 'b'.repeat(64)
let shown: ReturnType<typeof mount> | undefined
function drawn(face: Face | null, size: 16 | 24 | 80 | 'row' = 24): HTMLElement {
  const target = document.createElement('div')
  document.body.append(target)
  shown = mount(Avatar, { target, props: { face, size } })
  flushSync()
  return target
}
function loaded(target: HTMLElement): HTMLElement {
  target.querySelector('img')?.dispatchEvent(new Event('load'))
  flushSync()
  return target
}
const fillOf = (target: HTMLElement) => target.querySelector<HTMLElement>('.avatar')?.style.getPropertyValue('--fill')
afterEach(() => {
  if (shown) void unmount(shown)
  shown = undefined
  document.body.replaceChildren()
})
describe('a person picture', () => {
  test('asks the server for the small picture by its hash, and the large one when drawn large', () => {
    expect(
      drawn({ name: 'Ada', avatar: { s: SMALL, l: LARGE } }, 'row')
        .querySelector('img')
        ?.getAttribute('src'),
    ).toBe(`${BASE}/i/${SMALL}.webp`)
    if (shown) void unmount(shown)
    document.body.replaceChildren()
    expect(
      drawn({ name: 'Ada', avatar: { s: SMALL, l: LARGE } }, 80)
        .querySelector('img')
        ?.getAttribute('src'),
    ).toBe(`${BASE}/i/${LARGE}.webp`)
  })
  test('shows the initial on its colour while the picture loads and after it fails, never a broken picture', () => {
    const face = drawn({ name: 'Ada', avatar: { s: SMALL, l: LARGE } })
    expect(face.textContent.trim()).toBe('A')
    expect(face.querySelector('.face.plain')).toBeNull()
    expect(fillOf(face)).not.toBe('')
    face.querySelector('img')?.dispatchEvent(new Event('error'))
    flushSync()
    expect(face.querySelector('img')).toBeNull()
    expect(face.textContent.trim()).toBe('A')
    expect(face.querySelector('.face.plain')).toBeNull()
  })
  test('once in, stands on the plain surface with no initial and no initial colour behind its see-through parts', () => {
    const face = loaded(drawn({ name: 'Ada', avatar: { s: SMALL, l: LARGE }, key: 'u-ada' }))
    expect(face.querySelector('img.shown')).not.toBeNull()
    expect(face.textContent.trim()).toBe('')
    expect(face.querySelector('.face.plain')).not.toBeNull()
  })
  test('never builds an address from a hash it cannot trust', () => {
    const face = drawn({ name: 'Ada', avatar: { s: 'undefined', l: LARGE } })
    expect(face.querySelector('img')).toBeNull()
    expect(face.textContent.trim()).toBe('A')
  })
  test('without anyone signed in is a plain person mark', () => {
    const face = drawn(null, 'row')
    expect(face.querySelector('svg')).not.toBeNull()
    expect(face.querySelector('img')).toBeNull()
    expect(face.querySelector('.face.plain')).not.toBeNull()
    expect(fillOf(face)).toBe('')
  })
})
