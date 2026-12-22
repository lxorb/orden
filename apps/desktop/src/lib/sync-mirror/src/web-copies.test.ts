import '../../no-workspace-ports'
import { needPort, providePort, WriteRefused } from '@orden/contracts'
import { describe, expect, test } from 'vitest'
import { invoke } from '../../platform/src/api'
import { tokenOf, withLook } from '../../../../test/look'
import { copiedFrom, foldWebCopies } from './web-copies'

describe('the note a web page’s copy was made of', () => {
  test('is the name with every stamp taken off', () => {
    expect(copiedFrom('/S/Docs (from another device 2026-10-01).url')).toBe('/S/Docs.url')
    expect(copiedFrom('/S/Docs (from another device 2026-10-01) 3.url')).toBe('/S/Docs.url')
    expect(copiedFrom('/S/Docs (from another device 2026-09-30) (from another device 2026-10-01).url')).toBe(
      '/S/Docs.url',
    )
  })
  test('is nothing for a web page that is not a copy, or a copy that is not a web page', () => {
    expect(copiedFrom('/S/Docs 2.url')).toBeNull()
    expect(copiedFrom('/S/Plan (from another device 2026-10-01).md')).toBeNull()
  })
})
describe('a web page’s copy in a space shared to read', () => {
  test('is still folded into its note, the copy taken off the disk', async () => {
    const disk = new Map([
      ['/S/Docs.url', '[InternetShortcut]\nURL=https://example.com/\n'],
      ['/S/Docs (from another device 2026-10-01).url', '[InternetShortcut]\nURL=https://example.com/\n'],
    ])
    const backend = needPort('backend.web')
    providePort('backend.web', {
      invoke: withLook(<T>(command: string, args?: Record<string, unknown>) => {
        const path = typeof args?.path === 'string' ? args.path : ''
        if (command === 'read_note') return Promise.resolve(disk.get(path) as T)
        if (command === 'trash_item') return Promise.resolve(void disk.delete(path) as T)
        if (command === 'write_note' && typeof args?.content === 'string')
          return Promise.resolve(void disk.set(path, args.content) as T)
        return Promise.resolve(undefined as T)
      }),
    })
    const gate = providePort('writes.gate', {
      refuses: (path) => (path.startsWith('/S/') ? 'read' : null),
      holdsSpaceAt: () => false,
    })
    try {
      const folded = await foldWebCopies([...disk.keys()].map((path, at) => ({ path, modified: at })))
      expect(folded).toEqual([{ kept: '/S/Docs.url', gone: '/S/Docs (from another device 2026-10-01).url' }])
      expect([...disk.keys()]).toEqual(['/S/Docs.url'])
      await expect(invoke('trash_item', { path: '/S/Docs.url', kind: 'note' })).rejects.toBeInstanceOf(WriteRefused)
    } finally {
      gate()
      providePort('writes.gate', { refuses: () => null, holdsSpaceAt: () => false })
      providePort('backend.web', backend)
    }
  })
})
describe('a web page’s copy that changes while it is folded', () => {
  test('is not taken off the disk', async () => {
    const COPY = '/S/Docs (from another device 2026-10-01).url'
    const SHORTCUT = '[InternetShortcut]\nURL=https://example.com/\n'
    const disk = new Map([
      ['/S/Docs.url', SHORTCUT],
      [COPY, SHORTCUT],
    ])
    const backend = needPort('backend.web')
    providePort('backend.web', {
      invoke: withLook(<T>(command: string, args?: Record<string, unknown>) => {
        const path = typeof args?.path === 'string' ? args.path : ''
        if (command === 'read_note') {
          const text = disk.get(path)
          if (path === COPY) disk.set(COPY, '[InternetShortcut]\nURL=https://example.com/elsewhere\n')
          return Promise.resolve(text as T)
        }
        if (command === 'trash_item') {
          const was = args?.was as { token?: string } | undefined
          const now = disk.get(path)
          if (was && (now === undefined || was.token !== tokenOf(now))) return Promise.resolve('changed' as T)
          return Promise.resolve(void disk.delete(path) as T)
        }
        if (command === 'write_note' && typeof args?.content === 'string')
          return Promise.resolve(void disk.set(path, args.content) as T)
        return Promise.resolve(undefined as T)
      }),
    })
    try {
      expect(await foldWebCopies([...disk.keys()].map((path, at) => ({ path, modified: at })))).toEqual([])
      expect(disk.has(COPY)).toBe(true)
    } finally {
      providePort('backend.web', backend)
    }
  })
})
