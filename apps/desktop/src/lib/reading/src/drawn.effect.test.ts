// @vitest-environment jsdom
import { expect, test, vi } from 'vitest'
import { providePort, type PlaneShown } from '@orden/contracts'

const asked: PlaneShown[] = []
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  readText: () => Promise.resolve('{"nodes":[],"edges":[]}'),
}))
const opened: string[] = []
providePort('backend.web', {
  invoke: (command, args) => {
    if (command === 'read_asset') opened.push(String(args?.path))
    return Promise.reject(new Error('not there'))
  },
})
let look: (near: boolean) => void = () => undefined
vi.stubGlobal('IntersectionObserver', function seen(told: (entries: { isIntersecting: boolean }[]) => void) {
  look = (near) => told([{ isIntersecting: near }])
  return { observe: () => queueMicrotask(() => look(true)), disconnect: () => undefined }
})
providePort('canvas.pictures', {
  svg: (plane) => {
    asked.push(plane)
    return Promise.resolve('<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>')
  },
  view: () => Promise.resolve(null),
})
const { drawFile } = await import('./api')
const { links } = await import('../../link-index/src/api')
test('a canvas set into a note is drawn by whoever draws planes, from the note it reads', async () => {
  const card = document.body.appendChild(document.createElement('div'))
  card.innerHTML = '<a href="Board.canvas">Board</a>'
  drawFile(card, { kind: 'canvas', path: 'Board.canvas', root: '/space', page: null })
  await vi.waitFor(() => {
    expect(card.querySelector('svg rect')).not.toBeNull()
  })
  expect(asked).toEqual([
    {
      text: '{"nodes":[],"edges":[]}',
      name: 'Board.canvas',
      path: 'Board.canvas',
      root: '/space',
      note: '/space/Board.canvas',
    },
  ])
})
test('a canvas set into a note is drawn again when it changes, once, also after the note was drawn again', async () => {
  const card = document.body.appendChild(document.createElement('div'))
  card.innerHTML = '<a href="Plan.canvas">Plan</a>'
  const file = { kind: 'canvas', path: 'Plan.canvas', root: '/space', page: null } as const
  const drawn = async (times: number) => {
    await vi.waitFor(() => {
      expect(asked.filter((one) => one.path === 'Plan.canvas')).toHaveLength(times)
    })
    await vi.waitFor(() => {
      expect(card.querySelectorAll('svg')).toHaveLength(1)
    })
  }
  const stop = drawFile(card, file)
  await drawn(1)
  links.noteSaved('/space/Other.canvas', '{}')
  links.noteSaved('/space/Plan.canvas', '{}')
  await drawn(2)
  stop()
  const stopAgain = drawFile(card, file)
  await Promise.resolve()
  links.noteSaved('/space/Plan.canvas', '{}')
  await drawn(3)
  look(false)
  links.noteSaved('/space/Plan.canvas', '{}')
  stopAgain()
  const stopLast = drawFile(card, file)
  await drawn(4)
  stopLast()
})
test('a page of a PDF set into a note is read again when the PDF is replaced', async () => {
  const { paperRewritten } = await import('../../pdf/src/api')
  const card = document.body.appendChild(document.createElement('div'))
  const stop = drawFile(card, { kind: 'pdf', path: 'Papers/Plan.pdf', root: '/space', page: 1 })
  await vi.waitFor(() => {
    expect(opened).toHaveLength(1)
  })
  paperRewritten('/space/Papers/Plan.pdf')
  await vi.waitFor(() => {
    expect(opened).toEqual(['/space/Papers/Plan.pdf', '/space/Papers/Plan.pdf'])
  })
  stop()
})
