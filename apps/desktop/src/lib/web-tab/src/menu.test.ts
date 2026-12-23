import { expect, test } from 'vitest'

const { stepsTo, trailSteps, webRows, zoomed, ZOOMS } = await import('./menu')
const { Page } = await import('./pages.svelte')
function page(url: string | null) {
  const made = new Page()
  made.url = url
  return made
}
const actions = {
  newTab: () => undefined,
  newPrivate: () => undefined,
  history: () => undefined,
  clearData: () => undefined,
  bookmarks: () => undefined,
  zoom: () => undefined,
  fullScreen: () => undefined,
  print: () => undefined,
  find: () => undefined,
  settings: () => undefined,
}
function labels(url: string | null, zoom = 1): string[] {
  return webRows(page(url), zoom, actions).flatMap((one) => (one === null ? [] : [one.label]))
}
test('is Chromes own menu, in Chromes own order', () => {
  expect(labels('https://a.example/')).toEqual([
    'New tab',
    'New private tab',
    'History',
    'Essentials',
    'Delete browsing data…',
    'Zoom out',
    '100%',
    'Zoom in',
    'Full screen',
    'Print…',
    'Find',
    'Copy link',
    'Settings',
  ])
})
test('the middle zoom row says how large the page is being drawn', () => {
  expect(labels('https://a.example/', 1.5)).toContain('150%')
  expect(labels('https://a.example/', 0.67)).toContain('67%')
})
test('a tab with nowhere to go has no rows about a page', () => {
  const rows = webRows(page(null), 1, actions).filter((one) => one !== null)
  const off = rows.filter((one) => one.disabled).map((one) => one.label)
  expect(off).toContain('Print…')
  expect(off).toContain('Find')
  expect(off).toContain('Copy link')
  expect(rows.find((one) => one.label === 'New tab')?.disabled).toBe(undefined)
})
test('the zoom rows keep the menu open and nothing else does', () => {
  const kept = webRows(page('https://a.example/'), 1, actions)
    .filter((one) => one !== null)
    .filter((one) => one.keep)
    .map((one) => one.label)
  expect(kept).toEqual(['Zoom out', '100%', 'Zoom in'])
})
test('steps along the ladder a browser steps along, and stops at both ends', () => {
  expect(zoomed(1, true)).toBe(1.1)
  expect(zoomed(1, false)).toBe(0.9)
  expect(zoomed(0.67, true)).toBe(0.75)
  expect(zoomed(ZOOMS[0]!, false)).toBe(ZOOMS[0])
  expect(zoomed(ZOOMS[ZOOMS.length - 1]!, true)).toBe(ZOOMS[ZOOMS.length - 1])
  expect(zoomed(1.13, true)).toBe(1.25)
  expect(zoomed(1.13, false)).toBe(1.1)
})
test('ends the two ends of the ladder where a browser ends them', () => {
  expect(ZOOMS[0]).toBe(0.25)
  expect(ZOOMS.at(-1)).toBe(5)
  expect(ZOOMS).toContain(1)
})
test('lists the pages behind and ahead, the nearest first, and how far each is', () => {
  const urls = ['a', 'b', 'c', 'd']
  expect(trailSteps(urls, 2, false)).toEqual([
    { url: 'b', by: 1 },
    { url: 'a', by: 2 },
  ])
  expect(trailSteps(urls, 2, true)).toEqual([{ url: 'd', by: 1 }])
  expect(trailSteps(urls, 0, false)).toEqual([])
  expect(trailSteps([], 0, true)).toEqual([])
})
test('a row is walked to from where the tab stands now, to its own address or nowhere', () => {
  expect(stepsTo(['a', 'b', 'c', 'd'], 3, 'b', 1)).toBe(-2)
  expect(stepsTo(['a', 'b', 'c'], 0, 'b', 1)).toBe(1)
  expect(stepsTo(['b', 'a', 'b', 'c'], 3, 'b', 1)).toBe(-3)
  expect(stepsTo(['b', 'a', 'b', 'c'], 3, 'b', 2)).toBe(-1)
  expect(stepsTo(['a', 'x'], 1, 'b', 1)).toBe(0)
})
test('stops at a dozen rows however long the reading was', () => {
  const urls = Array.from({ length: 40 }, (_unused, index) => String(index))
  const back = trailSteps(urls, 39, false)
  expect(back).toHaveLength(12)
  expect(back[11]).toEqual({ url: '27', by: 12 })
})
test('on the History page nothing about a site is offered', () => {
  const rows = webRows(page('orden://history'), 1, actions).flatMap((one) => (one === null ? [] : [one]))
  const named = (label: string) => rows.find((one) => one.label === label)
  expect(named('Print…')?.disabled).toBe(true)
  expect(named('History')?.disabled).toBeFalsy()
})
test('offers neither Save as a note nor Open in the browser (#1947)', () => {
  expect(labels('https://a.example/')).not.toContain('Save as a note')
  expect(labels('https://a.example/')).not.toContain('Open in the browser')
})
test('a page saved in a space is locked and unlocked from the menu, a page not saved has no such row (#1947)', () => {
  let ran = 0
  const run = () => (ran += 1)
  const rowsOf = (lock: { locked: boolean; run: () => void } | undefined) =>
    webRows(page('https://a.example/'), 1, { ...actions, lock }).flatMap((one) => (one === null ? [] : [one]))
  const open = rowsOf({ locked: false, run })
  expect(open.map((one) => one.label)).toContain('Lock page')
  expect(open.map((one) => one.label)).not.toContain('Unlock page')
  open.find((one) => one.label === 'Lock page')?.run()
  const shut = rowsOf({ locked: true, run })
  expect(shut.map((one) => one.label)).toContain('Unlock page')
  shut.find((one) => one.label === 'Unlock page')?.run()
  expect(ran).toBe(2)
  const lockRow = open.find((one) => one.label === 'Lock page')
  const unlockRow = shut.find((one) => one.label === 'Unlock page')
  expect(lockRow?.keep).toBe(true)
  expect(unlockRow?.keep).toBe(true)
  expect(open.findIndex((one) => one.label === 'Lock page')).toBe(shut.findIndex((one) => one.label === 'Unlock page'))
  expect(lockRow?.icon).not.toBe(unlockRow?.icon)
  const loose = rowsOf(undefined).map((one) => one.label)
  expect(loose).not.toContain('Lock page')
  expect(loose).not.toContain('Unlock page')
})
test('a web tab’s menu offers no Share, since a web note is never shared', () => {
  const rows = webRows(page('https://a.example/'), 1, actions)
  expect(rows.some((one) => one?.label.startsWith('Share'))).toBe(false)
})
