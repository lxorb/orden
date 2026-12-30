import { expect, test } from 'vitest'
import { isKey, keysIn } from '../src/api'

test.each([
  ...['Mod-b', 'Mod--', 'Mod-Shift-[', 'Mod-Space', 'F2', 'ArrowDown', 'Ctrl-Alt-LaunchApplication2', 'Mod-ё'],
  ...['Mod Mod', 'Ctrl Ctrl', 'Alt Alt', 'Shift Shift', 'Meta Meta'],
])('%s is a key', (text) => {
  expect(isKey(text)).toBe(true)
})
test.each([
  ...['', 'Mod-', 'Hyper-b', 'Mod b', 'Mod-enter', 'Mod-\n', 'Shift Alt', 'Shift Shift Shift', 'a a', 'Mod-Alt Alt'],
  `Mod-${'A'.repeat(40)}`,
])('%j is none', (text) => {
  expect(isKey(text)).toBe(false)
})
test('what is no key or no command leaves the keys beside it as they are', () => {
  const good = { 'app.quick-question': 'Ctrl Ctrl', 'app.print': null, 'format.code': 'default' }
  const bad = { 'format.bold': 'Hyper-b', 'format.italic': 7, 'format.clear': ['Mod-b'], 'Format Bold': 'Mod-b' }
  expect(keysIn({ ...bad, ...good })).toEqual(good)
})
