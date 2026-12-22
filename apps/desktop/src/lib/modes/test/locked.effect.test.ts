import { expect, test } from 'vitest'
import { createEditor, setReadOnlyMode } from '@orden/editor'
import { modes } from '../src/api'

test('a locked note stays locked when another window changes a setting', () => {
  modes.restore()
  const view = createEditor({ parent: document.body, onChange: () => undefined })
  modes.apply(view)
  setReadOnlyMode(view, true)
  localStorage.setItem('orden:modes', JSON.stringify({ width: 60 }))
  window.dispatchEvent(new StorageEvent('storage', { key: 'orden:modes' }))
  expect(modes.width).toBe(60)
  expect(view.state.readOnly).toBe(true)
  view.destroy()
})
