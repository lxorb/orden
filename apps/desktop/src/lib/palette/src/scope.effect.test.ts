import { withLook } from '../../../../test/look'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { scope, SCOPE_KEY } from './mode'
import { settle } from '../../../../test/effects/settle'
import { Disk } from '../../../../test/disk'

const disk = new Disk()
const entry = (path: string, children: unknown[] = []) => ({
  name: path.slice(path.lastIndexOf('/') + 1),
  path,
  is_dir: children.length > 0,
  modified: 0,
  created: 0,
  children,
})
const TREES: Record<string, unknown> = {
  '/notes/Work': entry('/notes/Work', [entry('/notes/Work/Plan.md')]),
  '/notes/Old': entry('/notes/Old', [entry('/notes/Old/Plan.md'), entry('/notes/Old/Trip.md')]),
}
vi.mock('../../platform/src/tauri', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../platform/src/tauri')>()
  return {
    ...real,
    invoke: withLook((command: string, args?: Record<string, unknown>) => {
      if (command === 'read_tree') return Promise.resolve(TREES[String(args?.root)] ?? null)
      return disk.invoke(command, args)
    }),
  }
})
Element.prototype.animate = () =>
  ({
    cancel: () => undefined,
    pause: () => undefined,
    play: () => undefined,
    finished: Promise.resolve(),
    currentTime: 0,
    startTime: 0,
    playState: 'finished',
    effect: { getComputedTiming: () => ({ delay: 0, duration: 0 }) },
  }) as unknown as Animation
Element.prototype.scrollIntoView = () => undefined
const { acrossStarting, paletteWords, spaceSets, workspace } = await import('../../workspace/src/api')
await (await acrossStarting()).startAcross()
const { frecency } = await import('../../matching/src/api')
const { askPalette, loadPalette } = await import('./api')
const { default: Palette } = await loadPalette()
await (await import('@orden/contracts')).registered()
const OLD = { id: 'old', name: 'Old', root: '/notes/Old' }
const WORK = { id: 'work', name: 'Work', root: '/notes/Work' }
let target: HTMLElement
let made: ReturnType<typeof mount> | null = null
function hidden() {
  if (made) void unmount(made, { outro: false })
  made = null
  paletteWords.words = null
}
function shown() {
  made = mount(Palette, { target })
  askPalette()
  flushSync()
}
function typed(words: string) {
  const input = target.querySelector('input')
  if (!input) throw new Error('no palette field')
  input.value = words
  input.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
const chip = () => target.querySelector<HTMLButtonElement>('.orden-chip')
const rows = () =>
  [...target.querySelectorAll('[role="option"]')].map((one) => ({
    label: one.querySelector('.orden-row-label')?.textContent ?? '',
    from: one.querySelector('.from')?.lastChild?.textContent ?? null,
  }))
const from = (label: string) => rows().flatMap((one) => (one.label === label ? [one.from] : []))
beforeAll(async () => {
  await spaceSets()
})
beforeEach(async () => {
  await settle()
  await workspace.writesSettled()
  disk.reset()
  for (const path of ['/notes/Work/Plan.md', '/notes/Old/Plan.md', '/notes/Old/Trip.md']) disk.files.set(path, '')
  workspace.tabs = []
  flushSync()
  workspace.changeSpaces(() => [{ ...WORK }, { ...OLD }])
  await workspace.showSpace(OLD.id)
  workspace.openBlank('Mountains', 'peaks')
  await workspace.showSpace(WORK.id)
  workspace.openBlank('Mountain hut', 'soup')
  await workspace.loadTree()
  await workspace.writesSettled()
  await settle()
  localStorage.clear()
  for (const key of frecency.latest('', 400)) frecency.forget(key)
  scope.reread()
  workspace.archivedSpaces.set(OLD.root, false)
  target = document.createElement('div')
  document.body.append(target)
})
afterEach(() => {
  hidden()
  target.remove()
})
describe('the chip', () => {
  test('reads All spaces first, flips to Only this space and back, gives the field its focus back, and is kept', () => {
    shown()
    expect(chip()?.textContent).toBe('All spaces')
    chip()?.click()
    flushSync()
    expect(chip()?.textContent).toBe('Only this space')
    expect(document.activeElement).toBe(target.querySelector('input'))
    expect(localStorage.getItem(SCOPE_KEY)).toBe('here')
    hidden()
    shown()
    expect(chip()?.textContent).toBe('Only this space')
    chip()?.click()
    flushSync()
    expect(chip()?.textContent).toBe('All spaces')
    expect(localStorage.getItem(SCOPE_KEY)).toBe('all')
  })
  test('Alt+A flips it too, and types nothing', () => {
    shown()
    const input = target.querySelector('input')
    const press = new KeyboardEvent('keydown', {
      key: 'a',
      code: 'KeyA',
      altKey: true,
      bubbles: true,
      cancelable: true,
    })
    input?.dispatchEvent(press)
    flushSync()
    expect(press.defaultPrevented).toBe(true)
    expect(chip()?.textContent).toBe('Only this space')
    expect(input?.value).toBe('')
  })
  test('is not there with one space, its tabs are not listed, and no row names its space, until it is back', () => {
    shown()
    typed('Mountain')
    workspace.archivedSpaces.set(OLD.root, true)
    flushSync()
    expect(chip()).toBeNull()
    expect(rows()).toContainEqual({ label: 'Mountain hut', from: null })
    expect(from('Mountains')).toEqual([])
    expect(rows().filter((one) => one.from !== null)).toEqual([])
    workspace.archivedSpaces.set(OLD.root, false)
    flushSync()
    expect(from('Mountains')).toEqual([OLD.name])
  })
})
describe('what is searched', () => {
  test('all spaces: every tab and note is listed with the space it is from', async () => {
    shown()
    await settle()
    typed('Mountain')
    expect([from('Mountains'), from('Mountain hut')]).toEqual([[OLD.name], [WORK.name]])
    typed('Plan')
    expect(from('Plan')).toEqual(expect.arrayContaining([WORK.name, OLD.name]))
  })
  test('only this space: nothing of another space is listed, and no row names its space', async () => {
    shown()
    await settle()
    chip()?.click()
    typed('Mountain')
    expect([from('Mountains'), from('Mountain hut')]).toEqual([[], [null]])
    typed('Plan')
    expect(from('Plan')).toEqual([null])
  })
  test('choosing its note or its tab opens it here, and the window stays in this space', async () => {
    shown()
    await settle()
    for (const [words, name] of [
      ['Trip', 'Trip'],
      ['Mountains', 'Mountains'],
    ] as const) {
      typed(words)
      const row = [...target.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (one) => one.querySelector('.orden-row-label')?.textContent === name,
      )
      if (!row) throw new Error(`no row for ${name}`)
      row.click()
      await settle()
      expect(workspace.activeSpaceId).toBe(WORK.id)
      hidden()
      shown()
    }
    expect(disk.sent.filter((one) => one.startsWith('write_note /notes/Work/Mountains'))).toEqual([])
  })
})
describe('the row that is lit', () => {
  const lit = () => target.querySelector('.is-lit .orden-row-label')?.textContent ?? null
  const press = (key: string) => {
    target.querySelector('input')?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    flushSync()
  }
  test('stays lit when the list changes under it, and Enter opens nothing once it is gone', () => {
    shown()
    typed('Mountain')
    press('ArrowDown')
    const chosen = lit()
    const held = workspace.tabs.find((one) => one.shown === chosen)
    expect(held).toBeDefined()
    workspace.openBlank('Mountain', 'one')
    flushSync()
    expect(rows()[1]?.label).not.toBe(chosen)
    expect(lit()).toBe(chosen)
    workspace.tabs = workspace.tabs.filter((one) => one !== held)
    flushSync()
    expect(rows().length).toBeGreaterThan(1)
    expect(lit()).toBeNull()
    const active = workspace.activeTabId
    press('Enter')
    expect(target.querySelector('input')).not.toBeNull()
    expect(workspace.activeTabId).toBe(active)
    press('ArrowDown')
    expect(lit()).toBe(rows()[0]?.label)
  })
  test('is the first again when another scope is asked for, so Enter always takes one', () => {
    shown()
    typed('Mountain')
    while (lit() !== 'Mountains') press('ArrowDown')
    chip()?.click()
    flushSync()
    expect(lit()).toBe(rows()[0]?.label)
  })
  test('goes on through a command that was used lately and is in the menu too', () => {
    frecency.use('command:feedback')
    shown()
    const labels = rows().map((one) => one.label)
    expect(labels.filter((one) => one === 'Send feedback')).toHaveLength(2)
    const walked = labels.map(() => {
      const now = lit()
      press('ArrowDown')
      return now
    })
    expect(walked).toEqual(labels)
    expect(lit()).toBe(labels[0])
  })
  test('the one lit first stays lit though a better one comes in above it', async () => {
    shown()
    typed('Mountain')
    const first = lit()
    workspace.openBlank('Mountain', 'one')
    await workspace.writesSettled()
    flushSync()
    expect(rows()[0]?.label).toBe('Mountain')
    expect(lit()).toBe(first)
  })
})
