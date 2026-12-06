import { describe, expect, test } from 'vitest'
import { paperOfDest, placed, pointingIn } from './links'

const A4 = { transform: [1, 0, 0, -1, 0, 842] as const, width: 595, height: 842 }

describe('the links on a PDF page', () => {
  test('a web link and a link to a page are read, other annotations are not', () => {
    const found = pointingIn([
      { subtype: 'Link', rect: [60, 700, 200, 720], url: 'https://orden.so/' },
      { subtype: 'Link', rect: [60, 600, 200, 620], dest: [{ num: 7, gen: 0 }, { name: 'XYZ' }] },
      { subtype: 'Link', rect: [60, 500, 200, 520], dest: 'chapter-two' },
      { subtype: 'Link', rect: [60, 400, 200, 420], unsafeUrl: 'javascript:alert(1)' },
      { subtype: 'Link', rect: [60, 300, 200, 320], url: 'https://hidden.example/', hidden: true },
      { subtype: 'Widget', rect: [60, 200, 200, 220], url: 'https://field.example/' },
      { subtype: 'Link', rect: [60, 'x', 200, 220], url: 'https://broken.example/' },
    ])
    expect(found.map((one) => one.url ?? one.dest)).toEqual([
      'https://orden.so/',
      [{ num: 7, gen: 0 }, { name: 'XYZ' }],
      'chapter-two',
    ])
  })
  test('a link sits where the page shows it, as parts of the page from its top left', () => {
    const [one] = pointingIn([{ subtype: 'Link', rect: [59.5, 742, 297.5, 842], url: 'https://orden.so/' }])
    if (!one) throw new Error('no link')
    const box = placed(one, A4)
    expect(box?.left).toBeCloseTo(0.1)
    expect(box?.top).toBeCloseTo(0)
    expect(box?.width).toBeCloseTo(0.4)
    expect(box?.height).toBeCloseTo(100 / 842)
    expect(box?.url).toBe('https://orden.so/')
  })
  test('a link with no room on the page is left out', () => {
    expect(placed({ rect: [10, 10, 10, 40], url: 'https://orden.so/', dest: null }, A4)).toBeNull()
  })
  test('a named or explicit destination leads to its page number', async () => {
    const pages = new Map<unknown, number>()
    const fourth = { num: 40, gen: 0 }
    pages.set(fourth, 3)
    const doc = {
      getDestination: (name: string) => Promise.resolve(name === 'chapter-two' ? [fourth, { name: 'Fit' }] : null),
      getPageIndex: (ref: never) => {
        const index = pages.get(ref)
        return index === undefined ? Promise.reject(new Error('no such page')) : Promise.resolve(index)
      },
    }
    expect(await paperOfDest(doc, 'chapter-two')).toBe(4)
    expect(await paperOfDest(doc, [fourth, { name: 'XYZ' }])).toBe(4)
    expect(await paperOfDest(doc, [2, { name: 'Fit' }])).toBe(3)
    expect(await paperOfDest(doc, 'nowhere')).toBeNull()
    expect(await paperOfDest(doc, [{ num: 99, gen: 0 }])).toBeNull()
  })
})
