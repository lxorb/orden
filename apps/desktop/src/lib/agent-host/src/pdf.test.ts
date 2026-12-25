import { beforeEach, expect, test, vi } from 'vitest'
import type { Call } from '../../agent-verbs/src/api'

const seen = vi.hoisted(() => ({ files: [] as unknown[], scopes: [] as string[] }))
vi.mock('../../agent-verbs/src/api', async (real) => ({
  ...(await real<object>()),
  placeOf: () => ({ space: { root: '/s', id: 'Home', name: 'Home' } }),
  needScope: (_call: unknown, scope: string) => seen.scopes.push(scope),
}))
vi.mock('./pictures', async (real) => ({
  ...(await real<object>()),
  crateBytes: (_call: unknown, from: unknown) => {
    seen.files.push(from)
    return Promise.resolve(new Uint8Array([1]))
  },
}))
vi.mock('../../pdf/src/api', async (real) => ({
  ...(await real<object>()),
  openBytes: () =>
    Promise.resolve({
      close: () => Promise.resolve(),
      doc: {
        numPages: 1,
        getPage: () =>
          Promise.resolve({ getTextContent: () => Promise.resolve({ items: [] }), cleanup: () => undefined }),
      },
    }),
}))
const { readPdf } = await import('./pdf')
beforeEach(() => {
  seen.files.length = 0
  seen.scopes.length = 0
})
test('a PDF outside the spaces is read through the crate, which asks the reader, and only with the files scope', async () => {
  for (const path of ['/home/ada/Downloads/Bill.pdf', '~/Downloads/Bill.pdf', 'C:\\Users\\ada\\Bill.pdf']) {
    const said = await readPdf({ args: { path }, caller: { agent: null } } as unknown as Call)
    expect(said).toMatchObject({ result: { path, count: 1 } })
    expect(seen.files.at(-1)).toEqual({ file: path })
  }
  expect(seen.scopes).toEqual(['files', 'files', 'files'])
})
