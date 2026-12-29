import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test } from 'vitest'
import { providePort } from '@orden/contracts'

const { NoteDoc, Tab } = await import('../../documents/src/api')
const WindowFace = (await import('./WindowFace.svelte')).default
const { warmed } = await import('./warm')
const { TAB_KINDS } = await import('../../tab-kinds/src/api')
type Kind = 'note' | 'canvas' | 'terminal' | 'settings' | 'chat' | 'channel' | 'pass' | 'import' | 'web'
providePort('canvas.pictures', {
  svg: (plane) => Promise.resolve(`<svg viewBox="0 0 10 10"><text>${plane.name} drawn</text></svg>`),
  view: () => Promise.resolve(null),
})
providePort('terminal.previews', { scrollback: () => Promise.resolve({ text: '$ make\nall built', cols: 80 }) })
const shown: { target: HTMLElement; one: ReturnType<typeof mount> }[] = []
afterEach(() => {
  for (const { target, one } of shown.splice(0)) {
    void unmount(one)
    target.remove()
  }
})
function tabOf(kind: Kind, text = '', name = `A ${kind}`) {
  return new Tab(new NoteDoc({ kind, path: null, name, text, dirty: false }, () => undefined), 'pane')
}
function faceOf(tab: InstanceType<typeof Tab>, props: Record<string, unknown> = {}): HTMLElement {
  const target = document.createElement('div')
  document.body.append(target)
  const one = mount(WindowFace, { target, props: { tab, face: null, width: 800, height: 600, ...props } })
  shown.push({ target, one })
  flushSync()
  return target
}
const inOwnRoot = (face: HTMLElement) =>
  face.querySelector('.picture')?.shadowRoot?.querySelector('svg > text')?.textContent
const marked = (face: HTMLElement) => !!face.querySelector('.face > .mark')
describe('an overview window shows its tab at once, before any later work', () => {
  test('a note, a canvas and a terminal made in the background draw on the first frame', async () => {
    const note = tabOf('note', '# Trip\n\nthe words of the trip', 'Trip')
    const canvas = tabOf('canvas', '{"nodes":[],"edges":[]}', 'Board')
    const terminal = tabOf('terminal', '{}', 'Shell')
    await warmed([note, canvas, terminal])
    expect(faceOf(note).textContent).toContain('the words of the trip')
    expect(inOwnRoot(faceOf(canvas))).toBe('Board drawn')
    expect(faceOf(terminal).querySelector('.screen')?.textContent).toBe('$ make\nall built')
  })
  test('a picture made of a tab is kept while the tab is in front and not drawn again', async () => {
    const board = tabOf('canvas', '{"nodes":[],"edges":[]}', 'Kept')
    await warmed([board])
    await warmed([], [board])
    expect(inOwnRoot(faceOf(board))).toBe('Kept drawn')
  })
  test('an empty note is its page with its title, not a mark', () => {
    const face = faceOf(tabOf('note', '', 'Empty'))
    expect(marked(face)).toBe(false)
    expect(face.querySelector('.read .title')?.textContent).toContain('Empty')
  })
  test('settings, a chat and an import show the picture kept of them', () => {
    for (const kind of ['settings', 'chat', 'channel', 'import'] as const) {
      const kept = { html: `<div><p>${kind} as last seen</p></div>`, shot: null, w: 800, h: 600, at: 1 }
      const face = faceOf(tabOf(kind), { face: kept })
      expect(face.textContent).toContain(`${kind} as last seen`)
      expect(marked(face)).toBe(false)
    }
  })
  test('a page shows the photograph kept of it at once', () => {
    const shot = 'data:image/png;base64,AA'
    const face = faceOf(tabOf('web'), { face: { html: null, shot, w: 800, h: 600, at: 1 } })
    expect(face.querySelector('img.shot')?.getAttribute('src')).toBe(shot)
  })
  test('only the password store and a tab without its words keep to their mark, whatever was kept of them', () => {
    const marks = Object.entries(TAB_KINDS)
      .filter(([, traits]) => traits.preview === 'mark')
      .map(([kind]) => kind)
    expect(marks).toEqual(['pass', 'waiting'])
    const kept = { html: '<p>a password</p>', shot: null, w: 800, h: 600, at: 1 }
    const face = faceOf(tabOf('pass'), { face: kept })
    expect(marked(face)).toBe(true)
    expect(face.textContent).not.toContain('a password')
  })
  test('a tab shown live under its window, with nothing drawn yet, is not covered by its mark', () => {
    const face = faceOf(tabOf('canvas', '', 'Live'), { live: true })
    expect(marked(face)).toBe(false)
    expect(face.querySelector('.face > .clear')).not.toBe(null)
  })
})
