import { render } from 'svelte/server'
import { describe, expect, test } from 'vitest'
import {
  CountBadge,
  DIVIDER,
  initial,
  inOneColour,
  isKeptMask,
  isKeptPicture,
  isSubmenu,
  LONGEST_PICTURE,
  MASKED,
  message,
  readIcon,
  sameIcon,
  SITE_ICONS,
  siteOfIcon,
  takesTint,
  walkableRows,
  wheelPixels,
  writtenIcon,
} from '../src/api'
import { Meter } from '../src/late'

describe('words for the reader', () => {
  test('an error speaks for itself unless it is a TypeError or has nothing to say', () => {
    expect(message(new Error('Disk full'), 'Could not save.')).toBe('Disk full')
    expect(message(new TypeError('x is not a function'), 'Could not save.')).toBe('Could not save.')
    expect(message(new Error(''), 'Could not save.')).toBe('Could not save.')
    expect(message('text', 'Could not save.')).toBe('Could not save.')
  })
  test('a name has an initial', () => {
    expect(initial('notes')).toBe('N')
    expect(initial('')).toBe('·')
  })
})
describe('menus and lists', () => {
  test('a menu is walked past its dividers and disabled rows', () => {
    const rows = [
      { label: 'Open', run: () => undefined },
      DIVIDER,
      { label: 'Gone', disabled: true, run: () => undefined },
      { label: 'More', rows: [] },
    ]
    expect(walkableRows(rows)).toEqual([0, 3])
    expect(isSubmenu(rows[3] ?? DIVIDER)).toBe(true)
    expect(isSubmenu(rows[0] ?? DIVIDER)).toBe(false)
  })
})
describe('icons', () => {
  test('a kept picture is a small png written into the value itself, never a link to a site', () => {
    const png = `data:image/png;base64,${'A'.repeat(64)}==`
    expect(readIcon(png)).toEqual({ kind: 'picture', src: png })
    expect(isKeptPicture(png)).toBe(true)
    expect(takesTint(readIcon(png))).toBe(false)
    expect(inOneColour(readIcon(png))).toBe(false)
    expect(sameIcon(png, png)).toBe(true)
    expect(sameIcon(png, `data:image/png;base64,${'B'.repeat(64)}==`)).toBe(false)
    const head = 'data:image/png;base64,'
    const longest = `${head}${'A'.repeat(LONGEST_PICTURE - head.length)}`
    expect(readIcon(longest)?.kind).toBe('picture')
    for (const not of [
      `${longest}A`,
      'data:image/jpeg;base64,AAAA',
      'data:image/svg+xml;base64,AAAA',
      'data:image/png;base64,AA AA',
      'data:image/png;base64,<svg>',
      'data:image/png,AAAA',
    ]) {
      expect(readIcon(not)?.kind).not.toBe('picture')
      expect(isKeptPicture(not)).toBe(false)
    }
    expect(LONGEST_PICTURE).toBe(2048)
  })
  test('a one-colour picture is a mask kept in the value, drawn in the text colour (#2485)', () => {
    const png = `data:image/png;base64,${'A'.repeat(64)}==`
    const mask = `${MASKED}${png}`
    expect(readIcon(mask)).toEqual({ kind: 'mask', src: png })
    expect(isKeptMask(mask)).toBe(true)
    expect(takesTint(readIcon(mask))).toBe(true)
    expect(inOneColour(readIcon(mask))).toBe(true)
    expect(isKeptMask(png)).toBe(false)
    expect(isKeptMask(`${MASKED}${'A'.repeat(64)}`)).toBe(false)
    expect(isKeptMask(`${MASKED}data:image/png;base64,${'A'.repeat(LONGEST_PICTURE)}`)).toBe(false)
    expect(readIcon(png)?.kind).toBe('picture')
  })
  test('a web icon names the site it came from, and only a web icon does', () => {
    expect(siteOfIcon(writtenIcon(SITE_ICONS, 'github.com'))).toBe('github.com')
    expect(siteOfIcon('site:github.com')).toBe('github.com')
    for (const not of [null, '', 'star', '🍎', 'simple-icons:github', 'data:image/png;base64,AAAA']) {
      expect(siteOfIcon(not)).toBeNull()
    }
  })
})
describe('the count badge (#2273)', () => {
  const shown = (props: { count: number; most?: number; corner?: boolean }) =>
    render(CountBadge, { props }).body.replace(/<!--[^>]*-->/g, '')
  test('shows the count, and the most it counts with a plus past it', () => {
    expect(shown({ count: 7 })).toMatch(/>7<\/span>/)
    expect(shown({ count: 99 })).toMatch(/>99<\/span>/)
    expect(shown({ count: 120 })).toMatch(/>99\+<\/span>/)
    expect(shown({ count: 12, most: 9 })).toMatch(/>9\+<\/span>/)
  })
  test('is not there at all for nothing to count', () => {
    expect(shown({ count: 0 })).not.toContain('<span')
    expect(shown({ count: -3 })).not.toContain('<span')
  })
  test('sits at the corner of what it marks only when asked', () => {
    expect(shown({ count: 3, corner: true })).toMatch(/class="[^"]*\bcorner\b/)
    expect(shown({ count: 3 })).not.toContain('corner')
  })
})
test('a meter says its share in whole percent, and is full past its limit', () => {
  const shown = (share: number) => render(Meter, { props: { label: 'Storage', share } }).body
  expect(shown(0.256)).toMatch(/role="progressbar" aria-label="Storage".*aria-valuenow="26".*width: 25\.6%/s)
  expect(shown(1.4)).toMatch(/aria-valuenow="100".*width: 100%/s)
})
describe('a wheel', () => {
  test('that counts lines or pages is read in pixels', () => {
    expect(wheelPixels({ deltaX: 2, deltaY: -3, deltaMode: 1 })).toEqual({ x: 80, y: -120 })
    expect(wheelPixels({ deltaY: 1, deltaMode: 2 }, 600)).toEqual({ x: 0, y: 600 })
    expect(wheelPixels({ deltaY: 7 })).toEqual({ x: 0, y: 7 })
  })
})
