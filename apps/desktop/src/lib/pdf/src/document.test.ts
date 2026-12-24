import { beforeEach, expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'
import { forReader } from '../../platform/src/api'

const disk = vi.hoisted(() => ({ bytes: 1, open: 0 }))
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  fileBytes: () => Promise.resolve(new Uint8Array([disk.bytes])),
}))
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  GlobalWorkerOptions: {},
  PDFWorker: class {
    promise = Promise.resolve()
    destroy() {
      return undefined
    }
  },
  getDocument: ({ data }: { data: Uint8Array }) => {
    disk.open += 1
    const page = { getViewport: () => ({ width: data[0], height: 1 }), cleanup: () => undefined }
    return {
      promise: Promise.resolve({ numPages: 1, getPage: () => Promise.resolve(page) }),
      destroy: () => {
        disk.open -= 1
        return Promise.resolve()
      },
    }
  },
}))
const { lentMoved, lentRewritten, openDocument, pageSizes } = await import('./document')
const widthOf = async (path: string) => {
  const opened = await openDocument(forReader(path))
  const { width } = (await opened.doc.getPage(1)).getViewport({ scale: 1 })
  await opened.close()
  return width
}
beforeEach(() => {
  disk.bytes = 1
  vi.useFakeTimers()
  return () => vi.useRealTimers()
})
test('a PDF measured to become a note is opened from the same reading, under its new name too', async () => {
  await pageSizes('/s/a.pdf')
  disk.bytes = 2
  lentMoved('/s/a.pdf', '/s/a.pages.pdf')
  expect(await widthOf('/s/a.pages.pdf')).toBe(1)
  expect(await widthOf('/s/a.pages.pdf')).toBe(2)
  expect(disk.open).toBe(0)
})
test('one written again since it was measured is read again', async () => {
  await pageSizes('/s/a.pdf')
  disk.bytes = 2
  lentRewritten('/s/a.pdf')
  expect(await widthOf('/s/a.pdf')).toBe(2)
  expect(disk.open).toBe(0)
})
test('one written again while it is measured is read again', async () => {
  const measured = pageSizes('/s/a.pdf')
  disk.bytes = 2
  lentRewritten('/s/a.pdf')
  await measured
  expect(await widthOf('/s/a.pdf')).toBe(2)
  expect(disk.open).toBe(0)
})
test('one nobody opens after it was measured is closed ten seconds later, or when the next is measured', async () => {
  await pageSizes('/s/a.pdf')
  await pageSizes('/s/b.pdf')
  await elapse(0)
  expect(disk.open).toBe(1)
  await elapse(10_000)
  expect(disk.open).toBe(0)
  await pageSizes(new Uint8Array([1]))
  expect(disk.open).toBe(0)
})
