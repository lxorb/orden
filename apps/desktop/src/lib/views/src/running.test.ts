import { SpaceRoles } from '../../../../test/roles'
import { memoryStorage } from '../../../../test/disk'
import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { changesIn } from '../../../../test/changes'
vi.stubGlobal('localStorage', memoryStorage())
const theirs = new SpaceRoles()

const { written, listed, moved, plan, before, writing, ran, shut, disk } = vi.hoisted(() => ({
  disk: { read: '', reads: 0, full: false },
  shut: new Set<string>(),
  ran: [] as { base: { guarded?: boolean; text?: string } }[][],
  writing: { pairs: [] as unknown[], now: 0, most: 0, hold: Promise.resolve() },
  before: [] as unknown[][],
  written: new Map<string, string>(),
  listed: new Set<string>(),
  moved: [] as string[],
  plan: { folder: '' },
}))
vi.mock('@orden/bases', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@orden/bases')>()),
  repeatDue: (note: { made?: unknown }) => (note.made === '2026-10-24' ? null : { day: '2026-10-24', missed: [] }),
  readBase: (text: string) => {
    const base = { text, orden: { id: 'tasks' }, filters: text === 'broken' ? 'status == (' : undefined, extra: {} }
    if (text === 'round') base.extra = base
    return base
  },
  readAutomations: () => [],
}))
vi.mock('./automate', () => ({
  planned: (bases: (typeof ran)[number], removed: unknown[]) => {
    before.push(removed)
    ran.push(bases)
    return {
      writes: writing.pairs,
      moves: plan.folder ? [{ row: { root: '/s/Shared', path: 'Inbox/a.md' }, folder: plan.folder }] : [],
      notices: [],
    }
  },
}))
vi.mock('./act', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./act')>()),
  writeEachUnasked: async (pairs: { row: unknown; change: { note?: unknown } }[], changing: (row: unknown) => void) => {
    writing.now++
    writing.most = Math.max(writing.most, writing.now)
    await writing.hold
    writing.now--
    const changed = pairs.filter((one) => one.change.note)
    for (const { row } of changed) changing(row)
    return { written: changed.length, left: [] }
  },
}))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    spaces: [{ id: 'shared', name: 'Shared', root: '/s/Shared' }],
    move: async (from: string, to: string) => void moved.push(`${from} -> ${to}`),
    activeSpace: { id: 'shared', name: 'Shared', root: '/s/Shared' },
    documentAt: () => null,
    freeName: (dir: string, wanted: string) => (listed.has(`${dir}/${wanted}`) ? `${wanted} 2` : wanted),
    freeNameOnDisk: (dir: string, wanted: string) =>
      Promise.resolve(written.has(`${dir}/${wanted}`) ? wanted.replace(/\.md$/, ' 2.md') : wanted),
    fileCame: async () => undefined,
    noteText: async (path: string) => written.get(path) ?? '---\nrepeat: daily\n---\n',
    loadTree: async () => undefined,
    undone: { stack: [] },
  },
}))
vi.mock('../../rows/src/rows.svelte', () => ({
  rows: {
    get shown() {
      return this.of
    },
    ready: true,
    of: () => [
      {
        kind: 'note',
        path: 'Templates/Daily.md',
        file: { basename: 'Daily' },
        note: { repeat: 'daily', folder: 'Before' },
      },
    ],
  },
}))
vi.mock('./templates', () => ({
  templatesFolder: async () => 'Templates',
  templateWords: async () => '# Daily\n',
}))
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  invoke: async () => undefined,
  readText: async (path: string) => (
    disk.reads++,
    { 'Round.base': 'round', 'Broken.base': 'broken' }[path.split('/').at(-1) ?? ''] ?? disk.read
  ),
}))
vi.mock('../../file-writes/src/api', async (original) => {
  const changes = changesIn(written)
  return {
    ...(await original<typeof import('../../file-writes/src/api')>()),
    ...changes,
    writeIfAbsent: (path: string, text: string) =>
      disk.full ? Promise.reject(new Error('no space left on device')) : changes.writeIfAbsent(path, text),
  }
})
vi.mock('../../protect/src/api', () => ({
  protection: { locked: (path: string) => [...shut].some((one) => path.startsWith(one)) },
}))
vi.mock('../reminders/platform', () => ({ show: () => undefined }))
const { basesAre, heard, heardChange, repeatTemplates } = await import('./running')
const { inFlight: moving } = await import('../../file-ops/src/api')
const TEMPLATE = '/s/Shared/Templates/Daily.md'
const names = (folder: string) => written.set(TEMPLATE, `---\nrepeat: daily\nfolder: ${folder}\n---\n`)
basesAre(['/s/Shared/Tasks.base'])
vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
const settle = async () => {
  await vi.advanceTimersByTimeAsync(150)
  await vi.dynamicImportSettled()
}
beforeEach(() => {
  before.length = 0
  written.clear()
  names('')
  moved.length = 0
})
test('a base somebody else could have written runs under the guard any other reader of it runs under', async () => {
  plan.folder = ''
  theirs.share('/s/Shared')
  ran.length = 0
  try {
    heard('/s/Shared', 'Inbox/a.md', [])
    await settle()
  } finally {
    theirs.clear()
  }
  expect(ran.at(-1)?.map((one) => one.base.guarded)).toEqual([true])
})
test('a base that no guard or no filter can read stops no other base, neither then nor later', async () => {
  plan.folder = ''
  ran.length = 0
  theirs.share('/s/Shared')
  basesAre(['/s/Shared/Round.base', '/s/Shared/Broken.base', '/s/Shared/Tasks.base'])
  onTestFinished(() => {
    theirs.clear()
    basesAre(['/s/Shared/Tasks.base'])
  })
  for (const path of ['Inbox/a.md', 'Inbox/b.md']) {
    heard('/s/Shared', path, [])
    await settle()
  }
  expect(ran.map((bases) => bases.length)).toEqual([1, 1])
})
test('a base runs by what its file holds then, whoever wrote it', async () => {
  plan.folder = ''
  for (const text of ['one', 'two']) {
    disk.read = text
    heard('/s/Shared', 'Inbox/a.md', [])
    await settle()
    expect(ran.at(-1)?.map((one) => one.base.text)).toEqual([text])
  }
})
test('a protected base while it is shut runs nothing, and runs again once it is unlocked', async () => {
  plan.folder = ''
  ran.length = 0
  shut.add('/s/Shared/Tasks.base')
  try {
    heard('/s/Shared', 'Inbox/a.md', [])
    await settle()
    expect(ran.at(-1) ?? []).toEqual([])
  } finally {
    shut.clear()
  }
  heard('/s/Shared', 'Inbox/a.md', [])
  await settle()
  expect(ran.at(-1)).toHaveLength(1)
})
describe("a base's automation that moves a note", () => {
  async function changed() {
    heard('/s/Shared', 'Inbox/a.md', [])
    await settle()
  }
  test('moves it into the folder the base names', async () => {
    plan.folder = 'Done'
    await changed()
    expect(moved).toEqual(['/s/Shared/Inbox/a.md -> /s/Shared/Done'])
  })
  test('moves nothing where that folder climbs out of the space', async () => {
    plan.folder = '../Private'
    await changed()
    expect(moved).toEqual([])
  })
})
describe("a base's automation that writes a note", () => {
  async function changed(path: string, change: { note?: object }) {
    writing.pairs = [
      { row: { root: '/s/Shared', path }, change },
      { row: { root: '/s/Shared', path: 'Inbox/other.md' }, change: { note: {} } },
    ]
    heard('/s/Shared', path, [])
    await settle()
    writing.pairs = []
  }
  test('takes the next change for its own, when its write changed the note', async () => {
    plan.folder = ''
    await changed('Inbox/one.md', { note: {} })
    expect(before).toHaveLength(1)
    await changed('Inbox/one.md', { note: {} })
    expect(before).toHaveLength(1)
    await changed('Inbox/one.md', { note: {} })
    expect(before).toHaveLength(2)
  })
  test('and not when only another note was changed, since none is coming', async () => {
    plan.folder = ''
    await changed('Inbox/two.md', {})
    await changed('Inbox/two.md', {})
    expect(before).toHaveLength(2)
  })
})
describe("a repeating template's note", () => {
  test('is not made where the list holds its name though the disk does not, as a note kept away does', async () => {
    names('Journal')
    listed.add('/s/Shared/Journal/Daily 2026-10-24.md')
    await repeatTemplates()
    listed.clear()
    expect(written.has('/s/Shared/Journal/Daily 2026-10-24.md')).toBe(false)
  })
  test('is not made, nor the template written, while the template is behind a lock', async () => {
    names('Journal')
    shut.add('/s/Shared/Templates/')
    try {
      await repeatTemplates()
    } finally {
      shut.clear()
    }
    expect([...written.keys()]).toEqual([TEMPLATE])
    expect(written.get(TEMPLATE)).not.toContain('made')
  })
  test('is made the next time where it could not be written, and until then its template does not say it was', async () => {
    names('Journal')
    disk.full = true
    await repeatTemplates()
    disk.full = false
    expect(written.get(TEMPLATE)).not.toContain('made')
    await repeatTemplates()
    expect(written.has('/s/Shared/Journal/Daily 2026-10-24.md')).toBe(true)
    expect(written.get(TEMPLATE)).toContain('made: 2026-10-24')
  })
  test('is not made where that folder climbs out of the space', async () => {
    names('../Private')
    await repeatTemplates()
    expect([...written.keys()].filter((path) => !path.includes('/Templates/'))).toEqual([])
  })
  test('is made once in the folder the template names, while two windows make them at once or one still holds the old rows', async () => {
    names('Journal')
    await Promise.all([repeatTemplates(), repeatTemplates()])
    await repeatTemplates()
    expect([...written.keys()].filter((path) => !path.includes('/Templates/'))).toEqual([
      '/s/Shared/Journal/Daily 2026-10-24.md',
    ])
    expect(written.get(TEMPLATE)).toContain('made: 2026-10-24')
  })
})
describe('a note renamed or moved', () => {
  const was = { kind: 'note', root: '/s/Shared', path: 'Inbox/old.md', note: { status: 'Doing' } }
  const now = { ...was, path: 'Inbox/a.md' }
  const change = { root: '/s/Shared', path: 'Inbox/a.md' }
  const from = { root: '/s/Shared', path: 'Inbox/old.md', rows: [was] as never }
  test('is looked at with the rows it had where it was, also when it is written there before the move is told (B498)', async () => {
    plan.folder = '../Private'
    heardChange({ ...change, removed: [], added: [now] as never })
    heardChange({ ...change, removed: [now] as never, added: [now] as never, from })
    await settle()
    expect(before).toEqual([[was]])
  })
  test('an edit at the old path still waiting is what it was before', async () => {
    plan.folder = '../Private'
    const edited = { ...was, note: { status: 'Done' } }
    heardChange({
      ...change,
      path: 'Inbox/old.md',
      removed: [was] as never,
      added: [edited] as never,
    })
    heardChange({
      ...change,
      removed: [],
      added: [now] as never,
      from: { ...from, rows: [edited] as never },
    })
    await settle()
    expect(before).toEqual([[was]])
  })
  test('however long the rewrite takes before the move is told, the move is not an add', async () => {
    plan.folder = '../Private'
    await moving('/s/Shared/Inbox/a.md', async () => {
      heardChange({ ...change, removed: [], added: [now] as never })
      await settle()
      expect(before).toEqual([])
      heardChange({ ...change, removed: [now] as never, added: [now] as never, from })
    })
    await settle()
    expect(before).toEqual([[was]])
  })
  test('a save at a path a move never reached is looked at once the move is over', async () => {
    plan.folder = '../Private'
    await moving('/s/Shared/Inbox/a.md', async () => {
      heardChange({ ...change, removed: [], added: [now] as never })
      await settle()
    }).catch(() => undefined)
    await settle()
    expect(before).toEqual([[]])
  })
})
test('a note saved before its space is first read is not looked at as a note just made, since what it was is not known yet', async () => {
  const row = { kind: 'note', root: '/s/Shared', path: 'Bugs/Old.md', note: { status: 'Done' } }
  heardChange({
    root: '/s/Shared',
    path: 'Bugs/Old.md',
    removed: [],
    added: [row] as never,
    firstRead: true,
  })
  await settle()
  expect(before).toEqual([])
})
test('notes that reach a numbered base at about the same time are looked at one after the other, so each sees the id the one before it was given, and those waiting by then read the base once', async () => {
  plan.folder = ''
  writing.most = 0
  disk.reads = 0
  let release: () => void = () => undefined
  writing.hold = new Promise<void>((done) => (release = done))
  writing.pairs = [{ row: { root: '/s/Shared', path: 'Bugs/Written.md' }, change: {} }]
  heard('/s/Shared', 'Bugs/A.md', [])
  for (const path of ['Bugs/B.md', 'Bugs/C.md']) heard('/s/Shared', path, [])
  await settle()
  expect(before).toHaveLength(1)
  release()
  await settle()
  writing.pairs = []
  writing.hold = Promise.resolve()
  expect(before).toHaveLength(3)
  expect(writing.most).toBe(1)
  expect(disk.reads).toBe(2)
})
