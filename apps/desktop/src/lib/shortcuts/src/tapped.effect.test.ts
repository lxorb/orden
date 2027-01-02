import { expect, onTestFinished, test } from 'vitest'
import { hearKeys, shortcuts } from './api'

test('what a double tap opens has the keyboard, whatever the key was let go in does with it', () => {
  document.body.innerHTML = '<textarea id="terminal"></textarea><input id="opened" />'
  const at = (id: string) => document.getElementById(id)!
  const terminal = at('terminal')
  terminal.addEventListener('keyup', () => terminal.focus())
  terminal.focus()
  shortcuts.set('app.palette', 'Meta Meta')
  onTestFinished(hearKeys(() => ({ palette: () => at('opened').focus(), fullscreen: () => undefined })))
  for (const type of ['keydown', 'keyup', 'keydown', 'keyup'])
    terminal.dispatchEvent(new KeyboardEvent(type, { key: 'Meta', bubbles: true }))
  expect(document.activeElement?.id).toBe('opened')
})
