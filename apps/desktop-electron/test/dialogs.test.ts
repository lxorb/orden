import { normalize } from 'node:path'
import { expect, it, vi } from 'vitest'
import type { Pick } from '../src/wire'

vi.mock('electron', () => ({ dialog: {} }))
const { openOptions, saveOptions } = await import('../src/dialogs')
const pick = (over: Partial<Pick>): Pick => ({ picking: 'save', filters: [], createDirectories: true, ...over })
const FILTERS = [{ name: 'Markdown', extensions: ['md'] }]
it('asks to save under the name and in the folder the page gave, and asks before it replaces a file', () => {
  const said = saveOptions(pick({ defaultPath: 'C:/Notes/A.md', filters: FILTERS }))
  expect(said.defaultPath).toBe(normalize('C:/Notes/A.md'))
  expect(said.filters).toEqual(FILTERS)
  expect(said.properties).toContain('showOverwriteConfirmation')
})
it('opens files or folders, one or many', () => {
  expect(openOptions(pick({ picking: 'file', filters: FILTERS })).properties).toEqual(['openFile', 'createDirectory'])
  expect(openOptions(pick({ picking: 'files' })).properties).toContain('multiSelections')
  const folder = openOptions(pick({ picking: 'folder', filters: FILTERS, createDirectories: false }))
  expect(folder.properties).toEqual(['openDirectory'])
  expect(folder.filters).toBeUndefined()
})
