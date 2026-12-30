import { flushSync } from 'svelte'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { draw, model, panel, press, you } from '../test/stage.svelte'

vi.mock('../../ai-chat/src/store/chat.svelte', async () => ({ chat: (await import('../test/stage.svelte')).panel }))
const ran = vi.hoisted(() => [] as string[])
const search = vi.hoisted(() => {
  const waiting: { root: string; found: () => void }[] = []
  const over = (root: string) => new Promise<void>((found) => waiting.push({ root, found }))
  return { over, end: (root: string) => waiting.forEach((one) => one.root === root && one.found()) }
})
const named = vi.hoisted(() => (name: string) => ({
  name,
  synonyms: [],
  available: () => true,
  run: ({ args }: { args: string }) => void ran.push(`${name}:${args}`),
}))
vi.mock('./seams', () => ({
  commandsFor: () => Promise.resolve([named('export')]),
  ownCommandsFor: (_panel: unknown, root: string) =>
    search.over(root).then(() => [named('mine'), named(`of-${root.slice(1)}`)]),
}))
const shrunk = vi.hoisted(() => [] as string[])
vi.mock('./picture', () => ({
  chatPicture: (file: File) => {
    shrunk.push(file.name)
    return new Promise((resolve) => setTimeout(() => resolve({ mime: 'image/png', data: 'AAAA' }), 5))
  },
}))
const { views } = await import('../../panes/src/api')
const { viewport } = await import('../../ui-kit/src/api')
const Composer = (await import('./Composer.svelte')).default
beforeEach(() => {
  ran.length = 0
  shrunk.length = 0
})
function composer(text = '') {
  panel.text = text
  const { target } = draw(Composer)
  const field = target.querySelector('textarea')
  if (!field) throw new Error('no field')
  return { target, field }
}
test('a command typed out runs instead of being sent, by either way of sending', async () => {
  const { field } = composer('/export to the desk')
  press(field, 'Enter')
  await vi.waitFor(() => expect(ran).toEqual(['export:to the desk']))
  expect(panel.taken).toHaveBeenCalled()
  press(field, 'Enter', { ctrlKey: true })
  await vi.waitFor(() => expect(ran).toHaveLength(2))
  expect(panel.submit).not.toHaveBeenCalled()
  expect(panel.steer).not.toHaveBeenCalled()
})
test('a command of your own runs before the list of them was ever shown, once, and not in a chat opened meanwhile', async () => {
  const { field } = composer('/mine to the desk')
  panel.taken.mockImplementationOnce(() => (panel.text = ''))
  press(field, 'Enter')
  press(field, 'Enter')
  await settle()
  expect(ran).toEqual([])
  search.end('/n/Work')
  await settle()
  expect(ran).toEqual(['mine:to the desk'])
  panel.text = '/mine again'
  press(field, 'Enter')
  panel.thread = { id: 'other' }
  await settle()
  press(field, 'Enter')
  panel.root = '/n/Other'
  await settle()
  search.end('/n/Work')
  await settle()
  expect(ran).toEqual(['mine:to the desk'])
  expect(panel.submit).not.toHaveBeenCalled()
})
test('the menu lists the commands of the space in front, also when those of the one before are found later', async () => {
  panel.root = '/a'
  const { target } = composer('/')
  await settle()
  panel.root = '/b'
  await settle()
  search.end('/b')
  search.end('/a')
  await settle()
  expect(target.textContent).toContain('of-b')
  expect(target.textContent).not.toContain('of-a')
})
test('a command picked from the menu runs and empties the field', async () => {
  const { target, field } = composer('/exp')
  await vi.waitFor(() => {
    flushSync()
    expect(target.textContent).toContain('export')
  })
  press(field, 'Enter')
  await vi.waitFor(() => expect(ran).toEqual(['export:']))
  expect(panel.taken).toHaveBeenCalled()
})
test('Escape closes the menu that says nothing matches', async () => {
  const { target, field } = composer('/zzzz')
  await vi.waitFor(() => {
    flushSync()
    expect(target.textContent).toContain('Nothing matches')
  })
  press(field, 'Escape')
  await vi.waitFor(() => {
    flushSync()
    expect(target.textContent).not.toContain('Nothing matches')
  })
})
test('a chat of another space picked with @ keeps its space', async () => {
  panel.heads = [{ id: 'garden', title: 'Garden', space: 'home', updated: 1, archived: false }]
  const { target, field } = composer('@Gar')
  field.setSelectionRange(4, 4)
  field.dispatchEvent(new Event('input', { bubbles: true }))
  await vi.waitFor(() => {
    flushSync()
    expect(target.textContent).toContain('Garden')
  })
  press(field, 'Enter')
  expect(panel.chips).toEqual([{ kind: 'thread', id: 'garden', label: 'Garden', space: 'home' }])
})
test('Return is a new line while the keyboard of a phone is up, and sends from any other keyboard', async () => {
  const { field } = composer('explain this')
  viewport.device = 'phone'
  viewport.typing = true
  expect(press(field, 'Enter').defaultPrevented).toBe(false)
  expect(panel.submit).not.toHaveBeenCalled()
  viewport.typing = false
  expect(press(field, 'Enter').defaultPrevented).toBe(true)
  await vi.waitFor(() => expect(panel.submit).toHaveBeenCalledTimes(1))
  viewport.device = 'desktop'
})
describe('Ctrl+Enter', () => {
  test('sends as Enter does, the selection with it, unless a running answer takes words (#2046)', async () => {
    const chosen = views.chosen
    views.chosen = 5
    const picked = vi.spyOn(views, 'selectedText').mockReturnValue('picked words')
    const { field } = composer('explain this')
    press(field, 'Enter', { ctrlKey: true })
    await vi.waitFor(() => expect(panel.submit).toHaveBeenCalledTimes(1))
    views.chosen = chosen
    picked.mockRestore()
    expect((panel.chips as { kind: string }[]).map((one) => one.kind)).toEqual(['selection'])
    panel.busy = true
    press(field, 'Enter', { ctrlKey: true })
    await vi.waitFor(() => expect(panel.submit).toHaveBeenCalledTimes(2))
    expect(panel.steer).not.toHaveBeenCalled()
    panel.canSteer = true
    press(field, 'Enter', { ctrlKey: true })
    expect(panel.steer).toHaveBeenCalled()
    expect(panel.submit).toHaveBeenCalledTimes(2)
  })
})
describe('what is pasted beside the words', () => {
  function pasted(field: HTMLTextAreaElement, files: File[], text = '') {
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', {
      value: { files, getData: (kind: string) => (kind === 'text/plain' ? text : '') },
    })
    field.dispatchEvent(event)
    return event
  }
  const file = (name: string, words: string, kind = 'text/plain') => new File([words], name, { type: kind })
  test('is a chip of its own where the text is very long', () => {
    const { field } = composer()
    const long = 'The heron stands still. '.repeat(5_000)
    expect(pasted(field, [], long).defaultPrevented).toBe(true)
    expect(panel.chips).toEqual([{ kind: 'words', id: expect.any(String), label: 'Text', text: long }])
    pasted(field, [], `${long}again`)
    expect(panel.chips).toHaveLength(2)
    expect(pasted(field, [], 'a short line').defaultPrevented).toBe(false)
  })
  test('is a file read as text, and one too large or not text says why it was not added', async () => {
    const { field } = composer()
    pasted(field, [file('huge.log', 'x'.repeat(2_000_001))])
    expect(panel.trouble).toContain('huge.log was not added')
    pasted(field, [file('tool.bin', 'a\u0000b', '')])
    await vi.waitFor(() => expect(panel.trouble).toContain('tool.bin was not added'))
    expect(panel.chips).toEqual([])
    pasted(field, [file('notes.txt', 'plain words')])
    await vi.waitFor(() =>
      expect(panel.chips).toEqual([{ kind: 'words', id: expect.any(String), label: 'notes.txt', text: 'plain words' }]),
    )
  })
  test('goes with the message sent before it was read, a picture and a text file alike', async () => {
    const { field } = composer('what is this?')
    const sent: string[][] = []
    panel.submit.mockImplementationOnce(() => {
      sent.push((panel.chips as { label: string }[]).map((one) => one.label).sort())
    })
    pasted(field, [file('shot.png', 'x', 'image/png'), file('notes.txt', 'plain words')])
    press(field, 'Enter')
    await vi.waitFor(() => expect(sent).toEqual([['notes.txt', 'shot.png']]))
  })
  test('holds the message back when it cannot be read, says so, and lets the next Enter send the rest', async () => {
    const { field } = composer('what is this?')
    pasted(field, [file('shot.png', 'x', 'image/png'), file('tool.bin', 'a\u0000b', '')])
    press(field, 'Enter')
    press(field, 'Enter')
    await vi.waitFor(() => expect(panel.chips).toHaveLength(1))
    await vi.waitFor(() => expect(panel.trouble).toContain('tool.bin was not added'))
    await settle()
    expect(panel.submit).not.toHaveBeenCalled()
    press(field, 'Enter')
    await vi.waitFor(() => expect(panel.submit).toHaveBeenCalledTimes(1))
  })
  test('stops at as much text as a message takes, though every file came at once, and says so', async () => {
    const { field } = composer()
    pasted(
      field,
      ['a.log', 'b.log', 'c.log'].map((name) => file(name, 'x'.repeat(1_500_000))),
    )
    expect(panel.trouble).toContain('c.log was not added')
    await vi.waitFor(() => expect(panel.chips).toHaveLength(2))
    panel.trouble = null
    pasted(field, [], 'y'.repeat(1_200_000))
    expect(panel.trouble).toContain('was not added')
    expect(panel.chips).toHaveLength(2)
  })
  test('stops at as many pictures as a message takes, though all came at once, and says so', async () => {
    const { field } = composer()
    pasted(
      field,
      Array.from({ length: 30 }, (_, at) => file(`shot-${at + 1}.png`, 'x', 'image/png')),
    )
    expect(shrunk).toHaveLength(20)
    expect(panel.trouble).toContain('shot-30.png was not added')
    await vi.waitFor(() => expect(panel.chips).toHaveLength(20))
    pasted(field, [file('one-more.png', 'x', 'image/png')])
    expect(shrunk).toHaveLength(20)
    expect(panel.trouble).toContain('one-more.png was not added')
  })
})
test.each([
  ['open', false],
  ['still going away', true],
])('a rewind asked for while the sheet is %s is the one shown, and has the keyboard', async (_, closes) => {
  const { review } = await import('../../ai-chat/src/late')
  Element.prototype.animate = () => ({ cancel: () => undefined }) as unknown as Animation
  const turns = [you('one', 'the first question'), model('x'), you('two', 'the second question'), model('y')]
  const thread = { id: 't', provider: 'p', turns } as never
  panel.head = { id: 't', usage: {} }
  panel.thread = thread
  const { target, field } = composer()
  const about = () => target.querySelector('.rewind .asked')?.textContent.trim()
  const set = (sheet: typeof review.sheet) => {
    review.sheet = sheet
    flushSync()
  }
  const asked = (turn: string | null) => set({ thread, panel: panel as never, turn })
  asked('one')
  expect(about()).toBe('the first question')
  if (closes) set(null)
  expect(target.querySelector('.rewind')).not.toBeNull()
  field.focus()
  asked('two')
  expect(about()).toBe('the second question')
  expect(document.activeElement).toBe(target.querySelector('.rewind'))
  asked(null)
  expect(about()).toBeUndefined()
  set(null)
})
