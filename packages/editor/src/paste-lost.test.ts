// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest'
import { noteView, shown } from '../test/notes'
import { keptViews } from '../test/views'
import { createEditor } from './editor'
import { pasteHere, pastePlain } from './paste'
import { SharedDoc } from './shared'

vi.mock('./line-commands', () => Promise.reject(new Error('This part is no longer on the server.')))
const open = keptViews()
afterEach(() => vi.unstubAllGlobals())

const item = '- bread'
const keys = (html: string, text: string) => (view: ReturnType<typeof noteView>) => {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  const getData = (type: string) => (type === 'text/html' ? html : text)
  view.contentDOM.dispatchEvent(Object.assign(event, { clipboardData: { files: [], getData } }))
}
test.each([
  ['a list', '- ‸', keys('', item), '- - bread‸'],
  ['a table', '‸', keys('', 'a\tb\nc\td'), 'a\tb\nc\td‸'],
  ['a page', '‸', keys('<b>bread</b>', 'bread'), 'bread‸'],
  ['an address over words', '«words»', keys('', 'https://orden.so'), 'https://orden.so‸'],
  ['by the menu', '‸', pasteHere, `${item}‸`],
  ['as plain text', '‸', pastePlain, `${item}‸`],
])('%s is pasted as its words when the code that places it cannot be loaded', async (_what, marked, paste, wanted) => {
  vi.stubGlobal('navigator', { clipboard: { readText: () => Promise.resolve(item) } })
  const view = noteView(marked)
  paste(view)
  await vi.waitFor(() => expect(shown(view.state)).toBe(wanted))
})
test.each([pasteHere, pastePlain])(
  'a paste whose note was replaced writes nothing and fails nowhere',
  async (paste) => {
    vi.stubGlobal('navigator', { clipboard: { readText: () => Promise.resolve(item) } })
    const failed = vi.fn()
    process.on('unhandledRejection', failed)
    const note = new SharedDoc('one')
    const view = createEditor({ parent: document.body, shared: note })
    open.push(view)
    const beside = noteView('‸')
    paste(view)
    paste(beside)
    note.takeOn('two')
    await vi.waitFor(() => expect(shown(beside.state)).toBe(`${item}‸`), 10_000)
    await new Promise((settle) => setTimeout(settle, 0))
    process.off('unhandledRejection', failed)
    expect(failed).not.toHaveBeenCalled()
    expect(note.text.toString()).toBe('two')
  },
)
