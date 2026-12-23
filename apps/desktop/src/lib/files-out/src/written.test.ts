import { providePort, WriteRefused } from '@orden/contracts'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  asked: [] as unknown[],
  refuse: null as string | null,
  shared: false,
  native: true,
  printed: 0,
}))
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  isDesktop: true,
  invoke: (command: string, args?: Record<string, unknown>) => {
    if (command === 'pdf_supported') return Promise.resolve(world.native)
    if (world.shared) return Promise.reject(new WriteRefused(String(args?.output), 'read'))
    world.asked.push({ command, output: args?.output, bytes: args?.bytes })
    return world.refuse ? Promise.reject(new Error(world.refuse)) : Promise.resolve(undefined)
  },
}))
vi.mock('./save', () => ({
  chooseTarget: (_name: string, _extension: string, _label: string, answer?: () => Promise<string>) =>
    answer ? answer() : Promise.resolve('/home/plan.pdf'),
}))
vi.mock('./frame', () => ({
  printInFrame: () => {
    world.printed += 1
    return Promise.resolve()
  },
}))
const { busy } = await import('../../ui-kit/src/api')
const { pdfOut } = await import('./sheet')
const page = { width: 8.27, height: 11.69, margin: 0.5, landscape: false }
const made = () => Promise.resolve({ html: '<p>h\u00e9llo</p>', pictures: new Map(), missing: [], page })
beforeEach(() => {
  world.asked = []
  world.refuse = null
  world.shared = false
  world.native = true
  world.printed = 0
  busy.clear()
})
afterEach(() => {
  busy.clear()
})
describe('a PDF going out', () => {
  test('is printed by the machine to the file that was chosen, without a word', async () => {
    expect(await pdfOut('plan.md', undefined, made)).toBe('/home/plan.pdf')
    expect(world.asked).toEqual([
      { command: 'print_pdf', output: '/home/plan.pdf', bytes: new TextEncoder().encode('<p>h\u00e9llo</p>') },
    ])
    expect([world.printed, busy.trouble]).toEqual([0, null])
  })
  test('that cannot be written goes to the print dialog, which the app says in its own words', async () => {
    world.refuse = 'the print was interrupted: 0x80070005'
    expect(await pdfOut('plan.md', undefined, made)).toBe('plan.pdf')
    expect([world.printed, busy.trouble]).toEqual([1, 'The file could not be written, so it goes to the print dialog'])
  })
  test('that no machine here can write goes to the print dialog without a word', async () => {
    world.native = false
    expect(await pdfOut('plan.md', undefined, made)).toBe('plan.pdf')
    expect([world.printed, busy.trouble]).toEqual([1, null])
  })
  test('for an answer fails instead, and is not printed', async () => {
    const answer = () => Promise.resolve('/agent/plan.pdf')
    world.refuse = 'no'
    await expect(pdfOut('plan.md', answer, made)).rejects.toThrow('could not be written')
    world.native = false
    await expect(pdfOut('plan.md', answer, made)).rejects.toThrow('could not be written')
    expect([world.printed, busy.trouble]).toEqual([0, null])
  })
  test('into a folder shared to be read is told so, writes nothing and asks for no print dialog instead', async () => {
    const { SHARED_TO_READ } = await import('../../platform/src/api')
    const said: string[] = []
    const told = providePort('shell.notice', { say: (words: string) => said.push(words) })
    try {
      world.shared = true
      expect(await pdfOut('plan.md', undefined, made)).toBeNull()
      expect(said).toEqual([SHARED_TO_READ])
      expect([world.asked, world.printed, busy.trouble]).toEqual([[], 0, null])
    } finally {
      told()
    }
  })
})
