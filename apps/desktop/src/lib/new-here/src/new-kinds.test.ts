import { providePort } from '@orden/contracts'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
const online = { made: null as string[] | null }
const noting = (what: string) => () => {
  online.made?.push(what)
  return Promise.resolve()
}
providePort('terminal.making', {
  open: noting('terminal'),
  shells: () => Promise.resolve([]),
  warm: () => Promise.resolve(),
  pickHost: noting('remote'),
  online: noting('online'),
})
await import('../../web-tab/src/api')
const { newKinds } = await import('./new-kinds')
const { workspace } = await import('../../workspace/src/api')
const { viewport } = await import('../../ui-kit/src/viewport.svelte')
const { EXPERIMENTAL_WORD, hiddenKinds, PASS_WORD } = await import('../../gates/src/api')
let was: 'phone' | 'tablet' | 'desktop'
beforeEach(() => {
  was = viewport.device
  viewport.device = 'desktop'
  localStorage.clear()
  hiddenKinds.change(() => [EXPERIMENTAL_WORD, PASS_WORD])
})
afterEach(() => {
  viewport.device = was
  vi.restoreAllMocks()
})
function makers(): string[] {
  const made: string[] = []
  vi.spyOn(workspace, 'openBlank').mockImplementation(() => void made.push('note'))
  vi.spyOn(workspace, 'newCanvas').mockImplementation(async () => void made.push('canvas'))
  vi.spyOn(workspace, 'openPage').mockImplementation((url: string) => {
    made.push(`web ${url}`)
    return null
  })
  vi.spyOn(workspace, 'newPages').mockImplementation(async () => void made.push('pages'))
  online.made = made
  return made
}
describe('the kinds a new tab can be', () => {
  test('are the three, an online terminal and Pass, in the order a reader is offered them, and never a chat', () => {
    expect(newKinds().map((one) => one.kind)).toEqual(['note', 'canvas', 'pages', 'online', 'pass', 'web'])
  })
  test.each(['phone', 'tablet'] as const)('leave the website out on a %s', (device) => {
    viewport.device = device
    expect(newKinds().map((one) => one.kind)).toEqual(['note', 'canvas', 'pages', 'online', 'pass'])
  })
  test('make one each', async () => {
    const made = makers()
    for (const one of newKinds()) one.make()
    await vi.waitFor(() =>
      expect([...made].sort()).toEqual(['canvas', 'note', 'online', 'pages', 'web https://www.google.com/']),
    )
  })
  test('a web page opens the search engine this device chose', async () => {
    const made = makers()
    const { searchEngine } = await import('../../web-tab/src/search-engine.svelte')
    searchEngine.choose('duckduckgo')
    newKinds()
      .find((one) => one.kind === 'web')
      ?.make()
    await vi.waitFor(() => expect(made).toEqual(['web https://duckduckgo.com/']))
    searchEngine.choose('google')
  })
})
