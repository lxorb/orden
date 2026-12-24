import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
vi.mock('../../platform/src/tauri', async (actual) => ({
  ...(await actual<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
}))
const opened = vi.hoisted(() => [] as unknown[])
vi.mock('../../explorer/src/api', () => ({
  openExplorer: () => {
    opened.push('explorer')
    return Promise.resolve()
  },
}))
const { EXPERIMENTAL_WORD, EXPLORER_WORD, hiddenKinds, kindsHere, KINDS_KEY } = await import('./gates.svelte')
const { setKind, setWord } = await import('./kind-choice')
const { kindOfLetter, offeredKinds } = await import('../../new-here/src/api')
const { kindsPane } = await import('../../settings/src/kinds-pane')
const { experimentalPane } = await import('../../settings/src/experimental-pane')
const { BY_ID } = await import('../../shortcuts/src/api')
await import('../../features')
const { viewport } = await import('../../ui-kit/src/viewport.svelte')
let was: 'phone' | 'tablet' | 'desktop'
beforeEach(() => {
  was = viewport.device
  viewport.device = 'desktop'
  localStorage.clear()
  opened.length = 0
  localStorage.setItem(KINDS_KEY, JSON.stringify([EXPERIMENTAL_WORD]))
  hiddenKinds.restore()
})
afterEach(() => {
  viewport.device = was
})
function field() {
  const found = experimentalPane()
    .groups.flatMap((group) => group.fields)
    .find((one) => one.key === 'experimental.explorer')
  if (found?.kind !== 'switch') throw new Error('no switch for the file explorer')
  return found
}
const offered = () => offeredKinds().map((one) => one.kind)
const lettered = () => kindOfLetter(offeredKinds(), { key: 'f' })?.kind ?? null
async function pressed() {
  BY_ID.get('app.explorer')?.run?.({ palette: () => undefined, fullscreen: () => undefined })
  await vi.dynamicImportSettled()
  await new Promise((done) => setTimeout(done))
  return opened.length > 0
}
describe('the file explorer, under Experimental', () => {
  test('is not there until it is turned on, and not among the note types', async () => {
    expect(kindsHere()).not.toContain('explorer')
    expect(hiddenKinds.offers('explorer')).toBe(false)
    expect(offered()).not.toContain('explorer')
    expect(offered()).toContain('note')
    expect(lettered()).toBeNull()
    expect(await pressed()).toBe(false)
    setWord(EXPLORER_WORD, true)
    expect(
      kindsPane()
        .groups.flatMap((group) => group.fields)
        .map((one) => one.key),
    ).not.toContain('kinds.explorer')
  })
  test('is offered once Settings turns it on, with its letter and its key', async () => {
    field().set(true)
    expect(field().get()).toBe(true)
    expect(offered()).toContain('explorer')
    expect(lettered()).toBe('explorer')
    expect(await pressed()).toBe(true)
  })
  test('keeps what else the reader chose when it is turned on and off', () => {
    localStorage.setItem(KINDS_KEY, JSON.stringify([EXPERIMENTAL_WORD, 'canvas']))
    hiddenKinds.restore()
    field().set(true)
    expect(hiddenKinds.hidden).toEqual([EXPERIMENTAL_WORD, 'canvas', EXPLORER_WORD])
    expect(hiddenKinds.offers('canvas')).toBe(false)
    setKind('explorer', false)
    expect(hiddenKinds.offers('explorer')).toBe(true)
    field().set(false)
    expect(hiddenKinds.hidden).toEqual([EXPERIMENTAL_WORD, 'canvas'])
  })
})
