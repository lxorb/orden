import { describe, expect, test, vi } from 'vitest'
import type { PageSetup } from '@orden/contracts'
import { memoryStorage } from '../../../../test/disk'

const ran = vi.hoisted(() => [] as { id: string; page?: PageSetup | undefined; answer?: unknown }[])
const beside = vi.hoisted(() => [] as unknown[])
const held = vi.hoisted(() => ({ on: false, fails: false, waiting: [] as (() => void)[] }))
const out = vi.hoisted(() => (id: string, answer: unknown, page?: PageSetup) => {
  ran.push({ id, page, answer })
  if (held.fails) return Promise.reject(new Error(`${id} could not be written`))
  if (!held.on) return Promise.resolve(null)
  return new Promise<null>((resolve) => held.waiting.push(() => resolve(null)))
})
const words = vi.hoisted(() => [] as unknown[])
vi.mock('./exporters', () => ({
  runExport: (id: string, note: { source: string }, options: { page?: PageSetup }, answer: unknown) => {
    words.push(note.source)
    return out(id, answer, options.page)
  },
  exportPandoc: (...args: unknown[]) => {
    words.push(args[0])
    beside.push(args[3])
    return out(String(args[2]), args[4])
  },
}))
vi.mock('../../plane/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../plane/src/api')>()),
  drawingOf: (open: { source: string }) => void words.push(open.source),
  exportCanvasSvg: (_drawing: unknown, answer: unknown) => out('canvas svg', answer),
  exportCanvasPdf: (_drawing: unknown, answer: unknown) => out('canvas pdf', answer),
  exportCanvasPng: () => out('canvas png', undefined),
}))
vi.mock('../../pages/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../pages/src/api')>()),
  pagesOut: () =>
    Promise.resolve({
      pagesOutOf: (open: { source: string }) => void words.push(open.source),
      exportPagesSvg: (_pages: unknown, answer: unknown) => out('pages svg', answer),
      exportPagesPng: (_pages: unknown, answer: unknown) => out('pages png', answer),
      exportPagesPdf: (_pages: unknown, answer: unknown) => out('pages pdf', answer),
    }),
}))
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  invoke: () => Promise.resolve(undefined),
}))
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('../../workspace/src/api')
await import('../../workspace-ports')
const { choices } = await import('../../modes/src/api')
const { exportCommands } = await import('./commands')
const { pdfAsk } = await import('./pdf-ask.svelte')
const { busy } = await import('../../ui-kit/src/api')
const { previewOf } = await import('./pdf-preview')

const pdf = () => exportCommands().find((one) => one.id === 'export-pdf')
async function settled() {
  for (let round = 0; round < 20; round += 1) await new Promise((resolve) => setTimeout(resolve, 0))
}
describe('exporting a note as PDF', () => {
  test('asks first, and Cancel writes nothing', async () => {
    workspace.openBlank('Plan.md', '# Plan\n')
    ran.length = 0
    pdf()?.run()
    expect(pdfAsk.open).toBe(true)
    pdfAsk.answer(false)
    await settled()
    expect(pdfAsk.open).toBe(false)
    expect(ran).toEqual([])
  })
  test('goes on with the page chosen in the dialog, and keeps it', async () => {
    workspace.openBlank('Plan.md', '# Plan\n')
    ran.length = 0
    pdf()?.run()
    choices.setPage({ paper: 'Letter', orientation: 'landscape', header: '${title}' })
    pdfAsk.answer(true)
    await settled()
    expect(ran).toEqual([{ id: 'pdf', page: expect.objectContaining({ paper: 'Letter', orientation: 'landscape' }) }])
    expect(JSON.parse(localStorage.getItem('orden:page') ?? '{}')).toMatchObject({
      paper: 'Letter',
      header: '${title}',
    })
  })
  test('asks nothing for the other formats', async () => {
    workspace.openBlank('Plan.md', '# Plan\n')
    ran.length = 0
    exportCommands()
      .find((one) => one.id === 'export-docx')
      ?.run()
    await settled()
    expect(pdfAsk.open).toBe(false)
    expect(ran.map((one) => one.id)).toEqual(['docx'])
  })
})
test('every way out takes the words in front when it was pressed, though another note comes to the front at once', async () => {
  choices.pandoc = true
  try {
    for (const open of [
      () => workspace.openBlank('Plan.md', '# Plan\n'),
      () => workspace.openUnsaved('canvas', '{"nodes":[],"edges":[]}'),
      () => workspace.openUnsaved('pages', '{"edges":[],"nodes":[]}'),
    ]) {
      open()
      const mine = workspace.active?.doc
      const rows = exportCommands().filter((one) => !one.disabled)
      for (const row of rows) {
        words.length = 0
        open()
        const going = row.run(row.id === 'export-pdf' ? undefined : () => Promise.resolve('/out'))
        workspace.openBlank('Other.md', '# Other\n')
        pdfAsk.answer(true)
        await going
        expect(words, row.id).toEqual([mine])
      }
    }
  } finally {
    choices.pandoc = false
  }
})
describe('the preview of the first page', () => {
  const html =
    '<html><head><style>@media print { a { color: red } } @media screen { b { color: red } }</style></head><body>@media print</body></html>'
  test('is the paper turned as chosen, and shows the page as it prints', () => {
    const shown = previewOf(html, { width: 8.5, height: 11, margin: 1, landscape: true })
    expect([shown.width, shown.height]).toEqual([1056, 816])
    expect(shown.html).toContain('@media all { a')
    expect(shown.html).toContain('@media print { b')
    expect(shown.html).toContain('padding: 1in')
    expect(shown.html).toContain('<body>@media print</body>')
  })
})
describe('every export row handed the answer to its dialog', () => {
  test('hands it to the export it runs, shows nothing in front, and is over only when that export is', async () => {
    const answer = () => Promise.resolve('/agent/out')
    choices.pandoc = true
    held.on = true
    const seen: [string, unknown][] = []
    try {
      for (const open of [
        () => workspace.openBlank('Plan.md', '# Plan\n'),
        () => workspace.openUnsaved('canvas', '{"nodes":[],"edges":[]}'),
        () => workspace.openUnsaved('pages', '{"nodes":[],"edges":[]}'),
      ]) {
        open()
        for (const row of exportCommands().filter((one) => !one.disabled)) {
          ran.length = 0
          let over = false
          const going = Promise.resolve(row.run(answer)).then(() => (over = true))
          await vi.waitFor(() => expect(held.waiting, row.id).toHaveLength(1))
          expect(over, row.id).toBe(false)
          held.waiting.splice(0).forEach((go) => go())
          await going
          seen.push([ran[0]?.id ?? row.id, ran[0]?.answer])
        }
      }
    } finally {
      held.on = false
      choices.pandoc = false
    }
    expect(pdfAsk.open).toBe(false)
    expect(seen.length).toBeGreaterThan(10)
    expect(seen.filter(([id, given]) => given !== (id === 'canvas png' ? undefined : answer))).toEqual([])
  })
})
describe('an export row run by an agent', () => {
  test('brings the pictures beside the note into a Pandoc format only where agents reach the whole space', async () => {
    const { protection } = await import('../../protect/src/api')
    const answer = () => Promise.resolve('/agent/out')
    choices.pandoc = true
    try {
      workspace.openBlank('Plan.md', '# Plan\n')
      if (workspace.active) workspace.active.path = '/s/Work/Plan.md'
      const may = vi.spyOn(protection, 'agentsMayAllOf')
      const row = exportCommands().find((one) => one.id === 'export-odt')
      beside.length = 0
      await row?.run(answer)
      await row?.run(answer, () => true)
      may.mockReturnValue(false)
      await row?.run(answer, () => true)
      await row?.run(answer)
    } finally {
      choices.pandoc = false
      vi.restoreAllMocks()
    }
    expect(beside).toEqual(['/s/Work/Plan.md', '/s/Work/Plan.md', null, '/s/Work/Plan.md'])
  })
  test('ends with what stopped its export, for a note, a canvas, pages and a Pandoc format', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const answer = () => Promise.resolve('/agent/out')
    const ended: [string, unknown][] = []
    choices.pandoc = true
    held.fails = true
    try {
      for (const [open, id] of [
        [() => workspace.openBlank('Plan.md', '# Plan\n'), 'export-pdf'],
        [() => workspace.openBlank('Plan.md', '# Plan\n'), 'export-odt'],
        [() => workspace.openUnsaved('canvas', '{"nodes":[],"edges":[]}'), 'export-pdf'],
        [() => workspace.openUnsaved('pages', '{"nodes":[],"edges":[]}'), 'export-pdf'],
      ] as const) {
        open()
        const row = exportCommands().find((one) => one.id === id)
        ended.push([id, await row?.run(answer)])
      }
    } finally {
      held.fails = false
      choices.pandoc = false
      vi.restoreAllMocks()
    }
    expect(ended.map(([id, said]) => [id, said instanceof Error ? said.message : said])).toEqual([
      ['export-pdf', 'pdf could not be written'],
      ['export-odt', 'odt could not be written'],
      ['export-pdf', 'canvas pdf could not be written'],
      ['export-pdf', 'pages pdf could not be written'],
    ])
    busy.troubles.only()
  })
})
