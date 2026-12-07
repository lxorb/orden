import { render } from 'svelte/server'
import { describe, expect, test } from 'vitest'
import OutlineTree from './OutlineTree.svelte'
import { headingKeys } from './outline-rows'

const items = [
  { level: 0, text: 'Birds', meta: '3' },
  { level: 1, text: 'Kestrel', meta: '4' },
  { level: 0, text: 'Index', meta: '9' },
]
const drawn = (folded: string[] = [], place = -1) =>
  render(OutlineTree, {
    props: {
      doc: 'a',
      items,
      folded: new Set(folded),
      place,
      label: 'Contents',
      ontoggle: () => undefined,
      onopen: () => undefined,
    },
  }).body
describe('the outline tree', () => {
  test('puts the chevron before the words, and an empty slot of its width on a row with nothing under it', () => {
    const html = drawn()
    expect(html.indexOf('class="twist')).toBeLessThan(html.indexOf('>Birds<'))
    const blank = html.indexOf('twist is-blank')
    expect(blank).toBeGreaterThan(html.indexOf('>Birds<'))
    expect(blank).toBeLessThan(html.indexOf('>Kestrel<'))
  })
  test('shows what a row says beside it, as a PDF shows its page', () => {
    expect(drawn()).toMatch(/>Kestrel<\/span>(?:<!--[^>]*-->|\s)*<span class="orden-row-meta[^"]*">4</)
  })
  test('leaves out what a folded row holds, and marks the folded row when the place is inside it', () => {
    const html = drawn([headingKeys(items)[0] ?? ''], 1)
    expect(html).not.toContain('Kestrel')
    expect(html).toMatch(/class="orden-row[^"]*is-on[^"]*"[^>]*data-index="0"/)
    expect(html).toMatch(/aria-expanded="false"/)
  })
})
