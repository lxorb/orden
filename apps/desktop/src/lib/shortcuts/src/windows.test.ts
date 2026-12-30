import { beforeEach, describe, expect, test, vi } from 'vitest'

type Heard = (event: { key: string | null }) => void
const windows: Heard[][] = []
async function aWindow() {
  const mine: Heard[] = []
  windows.push(mine)
  vi.stubGlobal('window', {
    addEventListener: (type: string, listener: Heard) => {
      if (type === 'storage') mine.push(listener)
    },
  })
  vi.resetModules()
  const { shortcuts } = await import('./shortcuts.svelte')
  shortcuts.restore()
  return { shortcuts }
}
function told(key: string, except: number) {
  windows.forEach((one, at) => {
    if (at !== except) for (const listener of one) listener({ key })
  })
}
beforeEach(() => {
  windows.length = 0
  localStorage.clear()
  vi.stubGlobal('document', {
    documentElement: { style: { setProperty: () => undefined }, dataset: {} },
    addEventListener: () => undefined,
  })
})
describe('shortcuts across two windows', () => {
  test('a key set in one is heard in the other, and its next change keeps it', async () => {
    const a = await aWindow()
    const b = await aWindow()
    a.shortcuts.set('format.bold', 'Mod-Alt-F9')
    told('orden:shortcuts', 0)
    expect(b.shortcuts.keyFor('format.bold')).toBe('Mod-Alt-F9')
    b.shortcuts.set('format.italic', 'Mod-Alt-F8')
    const kept = JSON.parse(localStorage.getItem('orden:shortcuts') ?? '{}') as object
    expect(kept).toMatchObject({ 'format.bold': 'Mod-Alt-F9', 'format.italic': 'Mod-Alt-F8' })
  })
  test('two changes before either window heard the other keep both', async () => {
    const a = await aWindow()
    const b = await aWindow()
    a.shortcuts.set('format.bold', 'Mod-Alt-F9')
    b.shortcuts.set('format.italic', 'Mod-Alt-F8')
    const kept = JSON.parse(localStorage.getItem('orden:shortcuts') ?? '{}') as object
    expect(kept).toMatchObject({ 'format.bold': 'Mod-Alt-F9', 'format.italic': 'Mod-Alt-F8' })
  })
})
test('a set chosen in one window is what a key set in the other starts from, heard or not', async () => {
  const a = await aWindow()
  const b = await aWindow()
  a.shortcuts.choose('obsidian')
  b.shortcuts.set('format.bold', 'Mod-Alt-F9')
  expect([b.shortcuts.keyFor('app.note-1'), b.shortcuts.keyFor('format.bold')]).toEqual(['Mod-1', 'Mod-Alt-F9'])
  a.shortcuts.choose('vscode')
  told('orden:preset', 0)
  expect([b.shortcuts.preset, b.shortcuts.keyFor('app.palette')]).toEqual(['vscode', 'Mod-p'])
})
describe('storage that takes no more', () => {
  test('keeps each key set in this window rather than undoing the one before', async () => {
    const a = await aWindow()
    localStorage.setItem('orden:shortcuts', JSON.stringify({ 'format.code': 'Mod-Alt-F7' }))
    const setItem = localStorage.setItem.bind(localStorage)
    localStorage.setItem = (key, value) => {
      if (key === 'orden:shortcuts') throw new Error('full')
      setItem(key, value)
    }
    a.shortcuts.set('format.bold', 'Mod-Alt-F9')
    a.shortcuts.set('format.italic', 'Mod-Alt-F8')
    expect(a.shortcuts.keyFor('format.bold')).toBe('Mod-Alt-F9')
    expect(a.shortcuts.keyFor('format.italic')).toBe('Mod-Alt-F8')
  })
  test('a change that lands after a refused one keeps what the other window set meanwhile', async () => {
    const a = await aWindow()
    const b = await aWindow()
    const setItem = localStorage.setItem.bind(localStorage)
    localStorage.setItem = () => {
      throw new Error('full')
    }
    a.shortcuts.set('format.bold', 'Mod-Alt-F9')
    localStorage.setItem = setItem
    b.shortcuts.set('format.italic', 'Mod-Alt-F8')
    a.shortcuts.set('format.code', 'Mod-Alt-F7')
    expect(JSON.parse(localStorage.getItem('orden:shortcuts') ?? '{}')).toMatchObject({
      'format.italic': 'Mod-Alt-F8',
      'format.code': 'Mod-Alt-F7',
    })
  })
})
