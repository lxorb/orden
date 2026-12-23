import { settleShortcuts } from '@orden/scan/settle'
import { readShortcut, rewriteShortcut, writeShortcut } from '@orden/scan/shortcut'
import { expect, test } from 'vitest'
import { withOwn } from '../src/lib/web-tab/src/own-file'

const chosen =
  '[InternetShortcut]\r\nURL=https://svelte.dev/\r\nTitle=Svelte\r\nOrden-Added=2026-01-01T00:00:00.000Z\r\n' +
  'Orden-Icon=data:image/png;base64,AA\r\nOrden-Chosen-Icon=rocket\r\nOrden-Chosen-Color=violet\r\n'
const said = {
  title: 'Svelte',
  added: '2026-01-01T00:00:00.000Z',
  icon: 'data:image/png;base64,AA',
  chosen: 'rocket',
  chosenColour: 'violet',
}
function read(text: string) {
  const found = readShortcut(text)
  if (!found) throw new Error('no shortcut')
  return found
}
test('a shortcut written again by any writer keeps the icon the reader chose and all else it said', () => {
  const url = 'https://svelte.dev/docs'
  expect(read(rewriteShortcut(read(chosen), { url }))).toMatchObject({ ...said, url })
  expect(read(withOwn('Svelte.url', chosen, '0123456789abcdef') ?? '')).toMatchObject(said)
  const settled = settleShortcuts('Svelte.url', chosen, writeShortcut(url, 'Svelte', new Date()), true)
  expect(read(settled)).toMatchObject({ url, chosen: 'rocket' })
})
test('the chosen icon is taken away only when asked, with its colour', () => {
  const reset = read(rewriteShortcut(read(chosen), { chosen: null }))
  expect(reset).toMatchObject({ ...said, chosen: null, chosenColour: null })
})
