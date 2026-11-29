import { describe, expect, test } from 'vitest'
import { calloutIcon, calloutIconParts, calloutOf, writtenRightToLeft } from './callouts'
import { renderMarkdown } from './index'

describe('a callout’s opening line', () => {
  test('is nothing at all for a quote that names no type; names its type however it was capitalised', () => {
    expect(calloutOf('Just a quote.')).toBeNull()
    expect(calloutOf('[not a callout] really')).toBeNull()
    expect(calloutOf('[!] empty')).toBeNull()
    expect(calloutOf('[!NOTE]')?.type).toBe('note')
    expect(calloutOf('[!Warning]')?.type).toBe('warning')
  })
  test('resolves an alias to the look it wears, keeping the word that was written', () => {
    const found = calloutOf('[!hint] Try this')
    expect(found?.type).toBe('hint')
    expect(found?.look).toBe('tip')
  })
  test('leaves a type nothing knows without a look', () => {
    const found = calloutOf('[!recipe]')
    expect(found?.type).toBe('recipe')
    expect(found?.look).toBeNull()
    expect(found?.label).toBe('Recipe')
  })
  test('leaves a type an object would answer from its prototype without a look; folds the two GitHub alert kinds in, the way Obsidian does', () => {
    for (const word of ['constructor', 'Constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      const found = calloutOf(`[!${word}] T`)
      expect(found?.type).toBe(word.toLowerCase())
      expect(found?.look).toBeNull()
    }
    expect(calloutOf('[!important]')?.look).toBe('tip')
    expect(calloutOf('[!important]')?.type).toBe('important')
    expect(calloutOf('[!caution]')?.look).toBe('warning')
    expect(calloutOf('[!caution]')?.type).toBe('caution')
  })
  test('knows the thirteen types Obsidian has, and every alias of them', () => {
    const types = 'note abstract info todo tip success question warning failure danger bug example quote'.split(' ')
    for (const type of types) expect(calloutOf(`[!${type}]`)?.look, type).toBe(type)
    const aliases: Record<string, string> = {
      summary: 'abstract',
      tldr: 'abstract',
      hint: 'tip',
      important: 'tip',
      check: 'success',
      done: 'success',
      help: 'question',
      faq: 'question',
      caution: 'warning',
      attention: 'warning',
      fail: 'failure',
      missing: 'failure',
      error: 'danger',
      cite: 'quote',
    }
    for (const [word, look] of Object.entries(aliases)) {
      expect(calloutOf(`[!${word}]`)?.look, word).toBe(look)
    }
  })
  test('says the words that are not words in capitals; reads the fold sign, and reads none as none; takes the rest of the line as the title', () => {
    expect(calloutOf('[!tldr]')?.label).toBe('TLDR')
    expect(calloutOf('[!faq]')?.label).toBe('FAQ')
    expect(calloutOf('[!abstract]')?.label).toBe('Abstract')
    expect(calloutOf('[!note]')).toMatchObject({ foldable: false, folded: false })
    expect(calloutOf('[!note]+')).toMatchObject({ foldable: true, folded: false })
    expect(calloutOf('[!note]-')).toMatchObject({ foldable: true, folded: true })
    expect(calloutOf('[!tip] Mind the gap')?.title).toBe('Mind the gap')
    expect(calloutOf('[!tip]-   Mind the gap  ')?.title).toBe('Mind the gap')
    expect(calloutOf('[!tip]')?.title).toBe('')
  })
  test('measures the marker line so the words after it can be cut off exactly; leaves nothing behind for a marker on a line of its own; reads a marker the writer indented', () => {
    const found = calloutOf('[!tip]- Mind the gap\nBelow it.')
    expect(found?.taken).toBe('[!tip]- Mind the gap\n'.length)
    expect(found?.rest).toBe('Below it.')
    expect(calloutOf('[!note]')?.rest).toBe('')
    expect(calloutOf('[!note]\nUnder it.')?.rest).toBe('Under it.')
    expect(calloutOf('  [!note] Titled')?.taken).toBe('  [!note] Titled'.length)
  })
})
describe('a callout’s icon', () => {
  test('is one svg with every child closed, so an EPUB can be parsed; is nothing for a type nothing knows; is nothing for those, and the note around them still renders', () => {
    const icon = calloutIcon('warning')
    expect(icon.startsWith('<svg')).toBe(true)
    expect(icon.endsWith('</svg>')).toBe(true)
    expect(icon).toContain(' />')
    expect(/<(?!svg|\/svg)[a-z]+[^>]*[^/]>/.exec(icon)).toBeNull()
    expect(calloutIcon(null)).toBe('')
    expect(calloutIcon('recipe')).toBe('')
    expect(calloutIcon('constructor')).toBe('')
    expect(calloutIconParts('__proto__')).toBeNull()
    for (const word of ['constructor', '__proto__', 'Constructor']) {
      const html = renderMarkdown(`> [!${word}] T\n> body\n`, { escapeHtml: true })
      expect(html).toContain(`data-callout="${word.toLowerCase()}"`)
      expect(html).toContain('<p>body</p>')
      expect(html).not.toContain('callout-icon')
    }
  })
  test('draws in the colour of the words around it', () => {
    expect(calloutIcon('note')).toContain('stroke="currentColor"')
  })
})
describe('a callout written right to left', () => {
  test('runs right to left in the reading view, by the first letter after its marker', () => {
    expect(renderMarkdown('> [!note] ملاحظة\n> نص عربي\n')).toContain('data-callout="note" dir="rtl"')
    expect(renderMarkdown('> [!note]\n> שלום\n')).toContain('dir="rtl"')
    expect(renderMarkdown('> [!note] Beweis\n> نص\n')).not.toContain('dir=')
    expect(renderMarkdown('> [!warning]- ملاحظة\n> نص\n')).toMatch(
      /^<details class="callout callout-warning" data-callout="warning" dir="rtl">/,
    )
  })
  test('is told apart by its first letter, whatever comes before it', () => {
    expect(writtenRightToLeft(' 12. ملاحظة')).toBe(true)
    expect(writtenRightToLeft('$x$ ملاحظة')).toBe(false)
    expect(writtenRightToLeft('')).toBe(false)
  })
})
