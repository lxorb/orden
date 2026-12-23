import type { PaperInches } from './frame'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const printed: string[] = []
const papers: string[] = []
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  fileBytes: () => Promise.resolve(new Uint8Array(3)),
}))
const { printSheet, sheetWith } = await import('./sheet')
const sheet = (html: string, page?: PaperInches) =>
  printSheet({ html, pictures: new Map(), missing: [], ...(page ? { page } : {}) })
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
    const resolve = (src: string) => Promise.resolve(`/space/${src}`)
    await printSheet(await sheetWith('<title>Trip</title><p>Trip</p><img src="pic.png">', resolve))
    expect(printed).toEqual(['<title>Trip</title><p>Trip</p><img src="data:image/png;base64,AAAA">'])
    expect(frames).not.toHaveBeenCalled()
  })
  test('a page with no pictures goes as it is', async () => {
    await sheet('<p>Trip</p>')
    expect(printed).toEqual(['<p>Trip</p>'])
    expect(papers).toEqual([''])
  })
  test('the paper chosen goes with it, so the print screen opens on it', async () => {
    await sheet('<p>Trip</p>', { width: 8.27, height: 11.69, margin: 0.5, landscape: true })
    expect(papers.map((one) => JSON.parse(one) as unknown)).toEqual([
      { width: 8.27, height: 11.69, margin: 0.5, landscape: true },
    ])
  })
})
