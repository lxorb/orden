import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test } from 'vitest'
import { BASE } from '../../accounts/src/api'
import type { Availability, Face } from '../../accounts/src/api'
import Avatar from './Avatar.svelte'

const SMALL = 'a'.repeat(64)
const LARGE = 'b'.repeat(64)
let shown: ReturnType<typeof mount> | undefined
function drawn(face: Face | null, size: 16 | 24 | 80 | 'row' = 24, status: Availability | null = null): HTMLElement {
  const target = document.createElement('div')
  document.body.append(target)
  shown = mount(Avatar, { target, props: { face, size, status } })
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
  test('wears the mark of the status it is given, in its colour, and none without one', () => {
    for (const status of ['online', 'away', 'dnd', 'offline'] as const) {
      const mark = drawn({ name: 'Ada' }, 24, status).querySelector<HTMLElement>('.dot')
      expect(mark?.dataset.status).toBe(status)
      expect(mark?.style.color).toMatch(/^var\(--/)
      expect(mark?.querySelectorAll('path')).toHaveLength(1)
      if (shown) void unmount(shown)
      document.body.replaceChildren()
    }
    expect(drawn({ name: 'Ada' }).querySelector('.dot')).toBeNull()
  })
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
describe('a person picture that can be pressed', () => {
  const LIB = join(import.meta.dirname, '../..')
  const source = readFileSync(join(import.meta.dirname, 'Avatar.svelte'), 'utf8')
  const rule = (selector: string) => {
    const at = source.indexOf(`\n  ${selector} {`)
    expect(at, selector).toBeGreaterThan(-1)
    return source.slice(at, source.indexOf('}', at))
  }
  test('is the button the touch rule names, and one that cannot is not', () => {
    const target = document.createElement('div')
    document.body.append(target)
    shown = mount(Avatar, { target, props: { face: { name: 'Ada' }, size: 32, onpress: () => undefined } })
    flushSync()
    expect(target.querySelector('button.avatar')).not.toBeNull()
    void unmount(shown)
    expect(drawn({ name: 'Ada' }).querySelector('button.avatar')).toBeNull()
  })
  test('reaches one touch target on a touch screen around a picture of the same size, taking no room', () => {
    const reach = rule(':global([data-touch]) button.avatar')
    expect(reach).toContain('--reach: max(0px, calc((var(--touch-target) - var(--size)) / 2));')
    expect(reach).toContain('box-sizing: content-box;')
    expect(reach).toContain('padding: var(--reach);')
    expect(reach).toContain('margin: calc(-1 * var(--reach));')
    expect(rule('.avatar')).toContain('width: var(--size);')
    expect(rule('.dot')).toMatch(
      /inset-inline-end: calc\(var\(--reach\) - 1px\);\s*bottom: calc\(var\(--reach\) - 1px\);/,
    )
    expect(rule('.mark')).toMatch(
      /inset-inline-start: calc\(var\(--reach\) - 2px\);\s*bottom: calc\(var\(--reach\) - 2px\);/,
    )
    expect(rule('button:focus-visible')).toContain('outline-offset: calc(2px - var(--reach));')
    expect(rule('button.avatar::after')).toContain('inset: var(--reach);')
  })
  test('owns that reach alone: no other part styles an avatar', () => {
    const NAMED = /\.avatar(?![\w-])|\[\s*class\s*[~*^$|]?=\s*["']?[^\]]*avatar/
    for (const named of [
      '.avatar {',
      ':global(button.avatar)',
      '[class~=avatar]',
      "[class*='avatar']",
      '[class="x avatar"]',
    ])
      expect(NAMED.test(named), named).toBe(true)
    for (const other of ['.avatars {', '.avatar-ring {', '[class~=face]']) expect(NAMED.test(other), other).toBe(false)
    const reaching = readdirSync(LIB, { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.svelte') && !name.startsWith('faces'))
      .filter((name) => {
        const text = readFileSync(join(LIB, name), 'utf8')
        return text.includes('<style') && NAMED.test(text.slice(text.indexOf('<style')))
      })
    expect(reaching).toEqual([])
  })
})
