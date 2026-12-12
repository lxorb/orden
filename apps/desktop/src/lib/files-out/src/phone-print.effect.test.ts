import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const printed: string[] = []
const papers: string[] = []
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  invoke: (command: string) =>
    command === 'read_asset' ? Promise.resolve('data:image/png;base64,AAAA') : Promise.reject(new Error(command)),
}))
const { printWithPictures } = await import('./sheet')
beforeEach(() => {
  printed.length = 0
  papers.length = 0
  vi.stubGlobal('__ORDEN_SYSTEM__', {
    askForTheFrame: () =>
      setTimeout(() => (window as unknown as { __ordenFrame: (word: string) => void }).__ordenFrame('word'), 0),
    printOut: (said: string, html: string, paper: string) => {
      if (said !== 'word') return false
      printed.push(html)
      papers.push(paper)
      return true
    },
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})
describe('printing on a phone', () => {
  test('hands the whole page to the phone’s own print screen, pictures inside it', async () => {
    const frames = vi.spyOn(document.body, 'append')
    await printWithPictures('<title>Trip</title><p>Trip</p><img src="pic.png">', (src) =>
      Promise.resolve(`/space/${src}`),
    )
    expect(printed).toEqual(['<title>Trip</title><p>Trip</p><img src="data:image/png;base64,AAAA">'])
    expect(frames).not.toHaveBeenCalled()
  })
  test('a page with no pictures goes as it is', async () => {
    await printWithPictures('<p>Trip</p>', undefined)
    expect(printed).toEqual(['<p>Trip</p>'])
    expect(papers).toEqual([''])
  })
  test('the paper chosen goes with it, so the print screen opens on it', async () => {
    await printWithPictures('<p>Trip</p>', undefined, { width: 8.27, height: 11.69, margin: 0.5, landscape: true })
    expect(papers.map((one) => JSON.parse(one) as unknown)).toEqual([
      { width: 8.27, height: 11.69, margin: 0.5, landscape: true },
    ])
  })
})
