import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { idle } from '../../../../test/effects/settle'
import type { Face } from './faces'

const { workspace } = await import('../../workspace/src/api')
const { NoteDoc, Tab } = await import('../../documents/src/api')
const { unlocks } = await import('../../protect/src/unlocked.svelte')
const WindowFace = (await import('./WindowFace.svelte')).default
const { settled } = await import('./later')
const ROOT = '/space'
const PATH = `${ROOT}/Diary.md`
let target: HTMLElement | undefined
let shown: ReturnType<typeof mount> | undefined
afterEach(() => {
  if (shown) void unmount(shown)
  target?.remove()
  workspace.protection.set(ROOT, PATH, null)
})
function drawn(name: string, text: string, props: { face?: Face; width?: number; height?: number } = {}) {
  const note = new NoteDoc({ kind: 'note', path: `${ROOT}/${name}.md`, name, text, dirty: false }, () => undefined)
  target = document.body.appendChild(document.createElement('div'))
  shown = mount(WindowFace, {
    target,
    props: { tab: new Tab(note, 'pane'), face: null, width: 800, height: 600, ...props },
  })
  flushSync()
  return target
}
const says = (face: HTMLElement, words: string) =>
  vi.waitFor(
    () => {
      flushSync()
      expect(face.textContent).toContain(words)
    },
    { timeout: 10_000, interval: 20 },
  )
describe('a window of the overview', () => {
  test('of a note shows its words, and of the same note protected and shut its mark and none of them', async () => {
    const words = '# Diary\n\nthe secret words'
    await says(drawn('Diary', words), 'secret words')
    if (shown) void unmount(shown)
    target?.remove()
    workspace.protection.set(ROOT, PATH, 'password')
    unlocks.lockAll()
    const shut = drawn('Diary', words)
    await idle(300)
    expect(shut.querySelector('svg')).not.toBeNull()
    expect(shut.textContent).not.toContain('secret words')
  })
  test('of a long note draws only the lines it shows', async () => {
    const lines = Array.from({ length: 3000 }, (_, i) => `- item ${i} of the list`)
    const long = drawn('Long', lines.join('\n'), { width: 900, height: 700 })
    await says(long, 'item 0 of the list')
    expect(long.textContent).not.toContain('item 40 of the list')
    expect(long.querySelectorAll('*').length).toBeLessThan(200)
  })
  test('with a kept picture comes to rest and asks for no more frames', async () => {
    drawn('Kept', '# Kept', { face: { html: '<p>kept</p>', shot: null, w: 800, h: 600, at: 1 } })
    await settled()
    await idle(300)
    const asked = vi.spyOn(window, 'requestAnimationFrame')
    await idle(300)
    expect(asked.mock.calls.filter(([one]) => !String(one).includes('done('))).toEqual([])
  })
})
