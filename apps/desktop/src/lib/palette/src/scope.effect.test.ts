import { withLook } from '../../../../test/look'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { SCOPE_KEY } from './scope'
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
vi.mock('../../commands/src/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../commands/src/api')>()
  const run = () => undefined
  return {
    ...real,
    paletteCommands: (...given: Parameters<typeof real.paletteCommands>) => [
      ...real.paletteCommands(...given),
      { id: 'theme-kestrel', label: 'Theme: Kestrel', run, checked: true },
      { id: 'theme-kestrel', label: 'Theme: Kestrel', run, checked: true },
      { id: 'ai-account:work', label: 'AI account: Claude, API key', run },
      { id: 'ai-account:home', label: 'AI account: Claude, API key', run },
    ],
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
const { acrossStarting, spaceSets, workspace } = await import('../../workspace/src/api')
await (await acrossStarting()).startAcross()
const { default: Palette } = await (await import('./api')).loadPalette()
await (await import('@orden/contracts')).registered()
const OLD = { id: 'old', name: 'Old', root: '/notes/Old' }
const WORK = { id: 'work', name: 'Work', root: '/notes/Work' }
let target: HTMLElement
let made: ReturnType<typeof mount> | null = null
function hidden() {
  if (made) void unmount(made, { outro: false })
  made = null
}
function shown() {
  made = mount(Palette, { target, props: { open: true } })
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
    from: one.querySelector('.from')?.textContent ?? null,
    ticked: one.querySelector('.tick') !== null,
  }))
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
  workspace.openBlank('Mountains', '# Mountains')
  await workspace.showSpace(WORK.id)
  workspace.openBlank('Mountain hut', '# Mountain hut')
  await workspace.loadTree()
  localStorage.clear()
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
  test('is not there with one space, and no row names its space', () => {
    localStorage.setItem(SCOPE_KEY, 'here')
    workspace.archivedSpaces.set(OLD.root, true)
    shown()
    typed('Mountain')
    expect(chip()).toBeNull()
    expect(rows().map((one) => one.label)).toContain('Mountain hut')
    expect(rows().filter((one) => one.from !== null)).toEqual([])
  })
})
describe('what is searched', () => {
  test('all spaces: every tab is listed with the space it is from', () => {
    shown()
    typed('Mountain')
    const found = rows()
    expect(found.find((one) => one.label === 'Mountains')?.from).toMatch(/Old$/)
    expect(found.find((one) => one.label === 'Mountain hut')?.from).toMatch(/Work$/)
  })
  test('only this space: a tab of another space is not listed, and no row names its space', () => {
    localStorage.setItem(SCOPE_KEY, 'here')
    shown()
    typed('Mountain')
    const found = rows()
    expect(found.map((one) => one.label)).toContain('Mountain hut')
    expect(found.map((one) => one.label)).not.toContain('Mountains')
    expect(found.filter((one) => one.from !== null)).toEqual([])
  })
})
describe('a row', () => {
  test('is listed once though its command is offered twice', () => {
    shown()
    for (const words of ['Kestrel', '>Kestrel']) {
      typed(words)
      const same = rows().filter((one) => one.label === 'Theme: Kestrel')
      expect(same).toEqual([{ label: 'Theme: Kestrel', from: null, ticked: true }])
    }
  })
  test('of each of two commands that read the same is kept, so neither becomes unreachable', () => {
    shown()
    for (const words of ['AI account', '>AI account']) {
      typed(words)
      expect(rows().filter((one) => one.label === 'AI account: Claude, API key')).toHaveLength(2)
    }
  })
})
describe('another space', () => {
  test('all spaces: its notes are found, named by their space; only this space: they are not', async () => {
    shown()
    typed('Trip')
    await settle()
    typed('Trip')
    const trips = () => rows().filter((one) => one.label === 'Trip')
    const everywhere = trips()
    expect(everywhere.map((one) => one.from)).toContainEqual(expect.stringMatching(/Old$/))
    chip()?.click()
    flushSync()
    typed('Trip')
    expect(trips()).toHaveLength(everywhere.length - 1)
    expect(trips().filter((one) => one.from !== null)).toEqual([])
  })
  test('a note named the same in both spaces is listed for each', async () => {
    shown()
    await settle()
    typed('Plan')
    const plans = rows().filter((one) => one.label === 'Plan')
    expect(plans.map((one) => one.from)).toEqual(
      expect.arrayContaining([expect.stringMatching(/Work$/), expect.stringMatching(/Old$/)]),
    )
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
  test('Alt+A switches what is searched, is kept, and types nothing', () => {
    shown()
    const input = target.querySelector('input')
    if (!input) throw new Error('no palette field')
    const press = new KeyboardEvent('keydown', {
      key: 'a',
      code: 'KeyA',
      altKey: true,
      bubbles: true,
      cancelable: true,
    })
    input.dispatchEvent(press)
    flushSync()
    expect(press.defaultPrevented).toBe(true)
    expect(chip()?.textContent).toBe('Only this space')
    expect(localStorage.getItem(SCOPE_KEY)).toBe('here')
    expect(input.value).toBe('')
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
    workspace.openBlank('Mountain', '# Mountain')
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
  test('the one lit first stays lit though a better one comes in above it', async () => {
    shown()
    typed('Mountain')
    const first = lit()
    workspace.openBlank('Mountain', '# Mountain')
    await workspace.writesSettled()
    flushSync()
    expect(rows()[0]?.label).toBe('Mountain')
    expect(lit()).toBe(first)
  })
})
