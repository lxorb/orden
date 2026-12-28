import 'fake-indexeddb/auto'
import { describe, expect, test, vi } from 'vitest'

const api = vi.hoisted(() => ({ BASE: '' }))
const asset = vi.hoisted(() => ({ relative: null as string | null, asked: [] as Record<string, unknown>[] }))
vi.mock('../../accounts/src/client', () => ({
  get BASE() {
    return api.BASE
  },
}))
vi.mock('../../platform/src/tauri', () => ({
  invoke: async (command: string, args?: { name?: string }) => {
    if (command === 'save_asset') {
      if (args?.name === 'full.pages') throw new Error('No space left on device')
      asset.asked.push({ ...args })
      return asset.relative ?? `assets/${args?.name ?? ''}`
    }
    if (command === 'scan_links') {
      const { scanNote } = await import('@orden/scan/note')
      return { notes: [scanNote('Work/Plan.md', '# Plan\n')], files: [] }
    }
    return null
  },
}))
vi.stubGlobal('location', { href: 'https://orden.so/s/notes' })
const { accountAddress, assetFolder, keepPicture, storeAttachment, storeBeside, storeImage } = await import('./assets')
const { account, usage } = await import('../../accounts/src/api')
const { imageUrl } = await import('../../platform/src/api')
const { hearWrites } = await import('../../file-writes/src/api')
const { workspace } = await import('./workspace.svelte')
const { links } = await import('../../link-index/src/api')
const { startup } = await import('../../launch/src/api')
void startup.shown()
describe('a picture the account keeps', () => {
  test('is named by its whole address, on the web app as on the desktop', () => {
    api.BASE = ''
    expect(accountAddress('/i/ab12.png')).toBe('https://orden.so/i/ab12.png')
    api.BASE = 'https://orden.so'
    expect(accountAddress('https://orden.so/i/ab12.png')).toBe('https://orden.so/i/ab12.png')
  })
  test('and one kept in the space is not the account’s', () => {
    api.BASE = ''
    expect(accountAddress('assets/ab12.png')).toBeNull()
    api.BASE = 'https://orden.so'
    expect(accountAddress('/i/ab12.png')).toBeNull()
    expect(accountAddress('Notes/assets/ab12.png')).toBeNull()
  })
})
describe('a picture stored beside a note', () => {
  test('is known to the link index at once, so a copy right after keeps it', async () => {
    api.BASE = ''
    workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/s' }])
    await links.build('/s')
    const src = await storeImage(
      new File([new Uint8Array([1, 2, 3])], 'shot.png', { type: 'image/png' }),
      '/s/Work/Plan.md',
    )
    expect(src).toMatch(/^assets\/[0-9a-f]{16}\.png$/)
    expect(await links.rebased(`![](${src ?? ''})\n`, '/s/Work/Plan.md', '/s/Plan.md')).toBe(`![](Work/${src ?? ''})\n`)
  })
})
describe('a file pasted or dropped into a note', () => {
  test('is said not to be kept where the disk refuses it', async () => {
    const file = new File([new Uint8Array([1])], 'full.pages')
    await expect(storeAttachment(file, '/s/Plan.md')).rejects.toThrow('That file could not be kept.')
  })
  test('is kept in the space once, under the start of its hash, whatever it was called', async () => {
    api.BASE = ''
    workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/s' }])
    const bytes = new Uint8Array([7, 8, 9])
    const first = await storeAttachment(new File([bytes], 'Quarterly report.pdf'), '/s/Work/Plan.md')
    const again = await storeAttachment(new File([bytes], 'copy of it.PDF'), '/s/Plan.md')
    expect(first).toMatch(/^assets\/[0-9a-f]{16}\.pdf$/)
    expect(again).toBe(first)
  })
  test('that is edited in place keeps its own name and a file of its own, even when its bytes start out the same', async () => {
    api.BASE = ''
    workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/s' }])
    const blank = new TextEncoder().encode('{"nodes":[],"edges":[]}')
    asset.asked.length = 0
    expect(await storeAttachment(new File([blank], 'Board.canvas'), '/s/Work/Plan.md')).toBe('assets/Board.canvas')
    await storeAttachment(new File([blank], 'Board.canvas'), '/s/Plan.md')
    await storeAttachment(new File([new Uint8Array([7, 8, 9])], 'Report.pdf'), '/s/Plan.md')
    expect(asset.asked.map(({ name, fresh }) => ({ name, fresh }))).toEqual([
      { name: 'Board.canvas', fresh: true },
      { name: 'Board.canvas', fresh: true },
      { name: expect.stringMatching(/^[0-9a-f]{16}\.pdf$/), fresh: false },
    ])
  })
})
describe('a file stored beside a note', () => {
  test('is told to the write hearing at its whole path, in the note folder or the space folder', async () => {
    api.BASE = ''
    const made: string[] = []
    const gone = hearWrites({
      there: () => Promise.resolve(false),
      made: (path) => Promise.resolve(void made.push(path)),
      wrote: () => undefined,
    })
    workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/s' }])
    try {
      await storeImage(new File([new Uint8Array([4, 5])], 'a.png', { type: 'image/png' }), '/s/Work/Plan.md')
      asset.relative = '../assets/b.pdf'
      await storeAttachment(new File([new Uint8Array([6])], 'b.pdf'), '/s/Work/Plan.md')
    } finally {
      asset.relative = null
      gone()
    }
    expect(made[0]).toMatch(/^\/s\/Work\/assets\/[0-9a-f]{16}\.png$/)
    expect(made[1]).toBe('/s/assets/b.pdf')
  })
})
const nothingHolds = () => {
  const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value) {
    const request = this.add(value)
    request.addEventListener('success', () => this.transaction.abort())
    return request
  })
  const fetched = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Failed to fetch'))
  return () => {
    put.mockRestore()
    fetched.mockRestore()
  }
}
describe('a picture inserted while signed in', () => {
  const signed = () => {
    account.token = 't'
    account.user = { id: 'u', email: 'u@example.com' } as typeof account.user
  }
  test('has its account address only once this device or the account holds it, and is beside the note otherwise', async () => {
    api.BASE = 'https://orden.so'
    workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/s' }])
    signed()
    const again = nothingHolds()
    try {
      const src = await storeImage(new File([new Uint8Array([4, 5, 7])], 'shot.png', { type: 'image/png' }), '/s/a.md')
      expect(src).toMatch(/^assets\/[0-9a-f]{16}\.png$/)
    } finally {
      again()
      account.user = null
      account.token = null
    }
  })
  test('is refused to an agent where nothing holds it, and else said not to be uploaded until the account has it', async () => {
    api.BASE = 'https://orden.so'
    signed()
    const keep = () => keepPicture(new File([new Uint8Array([4, 5, 8])], 'a.png', { type: 'image/png' }), '/s/a.md')
    const again = nothingHolds()
    await expect(keep()).rejects.toThrow('could not be kept')
    again()
    const offline = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Failed to fetch'))
    try {
      expect(await keep()).toEqual({ address: expect.stringMatching(/^https:\/\/orden\.so\/i\//), uploaded: false })
    } finally {
      offline.mockRestore()
      account.user = null
      account.token = null
    }
  })
  test('has its account address at once, drawn from this device, while the upload has not answered', async () => {
    api.BASE = 'https://orden.so'
    signed()
    try {
      const src = await storeImage(new File([new Uint8Array([4, 5, 6])], 'shot.png', { type: 'image/png' }), '/s/a.md')
      expect(src).toMatch(/^https:\/\/orden\.so\/i\/[0-9a-f]{64}\.png$/)
      expect(imageUrl(src ?? '', '/s/a.md')).toMatch(/^blob:/)
    } finally {
      account.user = null
      account.token = null
    }
  })
  test('is turned down at once when the storage is known to be full, so no picture is left unheld', async () => {
    api.BASE = 'https://orden.so'
    signed()
    usage.used = 10
    usage.limit = 10
    try {
      await expect(
        storeImage(new File([new Uint8Array([1])], 'shot.png', { type: 'image/png' }), '/s/a.md'),
      ).rejects.toThrow('does not fit')
    } finally {
      usage.reset()
      account.user = null
      account.token = null
    }
  })
})
describe('a file stored beside a note by an import, a chat or a capture', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2])
  test('is the account’s when it is a picture and someone is signed in, and beside the note otherwise', async () => {
    api.BASE = 'https://orden.so'
    workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/s' }])
    const store = (name: string, bytes = PNG) => storeBeside(bytes.slice().buffer, '/s/Work/Plan.md', name)
    expect(await store('photo.png')).toMatch(/^assets\/[0-9a-f]{16}\.png$/)
    account.token = 't'
    account.user = { id: 'u', email: 'u@example.com' } as typeof account.user
    asset.asked.length = 0
    try {
      expect(await store('photo.png')).toMatch(/^https:\/\/orden\.so\/i\/[0-9a-f]{64}\.png$/)
      expect(asset.asked).toEqual([])
      expect(await store('photo.png', new Uint8Array([1, 2]))).toBe('assets/photo.png')
      expect(await store('paper.pdf')).toBe('assets/paper.pdf')
      const again = nothingHolds()
      expect(await store('unheld.png', new Uint8Array([...PNG, 3]))).toMatch(/^assets\/[0-9a-f]{16}\.png$/)
      again()
      usage.used = usage.limit = 10
      expect(await store('full.png')).toBe('assets/full.png')
    } finally {
      usage.reset()
      account.user = null
      account.token = null
    }
  })
})
describe("the space's assets folder, where every pasted or dropped file goes", () => {
  const SPACE = '/Notes'
  test('is named plainly for a note at the top of the space', () => {
    expect(assetFolder('/Notes/Read me.md', SPACE)).toBe('assets')
  })
  test('is reached from wherever in the space the note sits', () => {
    expect(assetFolder('/Notes/Work/Plan.md', SPACE)).toBe('../assets')
    expect(assetFolder('/Notes/Work/2026/Q1.md', SPACE)).toBe('../../assets')
  })
  test('is worked out the same from a path a platform writes with backslashes', () => {
    expect(assetFolder(String.raw`C:\Orden\Notes\Work\Plan.md`, String.raw`C:\Orden\Notes`)).toBe('../assets')
  })
  test('falls back to one beside a note that is in no space at all', () => {
    expect(assetFolder('/elsewhere/Notes.md', SPACE)).toBe('assets')
    expect(assetFolder('/elsewhere/Notes.md', null)).toBe('assets')
  })
  test('is not claimed by a space that merely starts the same way', () => {
    expect(assetFolder('/Notebook/a.md', SPACE)).toBe('assets')
  })
})
describe('a file for an item that has no place yet', () => {
  test('says it needs saving instead of vanishing, a picture as any other file', async () => {
    api.BASE = ''
    const bytes = new Uint8Array([4, 5, 6])
    await expect(storeImage(new File([bytes], 'shot.png', { type: 'image/png' }), null)).rejects.toThrow(/Save/)
    await expect(storeAttachment(new File([bytes], 'report.pdf'), null)).rejects.toThrow(/Save/)
  })
})
