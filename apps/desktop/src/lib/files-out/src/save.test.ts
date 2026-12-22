import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())

const calls: { command: string; args: Record<string, unknown> }[] = []
const onDisk = new Set<string>()
let typed = ''
vi.mock('../../platform/src/tauri', () => ({
  isNative: true,
  isMobile: false,
  isDesktop: true,
  folderOf: (path: string) => path.replace(/[\\/][^\\/]*$/, ''),
  joinPath: (dir: string, relative: string) => `${dir}/${relative}`,
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    if (command === 'look_note') return Promise.resolve({ kind: 'unread' })
    const fresh = typeof args.fresh === 'string'
    const at = String(args.path)
    const dot = at.lastIndexOf('.')
    let path = at
    for (let next = 2; fresh && (onDisk.has(path) || written().has(path)); next += 1) {
      path = `${at.slice(0, dot)} ${next}${at.slice(dot)}`
    }
    calls.push({ command, args: { ...args, path } })
    return Promise.resolve(fresh ? path.slice(path.lastIndexOf('/') + 1) : undefined)
  },
}))
let shown = 0
const offered: unknown[] = []
const revealed: string[] = []
vi.mock('@tauri-apps/plugin-dialog', () => ({
  save: (options: { defaultPath?: string }) => {
    shown += 1
    offered.push(options.defaultPath)
    return Promise.resolve(typed)
  },
}))
vi.mock('@tauri-apps/plugin-opener', () => ({
  revealItemInDir: (path: string) => {
    revealed.push(path)
    return Promise.resolve()
  },
}))
const heard: string[] = []
vi.mock('../../link-index/src/api', () => ({
  links: {
    noteSaved: (path: string) => void heard.push(`saved ${path}`),
    cameBack: (path: string) => void heard.push(`came back ${path}`),
  },
}))
const { deliver, insideFolder, writeFile } = await import('./save')
beforeEach(() => {
  calls.length = 0
  heard.length = 0
  onDisk.clear()
  shown = 0
  offered.length = 0
  revealed.length = 0
})
const written = (): Map<string, unknown> =>
  new Map(
    calls
      .filter((one) => one.command === 'write_note' || one.command === 'write_bytes')
      .map((one) => [String(one.args.path), one.args.content ?? one.args.bytes]),
  )
describe('writing a file', () => {
  test('text goes through the note writer, as text', async () => {
    await writeFile('C:/notes/Note.md', 'the words')
    expect(calls).toEqual([{ command: 'write_note', args: { path: 'C:/notes/Note.md', content: 'the words' } }])
  })
  test('bytes go through the byte writer, as bytes', async () => {
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2])
    await writeFile('C:/notes/Note.docx', bytes)
    expect(calls).toEqual([{ command: 'write_bytes', args: { path: 'C:/notes/Note.docx', bytes } }])
  })
  test('either way the link index is told, so an export saved into a space is linkable', async () => {
    await writeFile('C:/notes/Note.md', 'the words')
    await writeFile('C:/notes/Note.docx', new Uint8Array([1]))
    expect(heard).toEqual(['saved C:/notes/Note.md', 'came back C:/notes/Note.docx'])
  })
  test('bytes never reach the note writer, which would mangle them', async () => {
    await writeFile('C:/a.png', new Uint8Array([0xff, 0xd8]))
    expect(calls.map((one) => one.command)).toEqual(['write_bytes'])
  })
  test('a picture of any size crosses as its bytes, neither as digits nor as base64', async () => {
    const big = new Uint8Array(60_000).map((_, at) => at % 256)
    await writeFile('C:/big.png', big)
    expect(calls[0]?.args.bytes).toBe(big)
    expect(calls[0]?.args.base64).toBeUndefined()
  })
  test('an empty file is still a file', async () => {
    await writeFile('C:/empty.txt', '')
    expect(calls).toEqual([{ command: 'write_note', args: { path: 'C:/empty.txt', content: '' } }])
  })
})
describe('a path inside a package', () => {
  test('is a file under the folder it is joined onto', () => {
    expect(insideFolder('text.md')).toBe(true)
    expect(insideFolder('assets/one.png')).toBe(true)
    expect(insideFolder('assets/a..b.png')).toBe(true)
  })
  test('is not one that climbs out of it', () => {
    expect(insideFolder('../escaped.png')).toBe(false)
    expect(insideFolder('assets/../../escaped.png')).toBe(false)
    expect(insideFolder('assets\\..\\..\\escaped.png')).toBe(false)
  })
  test('is not an absolute one either', () => {
    expect(insideFolder('/etc/passwd')).toBe(false)
    expect(insideFolder('C:/Windows/System32/x.dll')).toBe(false)
    expect(insideFolder('\\\\server\\share\\x')).toBe(false)
  })
})
describe('a note with files beside it', () => {
  const note = '# Trip\n![](assets/image.png)\n'
  const picture = new Uint8Array([1, 2, 3])
  test('lands at the name the dialog was given, not the one it was offered', async () => {
    onDisk.add('/out/Trip.md')
    typed = '/out/Trip (copy).md'
    const target = await deliver(
      'Trip',
      'md',
      'Markdown',
      {
        files: [
          { path: 'Trip.md', body: note },
          { path: 'assets/image.png', body: picture },
        ],
        folder: false,
      },
      undefined,
    )
    expect(target).toBe('/out/Trip (copy).md')
    expect(written().get('/out/Trip (copy).md')).toBe(note)
    expect(written().has('/out/Trip.md')).toBe(false)
  })
  test('the files it brings step aside, and the note is told where they landed', async () => {
    onDisk.add('/out/assets/image.png')
    typed = '/out/Trip.md'
    await deliver(
      'Trip',
      'md',
      'Markdown',
      {
        files: [
          { path: 'Trip.md', body: note },
          { path: 'assets/image.png', body: picture },
        ],
        folder: false,
        relink: (landed) => note.replace('assets/image.png', landed.get('assets/image.png') ?? ''),
      },
      undefined,
    )
    expect(written().has('/out/assets/image.png')).toBe(false)
    expect(written().get('/out/assets/image 2.png')).toEqual(picture)
    expect(written().get('/out/Trip.md')).toBe('# Trip\n![](assets/image 2.png)\n')
  })
  test('the rest are named after the name typed, and never write over an earlier one', async () => {
    onDisk.add('/out/Holiday 2.png')
    typed = '/out/Holiday.png'
    const page = (at: number) => new Uint8Array([at])
    await deliver(
      'Trip',
      'png',
      'PNG',
      {
        files: [
          { path: 'Trip.png', body: page(1) },
          { path: 'Trip 2.png', body: page(2) },
        ],
        folder: false,
      },
      undefined,
    )
    expect([...written().keys()].sort()).toEqual(['/out/Holiday 2 2.png', '/out/Holiday.png'])
    expect(written().get('/out/Holiday.png')).toEqual(page(1))
  })
})
describe('a save handed the answer to its dialog', () => {
  const text = { text: 'the words', mime: 'text/markdown' }
  test('lands where the answer says and shows no dialog', async () => {
    typed = '/dialog/Plan.md'
    const asked: boolean[] = []
    const target = await deliver('Plan', 'md', 'Markdown', text, (write) => {
      asked.push(write)
      return Promise.resolve('/agent/Plan.md')
    })
    expect(target).toBe('/agent/Plan.md')
    expect(asked).toEqual([true])
    expect(written().get('/agent/Plan.md')).toBe('the words')
    expect(shown).toBe(0)
  })
  test('writes nothing and shows no dialog when the answer is no', async () => {
    typed = '/dialog/Plan.md'
    expect(await deliver('Plan', 'md', 'Markdown', text, () => Promise.resolve(null))).toBeNull()
    expect(written().size).toBe(0)
    expect(shown).toBe(0)
  })
  test('leaves no trace for the person: their next dialog does not open in its folder, and no file manager shows it', async () => {
    await deliver('Plan', 'md', 'Markdown', text, () => Promise.resolve('/agent-drop/Plan.md'))
    expect(revealed).toEqual([])
    typed = '/dialog/Plan.md'
    await deliver('Plan', 'md', 'Markdown', text, undefined)
    expect(String(offered.at(-1))).not.toContain('agent-drop')
  })
  test('without an answer asks the person', async () => {
    typed = '/dialog/Plan.md'
    expect(await deliver('Plan', 'md', 'Markdown', text, undefined)).toBe('/dialog/Plan.md')
    expect(shown).toBe(1)
  })
})
describe('a file saved into a folder shared to be read', () => {
  test('is told as the folder shared to read, writes nothing there and is not revealed', async () => {
    const { providePort } = await import('@orden/contracts')
    const { SHARED_TO_READ } = await import('../../platform/src/api')
    const said: string[] = []
    const gate = providePort('writes.gate', {
      refuses: (path) => (path.startsWith('/theirs/') ? 'read' : null),
      holdsSpaceAt: () => false,
    })
    const told = providePort('shell.notice', { say: (words: string) => said.push(words) })
    try {
      typed = '/theirs/Trip.md'
      expect(await deliver('Trip', 'md', 'Markdown', { text: '# Trip', mime: 'text/markdown' }, undefined)).toBeNull()
      expect(said).toEqual([SHARED_TO_READ])
      expect(written()).toEqual(new Map())
      expect(revealed).toEqual([])
    } finally {
      gate()
      told()
    }
  })
})
