import 'fake-indexeddb/auto'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../../test/effects/settle'

const { loadTrackScreens, time } = await import('../api')
const { midnightOf } = await import('../../../platform/src/api')
const { prompt } = await import('../../../ui-kit/src/api')
const screens = await loadTrackScreens()
const H = 3_600_000
let target: HTMLElement
let close: (() => void) | undefined
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 4, 13, 15, 0))
  await time.opened({ owner: null, server: null, device: 'here' })
  time.stop()
  for (const one of time.spans) time.removeSpan(one.id)
  for (const one of time.activities) time.removeActivity(one.id)
  target = document.createElement('div')
  document.body.append(target)
})
afterEach(() => {
  prompt.dismiss()
  close?.()
  target.remove()
  vi.useRealTimers()
})
function shown(component: unknown, props: Record<string, unknown>) {
  const made = mount(component as typeof screens.Now, { target, props: props as never, intro: false })
  close = () => void unmount(made)
  flushSync()
}
const at = (hours: number) => midnightOf(Date.now()) + hours * H
const tiles = () => [...target.querySelectorAll<HTMLElement>('[data-track-tile]')].map((one) => one.dataset.trackTile)
describe('Now, the activities to start and nothing else', () => {
  test('has a tile for every activity, however many, and no strip of today or list of the latest blocks', () => {
    const names = Array.from({ length: 40 }, (_, at) => `Activity ${at + 1}`)
    const made = names.map((name) => time.addActivity(name))
    time.addSpan({ start: at(9), end: at(10), activity: made[0]?.id ?? null, source: 'manual' })
    time.start(made[1]?.id ?? '')
    shown(screens.Now, { now: Date.now(), onedit: () => undefined })
    expect(tiles()).toEqual(names)
    expect(target.querySelector('[data-track-today], [data-track-recent]')).toBeNull()
    expect(target.textContent).not.toMatch(/Today|Latest/)
  })
  test('+ adds a new activity by name, starts nothing and never picks one that is there', async () => {
    const reading = time.addActivity('Reading')
    shown(screens.Now, { now: Date.now(), onedit: () => undefined })
    target.querySelector<HTMLElement>('[data-track-add]')?.click()
    expect([prompt.open, prompt.mode, prompt.title]).toEqual([true, 'text', 'New activity'])
    prompt.value = 'Walk'
    prompt.submit()
    await settle()
    expect(tiles()).toEqual(['Reading', 'Walk'])
    target.querySelector<HTMLElement>('[data-track-add]')?.click()
    prompt.value = 'reading'
    prompt.submit()
    await settle()
    expect(time.activities.map((one) => one.name)).toEqual(['Reading', 'Walk'])
    expect(time.running).toEqual([])
    expect(time.activity(reading.id)?.archived).toBe(false)
  })
})
describe('Goals, every goal with how far it has come this day or week', () => {
  const meters = () =>
    [...target.querySelectorAll<HTMLElement>('[role=meter]')].map((one) => [
      one.getAttribute('aria-label'),
      Number(one.getAttribute('aria-valuenow')),
      Number(one.getAttribute('aria-valuemax')),
    ])
  test('lists the goals of today, then of this week, each against its activity’s time on the schedule, as Stats counts it', () => {
    const reading = time.addActivity('Reading')
    const walk = time.addActivity('Walk')
    time.setGoal(walk.id, 'week', 5 * H)
    time.setGoal(reading.id, 'day', 2 * H)
    time.addSpan({ start: at(-30), end: at(-27), activity: walk.id, source: 'manual' })
    time.addSpan({ start: at(9), end: at(10), activity: reading.id, source: 'manual' })
    time.addSpan({ start: at(9.5), end: at(10.5), activity: walk.id, source: 'manual' })
    shown(screens.Goals, { now: Date.now(), onmanage: () => undefined })
    expect([...target.querySelectorAll('h2')].map((one) => one.textContent.trim())).toEqual(['Today', 'This week'])
    expect(meters()).toEqual([
      ['Reading', H / 2, 2 * H],
      ['Walk', 4 * H, 5 * H],
    ])
  })
  test('with no goal, offers the page where goals are set', () => {
    time.addActivity('Reading')
    const managed = vi.fn()
    shown(screens.Goals, { now: Date.now(), onmanage: managed })
    expect(meters()).toEqual([])
    target.querySelector<HTMLElement>('[data-track-goals-manage]')?.click()
    expect(managed).toHaveBeenCalledOnce()
  })
})
