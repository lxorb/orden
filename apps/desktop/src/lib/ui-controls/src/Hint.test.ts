import { describe, expect, test } from 'vitest'
import { render } from 'svelte/server'
import Hint from './Hint.svelte'

const SENTENCE = 'Only the standard markdown rules, no tables.'
const body = render(Hint, { props: { text: SENTENCE } }).body
describe('a hint', () => {
  test('draws the glyph', () => {
    expect(body).toContain('<svg')
    expect(body).toContain('<circle')
    expect(body).toContain('d="M12 16v-4"')
  })
  test('carries its sentence, as the name of the thing that shows it', () => {
    expect(body).toContain(`aria-label="${SENTENCE}"`)
  })
  test('is a control the keyboard reaches, not a decoration', () => {
    expect(body).toContain('<button')
    expect(body).not.toContain('tabindex="-1"')
  })
  test('is never the browser tooltip, which arrives late and never under a finger', () => {
    expect(body).not.toMatch(/\btitle=/)
  })
  test('is glued to the last word of its label, so a line never breaks before it (#1052)', () => {
    expect(body).toContain('\u2060<button')
  })
})
