import 'fake-indexeddb/auto'
import { type NoteIndex, resolveFile, resolveNote, resolveRelative } from '@orden/editor'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { SpaceRoles } from '../../../../test/roles'
import type { Planned } from './plan'

const { desk, disk, emptied, put, under, words } = await import('../test/disk')
vi.mock('../../platform/src/tauri', () => ({
  invoke: (command: string, args: Record<string, unknown>) => disk.invoke(command, args),
  joinPath: (dir: string, relative: string) => `${dir}/${relative}`,
  isNative: false,
  platform: () => 'linux',
}))
vi.mock('../../workspace/src/api', () => ({ workspace: desk }))
vi.mock('../../sync-store/src/api', () => ({ sync: { nudge: () => undefined } }))
const { importFolder, placedIn } = await import('./apply')
const readOnly = new SpaceRoles()
beforeEach(async () => {
  await emptied()
  readOnly.clear()
  desk.recorded.length = desk.came.length = 0
  desk.pageNoteForPdf.mockClear()
  await put('/Space/Mine.md', 'mine')
})
const note = (path: string, text: string): Planned => ({ kind: 'note', path, text })
const file = (path: string, body = 'x'): Planned => ({
  kind: 'file',
  path,
  bytes: async () => new TextEncoder().encode(body),
})
const asIs = (path: string) => path
const placed = (files: Planned[], there: string[] = [], named = asIs) => placedIn(files, 'Vault', there, named)
function textAt(files: readonly Planned[], path: string): string {
  const found = files.find((one) => one.path === path)
  if (found?.kind !== 'note') throw new Error(`no note at ${path}`)
  return found.text
}
async function wordsOf(files: readonly Planned[], path: string): Promise<string> {
  const found = files.find((one) => one.path === path)
  return found?.kind === 'file' ? new TextDecoder().decode(await found.bytes()) : ''
}
describe('an import', () => {
  const told = () => ({ failed: [] as string[], onFailed: vi.fn() })
  test('comes whole into a new folder, with its times, as one thing to undo, and links reach their notes in it', async () => {
    const times = { modified: 1_600_000_000_000, created: 1_500_000_000_000 }
    const files = [
      { ...note('Sub/Plan.md', '# Plan\n\nWords\n'), times },
      note('Home.md', 'See [[/Sub/Plan]].'),
      file('Sub/map.png'),
    ]
    expect(await importFolder(files, '/Space', 'Notion', told())).toBe('/Space/Notion')
    expect(await under('/Space')).toEqual([
      '/Space/Mine.md',
      '/Space/Notion/Home.md',
      '/Space/Notion/Sub/Plan.md',
      '/Space/Notion/Sub/map.png',
    ])
    expect(await words('/Space/Notion/Sub/Plan.md')).toBe('Words\n')
    expect(await words('/Space/Notion/Home.md')).toBe('See [[/Notion/Sub/Plan]].')
    expect(await disk.invoke('file_stamp', { path: '/Space/Notion/Sub/Plan.md' })).toMatchObject(times)
    expect(desk.recorded).toEqual([{ kind: 'import', path: '/Space/Notion', folder: true }])
    expect(desk.came).toEqual(['folder /Space/Notion'])
  })
  test('made again comes into a folder of its own and leaves the first one as it is', async () => {
    await importFolder([note('A.md', 'one')], '/Space', 'Notion', told())
    await put('/Space/Notion/A.md', 'one, and more')
    expect(await importFolder([note('A.md', 'one')], '/Space', 'Notion', told())).toBe('/Space/Notion 2')
    expect(await words('/Space/Notion/A.md')).toBe('one, and more')
    expect(await words('/Space/Notion 2/A.md')).toBe('one')
  })
  test('turns a paper that is pages to write on into a notebook where it landed', async () => {
    await importFolder([{ ...file('Lecture.pdf'), kind: 'file', pages: true } as Planned], '/Space', 'Papers', told())
    expect(desk.pageNoteForPdf.mock.calls).toEqual([['/Space/Papers/Lecture.pdf']])
  })
  const three = [note('A.md', 'a'), file('b.png'), note('C.md', 'c')]
  test.each([1, 2, 3])('stopped after %i of its files leaves the space as it was', async (most) => {
    let landed = 0
    const seen: unknown[] = []
    const stopping = {
      onLanded: () => (landed += 1),
      onFailed: vi.fn(),
      stopped: () => landed === most,
    }
    disk.before = async (command) => {
      if (command.startsWith('write_')) seen.push(await disk.there('/Space/Notion'))
    }
    expect(await importFolder(three, '/Space', 'Notion', stopping)).toBeNull()
    expect(landed).toBe(most)
    expect(seen).toEqual(Array.from({ length: most }, () => false))
    expect(await under('/Space')).toEqual(['/Space/Mine.md'])
    expect([desk.recorded, desk.came]).toEqual([[], []])
  })
  test('that cannot take its place leaves the space as it was', async () => {
    disk.before = (command) => {
      if (command === 'rename_note') throw new Error('the disk is full')
    }
    await expect(importFolder(three, '/Space', 'Notion', told())).rejects.toThrow('the disk is full')
    expect(await under('/Space')).toEqual(['/Space/Mine.md'])
    expect(desk.recorded).toEqual([])
  })
  test('after one that was killed midway holds nothing of it', async () => {
    await put('/Space/.import.orden.tmp/Half.md', 'half')
    await importFolder([note('A.md', 'a')], '/Space', 'Notion', told())
    expect(await under('/Space')).toEqual(['/Space/Mine.md', '/Space/Notion/A.md'])
  })
  test('names the file that failed and brings the rest, and with none brought makes no folder', async () => {
    const telling = told()
    disk.before = (command, args) => {
      if (command === 'write_bytes' && String(args.path).endsWith('b.png')) throw new Error('disk full')
    }
    await importFolder(three, '/Space', 'Notion', telling)
    expect(telling.onFailed.mock.calls).toEqual([[{ path: 'b.png', why: 'Disk full' }]])
    expect(await under('/Space/Notion')).toEqual(['/Space/Notion/A.md', '/Space/Notion/C.md'])
    await expect(importFolder([file('b.png')], '/Space', 'Other', telling)).rejects.toThrow('could not be written')
    expect((await under('/Space')).filter((path) => !path.startsWith('/Space/Notion/'))).toEqual(['/Space/Mine.md'])
  })
  test.each(['../../outside.md', '../Mine.md', 'C:/Windows/hosts'])(
    'holding %s, a path outside its folder, is refused before anything is written',
    async (path) => {
      const wrote: string[] = []
      disk.before = (command) => {
        if (command.startsWith('write_')) wrote.push(command)
      }
      await expect(
        importFolder([note('Plan.md', 'x'), note(path, 'not yours')], '/Space', 'Notion', told()),
      ).rejects.toThrow(/outside its folder/)
      expect(wrote).toEqual([])
      expect(await under('/Space')).toEqual(['/Space/Mine.md'])
    },
  )
  test('into a space shared to be read is refused before anything is written', async () => {
    readOnly.add('/Space')
    await expect(importFolder(three, '/Space', 'Notion', told())).rejects.toThrow('could not be written')
    expect(await under('/Space')).toEqual(['/Space/Mine.md'])
  })
})
describe('a name the disk will not hold as it is', () => {
  const named = (path: string) =>
    path
      .split('/')
      .map((part) => part.replace(/^(kit|s|con)(?=\.|$)/i, '_$1'))
      .join('/')
  test.each([
    ['by name', 'Kit.md', '[[Kit]], [[kit|the kit]]', '[[_Kit]], [[_Kit|the kit]]'],
    ['in a table', 'Kit.md', '| a |\n| --- |\n| [[Kit\\|k]] |', '| a |\n| --- |\n| [[_Kit\\|k]] |'],
    ['to a picture', 'a/s.png', '![](a/s.png "The view")', '![](a/_s.png "The view")'],
    ['as a reference', 'a/s.png', '![s][s]\n\n[s]: a/s.png\n', '![s][s]\n\n[s]: a/_s.png\n'],
    ['but words and code are not links', 'Kit.md', '\\[[Kit]] `[[Kit]]` [[Kit]]', '\\[[Kit]] `[[Kit]]` [[_Kit]]'],
    ['through a folder', 'Con/Buy.md', '[[Con/Buy]]', '[[Vault/_Con/Buy]]'],
  ])('changes, and the links follow it: %s', (_, path, said, landed) => {
    const out = placed([note('T.md', said), path.endsWith('.md') ? note(path, '# N') : file(path)], [], named)
    expect(out[1]?.path).toBe(named(path))
    expect(textAt(out, 'T.md')).toBe(landed)
  })
  test('changes, and a canvas and a base follow it', async () => {
    const board = '{"nodes":[{"id":"a","type":"file","file":"Con/Plan.md"}],"edges":[]}'
    const out = placed(
      [
        note('Con/Plan.md', 'x'),
        file('Board.canvas', board),
        file('All.base', 'filters: file.inFolder("Con")\n'),
        note('Home.md', '```base\nfilters: file.inFolder("Con")\n```\n'),
      ],
      [],
      named,
    )
    expect(await wordsOf(out, 'Board.canvas')).toBe(board.replace('Con/', 'Vault/_Con/'))
    expect(await wordsOf(out, 'All.base')).toBe('filters: file.inFolder("Vault/_Con")\n')
    expect(textAt(out, 'Home.md')).toBe('```base\nfilters: file.inFolder("Vault/_Con")\n```\n')
  })
})
describe('two files of one import', () => {
  test('that differ only in case or accents each keep a place, and a notebook stays with its paper', () => {
    const paths = (...given: string[]) => placed(given.map((path) => file(path))).map((one) => one.path)
    expect(paths('A.md', 'a.md')).toEqual(['A.md', 'a 2.md'])
    expect(paths('Caf\u00e9.md', 'Cafe\u0301.md')).toEqual(['Caf\u00e9.md', 'Cafe\u0301 2.md'])
    expect(paths('R.pages', 'r.pages.pdf', 'r.pages')).toEqual(['R.pages', 'r 2.pages.pdf', 'r 2.pages'])
  })
})
describe('what is written from the top of the vault', () => {
  test('a wikilink names its note from the top of the space, and one to nothing stays', () => {
    const out = placed([
      note('Projects/Plan.md', 'x'),
      file('Trips/Map.png'),
      note('Home.md', '[[/Projects/Plan]], [[/Projects/Plan#Goals|goals]], ![[/Trips/Map.png]], [[/Else/A]]'),
    ])
    expect(textAt(out, 'Home.md')).toBe(
      '[[/Vault/Projects/Plan]], [[/Vault/Projects/Plan#Goals|goals]], ![[/Vault/Trips/Map.png]], [[/Else/A]]',
    )
  })
  test('a canvas still shows the notes and pictures it showed', async () => {
    const board = (at: string) =>
      JSON.stringify({
        nodes: [
          { id: 'a', type: 'file', file: `${at}Plan.md` },
          { id: 'c', type: 'group', label: 'G', background: `${at}Trips/Map.png` },
          { id: 'd', type: 'file', file: 'https://example.com/a.png' },
        ],
        edges: [],
      })
    const out = placed([note('Plan.md', 'x'), file('Trips/Map.png'), file('Boards/B.canvas', board(''))])
    expect(JSON.parse(await wordsOf(out, 'Boards/B.canvas'))).toEqual(JSON.parse(board('Vault/')))
  })
  test('a base still filters the folders it filtered, in a file or drawn in a note', async () => {
    const base = (at: string) =>
      `filters:\n  and:\n    - file.inFolder("${at}Projects")\n    - file.folder != "${at}Projects/Old"\n    - status == "Projects"\n`
    const drawn = (at: string) => `Words\n\n\`\`\`base\n${base(at)}\`\`\`\n\n    file.inFolder("Projects")\n`
    const crlf = (at: string) => `Words\r\n\r\n\`\`\`base\r\nfilters: file.inFolder("${at}Projects")\r\n\`\`\`\r\n`
    const files = [file('P.base', base('')), note('Home.md', drawn('')), note('Win.md', crlf(''))]
    const out = placed([note('Projects/Plan.md', 'x'), ...files])
    expect(await wordsOf(out, 'P.base')).toBe(base('Vault/'))
    expect(textAt(out, 'Home.md')).toBe(drawn('Vault/'))
    expect(textAt(out, 'Win.md')).toBe(crlf('Vault/'))
  })
  test.each([
    ['shown as code', '````md\n```base\nfilters: file.inFolder("Projects")\n```\n````\n'],
    ['in an item of a list', '- ```base\n  filters: file.inFolder("Projects")\n  ```\n'],
  ])('a base %s in a note is left as it was written', (_, said) => {
    expect(textAt(placed([note('Home.md', said)]), 'Home.md')).toBe(said)
  })
})
describe('a link by name', () => {
  function reached(files: Planned[], from: string, there: string[] = []) {
    const out = placed(files, there)
    const paths = [...there, ...out.map((one) => `Vault/${one.path}`)]
    const ref = (path: string) => ({
      path,
      name: (path.split('/').pop() ?? path).replace(/\.md$/, ''),
      headings: [],
      blocks: [],
      aliases: [],
    })
    const index: NoteIndex = {
      notes: paths.filter((path) => /\.(md|url)$/.test(path)).map(ref),
      files: paths.filter((path) => !/\.(md|url)$/.test(path)),
      path: `Vault/${from}`,
      read: () => Promise.resolve(null),
    }
    const text = textAt(out, from)
    return [...text.matchAll(/!?\[\[([^\]|#]+)|\]\(<?([^)>]+)>?\)/g)].map(([whole, wiki, markdown]) => {
      if (whole.startsWith('![[')) return resolveFile(index, wiki ?? '', 'wikilink')
      if (wiki !== undefined) return resolveNote(index, wiki)?.path
      const target = decodeURIComponent(markdown ?? '')
      return resolveRelative(index, target)?.path ?? resolveFile(index, target, 'markdown')
    })
  }
  test('reaches what it came with, not the namesake the space holds', () => {
    const files = [
      note('Ideas.md', 'x'),
      file('cover.png'),
      note('P/Plan.md', 'x'),
      file('T/cat 1.png'),
      note('GitHub.md', 'x'),
      note(
        'Daily/Day.md',
        '[[Ideas]] [[Ideas#Later]] ![[cover.png]] [p](Plan.md) ![](<cat 1.png>) [q](Plan) [[GitHub]]',
      ),
    ]
    const there = ['Ideas.md', 'cover.png', 'Plan.md', 'cat 1.png', 'GitHub.url']
    expect(reached(files, 'Daily/Day.md', there)).toEqual([
      'Vault/Ideas.md',
      'Vault/Ideas.md',
      'Vault/cover.png',
      'Vault/P/Plan.md',
      'Vault/T/cat 1.png',
      'Vault/P/Plan.md',
      'Vault/GitHub.md',
    ])
  })
  test('that already reaches what it came with stays as it was written', () => {
    const said = 'See [[Ideas]], [[Plan]] and [it](Plan.md).'
    const files = [note('Ideas.md', 'x'), note('Plan.md', 'x'), note('Day.md', said)]
    expect(textAt(placed(files, ['Ideas.md', 'Archive/Old/Plan.md']), 'Day.md')).toBe(said)
  })
  test('reaches its own where the folder is named like one inside it', () => {
    const files = [
      note('Plan.md', 'x'),
      note('Vault/Plan.md', 'x'),
      file('cover.png'),
      file('Vault/cover.png'),
      note('Home.md', '[[Vault/Plan]] [x](Vault/Plan.md) ![[Vault/cover.png]]'),
    ]
    expect(reached(files, 'Home.md')).toEqual(['Vault/Vault/Plan.md', 'Vault/Vault/Plan.md', 'Vault/Vault/cover.png'])
  })
})
