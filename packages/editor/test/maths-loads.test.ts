// @vitest-environment jsdom
import { expect, test, vi } from 'vitest'
import { noteView, typed } from './notes'

const previews = (view: { dom: HTMLElement }) => view.dom.querySelectorAll('.orden-maths-preview').length
test('the preview of formulas is fetched once a dollar sign is written, and is then in every note', async () => {
  const [note, other] = [noteView('Costs ‸'), noteView('No formula')]
  typed(note, '5 euros')
  await vi.dynamicImportSettled()
  expect([previews(note), previews(other)]).toEqual([0, 0])
  typed(note, ' $x$')
  await vi.waitFor(() => expect([previews(note), previews(other)]).toEqual([1, 1]))
  expect(previews(noteView('Later'))).toBe(1)
})
