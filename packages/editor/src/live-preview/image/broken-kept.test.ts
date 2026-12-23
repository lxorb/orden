// @vitest-environment jsdom
import { expect, test } from 'vitest'
import '@orden/markdown/eager'
import { noteView } from '../../../test/notes'

function frameOf(src: string): HTMLElement {
  const frame = noteView(`words\n\n![](${src})\n\nend‸`).contentDOM.querySelector<HTMLElement>('.orden-image-frame')
  if (!frame) throw new Error('no picture drawn')
  return frame
}
const looks = (frame: HTMLElement) => ['is-loading', 'is-broken'].filter((one) => frame.classList.contains(one))
test('a picture that could not be loaded is missing at once when drawn again, until it loads after all', () => {
  const src = 'https%3A//orden.so/i/d054771ca8915121'
  const first = frameOf(src)
  expect(looks(first)).toEqual(['is-loading'])
  first.querySelector('img')?.dispatchEvent(new Event('error'))
  expect(looks(first)).toEqual(['is-broken'])
  const again = frameOf(src)
  expect(looks(again)).toEqual(['is-broken'])
  again.querySelector('img')?.dispatchEvent(new Event('load'))
  expect(looks(again)).toEqual([])
  expect(looks(frameOf(src))).toEqual([])
})
