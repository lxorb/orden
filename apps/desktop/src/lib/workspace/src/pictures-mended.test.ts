import { describe, expect, test, vi, beforeEach } from 'vitest'
import type { Change } from '@orden/scan/search/replace'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 4, 5, 6])
const state = vi.hoisted(() => ({
  notes: new Map<string, string>(),
  inSpace: new Set<string>(),
  work: new Map<string, Uint8Array>(),
  stored: [] as { name: string; note: string | null }[],
  written: [] as Change[],
  uploads: true,
  heard: [] as ((path: string, content: string, by: 'arrived' | 'here') => void)[],
}))
vi.mock('../../link-index/src/api', async () => {
  const { findLinks } = await import('@orden/markdown/links')
  return {
    links: {
      scanned: () => Promise.resolve(),
      rootOf: () => '/s/Uni',
      held: () =>
        [...state.notes].map(([path, text]) => ({ path: path.slice('/s/Uni/'.length), links: findLinks(text, true) })),
      reachedOf: (_from: string, link: { target: string }) =>
        [...state.inSpace].find((one) => one.endsWith(`/${link.target.split('/').pop() ?? ''}`)) ?? null,
      fileFor: () => null,
      hearSaves: (hear: (path: string, content: string, by: 'arrived' | 'here') => void) => {
        state.heard.push(hear)
        return () => undefined
      },
    },
  }
})
vi.mock('../../platform/src/tauri', async (original) => ({
  ...(await original<typeof import('../../platform/src/tauri')>()),
  invoke: (command: string, args: { target?: string; path?: string } = {}) => {
    if (command === 'agent_work_picture') {
      const bytes = state.work.get(args.target ?? '')
      return bytes ? Promise.resolve(bytes.slice().buffer) : Promise.reject(new Error('not there'))
    }
    if (command === 'path_exists') return Promise.resolve(state.inSpace.has(args.path ?? ''))
    if (command === 'read_asset') return Promise.resolve(`data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`)
    return Promise.resolve(null)
  },
}))
vi.mock('./assets', () => ({
  uploadsPictures: () => state.uploads,
  storeImage: (file: File, note: string | null) => {
    state.stored.push({ name: file.name, note })
    return Promise.resolve(`https://orden.so/i/${String(state.stored.length).padStart(64, '0')}.png`)
  },
}))
vi.mock('./note-text', () => ({
  noteText: (_ws: unknown, path: string) => Promise.resolve(state.notes.get(path) ?? null),
  writeUnasked: (_ws: unknown, changes: Change[]) => {
    state.written.push(...changes)
    return Promise.resolve({ written: changes.length, left: [] })
  },
}))
const { mendPictures, mendWhenArrived } = await import('./pictures-mended')
const ws = {
  activeSpace: { id: 'uni', name: 'Uni', root: '/s/Uni' },
  documentAt: () => null,
} as unknown as Parameters<typeof mendPictures>[0]
beforeEach(() => {
  state.notes.clear()
  state.inSpace.clear()
  state.work.clear()
  state.stored.length = 0
  state.written.length = 0
  state.uploads = true
})
const GRUNDLAGEN = '/s/Uni/Analysis II/Grundlagen6.md'
describe('a note whose pictures an agent saved but never uploaded', () => {
  test('gets each one uploaded and its link moved to the address, without anything deleted', async () => {
    state.notes.set(GRUNDLAGEN, '# Grundlagen 6\n\n![Plot 1](assets/fig1.png)\n\nText.\n\n![[fig2.png]]\n')
    state.work.set('assets/fig1.png', PNG)
    state.work.set('fig2.png', PNG)
    expect(await mendPictures(ws, '/s/Uni')).toBe(1)
    expect(state.stored).toEqual([
      { name: 'fig1.png', note: GRUNDLAGEN },
      { name: 'fig2.png', note: GRUNDLAGEN },
    ])
    expect(state.written[0]?.after).toBe(
      `# Grundlagen 6\n\n![Plot 1](https://orden.so/i/${'1'.padStart(64, '0')}.png)\n\nText.\n\n![](https://orden.so/i/${'2'.padStart(64, '0')}.png)\n`,
    )
    expect(state.work.size).toBe(2)
  })
  test('gets the address back where it names the copy that lies beside it, as its space was a folder once', async () => {
    const copy = `assets/${'c'.repeat(64)}.png`
    state.notes.set('/s/Uni/Trips/Lisbon.md', `![tram](${copy})\n`)
    state.inSpace.add(`/s/Uni/Trips/${copy}`)
    expect(await mendPictures(ws, '/s/Uni')).toBe(1)
    expect(state.stored).toEqual([{ name: `${'c'.repeat(64)}.png`, note: '/s/Uni/Trips/Lisbon.md' }])
    expect(state.written[0]?.after).toBe(`![tram](https://orden.so/i/${'1'.padStart(64, '0')}.png)\n`)
  })
  test('is left alone where the picture resolves, is nowhere on this computer, or is a copy of an uploaded one', async () => {
    state.notes.set('/s/Uni/Fine.md', '![](assets/shown.png)\n')
    state.inSpace.add('/s/Uni/assets/shown.png')
    state.notes.set('/s/Uni/Lost.md', '![](assets/lost.png)\n')
    state.notes.set('/s/Uni/Copy.md', `![](assets/${'c'.repeat(64)}.png)\n`)
    state.notes.set('/s/Uni/Remote.md', '![](https://example.com/x.png)\n')
    expect(await mendPictures(ws, '/s/Uni')).toBe(0)
    expect(state.stored).toEqual([])
  })
  test('skips a file that is not a picture', async () => {
    state.notes.set('/s/Uni/Odd.md', '![](odd.png)\n')
    state.work.set('odd.png', new TextEncoder().encode('words'))
    expect(await mendPictures(ws, '/s/Uni')).toBe(0)
  })
  test('is mended when it arrives from elsewhere, and not while the reader types it', async () => {
    vi.useFakeTimers()
    mendWhenArrived(ws)
    state.notes.set('/s/Uni/Came.md', '![](assets/came.png)\n')
    state.work.set('assets/came.png', PNG)
    for (const hear of state.heard) hear('/s/Uni/Came.md', '![](assets/came.png)\n', 'here')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(state.stored).toEqual([])
    for (const hear of state.heard) hear('/s/Uni/Came.md', '![](assets/came.png)\n', 'arrived')
    await vi.advanceTimersByTimeAsync(5_000)
    vi.useRealTimers()
    await vi.waitFor(() => expect(state.written.map((one) => one.path)).toEqual(['/s/Uni/Came.md']))
  })
})
