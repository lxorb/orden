import { describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

const api = vi.hoisted(() => ({ BASE: '' }))
const asset = vi.hoisted(() => ({ relative: null as string | null, asked: [] as Record<string, unknown>[] }))
vi.mock('../../accounts/src/client', () => ({
  api: { putBlob: () => new Promise(() => undefined) },
  get BASE() {
    return api.BASE
  },
}))
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  invoke: async (command: string, args?: { name?: string }) => {
    if (command === 'save_asset') {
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
vi.stubGlobal('localStorage', memoryStorage())
const { accountAddress, storeAttachment, storeImage } = await import('./assets')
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
    workspace.spaces = [{ id: 's', name: 'Notes', root: '/s' }]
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
  test('is kept in the space once, under the start of its hash, whatever it was called', async () => {
    api.BASE = ''
    workspace.spaces = [{ id: 's', name: 'Notes', root: '/s' }]
    const bytes = new Uint8Array([7, 8, 9])
    const first = await storeAttachment(new File([bytes], 'Quarterly report.pdf'), '/s/Work/Plan.md')
    const again = await storeAttachment(new File([bytes], 'copy of it.PDF'), '/s/Plan.md')
    expect(first).toMatch(/^assets\/[0-9a-f]{16}\.pdf$/)
    expect(again).toBe(first)
  })
  test('that is edited in place keeps its own name and a file of its own, even when its bytes start out the same', async () => {
    api.BASE = ''
    workspace.spaces = [{ id: 's', name: 'Notes', root: '/s' }]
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
    workspace.spaces = [{ id: 's', name: 'Notes', root: '/s' }]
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
describe('a picture inserted while signed in', () => {
  const signed = () => {
    account.token = 't'
    account.user = { id: 'u', email: 'u@example.com' } as typeof account.user
  }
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
describe('a file for an item that has no place yet', () => {
  test('says it needs saving instead of vanishing, a picture as any other file', async () => {
    api.BASE = ''
    const bytes = new Uint8Array([4, 5, 6])
    await expect(storeImage(new File([bytes], 'shot.png', { type: 'image/png' }), null)).rejects.toThrow(/Save/)
    await expect(storeAttachment(new File([bytes], 'report.pdf'), null)).rejects.toThrow(/Save/)
  })
})
