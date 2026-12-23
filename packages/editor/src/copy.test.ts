// @vitest-environment jsdom
import { providePort } from '@orden/contracts'
import { describe, expect, test, vi } from 'vitest'
import { noteState, noteView } from '../test/notes'
import { copiedFlavours, copyMarkdown, MOST_DRAWN } from './copy'

const html = async (marked: string): Promise<string> => {
  const state = noteState(marked)
  return await vi.waitFor(() => {
    const drawn = copiedFlavours(state)?.html
    if (!drawn) throw new Error('nothing drawn yet')
    return drawn
  })
}
const FENCE = '```sh\n«# install the tools\npip install *requests*»\n```'
describe('what a copy leaves on the clipboard', () => {
  test.each([
    ['«a **bold** word»', ['<strong>bold</strong>'], ['**']],
    ['«# Head\n\n- one\n- two»', ['<h1', '<li>one</li>'], []],
    ['one «two» three', ['two'], ['one', 'three']],
    ['«words <!-- to myself --> more»', ['words'], ['to myself']],
    [FENCE, ['<pre><code class="language-sh"># install the tools', '*requests*'], ['<h1']],
    ['Run `«pip *x* <y>»` now', ['<code>pip *x* &lt;y&gt;</code>'], []],
    ['This is **very «important** stuff.»', ['important'], ['**']],
    ['Run `npm «install` now.»', ['install'], ['`']],
    ['See [the «plan](https://x.test/plan) today.»', ['plan'], ['](']],
    ['See [the plan](«https://x.test/plan) today.»', ['x.test/plan'], ['the plan']],
    ['See [the plan]«(https://x.test/plan)» today.', ['x.test/plan'], ['the plan']],
    ['See [[Project «plan]] and more.»', ['plan'], [']]']],
    ['«Before and [[Project» plan]] after.', ['Project'], ['[[']],
  ])('of %j is those words, and HTML that holds %j and not %j', async (marked, held, left) => {
    const drawn = await html(marked)
    for (const part of held) expect(drawn).toContain(part)
    for (const part of left) expect(drawn).not.toContain(part)
    expect(copiedFlavours(noteState(marked))?.text).toBe(/«([^»]*)»/u.exec(marked)?.[1])
  })
  test('of a note too long to draw at once is its words alone', () => {
    const long = 'a line with *some* words in it\n'.repeat(Math.ceil(MOST_DRAWN / 20))
    expect(copiedFlavours(noteState(`«${long}»`))).toEqual({ text: long, html: null })
  })
  test('is left to CodeMirror with nothing or several places picked, and a cut out of a read-only note', () => {
    for (const marked of ['wor‸ds', '«one»\n«two»\nthree']) expect(copiedFlavours(noteState(marked))).toBeNull()
    const locked = noteState('«one» two', { readOnly: true })
    expect(copiedFlavours(locked, true)).toBeNull()
    expect(copiedFlavours(locked)?.text).toBe('one')
  })
  test('is said to have failed where the clipboard refuses it', async () => {
    const say = vi.fn()
    const gone = providePort('shell.notice', { say })
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('refused')) } })
    copyMarkdown(noteView('«one» two'))
    await vi.waitFor(() => expect(say).toHaveBeenCalledWith('could not copy this'))
    vi.unstubAllGlobals()
    gone()
  })
})
