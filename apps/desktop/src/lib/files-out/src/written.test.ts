import { providePort, WriteRefused } from '@orden/contracts'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({ asked: [] as unknown[], refuse: null as string | null, shared: false }))
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  invoke: (command: string, args?: Record<string, unknown>) => {
    if (world.shared) return Promise.reject(new WriteRefused(String(args?.output), 'read'))
    world.asked.push({ command, output: args?.output, bytes: args?.bytes })
    return world.refuse ? Promise.reject(new Error(world.refuse)) : Promise.resolve(undefined)
  },
}))
vi.mock('../../ui-kit/src/message', () => ({
  message: (_error: unknown, fallback: string) => fallback,
}))
const { busy } = await import('../../ui-kit/src/api')
const { printingInstead, writtenPdf } = await import('./sheet')
const PAGE = { width: 8.27, height: 11.69, margin: 0.5, landscape: false }
beforeEach(() => {
  world.asked = []
  world.refuse = null
  world.shared = false
  busy.clear()
})
afterEach(() => {
  busy.clear()
})
describe('writing a PDF straight to a file', () => {
  test('asks the machine to print to the file that was chosen', async () => {
    expect(await writtenPdf('<p>hello</p>', '/home/plan.pdf', PAGE)).toBe(true)
    expect(world.asked).toEqual([
      {
        command: 'print_pdf',
        output: '/home/plan.pdf',
        bytes: new TextEncoder().encode('<p>hello</p>'),
      },
    ])
  })
  test('hands a page built in pieces over as bytes, never as one long string', async () => {
    const page = new Blob(['<p>', new Blob(['h\u00e9llo']), '</p>'])
    expect(await writtenPdf(page, '/home/plan.pdf', PAGE)).toBe(true)
    const sent = (world.asked[0] as { bytes?: unknown }).bytes
    expect(sent).toBeInstanceOf(Uint8Array)
    expect(new TextDecoder().decode(sent as Uint8Array)).toBe('<p>h\u00e9llo</p>')
  })
  test('says nothing on the line when it works', async () => {
    await writtenPdf('<p>hello</p>', '/home/plan.pdf', PAGE)
    expect(busy.trouble).toBeNull()
  })
  test('says nothing itself when it cannot, as only its caller knows where the PDF goes instead', async () => {
    world.refuse = 'the print was interrupted: 0x80070005'
    expect(await writtenPdf('<p>hello</p>', '/home/plan.pdf', PAGE)).toBe(false)
    expect(busy.trouble).toBeNull()
  })
})
describe('a PDF that could not be written', () => {
  test('of the person goes to the print dialog, which the app says in its own words', () => {
    printingInstead('/home/plan.pdf', undefined)
    expect(busy.trouble).toBe('The file could not be written, so it goes to the print dialog')
  })
  test('that nobody tried to write goes to the print dialog without a word', () => {
    printingInstead(null, undefined)
    expect(busy.trouble).toBeNull()
  })
  test('for an answer fails instead, and says nothing of printing', () => {
    const answer = () => Promise.resolve('/agent/plan.pdf')
    expect(() => printingInstead('/agent/plan.pdf', answer)).toThrow('could not be written')
    expect(() => printingInstead(null, answer)).toThrow('could not be written')
    expect(busy.trouble).toBeNull()
  })
})
describe('a PDF written into a folder shared to be read', () => {
  test('is told as the folder shared to read, writes nothing and asks for no print dialog instead', async () => {
    const { SHARED_TO_READ } = await import('../../platform/src/api')
    const said: string[] = []
    const told = providePort('shell.notice', { say: (words: string) => said.push(words) })
    try {
      world.shared = true
      expect(await writtenPdf('<p>hello</p>', '/theirs/plan.pdf', PAGE)).toBeNull()
      expect(said).toEqual([SHARED_TO_READ])
      expect(world.asked).toEqual([])
      expect(busy.trouble).toBeNull()
    } finally {
      told()
    }
  })
})
