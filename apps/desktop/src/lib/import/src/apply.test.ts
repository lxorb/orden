import { SpaceRoles } from '../../../../test/roles'
import { memoryStorage } from '../../../../test/disk'
import { type NoteIndex, resolveFile, resolveNote, resolveRelative } from '@orden/editor'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { freshAnswer } from '../../../../test/disk'
import type { ImportPlan, Planned } from './plan'
vi.stubGlobal('localStorage', memoryStorage())
const readOnly = new SpaceRoles()

const wrote: { command: string; path: string }[] = []
let refusing: string | null = null
let timeless: string | null = null
const recorded: unknown[] = []
const said = new Map<string, string>()
const onDisk = new Set<string>()
const kept = new Map<string, Uint8Array>()
const listed = new Map<string, string[]>()
const timed: Record<string, unknown>[] = []
const disk = { folds: false, native: false }
const asDisk = (path: string) =>
  disk.folds ? path.normalize('NFC').toLowerCase().replaceAll('\u03c2', '\u03c3') : path
const held = (path: string) => [...said.keys(), ...onDisk].find((one) => asDisk(one) === asDisk(path)) ?? null
vi.mock('../../platform/src/tauri', () => ({
  invoke: (command: string, args: Record<string, unknown>) => {
    if (command === 'file_stamp') {
      return Promise.resolve(onDisk.has(String(args.path)) ? { modified: 1, len: 1 } : null)
    }
    if (command === 'path_exists') return Promise.resolve(onDisk.has(String(args.path)) || kept.has(String(args.path)))
    if (command === 'read_file') {
      const bytes = kept.get(String(args.path))
      return bytes ? Promise.resolve(bytes.slice().buffer) : Promise.reject(new Error('nothing there'))
    }
    if ((command === 'read_note' || command === 'read_asset') && onDisk.has(String(args.path))) {
      return Promise.resolve('')
    }
    if (command === 'read_note' || command === 'read_asset') {
      return Promise.reject(new Error('nothing there'))
    }
    if (command === 'read_tree') {
      const root = String(args.root)
      const paths = listed.get(root) ?? []
      return Promise.resolve({
        children: paths.map((path) => ({ path: `${root}/${path}`, is_dir: false, children: [] })),
      })
    }
    if (args.path === refusing) return Promise.reject(new Error('the disk is full'))
    if (command === 'write_note' && args.fresh !== undefined) {
      const wanted = String(args.path)
      let name = wanted
      for (let number = 2; held(name) !== null; number += 1) name = wanted.replace(/(\.[^./]*)$/, ` ${number}$1`)
      said.set(name, String(args.content))
      kept.set(name, new TextEncoder().encode(String(args.content)))
      wrote.push({ command, path: name })
      return Promise.resolve(name.slice(name.lastIndexOf('/') + 1))
    }
    if (command === 'write_note') said.set(held(String(args.path)) ?? String(args.path), String(args.content))
    if (command === 'set_file_times' && args.path === timeless) return Promise.reject(new Error('read-only'))
    if (command === 'set_file_times') timed.push(args)
    wrote.push({ command, path: String(args.path) })
    if (command === 'write_bytes' && typeof args.fresh === 'string') {
      kept.set(String(args.path), args.bytes as Uint8Array)
      return Promise.resolve(freshAnswer(args))
    }
    return Promise.resolve()
  },
  joinPath: (dir: string, relative: string) => `${dir}/${relative}`,
  get isNative() {
    return disk.native
  },
  platform: () => 'linux',
}))
const came: string[] = []
const described: [string, unknown][] = []
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    activeSpace: { root: '/Space' },
    files: [],
    undone: { record: (action: unknown) => void recorded.push(action) },
    pageNoteForPdf: (path: string) => {
      const note = path.replace(/\.pdf$/, '.pages')
      kept.set(note, new TextEncoder().encode('{}'))
      kept.set(`${note}.pdf`, kept.get(path) ?? new Uint8Array())
      kept.delete(path)
      return Promise.resolve(note)
    },
    itemMeta: { set: (path: string, patch: unknown) => void described.push([path, patch]) },
    loadTree: () => Promise.resolve(),
    fileCame: (path: string) => {
      came.push(path)
      return Promise.resolve()
    },
  },
}))
const heard: string[] = []
vi.mock('../../link-index/src/api', async (original) => ({
  ...(await original<object>()),
  links: {
    noteSaved: (path: string) => void heard.push(`saved ${path}`),
    cameBack: (path: string) => void heard.push(`came back ${path}`),
  },
}))
vi.mock('../../sync-store/src/api', () => ({ sync: { nudge: () => undefined } }))
const { applyImport, restamped } = await import('./apply')
const { sha256 } = await import('../../platform/src/bytes')
beforeEach(() => {
  disk.folds = false
  disk.native = false
  wrote.length = 0
  heard.length = 0
  recorded.length = 0
  refusing = null
  timeless = null
  readOnly.clear()
  onDisk.clear()
  kept.clear()
  listed.clear()
  said.clear()
  described.length = 0
  timed.length = 0
})
const pathsOf = (landed: readonly { path: string }[]) => landed.map((one) => one.path)
const planOf = (files: Planned[]): ImportPlan => ({ format: 'markdown', files, lost: [] })
const note = (path: string, text: string): Planned => ({ kind: 'note', path, text })
const file = (path: string): Planned => ({ kind: 'file', path, bytes: async () => Uint8Array.from([1]) })
function textAt(files: readonly Planned[], path: string): string {
  const found = files.find((one) => one.path === path)
  if (found?.kind !== 'note') throw new Error(`no note at ${path}`)
  return found.text
}
describe('where an import lands', () => {
  test('is inside the folder it was given', () => {
    const stamped = restamped(planOf([note('A.md', '# A'), file('assets/x.png')]), new Set(), 'In')
    expect(stamped.map((one) => one.path)).toEqual(['In/A.md', 'In/assets/x.png'])
  })
  test('is the space itself when no folder was named', () => {
    const stamped = restamped(planOf([note('A.md', '# A')]), new Set(), '')
    expect(stamped[0]?.path).toBe('A.md')
  })
  test('has a wikilink written from the top of the vault name its note from the top of the space', () => {
    const plan = planOf([
      note('Projects/Plan.md', '# P'),
      file('Trips/Map.png'),
      note('Home.md', 'See [[/Projects/Plan]], [[/Projects/Plan#Goals|goals]] and ![[/Trips/Map.png]].'),
    ])
    expect(textAt(restamped(plan, new Set(), 'Inbox'), 'Inbox/Home.md')).toBe(
      'See [[/Inbox/Projects/Plan]], [[/Inbox/Projects/Plan#Goals|goals]] and ![[/Inbox/Trips/Map.png]].',
    )
    expect(textAt(restamped(plan, new Set(['inbox/projects/plan.md']), 'Inbox'), 'Inbox/Home.md')).toBe(
      'See [[/Inbox/Projects/Plan 2]], [[/Inbox/Projects/Plan 2#Goals|goals]] and ![[/Inbox/Trips/Map.png]].',
    )
  })
  test('keeps a wikilink from the top that names nothing in the vault as it was written', () => {
    const stamped = restamped(planOf([note('Home.md', 'See [[/Elsewhere/Plan]].')]), new Set(), 'Inbox')
    expect(textAt(stamped, 'Inbox/Home.md')).toBe('See [[/Elsewhere/Plan]].')
  })
})
describe('a name that is already taken', () => {
  test('steps aside rather than writing over what is there', () => {
    const taken = new Set(['a.md'])
    const stamped = restamped(planOf([note('A.md', '# A')]), taken, '')
    expect(stamped[0]?.path).toBe('A 2.md')
  })
  test('and the links inside the import follow it', () => {
    const taken = new Set(['kit.md'])
    const stamped = restamped(
      planOf([note('Trip.md', 'See [[Kit]] and [[Kit|the kit]].'), note('Kit.md', '# Kit')]),
      taken,
      '',
    )
    expect(stamped.map((one) => one.path)).toEqual(['Trip.md', 'Kit 2.md'])
    expect(textAt(stamped, 'Trip.md')).toBe('See [[Kit 2]] and [[Kit 2|the kit]].')
  })
  test('a link to a web shortcut follows it, written with its ending or without', () => {
    const plan = planOf([note('Trip.md', 'See [[Docs.url]] and [[Docs]].'), file('Docs.url')])
    expect(textAt(restamped(plan, new Set(['docs.url']), ''), 'Trip.md')).toBe('See [[Docs 2.url]] and [[Docs 2]].')
  })
  test('a link to a web shortcut is written with its ending where a note of its name lies beside it', () => {
    const plan = planOf([note('Trip.md', 'See [[Docs]].'), file('Docs.url')])
    expect(textAt(restamped(plan, new Set(['In/Docs.md']), 'In'), 'In/Trip.md')).toBe('See [[/In/Docs.url|Docs]].')
  })
  test('a picture that steps aside is still the picture the note shows', () => {
    const taken = new Set(['assets/shot.png'])
    const stamped = restamped(planOf([note('Trip.md', '![](assets/shot.png)'), file('assets/shot.png')]), taken, '')
    expect(textAt(stamped, 'Trip.md')).toBe('![](assets/shot%202.png)')
  })
  test('a picture a reference names follows it', () => {
    const taken = new Set(['assets/shot.png'])
    const stamped = restamped(
      planOf([note('Trip.md', '![shot][s]\n\n[s]: assets/shot.png\n'), file('assets/shot.png')]),
      taken,
      '',
    )
    expect(textAt(stamped, 'Trip.md')).toBe('![shot][s]\n\n[s]: assets/shot%202.png\n')
  })
  test('a wikilink escaped with a backslash is words, and stays as it was', () => {
    const taken = new Set(['plan.md'])
    const stamped = restamped(
      planOf([note('Help.md', 'Write \\[[Plan]] to link the plan: [[Plan]].\n'), note('Plan.md', '# Plan')]),
      taken,
      '',
    )
    expect(textAt(stamped, 'Help.md')).toBe('Write \\[[Plan]] to link the plan: [[Plan 2]].\n')
  })
  test('a picture a vault embeds by its name follows it, its size and all', () => {
    const taken = new Set(['brain/photo.png', 'brain/home.md'])
    const stamped = restamped(
      planOf([note('Home.md', 'Look: ![[photo.png]] and ![[photo.png|300]]\n'), file('photo.png')]),
      taken,
      'Brain',
    )
    expect(stamped.map((one) => one.path)).toEqual(['Brain/Home 2.md', 'Brain/photo 2.png'])
    expect(textAt(stamped, 'Brain/Home 2.md')).toBe('Look: ![[photo 2.png]] and ![[photo 2.png|300]]\n')
  })
  test('a link from a note in a folder follows it too', () => {
    const taken = new Set(['assets/shot.png'])
    const stamped = restamped(
      planOf([note('Deep/Trip.md', '![](../assets/shot.png)'), file('assets/shot.png')]),
      taken,
      '',
    )
    expect(textAt(stamped, 'Deep/Trip.md')).toBe('![](../assets/shot%202.png)')
  })
  test('a link written as an example in code stays as it was written', () => {
    const guide = 'Type `[[Plan]]` to link, or [[Plan]].\n\n```\n[[Plan]] and ![](shot.png)\n```\n'
    const stamped = restamped(
      planOf([note('Guide.md', guide), note('Plan.md', '# Plan'), file('shot.png')]),
      new Set(['plan.md', 'shot.png']),
      '',
    )
    expect(textAt(stamped, 'Guide.md')).toBe(
      'Type `[[Plan]]` to link, or [[Plan 2]].\n\n```\n[[Plan]] and ![](shot.png)\n```\n',
    )
  })
  test('a canvas card follows the note it shows', async () => {
    const board = '{"nodes":[{"id":"a","type":"file","file":"Plan.md"}],"edges":[]}'
    const stamped = restamped(
      planOf([
        note('Plan.md', '# Plan'),
        { kind: 'file', path: 'Board.canvas', bytes: async () => new TextEncoder().encode(board) },
      ]),
      new Set(['plan.md']),
      '',
    )
    const canvas = stamped.find((one) => one.path === 'Board.canvas')
    expect(canvas?.kind === 'file' && new TextDecoder().decode(await canvas.bytes())).toBe(
      board.replace('Plan.md', 'Plan 2.md'),
    )
  })
  test('a canvas landed in a folder still shows the notes and pictures it showed', async () => {
    const board = JSON.stringify({
      nodes: [
        { id: 'a', type: 'file', file: 'Plan.md' },
        { id: 'b', type: 'file', file: 'Trips/Map.png' },
        { id: 'c', type: 'group', label: 'G', background: 'Trips/Map.png' },
        { id: 'd', type: 'file', file: 'https://example.com/a.png' },
      ],
      edges: [],
    })
    const stamped = restamped(
      planOf([
        note('Plan.md', '# Plan'),
        file('Trips/Map.png'),
        { kind: 'file', path: 'Boards/Board.canvas', bytes: async () => new TextEncoder().encode(board) },
      ]),
      new Set(['vault/plan.md']),
      'Vault',
    )
    const canvas = stamped.find((one) => one.path === 'Vault/Boards/Board.canvas')
    expect(JSON.parse(canvas?.kind === 'file' ? new TextDecoder().decode(await canvas.bytes()) : '{}')).toEqual({
      nodes: [
        { id: 'a', type: 'file', file: 'Vault/Plan 2.md' },
        { id: 'b', type: 'file', file: 'Vault/Trips/Map.png' },
        { id: 'c', type: 'group', label: 'G', background: 'Vault/Trips/Map.png' },
        { id: 'd', type: 'file', file: 'https://example.com/a.png' },
      ],
      edges: [],
    })
  })
  test('a base landed in a folder still filters the folders it filtered', async () => {
    const base = [
      'filters:',
      '  and:',
      '    - file.inFolder("Projects")',
      '    - file.folder != "Projects/Old"',
      'views:',
      '  - type: table',
      '    name: Mine',
      '    filters: file.path.startsWith("Projects/Mine") && status == "Projects"',
      '',
    ].join('\n')
    const stamped = restamped(
      planOf([
        note('Projects/Plan.md', '# Plan'),
        { kind: 'file', path: 'Projects.base', bytes: async () => new TextEncoder().encode(base) },
      ]),
      new Set(),
      'Vault',
    )
    const landed = stamped.find((one) => one.path === 'Vault/Projects.base')
    expect(landed?.kind === 'file' && new TextDecoder().decode(await landed.bytes())).toBe(
      base
        .replace('"Projects")', '"Vault/Projects")')
        .replace('"Projects/Old"', '"Vault/Projects/Old"')
        .replace('"Projects/Mine"', '"Vault/Projects/Mine"'),
    )
  })
  test('a base drawn in a note landed in a folder still filters the folders it filtered', () => {
    const said = (folder: string) =>
      `# Home\n\n\`\`\`base\nfilters: file.inFolder("${folder}")\n\`\`\`\n\n    file.inFolder("Projects")\n`
    const stamped = restamped(planOf([note('Home.md', said('Projects'))]), new Set(), 'Vault')
    expect(textAt(stamped, 'Vault/Home.md')).toBe(said('Vault/Projects'))
  })
  test('a base drawn in a note written with Windows line ends still filters the folders it filtered', async () => {
    const said = (folder: string) => `# Home\r\n\r\n\`\`\`base\r\nfilters: file.inFolder("${folder}")\r\n\`\`\`\r\n`
    const files = await vaultLanded([], ['Home.md', said('Projects')])
    expect(textAt(files, 'Inbox/Home.md')).toBe(said('Inbox/Projects'))
  })
  test('a folder note and its folder step aside together', () => {
    const base = '```base\nfilters:\n  and:\n    - file.folder + ".md" == this.file.path\n```\n'
    const stamped = restamped(
      planOf([
        note('Home.md', 'See [[Tasks]] and [[Buy milk]].'),
        note('Tasks/Buy milk.md', '# Buy milk'),
        note('Tasks.md', base),
        note('Tasks/Sub.md', '# Sub'),
        note('Tasks/Sub/Deep.md', '# Deep'),
      ]),
      new Set(['tasks.md', 'tasks/buy milk.md']),
      '',
    )
    expect(stamped.map((one) => one.path)).toEqual([
      'Home.md',
      'Tasks 2/Buy milk.md',
      'Tasks 2.md',
      'Tasks 2/Sub.md',
      'Tasks 2/Sub/Deep.md',
    ])
    expect(textAt(stamped, 'Home.md')).toBe('See [[Tasks 2]] and [[Buy milk]].')
  })
  test('a base that filters a folder follows the folder when it steps aside', async () => {
    const base = (folder: string) =>
      `filters:\n  or:\n    - file.inFolder("${folder}")\n    - file.path.startsWith("${folder}/Sub/")\n    - file.inFolder("Other")\n`
    const drawn = (folder: string) => `# Home\n\n\`\`\`base\n${base(folder)}\`\`\`\n`
    for (const [folder, taken] of [
      ['', 'tasks.md'],
      ['In', 'in/tasks.md'],
    ] as const) {
      const stamped = restamped(
        planOf([
          note('Tasks.md', '# T'),
          note('Tasks/Buy milk.md', '# B'),
          note('Home.md', drawn('Tasks')),
          { kind: 'file', path: 'Tasks.base', bytes: async () => new TextEncoder().encode(base('Tasks')) },
        ]),
        new Set([taken]),
        folder,
      )
      const inside = (path: string) => (folder ? `${folder}/${path}` : path)
      const landed = stamped.find((one) => one.path === inside('Tasks.base'))
      const other = (text: string) => (folder ? text.replace('"Other"', `"${folder}/Other"`) : text)
      expect(stamped.map((one) => one.path)).toContain(inside('Tasks 2/Buy milk.md'))
      expect(landed?.kind === 'file' && new TextDecoder().decode(await landed.bytes())).toBe(
        other(base(inside('Tasks 2'))),
      )
      expect(textAt(stamped, inside('Home.md'))).toBe(other(drawn(inside('Tasks 2'))))
    }
  })
  test('a link that names the folder follows the folder when it steps aside', () => {
    const stamped = restamped(
      planOf([
        note('Home.md', 'See [[Tasks/Buy milk]], [[tasks/Sub/Deep|deep]] and [[Sub/Deep]].'),
        note('Tasks.md', '# T'),
        note('Tasks/Buy milk.md', '# B'),
        note('Tasks/Sub/Deep.md', '# D'),
      ]),
      new Set(['tasks.md']),
      '',
    )
    expect(textAt(stamped, 'Home.md')).toBe('See [[Tasks 2/Buy milk]], [[Tasks 2/Sub/Deep|deep]] and [[Sub/Deep]].')
  })
  test('a markdown link written from the top follows its note when it steps aside', () => {
    const stamped = restamped(
      planOf([
        note('Notes/Day.md', 'See [p](Projects/Plan.md) and [q](/Projects/Plan.md).'),
        note('Projects/Plan.md', '# P'),
      ]),
      new Set(['projects/plan.md']),
      '',
    )
    expect(textAt(stamped, 'Notes/Day.md')).toBe('See [p](Projects/Plan%202.md) and [q](/Projects/Plan%202.md).')
  })
  test('a folder the space already fills moves its folder note aside with it', () => {
    const stamped = restamped(
      planOf([note('Tasks.md', '# Tasks'), note('Tasks/Buy milk.md', '# Buy milk')]),
      new Set(['tasks/old.md']),
      'In',
    )
    expect(stamped.map((one) => one.path)).toEqual(['In/Tasks.md', 'In/Tasks/Buy milk.md'])
    const filled = restamped(
      planOf([note('Tasks.md', '# Tasks'), note('Tasks/Buy milk.md', '# Buy milk')]),
      new Set(['tasks/old.md']),
      '',
    )
    expect(filled.map((one) => one.path)).toEqual(['Tasks 2.md', 'Tasks 2/Buy milk.md'])
  })
  test('two of the import1s own notes cannot land on one name', () => {
    const taken = new Set(['a.md', 'a 2.md'])
    const stamped = restamped(planOf([note('A.md', 'one'), note('A.md', 'two')]), taken, '')
    expect(stamped.map((one) => one.path)).toEqual(['A 3.md', 'A 4.md'])
  })
  test('a folder that takes the case of its folder note is named in that case by the links into it', () => {
    const plan = planOf([note('plan.md', 'x'), note('Home.md', '![p](Plan/a.png)'), file('Plan/a.png')])
    const [, home, picture] = restamped(plan, new Set(), '')
    expect(picture?.path).toBe('plan/a.png')
    expect(home).toMatchObject({ text: '![p](plan/a.png)' })
  })
  test('counts as taken whatever the case of the name', () => {
    const stamped = restamped(planOf([note('Plan.md', 'x')]), new Set(['PLAN.MD']), '')
    expect(stamped[0]?.path).toBe('Plan 2.md')
  })
  test('counts as taken however its accents are composed', () => {
    const decomposed = 'Cafe\u0301.md'
    const stamped = restamped(planOf([note(decomposed, 'x')]), new Set(['caf\u00e9.md']), '')
    expect(stamped[0]?.path).toBe('Cafe\u0301 2.md')
  })
})
async function vaultLanded(taken: string[], ...files: [string, string?][]): Promise<Planned[]> {
  const { readAs } = await import('./read')
  const { sourceOf } = await import('./sources')
  const sources = [['.obsidian/app.json', '{}'] as const, ...files].map(([path, body]) =>
    sourceOf(path, new TextEncoder().encode(body ?? 'x')),
  )
  return restamped(await readAs('obsidian', sources), new Set(taken), 'Inbox')
}
describe('a vault landed beside notes of the same name', () => {
  test('keeps a link to the root Plan on it when only Projects/Plan steps aside', async () => {
    const files = await vaultLanded(
      ['inbox/projects/plan.md'],
      ['Plan.md', '# The root plan'],
      ['Projects/Plan.md', '# The project plan'],
      ['Home.md', 'Start with [[Plan]].'],
    )
    expect(files.map((one) => one.path)).toContain('Inbox/Projects/Plan 2.md')
    expect(textAt(files, 'Inbox/Home.md')).toBe('Start with [[Plan]].\n')
  })
  test('has a link that names the folder follow its note when it steps aside', async () => {
    const files = await vaultLanded(
      ['inbox/projects/plan.md'],
      ['Plan.md', '# The root plan'],
      ['Projects/Plan.md', '# The project plan'],
      ['Home.md', 'See [[Projects/Plan]].'],
    )
    expect(textAt(files, 'Inbox/Home.md')).toBe('See [[Inbox/Projects/Plan 2]].\n')
  })
  test('has a link written from the top of the vault still name its note from the top of the space', async () => {
    const { setLinkWriting } = await import('../../link-format/src/api')
    for (const format of ['absolute', 'shortest'] as const) {
      setLinkWriting(format)
      try {
        const files = await vaultLanded(
          ['inbox/projects/plan.md'],
          ['Projects/Plan.md', '# The project plan'],
          ['Areas/Plan.md', '# The area plan'],
          ['Notes/Near.md', '# Near'],
          ['Notes/Sub/Day.md', 'See [[Projects/Plan]], [[Near]] and [x](../Near.md).\n\n[r]: /Notes/Near.md\n'],
        )
        expect(textAt(files, 'Inbox/Notes/Sub/Day.md')).toBe(
          format === 'absolute'
            ? 'See [Projects/Plan](Inbox/Projects/Plan%202.md), [Near](Inbox/Notes/Near.md) and [x](Inbox/Notes/Near.md).\n\n[r]: /Inbox/Notes/Near.md\n'
            : 'See [Projects/Plan](Inbox/Projects/Plan%202.md), [Near](Near.md) and [x](Near.md).\n\n[r]: /Inbox/Notes/Near.md\n',
        )
      } finally {
        setLinkWriting('wikilink')
      }
    }
  })
  test('has a link written in another case follow its note', async () => {
    const files = await vaultLanded(['inbox/kit.md'], ['Kit.md', '# Kit'], ['Trip.md', 'Pack the [[kit]].'])
    expect(files.map((one) => one.path)).toContain('Inbox/Kit 2.md')
    expect(textAt(files, 'Inbox/Trip.md')).toBe('Pack the [[Kit 2]].\n')
  })
  test('has a link with words in a table follow its note when it steps aside', async () => {
    const files = await vaultLanded(
      ['inbox/kit.md'],
      ['Kit.md', '# Kit'],
      ['Trip.md', '| What | Where |\n| --- | --- |\n| [[Kit\\|the kit]] | hall |\n'],
    )
    expect(textAt(files, 'Inbox/Trip.md')).toBe('| What | Where |\n| --- | --- |\n| [[Kit 2\\|the kit]] | hall |\n')
  })
  test('has a markdown link to a picture follow it with its title kept', async () => {
    const files = await vaultLanded(['inbox/shot.png'], ['shot.png'], ['Trip.md', '![](shot.png "The view")'])
    expect(files.map((one) => one.path)).toContain('Inbox/shot 2.png')
    expect(textAt(files, 'Inbox/Trip.md')).toBe('![](shot%202.png "The view")\n')
  })
  test('has a markdown link to a page of a PDF follow it with the page kept', async () => {
    const files = await vaultLanded(['inbox/paper.pdf'], ['Paper.pdf'], ['Trip.md', 'Read [page 3](Paper.pdf#page=3).'])
    expect(textAt(files, 'Inbox/Trip.md')).toBe('Read [page 3](Paper%202.pdf#page=3).\n')
  })
  test('has a picture whose name holds brackets follow it when it steps aside', async () => {
    const files = await vaultLanded(
      ['inbox/screenshot (1).png'],
      ['Screenshot (1).png'],
      ['Trip.md', '![](Screenshot%20(1).png)'],
    )
    expect(files.map((one) => one.path)).toContain('Inbox/Screenshot (1) 2.png')
    expect(textAt(files, 'Inbox/Trip.md')).toBe('![](Screenshot%20%281%29%202.png)\n')
  })
})
function spaceIndex(notes: readonly string[], files: readonly string[], from: string): NoteIndex {
  const ref = (path: string) => ({
    path,
    name: (path.split('/').pop() ?? path).replace(/\.md$/, ''),
    headings: [],
    blocks: [],
    aliases: [],
  })
  return { notes: notes.map(ref), files, path: from, read: () => Promise.resolve(null) }
}
function targetsIn(text: string): string[] {
  return [...text.matchAll(/\[\[([^\]|#]+)/g)].map((one) => one[1] ?? '')
}
describe('a vault landed in a folder of a space that holds notes of the same name', () => {
  test('has a link by name reach the note it came with, not the namesake already there', async () => {
    const files = await vaultLanded(
      ['Ideas.md', 'cover.png'],
      ['Ideas.md', '# v'],
      ['cover.png'],
      ['Daily/Day.md', 'See [[Ideas]], [[Ideas#Later]] and ![[cover.png]].'],
    )
    const landed = files.map((one) => one.path)
    const index = spaceIndex(
      ['Ideas.md', ...landed.filter((path) => path.endsWith('.md'))],
      ['cover.png', ...landed.filter((path) => !path.endsWith('.md'))],
      'Inbox/Daily/Day.md',
    )
    const [ideas, later, cover] = targetsIn(textAt(files, 'Inbox/Daily/Day.md'))
    expect(resolveNote(index, ideas ?? '')?.path).toBe('Inbox/Ideas.md')
    expect(resolveNote(index, later ?? '')?.path).toBe('Inbox/Ideas.md')
    expect(resolveFile(index, cover ?? '', 'wikilink')).toBe('Inbox/cover.png')
    expect(textAt(files, 'Inbox/Daily/Day.md')).toBe(
      'See [[Inbox/Ideas|Ideas]], [[Inbox/Ideas#Later]] and ![[Inbox/cover.png]].\n',
    )
  })
  test('has a picture by name reach the one it came with when the space holds one beside the link', async () => {
    const files = await vaultLanded(['Inbox/Daily/cover.png'], ['A/cover.png'], ['Daily/Day.md', '![[cover.png]]'])
    const landed = files.map((one) => one.path)
    const index = spaceIndex(
      landed.filter((path) => path.endsWith('.md')),
      ['Inbox/Daily/cover.png', ...landed.filter((path) => !path.endsWith('.md'))],
      'Inbox/Daily/Day.md',
    )
    const [cover] = targetsIn(textAt(files, 'Inbox/Daily/Day.md'))
    expect(resolveFile(index, cover ?? '', 'wikilink')).toBe('Inbox/A/cover.png')
  })
  test('keeps a link by name that already reaches the note it came with', async () => {
    const files = await vaultLanded(
      ['Ideas.md', 'Archive/Old/Plan.md'],
      ['Ideas.md', '# v'],
      ['Plan.md', '# p'],
      ['Day.md', 'See [[Ideas]] and [[Plan]].'],
    )
    expect(textAt(files, 'Inbox/Day.md')).toBe('See [[Ideas]] and [[Plan]].\n')
  })
  test('has a link in a table keep its cell when it names the note from the top', async () => {
    const files = await vaultLanded(
      ['Ideas.md'],
      ['Ideas.md', '# v'],
      ['Daily/Day.md', '| What |\n| --- |\n| [[Ideas]] |\n'],
    )
    expect(textAt(files, 'Inbox/Daily/Day.md')).toBe('| What |\n| --- |\n| [[Inbox/Ideas\\|Ideas]] |\n')
  })
  test('has a markdown link by name reach the note it came with, not a space note under the folder of the link', () => {
    const out = restamped(
      planOf([note('Daily/Note.md', 'See [the plan](Plan.md)'), note('Projects/Plan.md', '# Plan')]),
      new Set(['Archive/Daily/Plan.md']),
      '',
    )
    const text = textAt(out, 'Daily/Note.md')
    const index = spaceIndex(['Archive/Daily/Plan.md', 'Daily/Note.md', 'Projects/Plan.md'], [], 'Daily/Note.md')
    const target = decodeURIComponent(/\]\(<?([^)>]+)>?\)/.exec(text)?.[1] ?? '')
    expect(resolveRelative(index, target)?.path).toBe('Projects/Plan.md')
  })
  test('has a markdown link to a file at the top of the vault reach it, not the namesake beside the link', () => {
    const out = restamped(
      planOf([
        note('Plan.md', '# mine'),
        file('cat.png'),
        note('Daily/Day.md', 'See [the plan](Plan.md) and ![](cat.png).'),
      ]),
      new Set(['Daily/Plan.md', 'Daily/cat.png']),
      '',
    )
    const text = textAt(out, 'Daily/Day.md')
    const index = spaceIndex(['Plan.md', 'Daily/Plan.md', 'Daily/Day.md'], ['cat.png', 'Daily/cat.png'], 'Daily/Day.md')
    const targets = [...text.matchAll(/\]\(<?([^)>]+)>?\)/g)].map((one) => decodeURIComponent(one[1] ?? ''))
    expect(resolveRelative(index, targets[0] ?? '')?.path).toBe('Plan.md')
    expect(resolveFile(index, targets[1] ?? '', 'markdown')).toBe('cat.png')
  })
  test('has a markdown link by name reach the note it came with, not the namesake at the top', () => {
    const out = restamped(
      planOf([
        note('Projects/Plan.md', '# mine'),
        file('Trips/cat 1.png'),
        note('Daily/Day.md', 'See [the plan](Plan.md), ![](<cat 1.png>) and [Plan](Plan).\n\n[p]: Plan.md\n'),
      ]),
      new Set(['Plan.md', 'cat 1.png']),
      'Inbox',
    )
    const text = textAt(out, 'Inbox/Daily/Day.md')
    const index = spaceIndex(
      ['Plan.md', 'Inbox/Projects/Plan.md', 'Inbox/Daily/Day.md'],
      ['cat 1.png', 'Inbox/Trips/cat 1.png'],
      'Inbox/Daily/Day.md',
    )
    const targets = [...text.matchAll(/\]\(<?([^)>]+)>?\)|\]: (\S+)/g)].map((one) =>
      decodeURIComponent(one[1] ?? one[2] ?? ''),
    )
    expect(text).toBe(
      'See [the plan](../Projects/Plan.md), ![](<../Trips/cat%201.png>) and [Plan](../Projects/Plan.md).\n\n[p]: ../Projects/Plan.md\n',
    )
    expect(resolveRelative(index, targets[0] ?? '')?.path).toBe('Inbox/Projects/Plan.md')
    expect(resolveFile(index, targets[1] ?? '', 'markdown')).toBe('Inbox/Trips/cat 1.png')
  })
  test('keeps a markdown link by name that already reaches the note it came with', () => {
    const out = restamped(
      planOf([note('Projects/Plan.md', '# mine'), note('Daily/Day.md', 'See [it](Plan.md).')]),
      new Set(['Archive/Old/Deep/Plan.md']),
      'Inbox',
    )
    expect(textAt(out, 'Inbox/Daily/Day.md')).toBe('See [it](Plan.md).')
  })
  test('has a link by name reach the note it came with, not a web shortcut of that name', () => {
    const out = restamped(
      planOf([note('GitHub.md', '# mine'), note('Daily/Day.md', 'See [[GitHub]].')]),
      new Set(['GitHub.url']),
      'Vault',
    )
    const text = textAt(out, 'Vault/Daily/Day.md')
    const index = spaceIndex(['GitHub.url', 'Vault/GitHub.md', 'Vault/Daily/Day.md'], [], 'Vault/Daily/Day.md')
    expect(text).toBe('See [[Vault/GitHub|GitHub]].')
    expect(resolveNote(index, targetsIn(text)[0] ?? '')?.path).toBe('Vault/GitHub.md')
  })
  test('names the note from the very top when even its path is held beside the link', () => {
    const stamped = restamped(
      planOf([note('Projects/Ideas.md', '# v'), note('Daily/Projects/Day.md', 'See [[Projects/Ideas]].')]),
      new Set(['Daily/Projects/Ideas.md']),
      '',
    )
    const index = spaceIndex(
      ['Daily/Projects/Ideas.md', 'Projects/Ideas.md', 'Daily/Projects/Day.md'],
      [],
      'Daily/Projects/Day.md',
    )
    const text = textAt(stamped, 'Daily/Projects/Day.md')
    expect(text).toBe('See [[/Projects/Ideas|Projects/Ideas]].')
    expect(resolveNote(index, targetsIn(text)[0] ?? '')?.path).toBe('Projects/Ideas.md')
  })
})
describe('a vault landed in a folder named like one of its own folders', () => {
  const landedIn = (files: Planned[], folder: string, from: string, taken: string[] = []) => {
    const out = restamped(planOf(files), new Set(taken), folder)
    const paths = [...taken, ...out.map((one) => one.path)]
    const index = spaceIndex(
      paths.filter((path) => path.endsWith('.md')),
      paths.filter((path) => !path.endsWith('.md')),
      from,
    )
    return { text: textAt(out, from), index }
  }
  test('has a wikilink with a folder reach its note, not another note of the import', () => {
    const { text, index } = landedIn(
      [
        note('Plan.md', '# top plan'),
        note('Projects/Plan.md', '# project plan'),
        note('Home.md', 'See [[Projects/Plan]]'),
      ],
      'Projects',
      'Projects/Home.md',
    )
    expect(resolveNote(index, targetsIn(text)[0] ?? '')?.path).toBe('Projects/Projects/Plan.md')
  })
  test('has a markdown link with a folder reach its note, not another note of the import', () => {
    const { text, index } = landedIn(
      [
        note('Plan.md', '# top plan'),
        note('Work/Projects/Plan.md', '# project plan'),
        note('Home.md', 'See [x](Projects/Plan.md)'),
      ],
      'Projects',
      'Projects/Home.md',
    )
    const target = decodeURIComponent(/\]\(<?([^)>]+)>?\)/.exec(text)?.[1] ?? '')
    expect(resolveRelative(index, target)?.path).toBe('Projects/Work/Projects/Plan.md')
  })
  test('has a picture with a folder show its file, not another file of the import', () => {
    const { text, index } = landedIn(
      [file('cover.png'), file('A/cover.png'), note('Home.md', '![[A/cover.png]]')],
      'A',
      'A/Home.md',
    )
    expect(resolveFile(index, targetsIn(text)[0] ?? '', 'wikilink')).toBe('A/A/cover.png')
  })
  test('has a markdown link by name reach its note, not one of the import ending in the folder and name', () => {
    const { text, index } = landedIn(
      [note('B.md', 'See [x](A.md)'), note('B/A.md', '# a'), note('In/A/A.md', '# deep')],
      'A',
      'A/B.md',
    )
    const target = decodeURIComponent(/\]\(<?([^)>]+)>?\)/.exec(text)?.[1] ?? '')
    expect(resolveRelative(index, target)?.path).toBe('A/B/A.md')
  })
  test('keeps a markdown link by name that reaches its note by the path from its folder', () => {
    const { text } = landedIn(
      [note('A/B/Plan.md', '# far'), note('In/Plan.md', '# near'), note('B/A.md', 'See [x](Plan.md)')],
      '',
      'B/A.md',
      ['A/B/A.md'],
    )
    expect(text).toBe('See [x](Plan.md)')
  })
})
test('an import into a space that is not the one open has a link by name reach the note it came with, not that space’s namesake', async () => {
  listed.set('/Other', ['Ideas.md', 'cover.png'])
  await applyImport(
    planOf([note('Ideas.md', '# mine'), file('cover.png'), note('Daily/Day.md', 'See [[Ideas]] and ![[cover.png]].')]),
    { root: '/Other', folder: 'Vault' },
  )
  expect(said.get('/Other/Vault/Daily/Day.md')).toBe('See [[Vault/Ideas|Ideas]] and ![[Vault/cover.png]].')
})
test('two notes an import holds apart but the disk holds as one both land, each under a name of its own', async () => {
  disk.folds = true
  onDisk.add('/Space/Vault/\u03c3.md')
  said.set('/Space/Vault/\u03c3.md', 'there')
  const landed = await applyImport(
    planOf([note('\u03b1\u03c2.md', 'one'), note('\u03b1\u03c3.md', 'two'), note('\u03c2.md', 'mine')]),
    { root: '/Space', folder: 'Vault' },
  )
  expect([...said.values()].sort()).toEqual(['mine', 'one', 'there', 'two'])
  expect(new Set(pathsOf(landed)).size).toBe(3)
  expect(pathsOf(landed).every((path) => said.has(path))).toBe(true)
})
describe('a note whose first heading is its name', () => {
  test('lands without it, since its title is its name, and any other heading stays', async () => {
    await applyImport(
      planOf([
        note('Plan.md', '# Plan\n\nWords\n'),
        note('What Now.md', '# What? Now\n'),
        note('Else.md', '# Other\n'),
      ]),
      { root: '/Space', folder: '' },
    )
    expect(said.get('/Space/Plan.md')).toBe('Words\n')
    expect(said.get('/Space/What Now.md')).toBe('# What? Now\n')
    expect(said.get('/Space/Else.md')).toBe('# Other\n')
  })
})
describe('the times a note was written', () => {
  test('come with it, after its words are written', async () => {
    const times = { modified: 1_600_000_000_000, created: 1_500_000_000_000 }
    await applyImport(
      planOf([{ ...note('Old.md', 'Old words'), times }, { ...file('photo.png'), times }, note('New.md', '')]),
      {
        root: '/Space',
        folder: '',
      },
    )
    expect(timed).toEqual([
      { path: '/Space/Old.md', ...times },
      { path: '/Space/photo.png', ...times },
    ])
    const order = wrote.map((one) => `${one.command} ${one.path}`)
    expect(order.indexOf('set_file_times /Space/Old.md')).toBeGreaterThan(order.indexOf('write_note /Space/Old.md'))
  })
  test('that cannot be kept leave the note written all the same', async () => {
    timeless = '/Space/Old.md'
    const times = { modified: 1_600_000_000_000 }
    const landed = await applyImport(planOf([{ ...note('Old.md', 'Old words'), times }]), {
      root: '/Space',
      folder: '',
    })
    expect(pathsOf(landed)).toEqual(['/Space/Old.md'])
    expect(said.get('/Space/Old.md')).toBe('Old words')
  })
})
describe('an import into a space that already holds an earlier copy', () => {
  test('does not write over a picture the file list does not show', async () => {
    onDisk.add('/Space/Brain/photo.png')
    onDisk.add('/Space/Brain/.obsidian/app.json')
    const landed = await applyImport(
      planOf([note('Home.md', 'Look: ![[photo.png]]\n'), file('photo.png'), file('.obsidian/app.json')]),
      { root: '/Space', folder: 'Brain' },
    )
    expect(pathsOf(landed)).toEqual([
      '/Space/Brain/Home.md',
      '/Space/Brain/photo 2.png',
      '/Space/Brain/.obsidian/app 2.json',
    ])
  })
  test('has the note follow the picture that stepped aside', async () => {
    onDisk.add('/Space/Brain/photo.png')
    await applyImport(planOf([note('Home.md', 'Look: ![[photo.png]]\n'), file('photo.png')]), {
      root: '/Space',
      folder: 'Brain',
    })
    expect(said.get('/Space/Brain/Home.md')).toBe('Look: ![[photo 2.png]]\n')
    expect(wrote.map((one) => one.path)).not.toContain('/Space/Brain/photo.png')
  })
  test('does not write over notes of a space that is not the one open', async () => {
    onDisk.add('/Other/Brain/Home.md')
    onDisk.add('/Other/Brain/Home 2.md')
    const landed = await applyImport(planOf([note('Home.md', '# Home, the new copy\n')]), {
      root: '/Other',
      folder: 'Brain',
    })
    expect(pathsOf(landed)).toEqual(['/Other/Brain/Home 3.md'])
  })
})
describe('an import made again into the same folder', () => {
  const again = () =>
    applyImport(
      planOf([
        note('Tasks.md', 'All'),
        note('Tasks/Trip.md', 'See [[Kit]].'),
        { ...note('Kit.md', 'Tent'), times: { modified: 1 } },
        { ...file('photo.png'), times: { modified: 2 } },
      ]),
      { root: '/Space', folder: 'In' },
    )
  test('reads what already stands one file after another, so a vault of any size can come twice', async () => {
    let open = 0
    let most = 0
    const film = (at: number): Planned => ({
      ...file(`Film ${at}.mp4`),
      kind: 'file',
      bytes: async () => {
        most = Math.max(most, (open += 1))
        await new Promise((go) => setTimeout(go))
        open -= 1
        return Uint8Array.from([1])
      },
    })
    const vault = planOf(Array.from({ length: 40 }, (_, at) => film(at)))
    await applyImport(vault, { root: '/Space', folder: 'In' })
    const second = await applyImport(vault, { root: '/Space', folder: 'In' })
    expect(second.filter((one) => one.fresh)).toEqual([])
    expect(most).toBe(1)
  })
  test('finds what already landed, writes only what is missing, and claims nothing it did not write', async () => {
    const first = await again()
    said.delete('/Space/In/Kit.md')
    kept.delete('/Space/In/Kit.md')
    listed.set('/Space', ['In/Tasks.md', 'In/Tasks/Trip.md', 'In/Tasks/Mine.md'])
    wrote.length = recorded.length = timed.length = 0
    const second = await again()
    expect(pathsOf(second)).toEqual(pathsOf(first))
    expect(second.map((one) => one.fresh)).toEqual([false, false, true, false])
    expect(wrote.map((one) => one.path)).toEqual(['/Space/In/Kit.md', '/Space/In/Kit.md'])
    expect(timed).toEqual([{ path: '/Space/In/Kit.md', modified: 1 }])
    expect(recorded).toMatchObject([{ paths: ['/Space/In/Kit.md'] }])
  })
  test('lands beside a note written in since, with every link to it, and leaves that note as it is', async () => {
    await again()
    const mine = new TextEncoder().encode('Tent and stove')
    kept.set('/Space/In/Kit.md', mine)
    expect(pathsOf(await again())).toEqual([
      '/Space/In/Tasks.md',
      '/Space/In/Tasks/Trip 2.md',
      '/Space/In/Kit 2.md',
      '/Space/In/photo.png',
    ])
    expect(kept.get('/Space/In/Kit.md')).toBe(mine)
    expect(said.get('/Space/In/Tasks/Trip 2.md')).toBe('See [[Kit 2]].')
  })
})
describe('a notebook and its paper', () => {
  test('a PDF named as a notebook’s paper steps aside from the note already there', () => {
    const stamped = restamped(planOf([file('Report.pages.pdf')]), new Set(['Report.pages']), '')
    expect(stamped[0]?.path).toBe('Report.pages 2.pdf')
  })
  test('a notebook steps aside from a PDF already there under its paper’s name', () => {
    const stamped = restamped(planOf([file('Report.pages')]), new Set(['report.pages.pdf']), '')
    expect(stamped[0]?.path).toBe('Report 2.pages')
  })
  test('a note and its paper that come together stay together', () => {
    const stamped = restamped(planOf([file('Report.pages.pdf'), file('Report.pages')]), new Set(['Report.pages']), '')
    expect(stamped.map((one) => one.path)).toEqual(['Report 2.pages.pdf', 'Report 2.pages'])
  })
  test('a pair inside a folder note’s folder goes with the folder, and stays a pair', () => {
    const stamped = restamped(
      planOf([file('Tasks/Report.pages.pdf'), note('Tasks.md', '# Tasks'), file('Tasks/Report.pages')]),
      new Set(['Tasks.md']),
      '',
    )
    expect(stamped.map((one) => one.path)).toEqual(['Tasks 2/Report.pages.pdf', 'Tasks 2.md', 'Tasks 2/Report.pages'])
  })
  test('a PDF steps aside from a notebook the file list does not show', async () => {
    onDisk.add('/Other/Report.pages')
    const landed = await applyImport(planOf([file('Report.pages.pdf')]), {
      root: '/Other',
      folder: '',
    })
    expect(pathsOf(landed)).toEqual(['/Other/Report.pages 2.pdf'])
  })
})
test('a paper brought in as a notebook is claimed as both its files, and one that already stood is left a paper', async () => {
  const paper = (path: string): Planned => ({
    kind: 'file',
    path,
    bytes: async () => Uint8Array.from([1]),
    pages: true,
  })
  kept.set('/Space/Mine.pdf', Uint8Array.from([1]))
  const landed = await applyImport(planOf([paper('Mine.pdf'), paper('New.pdf')]), { root: '/Space', folder: '' })
  expect(pathsOf(landed)).toEqual(['/Space/Mine.pdf', '/Space/New.pages'])
  expect(recorded).toMatchObject([
    {
      paths: ['/Space/New.pages'],
      wrote: {
        '/Space/New.pages': [await sha256('{}')],
        '/Space/New.pages.pdf': [await sha256(Uint8Array.from([1]))],
      },
    },
  ])
})
describe('a path no space would take', () => {
  const target = { root: '/Work', folder: '' }
  test('is refused before a single file is written, when it climbs out', async () => {
    const plan = planOf([note('Plan.md', '# Plan'), note('../../outside.md', '# not yours')])
    await expect(applyImport(plan, target)).rejects.toThrow(/outside the space/)
    expect(wrote).toEqual([])
  })
  test('and when it names a disk of its own', async () => {
    const plan = planOf([file('C:/Windows/System32/drivers/etc/hosts')])
    await expect(applyImport(plan, target)).rejects.toThrow(/outside the space/)
    expect(wrote).toEqual([])
  })
  test.each([
    ['a folder on the disk, which holds no such name, with one it does, and its links follow', '/Work', '_aux/_con'],
    ['a space Orden keeps as it is', '/spaces/.orden/Work/Work', 'aux/con'],
  ])('while a name Windows keeps for a device is written to %s', async (_, root, name) => {
    disk.native = true
    const plan = planOf([note('Q: Home.md', 'See [[aux/con]].\n'), note('aux/con.md', 'x')])
    const landed = await applyImport(plan, { root, folder: '' })
    expect(pathsOf(landed)).toEqual([`${root}/Q: Home.md`, `${root}/${name}.md`])
    expect(landed[0]?.file).toMatchObject({ text: `See [[${name}]].\n` })
  })
  test('while an import of ordinary names writes every one of them', async () => {
    const landed = await applyImport(planOf([note('Plan.md', '# Plan'), file('assets/x.png')]), {
      root: '/Work',
      folder: 'In',
    })
    expect(wrote).toEqual([
      { command: 'write_note', path: '/Work/In/Plan.md' },
      { command: 'write_bytes', path: '/Work/In/assets/x.png' },
    ])
    expect(pathsOf(landed)).toEqual(['/Work/In/Plan.md', '/Work/In/assets/x.png'])
  })
  test('and tells the link index about each of them, a picture as much as a note', async () => {
    await applyImport(planOf([note('Plan.md', '# Plan'), file('assets/x.png')]), {
      root: '/Work',
      folder: '',
    })
    expect(heard).toEqual(['saved /Work/Plan.md', 'came back /Work/assets/x.png'])
  })
  test('and says each of them was made, as every file operation is said', async () => {
    came.length = 0
    await applyImport(planOf([note('Plan.md', '# Plan'), file('assets/x.png')]), {
      root: '/Work',
      folder: '',
    })
    expect(came).toEqual(['/Work/Plan.md', '/Work/assets/x.png'])
  })
})
test('an import that fails partway is still one thing to undo for what it wrote', async () => {
  refusing = '/Space/C.md'
  await expect(
    applyImport(planOf([note('A.md', 'a'), note('B.md', 'b'), note('C.md', 'c')]), {
      root: '/Space',
      folder: '',
    }),
  ).rejects.toThrow('the disk is full')
  expect(recorded).toEqual([
    {
      kind: 'import',
      paths: ['/Space/A.md', '/Space/B.md'],
      wrote: { '/Space/A.md': [await sha256('a')], '/Space/B.md': [await sha256('b')] },
    },
  ])
})
test('a space shared to be read is refused before a single file is written', async () => {
  readOnly.add('/Theirs')
  const plan = planOf([note('Plan.md', '# Plan'), file('assets/x.png')])
  await expect(applyImport(plan, { root: '/Theirs', folder: 'In' })).rejects.toThrow(/could not be written/)
  expect(wrote).toEqual([])
  expect(recorded).toEqual([])
})
