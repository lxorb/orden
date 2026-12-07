import { describe, expect, test, vi } from 'vitest'
import { FADE, FRESH, patchHtml } from './patch-html'

function host(html: string): HTMLElement {
  const one = document.createElement('div')
  patchHtml(one, html)
  return one
}
describe('drawing an answer over the one drawn before', () => {
  test('ends with exactly what was asked for', () => {
    const steps = [
      '<p>a</p>',
      '<p>a b</p><pre><code>x</code></pre>',
      '<h2>t</h2><p>a b</p>',
      '',
      'text <b>bold</b><ul><li>1</li><li>2</li></ul>',
      '<ul><li>1</li></ul>',
    ]
    const one = document.createElement('div')
    for (const html of steps) {
      patchHtml(one, html)
      expect(one.innerHTML).toBe(html)
    }
  })
  test('keeps every node that did not change, and the groups of code before the last', () => {
    const group = (text: string) => `<span class="code-lines">${text}\n</span>`
    const one = host(`<p>Look</p><div class="code"><pre><code>${group('a')}${group('b')}</code></pre></div>`)
    const said = one.querySelector('p')
    const [first, second] = one.querySelectorAll('.code-lines')
    patchHtml(
      one,
      `<p>Look</p><div class="code"><pre><code>${group('a')}${group('b c')}${group('d')}</code></pre></div>`,
    )
    const now = one.querySelectorAll('.code-lines')
    expect(one.querySelector('p')).toBe(said)
    expect(now[0]).toBe(first)
    expect(now[1]).toBe(second)
    expect(now[1]?.textContent).toBe('b c\n')
    expect(now).toHaveLength(3)
  })
  test('draws an element again whose attributes changed', () => {
    const one = host('<a href="#a">x</a>')
    const before = one.firstChild
    patchHtml(one, '<a href="#b">x</a>')
    expect(one.firstChild).not.toBe(before)
    expect(one.innerHTML).toBe('<a href="#b">x</a>')
  })
})
describe('words that arrive while an answer is written', () => {
  const words = (one: Element) => [...one.querySelectorAll(`.${FRESH}`)].map((span) => span.textContent)
  test('fade in at the end of the text they join, then settle into it', () => {
    vi.useFakeTimers()
    const one = document.createElement('div')
    patchHtml(one, '<p>Herons</p>', FADE)
    expect(words(one)).toEqual(['Herons'])
    vi.advanceTimersByTime(FADE)
    expect(one.innerHTML).toBe('<p>Herons</p>')
    const kept = one.querySelector('p')?.firstChild
    patchHtml(one, '<p>Herons stand</p>', FADE)
    patchHtml(one, '<p>Herons stand still.</p>', FADE)
    expect(one.querySelector('p')?.firstChild).toBe(kept)
    expect(words(one)).toEqual([' stand', ' still.'])
    expect(one.textContent).toBe('Herons stand still.')
    vi.advanceTimersByTime(FADE)
    expect(one.innerHTML).toBe('<p>Herons stand still.</p>')
    expect(one.querySelector('p')?.childNodes).toHaveLength(1)
    vi.useRealTimers()
  })
  test('ends with exactly what was asked for, whatever the renderer takes back', () => {
    vi.useFakeTimers()
    const steps = [
      '<p>a</p>',
      '<p>a *b</p>',
      '<p>a <em>b</em></p>',
      '<p>a <em>b</em> c</p><pre><code>x</code></pre>',
      '<p>a <em>b</em> c d</p><pre><code>x\ny</code></pre>',
      '<h2>t</h2><p>a b</p>',
      'text <b>bold</b><ul><li>1</li><li>2</li></ul>',
      '<ul><li>1</li></ul>',
      '',
    ]
    const one = document.createElement('div')
    for (const html of steps) {
      patchHtml(one, html, FADE)
      const meant = document.createElement('div')
      meant.innerHTML = html
      expect(one.textContent).toBe(meant.textContent)
      vi.advanceTimersByTime(FADE / 3)
    }
    vi.advanceTimersByTime(FADE)
    expect(one.innerHTML).toBe('')
    for (const html of steps.slice(0, -1)) patchHtml(one, html, FADE)
    vi.advanceTimersByTime(FADE)
    expect(one.innerHTML).toBe(steps.at(-2))
    vi.useRealTimers()
  })
  test('leave pictures and drawn formulas whole', () => {
    const one = document.createElement('div')
    patchHtml(
      one,
      '<p><svg viewBox="0 0 1 1"><text>x</text></svg><span class="katex"><span>y</span></span> z</p><table><tbody> <tr><td>c</td></tr></tbody></table>',
      FADE,
    )
    expect(words(one)).toEqual([' z', 'c'])
  })
  test('appear at once when there is no time to fade', () => {
    const one = document.createElement('div')
    patchHtml(one, '<p>Herons</p>')
    patchHtml(one, '<p>Herons stand</p>', 0)
    expect(one.innerHTML).toBe('<p>Herons stand</p>')
  })
})
