import { EVERYWHERE, HERE } from '@orden/contracts'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { elapse, settle } from '../../../../test/effects/settle'

const held = vi.hoisted(() => ({
  drawn: [] as string[],
  read: [] as number[],
  opened: 0,
  closed: 0,
  release: [] as (() => void)[],
  views: [] as { width: number; height: number; offsetX: number; offsetY: number }[],
  cancelled: 0,
  page: Promise.resolve(),
  bytes: null as Promise<Uint8Array> | null,
  opening: Promise.resolve(),
}))
vi.mock('../../sync-client/src/api', () => ({ paperFromAccount: () => Promise.resolve(new Uint8Array([2])) }))
vi.mock('./document', () => {
  const openDocument = async () => {
    held.opened++
    await held.opening
    return {
      hash: 'hash',
      close: () => {
        held.closed++
        return Promise.resolve()
      },
      doc: {
        numPages: 1000,
        getPage: (number: number) =>
          held.page.then(() => ({
            getViewport: ({
              scale,
              offsetX = 0,
              offsetY = 0,
            }: {
              scale: number
              offsetX?: number
              offsetY?: number
            }) =>
              number === 999
                ? { width: 20 * scale, height: 90_000 * scale, offsetX, offsetY }
                : { width: 600 * scale, height: 800 * scale, offsetX, offsetY },
            render: ({
              canvas,
              viewport,
            }: {
              canvas: { width: number; height: number }
              viewport: { width: number; offsetX: number; offsetY: number }
            }) => {
              let fail: (why: Error) => void = () => undefined
              const promise = new Promise<void>((done, failed) => {
                fail = failed
                held.drawn.push(`${String(number)} at ${String(Math.round(viewport.width))}`)
                held.views.push({
                  width: canvas.width,
                  height: canvas.height,
                  offsetX: viewport.offsetX,
                  offsetY: viewport.offsetY,
                })
                held.release.push(done)
              })
              return {
                promise,
                cancel: () => {
                  held.cancelled++
                  fail(new Error('cancelled'))
                },
              }
            },
            cleanup: () => undefined,
            getTextContent: () => {
              held.read.push(number)
              return Promise.resolve({ items: [{ str: `Page ${String(number)}` }] })
            },
          })),
      },
    }
  }
  return { openBytes: openDocument, openDocument }
})
vi.mock('../../platform/src/api', async (importOriginal) => {
  const platform = await importOriginal<typeof import('../../platform/src/api')>()
  return { ...platform, fileBytes: (path: string) => held.bytes ?? platform.fileBytes(path) }
})
class Sheet {
  constructor(
    readonly width: number,
    readonly height: number,
  ) {}
  getContext() {
    return {}
  }
  transferToImageBitmap() {
    return { width: this.width, height: this.height, close: () => undefined }
  }
}
const gpu = vi.hoisted(() => ({ now: 0 }))
vi.mock('../../repaints/src/api', () => ({ repaints: gpu }))
const {
  closeUpOf,
  densityFor,
  holdPaper,
  PapersHeld,
  paperBytesOf,
  paperEdition,
  paperOf,
  paperPlaces,
  paperRewritten,
  papersCaughtUp,
  textsFrom,
  viewOf,
} = await import('./paper')
const AT = { file: 'Thick.pages.pdf', note: '/s/Thick.pages', root: '/s', card: false }
async function drawNext() {
  await settle()
  held.release.shift()?.()
  await settle()
}
let release: () => void = () => undefined
beforeEach(() => {
  release = holdPaper(AT)
  vi.stubGlobal('OffscreenCanvas', Sheet)
  held.drawn = []
  held.release = []
  held.views = []
})
afterEach(async () => {
  release()
  while (held.release.length) await drawNext()
  vi.unstubAllGlobals()
})
test('the bytes of a paper are given only where the reach holds it, and one that cannot be read is an error', async () => {
  held.bytes = Promise.resolve(new Uint8Array([1]))
  try {
    expect(await paperBytesOf(AT, () => false)).toBeNull()
    expect(await paperBytesOf(AT, EVERYWHERE)).toEqual(new Uint8Array([1]))
    held.bytes = Promise.reject(new Error('in use'))
    await expect(paperBytesOf({ ...AT, note: HERE }, EVERYWHERE)).rejects.toThrow('nowhere this space can read')
  } finally {
    held.bytes = null
  }
})
test('the paper of a notebook stands behind its pages only, never in place of a file a card names', async () => {
  const theirs = { file: 'Other.pdf', note: { shared: 'theirs', vault: false }, root: null }
  expect(await paperBytesOf({ ...theirs, card: false }, EVERYWHERE)).toEqual(new Uint8Array([2]))
  await expect(paperBytesOf({ ...theirs, card: true }, EVERYWHERE)).rejects.toThrow('nowhere this space can read')
  expect(paperPlaces({ ...AT, file: 'Other.pdf', card: true })).toEqual(['/s/Other.pdf'])
})
describe('the pages of a paper', () => {
  test('are drawn again once the GPU was lost, as the pictures kept of them are blank', async () => {
    const asked = () => paperOf(AT, 1, new AbortController().signal)
    const first = asked()
    await drawNext()
    const was = await first
    expect(await asked()).toBe(was)
    const edition = paperEdition(AT)
    gpu.now++
    expect(paperEdition(AT)).not.toBe(edition)
    const second = asked()
    await drawNext()
    expect(await second).not.toBe(was)
    expect(held.drawn).toEqual(['1 at 1600', '1 at 1600'])
  })
  test.each([
    ['InvalidPDFException', 0],
    ['AbortException', 1],
  ])('of a paper that failed with %s are asked for again: %i more reads until it is written', async (name, more) => {
    held.opening = Promise.reject(Object.assign(new Error('no paper'), { name }))
    const before = held.opened
    const asked = () => paperOf(AT, 1, new AbortController().signal)
    expect(await asked()).toBeNull()
    const once = held.opened - before
    expect(await asked()).toBeNull()
    expect(held.opened - before).toBe(once * (1 + more))
    held.opening = Promise.resolve()
    paperRewritten('/s/Thick.pages.pdf')
    const good = asked()
    await drawNext()
    expect(await good).not.toBeNull()
  })
  test('of a damaged paper are asked for again once its space is looked through, and no other space', async () => {
    held.opening = Promise.reject(Object.assign(new Error('no paper'), { name: 'InvalidPDFException' }))
    const asked = () => paperOf(AT, 1, new AbortController().signal)
    expect(await asked()).toBeNull()
    held.opening = Promise.resolve()
    const edition = paperEdition(AT)
    papersCaughtUp('/other')
    expect(paperEdition(AT)).toBe(edition)
    expect(await asked()).toBeNull()
    papersCaughtUp('/s')
    expect(paperEdition(AT)).toBeGreaterThan(edition)
    const good = asked()
    await drawNext()
    expect(await good).not.toBeNull()
  })
  test('are drawn one at a time, in the order they were asked for', async () => {
    const first = paperOf(AT, 1, new AbortController().signal)
    const second = paperOf(AT, 2, new AbortController().signal)
    await settle()
    expect(held.drawn).toEqual(['1 at 1600'])
    await drawNext()
    expect((await first)?.width).toBe(800)
    expect(held.drawn).toEqual(['1 at 1600', '2 at 1600'])
    await drawNext()
    expect((await second)?.width).toBe(800)
  })
  test('a page let go of before its turn is never drawn', async () => {
    void paperOf(AT, 1, new AbortController().signal)
    const leaving = new AbortController()
    const gone = paperOf(AT, 2, leaving.signal)
    void paperOf(AT, 3, new AbortController().signal)
    leaving.abort()
    expect(await gone).toBeNull()
    await drawNext()
    await drawNext()
    expect(held.drawn).toEqual(['1 at 1600', '3 at 1600'])
  })
  test('a page still wanted by another stays in line when one lets go', async () => {
    void paperOf(AT, 1, new AbortController().signal)
    const leaving = new AbortController()
    void paperOf(AT, 2, leaving.signal)
    const staying = paperOf(AT, 2, new AbortController().signal)
    leaving.abort()
    await drawNext()
    await drawNext()
    expect(held.drawn).toEqual(['1 at 1600', '2 at 1600'])
    expect(await staying).not.toBeNull()
  })
  test('a page let go of while it is drawn is stopped, and the next one is drawn at once', async () => {
    const leaving = new AbortController()
    const cancelled = held.cancelled
    const gone = paperOf(AT, 1, leaving.signal)
    void paperOf(AT, 2, new AbortController().signal)
    await settle()
    expect(held.drawn).toEqual(['1 at 1600'])
    leaving.abort()
    expect(await gone).toBeNull()
    await settle()
    expect(held.cancelled).toBe(cancelled + 1)
    expect(held.drawn).toEqual(['1 at 1600', '2 at 1600'])
    void paperOf(AT, 1, new AbortController().signal)
    held.release.shift()
    await drawNext()
    expect(held.drawn).toEqual(['1 at 1600', '2 at 1600', '1 at 1600'])
  })
  test('of a paper still on its way hold up no page of another', async () => {
    let arrive: () => void = () => undefined
    held.opening = new Promise((done) => (arrive = done))
    const slow = { file: 'Slow.pdf', note: '/s/Board.canvas', root: '/s', card: true }
    const late = paperOf(slow, 3, new AbortController().signal)
    held.opening = Promise.resolve()
    const drawn = paperOf(AT, 1, new AbortController().signal)
    await drawNext()
    expect(await drawn).not.toBeNull()
    arrive()
    await drawNext()
    expect(await late).not.toBeNull()
  })
  test('the pages the reader looks at go before the small ones of the page list', async () => {
    void paperOf(AT, 1, new AbortController().signal)
    void paperOf(AT, 7, new AbortController().signal, true, densityFor(0.2))
    void paperOf(AT, 2, new AbortController().signal)
    await drawNext()
    await drawNext()
    await drawNext()
    expect(held.drawn).toEqual(['1 at 1600', '2 at 1600', '7 at 400'])
  })
  test('far out, a page is drawn small; close up, sharp', () => {
    expect(densityFor(0.1)).toBeLessThan(densityFor(1))
    expect(densityFor(2)).toBe(densityFor(1))
  })
  test('zoomed in past twice its size, a page is drawn sharper still', () => {
    expect(densityFor(3)).toBeGreaterThan(densityFor(2))
    expect(densityFor(8)).toBe(densityFor(4))
  })
  test('sharp pages are kept only as many as fit in the memory a paper may hold', async () => {
    const sharp = densityFor(4)
    for (let number = 1; number <= 8; number++) void paperOf(AT, number, undefined, false, sharp)
    for (let number = 1; number <= 8; number++) await drawNext()
    const drawn = held.drawn.length
    void paperOf(AT, 8, undefined, false, sharp)
    await drawNext()
    expect(held.drawn.length).toBe(drawn)
    void paperOf(AT, 1, undefined, false, sharp)
    await drawNext()
    expect(held.drawn.length).toBe(drawn + 1)
  })
  test('a long strip of a page is drawn within what a canvas can hold', async () => {
    const asked = paperOf(AT, 999, new AbortController().signal, false, 4)
    await drawNext()
    const paper = await asked
    expect(paper?.height).toBe(Math.round((90_000 * 96) / 72))
    expect(held.views.at(-1)?.height).toBeGreaterThan(0)
    expect(held.views.at(-1)?.height).toBeLessThanOrEqual(16384)
  })
  test('the paper is read once for all its pages', async () => {
    const before = held.opened
    for (let number = 1; number <= 5; number++) void paperOf(AT, number, new AbortController().signal)
    for (let number = 1; number <= 5; number++) await drawNext()
    expect(held.opened - before).toBe(1)
  })
})
test('the words of a paper are read from the page asked for on, each page once, and no further once let go', async () => {
  const leaving = new AbortController()
  const taken: string[] = []
  await textsFrom(AT, 998, leaving.signal, (_number, folded) => {
    taken.push(folded)
    if (taken.length === 5) leaving.abort()
  })
  expect(taken).toEqual(['page 998', 'page 999', 'page 1000', 'page 1', 'page 2'])
  expect(held.read.length).toBeLessThan(10)
  const all = new Set<number>()
  await textsFrom(AT, 1, new AbortController().signal, (number) => all.add(number))
  expect(all.size).toBe(1000)
  expect(held.read).toHaveLength(1000)
})
describe('a close-up of a page', () => {
  test('draws only the part of the page asked for, at the pixels asked for', async () => {
    const part = { x: 0.25, y: 0.5, width: 0.5, height: 0.25 }
    const asked = closeUpOf(AT, 3, part, 6000, new AbortController().signal)
    await drawNext()
    const image = await asked
    expect(image?.width).toBe(3000)
    expect(image?.height).toBe(2000)
    expect(held.views).toEqual([{ width: 3000, height: 2000, offsetX: -1500, offsetY: -4000 }])
  })
  test('is never larger than the largest screen needs', async () => {
    const asked = closeUpOf(AT, 3, { x: 0, y: 0, width: 1, height: 1 }, 60_000, new AbortController().signal)
    await drawNext()
    const image = await asked
    expect((image?.width ?? 0) * (image?.height ?? 0)).toBeLessThanOrEqual(64 * 1024 * 1024)
  })
  test('of a long strip of a page stays within what a canvas can hold', async () => {
    const asked = closeUpOf(AT, 999, { x: 0, y: 0, width: 1, height: 1 }, 400, new AbortController().signal)
    await drawNext()
    const image = await asked
    expect(image?.height).toBeGreaterThan(0)
    expect(image?.height).toBeLessThanOrEqual(16384)
  })
  test('let go of while drawing, stops drawing and gives nothing', async () => {
    const leaving = new AbortController()
    const cancelled = held.cancelled
    const asked = closeUpOf(AT, 3, { x: 0, y: 0, width: 0.5, height: 0.5 }, 6000, leaving.signal)
    await settle()
    leaving.abort()
    expect(await asked).toBeNull()
    expect(held.cancelled).toBe(cancelled + 1)
    held.release = []
  })
})
describe('a paper shown on cards', () => {
  const CARD = { file: 'Scan.pdf', note: '/s/Board.canvas', root: '/s', card: true }
  test('stays open while a card shows it, and is let go with the last of them', async () => {
    const one = holdPaper(CARD)
    const other = holdPaper(CARD)
    const first = paperOf(CARD, 1, new AbortController().signal)
    await drawNext()
    expect(await first).not.toBeNull()
    const opened = held.opened
    const closed = held.closed
    one()
    one()
    await settle()
    expect(held.closed).toBe(closed)
    const again = paperOf(CARD, 1, new AbortController().signal)
    await settle()
    expect(held.release).toHaveLength(0)
    expect(await again).toBe(await first)
    other()
    await settle()
    expect(held.closed).toBe(closed + 1)
    const anew = paperOf(CARD, 1, new AbortController().signal)
    await drawNext()
    expect(await anew).not.toBeNull()
    expect(held.opened).toBe(opened + 1)
  })
})
test('a paper nobody holds is closed ten seconds after it was last read, and not while it is', async () => {
  vi.useFakeTimers()
  try {
    const loose = { file: 'Loose.pdf', note: '/s/Loose.canvas', root: '/s', card: true }
    const { closed } = held
    await viewOf(loose, 1)
    const slow = paperOf(loose, 2)
    await elapse(60_000)
    expect(held.closed).toBe(closed)
    held.release.shift()?.()
    expect(await slow).not.toBeNull()
    await elapse(9_000)
    expect(held.closed).toBe(closed)
    await elapse(1_000)
    expect(held.closed).toBe(closed + 1)
  } finally {
    vi.useRealTimers()
  }
})
describe('a paper a notebook shows', () => {
  const NOTE = { file: 'Scan.pdf', note: '/s/Scan.pages', root: '/s', card: false }
  test('stays open while another pane shows it, and closes with the last of them', async () => {
    const one = new PapersHeld()
    const other = new PapersHeld()
    one.keep([NOTE])
    other.keep([NOTE])
    const first = paperOf(NOTE, 1, new AbortController().signal)
    await drawNext()
    expect(await first).not.toBeNull()
    const closed = held.closed
    one.release()
    await settle()
    expect(held.closed).toBe(closed)
    expect(await paperOf(NOTE, 1, new AbortController().signal)).toBe(await first)
    other.release()
    await settle()
    expect(held.closed).toBe(closed + 1)
  })
  test('shared from the account is closed once its notebook lets go', async () => {
    const shared = { file: 'Scan.pdf', note: { shared: 'from-account', vault: false }, root: null, card: false }
    const papers = new PapersHeld()
    papers.keep([shared])
    const first = paperOf(shared, 1, new AbortController().signal)
    await drawNext()
    expect(await first).not.toBeNull()
    const closed = held.closed
    papers.release()
    await settle()
    expect(held.closed).toBe(closed + 1)
  })
  test('is held once however often it is asked, and let go when it is shown no more', async () => {
    const papers = new PapersHeld()
    const card = holdPaper(NOTE)
    papers.keep([NOTE, NOTE])
    papers.keep([NOTE])
    const first = paperOf(NOTE, 1, new AbortController().signal)
    await drawNext()
    await first
    const closed = held.closed
    papers.keep([])
    await settle()
    expect(held.closed).toBe(closed)
    card()
    await settle()
    expect(held.closed).toBe(closed + 1)
  })
})
describe('a paper written again on disk', () => {
  test('is read again, its pages drawn from the new file', async () => {
    const opened = held.opened
    const first = paperOf(AT, 1, new AbortController().signal)
    await drawNext()
    await first
    expect(held.opened).toBe(opened + 1)
    const edition = paperEdition(AT)
    paperRewritten('/s/Thick.pages.pdf')
    expect(paperEdition(AT)).toBe(edition + 1)
    const again = paperOf(AT, 1, new AbortController().signal)
    await drawNext()
    await again
    expect(held.opened).toBe(opened + 2)
  })
  test('another file written leaves it as it was', async () => {
    const opened = held.opened
    const first = paperOf(AT, 1, new AbortController().signal)
    await drawNext()
    await first
    const edition = paperEdition(AT)
    paperRewritten('/s/Other.pdf')
    const again = paperOf(AT, 1, new AbortController().signal)
    await settle()
    expect(paperEdition(AT)).toBe(edition)
    expect(held.opened).toBe(opened + 1)
    expect(await again).not.toBeNull()
  })
})
describe('a paper drawn off the main thread (lxorb/orden-issues#2321)', () => {
  interface Away {
    asked: { kind: string; id?: number; doc?: number }[]
    ended: boolean
    onmessage: ((event: { data: unknown }) => void) | null
  }
  let made: Away[] = []
  beforeEach(() => {
    made = []
    held.bytes = Promise.resolve(new Uint8Array([1]))
    vi.stubGlobal(
      'Worker',
      class {
        asked: Away['asked'] = []
        ended = false
        onmessage = null
        onerror = null
        constructor() {
          made.push(this)
        }
        postMessage(asked: Away['asked'][number]) {
          this.asked.push(asked)
        }
        terminate() {
          this.ended = true
        }
      },
    )
  })
  afterEach(async () => {
    release()
    await settle()
    expect(made.every((one) => one.ended)).toBe(true)
    held.bytes = null
    held.page = Promise.resolve()
  })
  const draws = (one: Away | undefined) => one?.asked.filter((asked) => asked.kind === 'draw') ?? []
  const answer = (one: Away | undefined) => {
    const image = { width: 1, height: 1, close: () => undefined }
    for (const asked of draws(one)) one?.onmessage?.({ data: { id: asked.id, answer: image } })
    return image
  }
  test('ends its worker with the last paper open there, and a new one draws the next', async () => {
    const first = paperOf(AT, 1, new AbortController().signal)
    await settle()
    expect(made).toHaveLength(1)
    const image = answer(made[0])
    expect((await first)?.image).toBe(image)
    expect(made[0]?.ended).toBe(false)
    release()
    await settle()
    expect(made[0]?.ended).toBe(true)
    release = holdPaper(AT)
    const again = paperOf(AT, 1, new AbortController().signal)
    await settle()
    expect(made).toHaveLength(2)
    expect(draws(made[1])).toHaveLength(1)
    answer(made[1])
    expect(await again).not.toBeNull()
  })
  test('a draw under way when its paper is let go gives nothing, and none is sent for a paper let go', async () => {
    const flying = paperOf(AT, 1, new AbortController().signal)
    await settle()
    release()
    expect(await flying).toBeNull()
    await settle()
    expect(made[0]?.ended).toBe(true)
    release = holdPaper(AT)
    const done = paperOf(AT, 1, new AbortController().signal)
    await settle()
    expect(draws(made[1])).toHaveLength(1)
    answer(made[1])
    expect(await done).not.toBeNull()
    let turn: () => void = () => undefined
    held.page = new Promise<void>((go) => (turn = go))
    const late = paperOf(AT, 2, new AbortController().signal)
    release()
    await settle()
    turn()
    expect(await late).toBeNull()
    expect(made).toHaveLength(2)
    expect(draws(made[1])).toHaveLength(1)
  })
})
