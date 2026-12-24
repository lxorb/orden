import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { commandRowsLoaded, registerCommand, registerCommandRows } from '@orden/contracts'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined, length: 0 })
const { appCommands, paletteCommands, runRow } = await import('../src/api')
const SRC = join(import.meta.dirname, '../src')
const row = (id: string, label: string) => ({ id, label, run: () => undefined })
test('no file under src names a feature or a content module: their rows and runs are registered', () => {
  const named = readdirSync(SRC).filter(
    (name) =>
      !name.includes('.test.') &&
      /\/(?:agent-docs|agents|ai-chat|ai-providers|chats-client|dictation|export|import|pages|pass-sync|plane|scratchpad|terminal|time|views|web-tab)\/src\//.test(
        readFileSync(join(SRC, name), 'utf8'),
      ),
  )
  expect(named).toEqual([])
})
describe('the rows', () => {
  test('a feature’s rows show once loaded, where its place is', async () => {
    expect(appCommands().some((one) => one.id === 'web-reload')).toBe(false)
    const unregister = registerCommandRows('web', () => Promise.resolve(() => [row('web-reload', 'Reload')]))
    await commandRowsLoaded()
    expect(appCommands().find((one) => one.id === 'web-reload')?.label).toBe('Reload')
    unregister()
    expect(appCommands().some((one) => one.id === 'web-reload')).toBe(false)
  })
  test('the palette folds the export formats into one row', async () => {
    const unregister = registerCommandRows('export', () =>
      Promise.resolve(() => [row('export-pdf', 'Export as PDF'), row('export-docx', 'Export as Word')]),
    )
    await commandRowsLoaded()
    const ids = (rows: { id: string }[]) => rows.map((one) => one.id)
    expect(ids(appCommands())).toEqual(expect.arrayContaining(['export-pdf', 'export-docx']))
    expect(ids(paletteCommands())).not.toContain('export-pdf')
    expect(ids(paletteCommands())).not.toContain('export-docx')
    unregister()
  })
  test('a row of a feature runs the command the feature registered', async () => {
    const ran: string[] = []
    const unregister = registerCommand('app.quick-question', () => Promise.resolve(() => void ran.push('asked')))
    expect(await runRow('quick-question')).toBe(true)
    await vi.waitFor(() => expect(ran).toEqual(['asked']))
    unregister()
    expect(await runRow('nothing-like-it')).toBe(false)
  })
})
