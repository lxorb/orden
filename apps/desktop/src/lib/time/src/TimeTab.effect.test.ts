import 'fake-indexeddb/auto'
import { flushSync, mount, unmount } from 'svelte'
import { SvelteMap } from 'svelte/reactivity'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const { time, loadTimePanel, loadTimeTab } = await import('./api')
const { length } = await import('./look')
const { midnightOf } = await import('../../platform/src/api')
const { undoToast } = await import('../../undo-toast/src/api')
const { overlays } = await import('../../ui-kit/src/api')
const TimeTab = (await loadTimeTab()).default
const TimePanel = (await loadTimePanel()).default
const Blocks = (await import('./Blocks.svelte')).default
const Day = (await import('./track/Day.svelte')).default
const H = 3_600_000
const M = 60_000
let target: HTMLElement
let close: (() => void) | undefined
let written = ''
let owners = 0
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 4, 13, 15, 0))
  await time.opened({ owner: `tab-${(owners += 1)}`, server: null, device: 'here' })
  target = document.createElement('div')
  document.body.append(target)
  written = ''
})
afterEach(() => {
  close?.()
  target.remove()
  undoToast.dismiss()
  vi.useRealTimers()
})
const tab = (doc = '') => ({
  doc,
  note: {
    replace: (text: string) => {
      written = text
    },
  },
})
function shown(component: unknown, props: Record<string, unknown> = {}) {
  const made = mount(component as typeof TimeTab, {
    target,
    props: { focused: true, ...props } as never,
    intro: false,
  })
  close = () => void unmount(made)
  flushSync()
}
const at = (hours: number) => midnightOf(Date.now()) + hours * H
const block = (id: string, start: number, end: number | null, activity: string | null) => ({
  id,
  start,
  end,
  activity,
  tags: [],
  note: '',
  source: end === null ? ('timer' as const) : ('manual' as const),
  place: null,
  label: null,
  device: null,
})
const own = () =>
  time.spans
    .filter((one) => one.source === 'manual' || one.source === 'timer')
    .map((one) => [time.activity(one.activity)?.name ?? null, one.start, one.end])
const options = () => [...document.querySelectorAll<HTMLElement>('[data-time-activities] [role="option"]')]
const option = (name: string) => options().find((one) => one.textContent.includes(name))
function pressed(element: Element | null | undefined) {
  element?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  flushSync()
}
function typed(text: string) {
  const field = document.querySelector<HTMLInputElement>('[data-time-activities] input')
  if (!field) throw new Error('no field')
  field.value = text
  field.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
const button = (label: string) =>
  [...target.querySelectorAll('button')].find((one) => one.textContent.trim() === label) ?? null
describe('the time tracker as a tab', () => {
  test('the picker makes an activity that does not exist yet and starts it at once', () => {
    time.addActivity('Work')
    shown(TimeTab, { tab: tab() })
    pressed(target.querySelector('[data-time-now] [data-time-pick]'))
    typed('work')
    expect(document.querySelector('[data-time-create]')).toBeNull()
    typed('Lunch')
    expect(document.querySelector('[data-time-create]')?.textContent).toContain('Create "Lunch"')
    document
      .querySelector('[data-time-activities] input')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    flushSync()
    expect(time.activities.map((one) => one.name).sort()).toEqual(['Lunch', 'Work'])
    expect(time.running.map((one) => time.activity(one.activity)?.name)).toEqual(['Lunch'])
  })
  test('the name of an archived activity brings it back and starts it', () => {
    const work = time.addActivity('Work')
    time.changeActivity(work.id, { archived: true })
    shown(TimeTab, { tab: tab() })
    pressed(target.querySelector('[data-time-now] [data-time-pick]'))
    typed('work')
    pressed(document.querySelector('[data-time-create]'))
    expect(time.running.map((one) => one.activity)).toEqual([work.id])
    expect(time.activities.map((one) => [one.name, one.archived])).toEqual([['Work', false]])
  })
  test('a block gets another activity from its chip, is split, merged and deleted, and undo brings each back', () => {
    const work = time.addActivity('Work')
    time.addActivity('Rest')
    time.schedule([
      { kind: 'add', span: block('a', at(9), at(11), work.id) },
      { kind: 'add', span: block('b', at(12), at(13), work.id) },
    ])
    shown(TimeTab, { tab: tab() })
    pressed(target.querySelector('[data-time-block="a"] [data-time-chip]'))
    pressed(option('Rest'))
    expect(own()[0]).toEqual(['Rest', at(9), at(11)])
    pressed(target.querySelector('[data-time-block="a"] .body'))
    expect(target.querySelector('[data-time-editor]')).not.toBeNull()
    expect(target.querySelector('[data-time-editor] .clocks [aria-label="Close"]')).toBeNull()
    expect(target.querySelector('[data-time-editor] > [aria-label="Close"]')).not.toBeNull()
    pressed(button('Split'))
    expect(own()).toEqual([
      ['Rest', at(9), at(10)],
      ['Rest', at(10), at(11)],
      ['Work', at(12), at(13)],
    ])
    pressed(button('Merge with next'))
    expect(own()).toEqual([
      ['Rest', at(9), at(10)],
      ['Rest', at(10), at(13)],
    ])
    expect(undoToast.kind).toBe('moved')
    target
      .querySelector('[data-time-tab]')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true }))
    flushSync()
    expect(own()).toHaveLength(3)
    pressed(target.querySelector('[data-time-block="b"] .body'))
    target
      .querySelector('[data-time-block="b"] .body')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    flushSync()
    expect(own()).toHaveLength(2)
    expect(undoToast.kind).toBe('deleted')
    time.start(work.id, at(14))
    expect(undoToast.kind).toBeNull()
  })
  test('Undo after Stop, whose button took the focus with it, takes the stop back only in the tab in front', () => {
    const pressedZ = (on: Element) => {
      on.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true }))
      flushSync()
    }
    const work = time.addActivity('Work')
    const stopped = (focused: boolean) => {
      time.start(work.id, at(14))
      shown(TimeTab, { tab: tab(), focused })
      const stop = target.querySelector<HTMLElement>('[aria-label="Stop timer"]')
      stop?.focus()
      pressed(stop)
      expect(time.running).toEqual([])
      expect(document.activeElement).toBe(document.body)
    }
    stopped(false)
    pressedZ(document.body)
    expect(time.running).toEqual([])
    close?.()
    stopped(true)
    const elsewhere = document.body.appendChild(document.createElement('button'))
    pressedZ(elsewhere)
    elsewhere.remove()
    expect(time.running).toEqual([])
    pressedZ(document.body)
    expect(time.running.map((one) => one.start)).toEqual([at(14)])
  })
  test('a gap the computer was used in is a Not set row as long as the gap, one pick fills it, and Untracked counts it or leaves it out', async () => {
    const work = time.addActivity('Work')
    time.schedule([{ kind: 'add', span: block('a', at(9), at(10), work.id) }])
    time.keepMinutes(
      Array.from({ length: 30 }, (_, index) => ({
        at: at(12) + index * M,
        active: 40,
        samples: 12,
        lid: null,
        locked: false,
      })),
    )
    shown(TimeTab, { tab: tab() })
    await vi.waitFor(() => {
      flushSync()
      expect(target.querySelector('[data-time-unset]')).not.toBeNull()
    })
    const bare = (text: string | undefined) => (text ?? '').replace(/\s+/g, '')
    const centre = () => bare(target.querySelector('[data-time-pie] figcaption')?.textContent)
    expect(centre()).toBe(bare(`${length(6 * H)}${length(H)} tracked`))
    expect(bare(target.querySelector('[data-time-unset] .long')?.textContent)).toBe(bare(length(5 * H)))
    expect(target.querySelector('[data-slice=""]')).not.toBeNull()
    pressed(target.querySelector('[data-time-untracked]'))
    expect(target.querySelector('[data-time-unset]')).toBeNull()
    expect(target.querySelector('[data-slice=""]')).toBeNull()
    expect(centre()).toBe(bare(`${length(H)}tracked`))
    expect(JSON.parse(written)).toMatchObject({ untracked: false })
    pressed(target.querySelector('[data-time-untracked]'))
    pressed(target.querySelector('[data-time-unset] button'))
    pressed(option('Work'))
    expect(own()).toEqual([
      ['Work', at(9), at(10)],
      ['Work', at(10), at(15)],
    ])
  })
})
test('blocks pick like todos: Ctrl adds one, Shift takes a run, and Delete takes them all in one step', async () => {
  const work = time.addActivity('Work')
  time.schedule([
    { kind: 'add', span: block('a', at(8), at(9), work.id) },
    { kind: 'add', span: block('b', at(9), at(10), work.id) },
    { kind: 'add', span: block('c', at(10), at(11), work.id) },
  ])
  shown(TimeTab, { tab: tab() })
  const body = (id: string) => target.querySelector(`[data-time-block="${id}"] .body`)
  const click = (id: string, change: MouseEventInit = {}) => {
    body(id)?.dispatchEvent(new MouseEvent('click', { bubbles: true, ...change }))
    flushSync()
  }
  const on = () =>
    [...target.querySelectorAll('[data-time-block].on')].map((one) => one.getAttribute('data-time-block'))
  click('a')
  expect(on()).toEqual(['a'])
  expect(target.querySelector('[data-time-editor]')).not.toBeNull()
  click('c', { ctrlKey: true })
  expect(on()).toEqual(['a', 'c'])
  await vi.waitFor(() => expect(target.querySelector('[data-time-editor]')).toBeNull())
  const deletedOn = (id: string, left: number, then: string | null) => {
    target.querySelector<HTMLElement>(`[data-time-block="${id}"] .body`)?.focus()
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    flushSync()
    expect(own()).toHaveLength(left)
    expect(body(id)).toBeNull()
    expect(document.activeElement).toBe(then === null ? document.body : body(then))
    target
      .querySelector('[data-time-tab]')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true }))
    flushSync()
    expect(own()).toHaveLength(3)
  }
  click('a')
  const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  expect(target.querySelector('[data-time-add]')?.dispatchEvent(enter)).toBe(true)
  deletedOn('b', 2, 'c')
  click('a')
  deletedOn('c', 2, 'b')
  click('a')
  click('c', { shiftKey: true })
  expect(on()).toEqual(['a', 'b', 'c'])
  deletedOn('c', 0, null)
})
test('a block that is split keeps the keyboard where it was in its editor', () => {
  const work = time.addActivity('Work')
  time.schedule([{ kind: 'add', span: block('a', at(8), at(9), work.id) }])
  shown(TimeTab, { tab: tab() })
  pressed(target.querySelector('[data-time-block="a"] .body'))
  const split = [...target.querySelectorAll<HTMLElement>('[data-time-editor] button')].find((one) =>
    one.textContent.includes('Split'),
  )
  split?.focus()
  pressed(split)
  expect(own()).toHaveLength(2)
  expect(document.activeElement).toBe(split)
})
test('the picker’s button closes the picker when pressed again', async () => {
  time.addActivity('Work')
  shown(TimeTab, { tab: tab() })
  const pick = target.querySelector('[data-time-now] [data-time-pick]')
  pressed(pick)
  expect(document.querySelector('[data-time-activities]')).not.toBeNull()
  pressed(pick)
  await vi.waitFor(() => expect(document.querySelector('[data-time-activities]')).toBeNull())
})
test('the breakdown and the timeline show Spaces, Websites, Tabs, then Apps, and Spaces is picked first', () => {
  shown(TimeTab, { tab: tab() })
  const order = ['space', 'site', 'tab', 'app']
  const switcher = [...target.querySelectorAll('[data-time-places] [role="radio"]')]
  expect(switcher.map((one) => one.textContent.trim())).toEqual(['Spaces', 'Websites', 'Tabs', 'Apps'])
  expect(switcher[0]?.getAttribute('aria-checked')).toBe('true')
  expect([...target.querySelectorAll<HTMLElement>('[data-time-lane]')].map((one) => one.dataset.timeLane)).toEqual(
    order,
  )
  pressed(target.querySelector('[data-time-timeline-open]'))
  const lanes = [...document.querySelectorAll<HTMLElement>('[data-time-timeline] [data-lane]')]
  expect(lanes.map((one) => one.dataset.lane)).toEqual([...order, 'active'])
})
test('a slice and its row light each other, and the pie’s centre tells that activity until the pointer leaves or a press lands elsewhere', () => {
  const work = time.addActivity('Work')
  const uni = time.addActivity('Uni')
  time.schedule([
    { kind: 'add', span: block('a', at(9), at(11), work.id) },
    { kind: 'add', span: block('b', at(12), at(13), uni.id) },
  ])
  shown(TimeTab, { tab: tab() })
  const centre = () => target.querySelector('[data-time-pie] figcaption')?.textContent.replace(/\s+/g, '')
  const arc = (id: string) => target.querySelector(`[data-arc="${id}"]`)
  const row = (id: string) => target.querySelector(`[data-slice="${id}"]`)
  const fire = (element: Element | null, type: string) => {
    element?.dispatchEvent(new MouseEvent(type, { bubbles: type === 'click' }))
    flushSync()
  }
  expect(centre()).toBe(`${length(3 * H)}tracked`.replace(/\s+/g, ''))
  fire(row(uni.id), 'mouseenter')
  expect(centre()).toBe(`${length(H)}Uni`.replace(/\s+/g, ''))
  expect(arc(uni.id)?.classList.contains('lit')).toBe(true)
  expect(arc(work.id)?.classList.contains('dim')).toBe(true)
  fire(row(uni.id), 'mouseleave')
  expect(centre()).toBe(`${length(3 * H)}tracked`.replace(/\s+/g, ''))
  expect(arc(work.id)?.classList.contains('dim')).toBe(false)
  fire(arc(work.id), 'mouseenter')
  expect(row(work.id)?.classList.contains('is-on')).toBe(true)
  expect(row(uni.id)?.classList.contains('dim')).toBe(true)
  fire(arc(work.id), 'mouseleave')
  fire(arc(work.id), 'click')
  expect(centre()).toBe(`${length(2 * H)}Work`.replace(/\s+/g, ''))
  overlays.pressed({ target: document.body })
  flushSync()
  expect(centre()).toBe(`${length(3 * H)}tracked`.replace(/\s+/g, ''))
})
describe('the time tracker beside the notes', () => {
  const field = () => target.querySelector<HTMLInputElement>('[data-time-start] input')
  const startRows = () =>
    [...target.querySelectorAll('[data-time-start] [role="option"]')].map((one) => one.textContent.trim())
  function typedHere(text: string) {
    const input = field()
    if (!input) throw new Error('no field')
    input.value = text
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
  }
  test('has Open, and with nothing running a search over the first five activities in the order given, one click starting it', () => {
    const made = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((name) => time.addActivity(name))
    time.schedule(
      made.map((one, index) => ({ kind: 'add', span: block(one.id, at(index + 1), at(index + 1.5), one.id) })),
    )
    shown(TimePanel)
    expect(button('Open')?.classList.contains('orden-chip')).toBe(true)
    expect(target.querySelector('[data-time-current]')).toBeNull()
    time.moveActivity(made[6]?.id ?? '', 0)
    flushSync()
    expect(startRows()).toEqual(['G', 'A', 'B', 'C', 'D'])
    pressed([...target.querySelectorAll('[data-time-start] [role="option"]')][2])
    expect(time.running.map((one) => time.activity(one.activity)?.name)).toEqual(['B'])
    expect(field()).toBeNull()
  })
  test('the search finds any activity or makes a new one and starts it', () => {
    for (const name of ['Work', 'Walk', 'Read']) time.addActivity(name)
    shown(TimePanel)
    typedHere('w')
    expect(startRows().filter((one) => !one.includes('Create'))).toEqual(['Work', 'Walk'])
    typedHere('Lunch')
    expect(target.querySelector('[data-time-start] [data-time-create]')?.textContent).toContain('Create "Lunch"')
    field()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    flushSync()
    expect(time.running.map((one) => time.activity(one.activity)?.name)).toEqual(['Lunch'])
  })
  test('a running activity shows its name, colour, time since it began and a stop, in place of the search', () => {
    const work = time.addActivity('Work', 'teal')
    time.start(work.id, at(14))
    shown(TimePanel)
    const card = target.querySelector<HTMLElement>('[data-time-current]')
    expect(card?.textContent).toContain('Work')
    expect(card?.textContent).toContain('1:00:00')
    const block = target.querySelector(`[data-time-block="${time.running[0]?.id ?? ''}"]`)
    expect(block?.textContent).toContain('1:00:00')
    expect(card?.style.getPropertyValue('--tint')).not.toBe('')
    expect(field()).toBeNull()
    pressed(card?.querySelector('[data-time-stop]'))
    expect(time.running).toEqual([])
    expect(field()).not.toBeNull()
  })
  test('today’s schedule shows each block with its time, chip and length, and a Not set gap is filled from it', () => {
    const work = time.addActivity('Work')
    time.addActivity('Rest')
    time.schedule([
      { kind: 'add', span: block('a', at(9), at(11), work.id) },
      { kind: 'add', span: block('b', at(12), at(13), work.id) },
    ])
    time.keepMinutes(
      Array.from({ length: 60 }, (_, index) => ({
        at: at(11) + index * M,
        active: 30,
        samples: 12,
        lid: true,
        locked: false,
      })),
    )
    shown(TimePanel)
    expect(target.querySelector('[data-time-today]')).toBeNull()
    const blocks = [...target.querySelectorAll('[data-time-block]')]
    expect(blocks.map((one) => one.querySelector('[data-time-chip]')?.textContent.trim())).toEqual(['Work', 'Work'])
    expect(blocks[0]?.textContent).toContain(length(2 * H))
    expect(target.querySelector('section[aria-label="Today"] .orden-section')?.textContent).toContain(length(3 * H))
    return vi.waitFor(() => {
      flushSync()
      const unset = target.querySelector('[data-time-unset]')
      expect(unset?.textContent).toContain('Choose activity')
      pressed(unset?.querySelector('button'))
      pressed(option('Rest'))
      expect(own().find((one) => one[0] === 'Rest')).toEqual(['Rest', at(11), at(12)])
    })
  })
  test('on a phone the sheet takes the activity picked for the + that ends the day and for a block’s chip', async () => {
    vi.setSystemTime(new Date(2026, 4, 13, 23, 31))
    const walk = time.addActivity('Walk')
    const rest = time.addActivity('Rest')
    time.schedule([{ kind: 'add', span: block('a', at(22.5), at(23.5), rest.id) }])
    const props = { from: at(0), to: at(24), now: Date.now(), minutes: [], untracked: true, single: true, phone: true }
    shown(Blocks, { ...props, onmanage: () => undefined })
    const sheet = () => [...document.querySelectorAll<HTMLElement>('[data-track-sheet] [role="option"]')]
    pressed(target.querySelector('[data-time-add]'))
    pressed(sheet().find((one) => one.textContent.includes('Walk')))
    expect(own()).toContainEqual(['Walk', at(23.5), at(24)])
    await vi.waitFor(() => expect(sheet()).toEqual([]))
    pressed(target.querySelector('[data-time-block="a"] [data-time-chip]'))
    pressed(sheet().find((one) => one.textContent.includes('Walk')))
    expect(time.span('a')?.activity).toBe(walk.id)
  })
  describe('with the presses the app hands its layers', () => {
    afterEach(() => {
      while (overlays.escape());
    })
    function pointed(element: Element | null | undefined) {
      element?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
      element?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
      flushSync()
    }
    test('an activity picked by a click from a block’s chip or the dashed block is taken, not dropped', async () => {
      const work = time.addActivity('Work')
      time.addActivity('Rest')
      time.schedule([
        { kind: 'add', span: block('a', at(9), at(10), work.id) },
        { kind: 'add', span: block('b', at(11), at(12), null) },
      ])
      shown(TimePanel)
      pointed(target.querySelector('[data-time-block="b"] [data-time-chip]'))
      expect(options().length).toBeGreaterThan(0)
      pointed(option('Rest')?.querySelector('span'))
      expect(time.span('b')?.activity).toBe(time.activities.find((one) => one.name === 'Rest')?.id)
      await vi.waitFor(() => expect(options()).toEqual([]))
      pointed(target.querySelector('[data-time-add]'))
      pointed(option('Work'))
      expect(own().filter((one) => one[0] === 'Work')).toHaveLength(2)
    })
  })
})
test('Timeline turns the tab into the day’s timeline in place and back, and stays chosen', () => {
  shown(TimeTab, { tab: tab() })
  const toggle = target.querySelector('[data-time-timeline-open]')
  expect(toggle?.getAttribute('aria-pressed')).toBe('false')
  pressed(toggle)
  expect(toggle?.getAttribute('aria-pressed')).toBe('true')
  const view = target.querySelector('[data-time-timeline]')
  expect(view).not.toBeNull()
  expect(view?.closest('[role="dialog"]')).toBeNull()
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  expect(target.querySelector('[data-time-summary]')).toBeNull()
  expect(target.querySelector('[data-time-range] [role="radiogroup"]')).toBeNull()
  expect(JSON.parse(written)).toMatchObject({ timeline: true })
  const kept = written
  close?.()
  target.replaceChildren()
  shown(TimeTab, { tab: tab(kept) })
  expect(target.querySelector('[data-time-timeline]')).not.toBeNull()
  pressed(target.querySelector('[data-time-timeline-open]'))
  expect(target.querySelector('[data-time-timeline]')).toBeNull()
  expect(target.querySelector('[data-time-summary]')).not.toBeNull()
})
test('the timeline of a day shows the part of a block that began the day before', () => {
  time.schedule([{ kind: 'add', span: block('late', at(-2), at(1), time.addActivity('Work').id) }])
  shown(TimeTab, { tab: tab() })
  pressed(target.querySelector('[data-time-timeline-open]'))
  expect(target.querySelector<HTMLElement>('[data-time-schedule] .block')?.style.left).toBe('0%')
})
test.each(['Asia/Kolkata', 'Europe/Zurich'])('the hours above the timeline stand at full hours in %s', (zone) => {
  vi.stubEnv('TZ', zone)
  vi.setSystemTime(new Date(2026, 4, 13, 15, 0))
  shown(TimeTab, { tab: tab() })
  pressed(target.querySelector('[data-time-timeline-open]'))
  const marks = [...target.querySelectorAll<HTMLElement>('[data-time-timeline] .track > .axis span')]
  vi.unstubAllEnvs()
  expect(marks.map((one) => one.style.left)).toEqual(['40%'])
})
describe('the activities editor', () => {
  async function editor() {
    shown(TimeTab, { tab: tab() })
    const { managing } = await import('./manage.svelte')
    pressed(target.querySelector('[data-time-now] [data-time-pick]'))
    pressed(document.querySelector('[data-time-activities] .manage'))
    expect(managing.by).not.toBeNull()
    return document.querySelector<HTMLElement>('[role="dialog"][aria-label="Activities"]')
  }
  const names = () =>
    [...document.querySelectorAll<HTMLInputElement>('[data-time-sheet] [data-activity] input')].map((one) => one.value)
  test('adds from the field on top, renames in place and changes the colour from the swatches', async () => {
    time.addActivity('Work', 'blue')
    const sheet = await editor()
    const add = sheet?.querySelector<HTMLInputElement>('[data-activity-add]')
    if (!add) throw new Error('no field')
    add.value = 'Sport'
    add.dispatchEvent(new Event('input', { bubbles: true }))
    add.form?.requestSubmit()
    flushSync()
    expect(names()).toEqual(['Work', 'Sport'])
    expect(add.value).toBe('')
    const name = sheet?.querySelector<HTMLInputElement>('[data-activity] input[aria-label="Name"]')
    if (!name) throw new Error('no name')
    name.value = 'Deep work'
    name.dispatchEvent(new Event('change', { bubbles: true }))
    expect(time.activities.map((one) => one.name)).toEqual(['Deep work', 'Sport'])
    const work = time.activities[0]
    pressed(sheet?.querySelector('[data-activity-colour]'))
    pressed(document.querySelector('[aria-label="Colour"] button[aria-label="Green"]'))
    expect(time.activity(work?.id ?? null)?.tint).toBe('green')
  })
  test('an activity dragged down lands where the line showed, and past the last one too', async () => {
    for (const name of ['A', 'B', 'C', 'D']) time.addActivity(name)
    const sheet = await editor()
    const rows = () => [...(sheet?.querySelectorAll<HTMLElement>('[data-time-sheet] [data-activity]') ?? [])]
    const drag = (kind: string, on: EventTarget, y: number) => {
      const event = new Event(kind, { bubbles: true, cancelable: true })
      Object.defineProperties(event, {
        clientY: { value: y },
        dataTransfer: { value: { setData: () => undefined, dropEffect: 'none', effectAllowed: 'all' } },
      })
      on.dispatchEvent(event)
      flushSync()
    }
    const carry = (name: string, y: number) => {
      rows().forEach((row, at) => (row.getBoundingClientRect = () => new DOMRect(0, at * 40, 300, 40)))
      const from = rows()[names().indexOf(name)]
      if (!from) throw new Error(`no ${name}`)
      drag('dragstart', from, 0)
      drag('dragover', from, y)
      const line = rows().findIndex((one) => one.dataset.drop === 'before')
      drag('drop', from, y)
      return line
    }
    expect(carry('A', 2 * 40 + 10)).toBe(2)
    expect(names()).toEqual(['B', 'A', 'C', 'D'])
    expect(carry('B', 4 * 40 + 10)).toBe(-1)
    expect(names()).toEqual(['A', 'C', 'D', 'B'])
  })
  test('Alt and an arrow move an activity, and an archived one goes under Archived until it is brought back', async () => {
    for (const name of ['A', 'B', 'C']) time.addActivity(name)
    const sheet = await editor()
    const nameOf = (label: string) =>
      [...(sheet?.querySelectorAll<HTMLInputElement>('[data-activity] input[aria-label="Name"]') ?? [])].find(
        (one) => one.value === label,
      )
    nameOf('A')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }))
    flushSync()
    expect(names()).toEqual(['B', 'A', 'C'])
    time.changeActivity(time.activities.find((one) => one.name === 'C')?.id ?? '', { archived: true })
    flushSync()
    expect(names()).toEqual(['B', 'A'])
    const fold = sheet?.querySelector('[data-activity-archived]')
    expect(fold?.textContent).toContain('1')
    pressed(fold)
    pressed(button('Unarchive'))
    expect(names()).toEqual(['B', 'A', 'C'])
  })
})
test('Show percent turns every number in the summary into a share and back, and stays chosen', async () => {
  const { percent, PERCENT } = await import('./percent.svelte')
  percent.set(false)
  const work = time.addActivity('Work')
  const eat = time.addActivity('Eat')
  time.schedule([
    { kind: 'add', span: block('a', at(9), at(12), work.id) },
    { kind: 'add', span: block('b', at(12), at(13), eat.id) },
  ])
  time.addSpan({ start: at(9), end: at(10), source: 'app', place: 'Code', label: 'Code' })
  time.addSpan({ start: at(10), end: at(13), source: 'app', place: 'orden', label: 'orden' })
  shown(TimeTab, { tab: tab() })
  const values = () => [
    ...[...target.querySelectorAll('[data-slice] [data-time-value]')].map((one) => one.textContent.trim()),
    ...[...target.querySelectorAll('[data-time-lane="app"] [data-time-spent]')].map((one) => one.textContent.trim()),
  ]
  const chip = target.querySelector('[data-time-percent]')
  expect(chip?.classList.contains('orden-chip')).toBe(true)
  expect(chip?.getAttribute('aria-pressed')).toBe('false')
  expect(values()).toEqual([length(3 * H), length(H), length(3 * H), length(H)])
  pressed(chip)
  expect(chip?.getAttribute('aria-pressed')).toBe('true')
  expect(values()).toEqual(['75%', '25%', '75%', '25%'])
  expect(localStorage.getItem(PERCENT)).toBe('true')
  pressed(chip)
  expect(values()).toEqual([length(3 * H), length(H), length(3 * H), length(H)])
  expect(localStorage.getItem(PERCENT)).toBe('false')
})
test('the range, the day shown and Untracked come back as they were left when the tab is drawn again', () => {
  shown(TimeTab, { tab: tab() })
  const radio = (label: string) =>
    [...target.querySelectorAll('[data-time-range] [role="radio"]')].find((one) => one.textContent.trim() === label)
  pressed(radio('Week'))
  pressed(target.querySelector('[aria-label="Previous"]'))
  pressed(target.querySelector('[data-time-untracked]'))
  const title = () => target.querySelector('[data-time-range] .title')?.textContent.trim()
  const left = title()
  const kept = written
  expect(JSON.parse(kept)).toMatchObject({ range: 'week', untracked: false })
  expect(JSON.parse(kept).day).toBeTypeOf('number')
  close?.()
  target.replaceChildren()
  shown(TimeTab, { tab: tab(kept) })
  expect(radio('Week')?.getAttribute('aria-checked')).toBe('true')
  expect(title()).toBe(left)
  expect(target.querySelector('[data-time-untracked]')?.getAttribute('aria-pressed')).toBe('false')
})
test('Year sits between Month and Custom and covers the year, and only a single day shows the schedule', () => {
  const work = time.addActivity('Work')
  time.schedule([
    { kind: 'add', span: block('a', at(9), at(10), work.id) },
    { kind: 'add', span: block('y', at(-15), at(-13), work.id) },
  ])
  shown(TimeTab, { tab: tab() })
  const centre = () => target.querySelector('[data-time-pie] figcaption strong')?.textContent
  expect(centre()).toBe(length(H))
  const radios = () => [...target.querySelectorAll('[data-time-range] [role="radio"]')]
  expect(radios().map((one) => one.textContent.trim())).toEqual(['Day', 'Week', 'Month', 'Year', 'Custom'])
  const schedule = () => target.querySelector('[data-time-blocks]')
  expect(schedule()).not.toBeNull()
  for (const label of ['Week', 'Month', 'Year']) {
    pressed(radios().find((one) => one.textContent.trim() === label))
    expect(schedule()).toBeNull()
    expect(centre()).toBe(length(3 * H))
    expect(target.querySelector('[data-time-places]')).not.toBeNull()
  }
  const title = () => target.querySelector('[data-time-range] .title')?.textContent.trim()
  expect(title()).toBe(String(new Date().getFullYear()))
  pressed(target.querySelector('[aria-label="Previous"]'))
  expect(title()).toBe(String(new Date().getFullYear() - 1))
  pressed(radios().find((one) => one.textContent.trim() === 'Day'))
  expect(schedule()).not.toBeNull()
})
test('the device card sums what this computer said of itself, and stays away when it said nothing', async () => {
  shown(TimeTab, { tab: tab() })
  await new Promise((done) => setTimeout(done, 0))
  flushSync()
  expect(target.querySelector('[data-time-device-card]')).toBeNull()
  close?.()
  target.replaceChildren()
  time.keepMinutes(
    Array.from({ length: 30 }, (_, index) => ({
      at: at(9) + index * M,
      active: 30,
      samples: 12,
      lid: true,
      locked: false,
      battery: 0.9 - index * 0.01,
      ac: false,
      cpu: 0.25,
      memory: 0.5,
      online: true,
      boot: at(7),
    })),
  )
  shown(TimeTab, { tab: tab() })
  await vi.waitFor(() => {
    flushSync()
    expect(target.querySelector('[data-time-device-card]')).not.toBeNull()
  })
  const row = (name: string) =>
    target.querySelector(`[data-device-row="${name}"]`)?.textContent.replace(/\s+/g, ' ').trim()
  expect(row('Battery')).toContain('61%')
  expect(row('On battery')).toContain(length(30 * M))
  expect(row('CPU')).toBe('CPU 25%')
  expect(row('Memory')).toBe('Memory 50%')
})
test('Enter takes the activity that is lit though another came above it, and nothing once it is gone', () => {
  time.addActivity('Draw')
  const read = time.addActivity('Read')
  shown(TimeTab, { tab: tab() })
  pressed(target.querySelector('[data-time-now] [data-time-pick]'))
  const press = (key: string) => {
    document
      .querySelector('[data-time-activities] input')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    flushSync()
  }
  press('ArrowDown')
  const bake = time.addActivity('Bake')
  time.moveActivity(bake.id, 0)
  flushSync()
  expect(options()[0]?.textContent).toContain('Bake')
  expect(document.querySelector('[data-time-activities] .is-lit')?.textContent).toContain('Read')
  time.removeActivity(read.id)
  flushSync()
  press('Enter')
  expect(time.running).toEqual([])
  press('ArrowDown')
  press('Enter')
  expect(time.running.map((one) => one.activity)).toEqual([bake.id])
})
test('a day of Track is turned by a finger let go of alone, and is always the day its page is told', async () => {
  const told = new SvelteMap([['day', '2026-05-13']])
  const props = {
    now: Date.now(),
    onmanage: vi.fn(),
    onday: (day: string) => void told.set('day', day),
    get day() {
      return told.get('day') ?? ''
    },
  }
  const wide = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(400)
  const made = mount(Day, { target, props, intro: false })
  close = () => void unmount(made)
  flushSync()
  wide.mockRestore()
  const days = () => [told.get('day'), target.querySelector<HTMLElement>('[data-track-day]')?.dataset.trackDay]
  let on: Element | null = null
  const touch = (kind: string, x: number) => {
    if (kind === 'touchstart') on = target.querySelector('[data-track-day]')
    const event = new Event(kind, { bubbles: true, cancelable: true })
    on?.dispatchEvent(Object.assign(event, { touches: kind === 'touchend' ? [] : [{ clientX: x, clientY: 40 }] }))
    flushSync()
  }
  const drag = () => {
    touch('touchstart', 100)
    touch('touchmove', 140)
    touch('touchmove', 300)
  }
  const rests = () => vi.waitFor(() => expect(target.querySelector('.beside')).toBeNull())
  drag()
  touch('touchcancel', 300)
  await rests()
  expect(days()).toEqual(['2026-05-13', '2026-05-13'])
  drag()
  touch('touchend', 300)
  drag()
  expect(days()).toEqual(['2026-05-12', '2026-05-12'])
  touch('touchend', 300)
  await rests()
  expect(days()).toEqual(['2026-05-11', '2026-05-11'])
  for (const day of ['2026-05-12', '2026-05-13', '2026-05-12', '2026-05-13']) {
    told.set('day', day)
    flushSync()
  }
  touch('touchstart', 100)
  expect(days()).toEqual(['2026-05-13', '2026-05-13'])
  touch('touchend', 100)
  told.set('day', '2026-05-12')
  flushSync()
  told.set('day', '2026-05-13')
  flushSync()
  await rests()
  expect(days()).toEqual(['2026-05-13', '2026-05-13'])
})
test('a day that settles is taken from where it is drawn, and the days follow from there', async () => {
  const onday = vi.fn()
  const wide = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(400)
  const made = mount(Day, { target, props: { now: Date.now(), day: '2026-05-10', onday, onmanage: vi.fn() } })
  close = () => void unmount(made)
  flushSync()
  wide.mockRestore()
  const page = (day: string) => target.querySelector<HTMLElement>(`[data-track-day="${day}"]`)
  const on = page('2026-05-10')
  const track = on?.parentElement
  if (!on || !track) throw new Error('no day is drawn')
  const touch = (kind: string, ...xs: number[]) => {
    const touches = xs.map((clientX) => ({ identifier: 1, clientX, clientY: 40 }))
    on.dispatchEvent(Object.assign(new Event(kind, { bubbles: true, cancelable: true }), { touches }))
    flushSync()
  }
  touch('touchstart', 300)
  touch('touchmove', 260)
  touch('touchmove', 60)
  touch('touchend')
  const next = target.querySelector<HTMLElement>('.beside')
  expect([on.inert, next?.inert]).toEqual([true, false])
  let left = -150
  track.getBoundingClientRect = () => new DOMRect(left)
  track.getAnimations = () => [{ finish: () => (left = -400) } as unknown as Animation]
  touch('touchstart', 300)
  expect(onday).not.toHaveBeenCalled()
  touch('touchmove', 280)
  expect(track.style.transform).toBe('translateX(230px)')
  expect(onday).toHaveBeenLastCalledWith('2026-05-11')
  expect(page('2026-05-11')).toBe(next)
  touch('touchmove', 40)
  expect(on.isConnected).toBe(false)
  expect(track.style.transform).toBe('translateX(-10px)')
  touch('touchmove', 20)
  expect(track.style.transform).toBe('translateX(-30px)')
  touch('touchend')
})
