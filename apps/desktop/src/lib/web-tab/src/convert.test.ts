import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { freshAnswer } from '../../../../test/disk'
import { withLook } from '../../../../test/look'

const sent: { command: string; path: string; content: string }[] = []
const disk = new Map<string, string>()
const told: string[] = []
let signedIn = true
const open = new Set<string>()
vi.mock('../../platform/src/tauri', () => ({
  invoke: withLook((command: string, args?: Record<string, unknown>) => {
    const path = typeof args?.path === 'string' ? args.path : ''
    const content = typeof args?.content === 'string' ? args.content : ''
    sent.push({ command, path, content })
    if (command === 'read_note') {
      const held = disk.get(path)
      return held === undefined ? Promise.reject(new Error('no such note')) : Promise.resolve(held)
    }
    if (command === 'path_exists') return Promise.resolve(disk.has(path))
    if (command === 'write_note') {
      disk.set(path, content)
      return Promise.resolve(freshAnswer(args) ?? null)
    }
    if (command === 'delete_note' || command === 'trash_item') disk.delete(path)
    return Promise.resolve('')
  }),
  isNative: false,
  platform: () => 'linux',
  joinPath: (dir: string, relative: string) => (dir ? `${dir}/${relative}` : relative),
}))
vi.mock('../../accounts/src/account.svelte', () => ({
  account: {
    forgetWithSession: () => undefined,
    get signedIn() {
      return signedIn
    },
  },
}))
vi.mock('../../link-index/src/api', () => ({
  links: {
    noteSaved: (path: string) => void told.push(`saved ${path}`),
    urlOf: (path: string) => (disk.get(path)?.includes('url:') ? 'https://x' : null),
  },
}))
const { asShortcut, convertWebsites } = await import('./convert')
type Converts = import('./convert').Converts
type Entry = import('../../workspace/src/api').Entry
const SPACE = '/space'
function urlNote(url: string, title: string, extra = ''): string {
  const front = `---\nurl: ${url}\ntitle: ${title}\n---\n`
  const body = `# ${title}\n\n<${url}>\n`
  return front + body + extra
}
const binned: string[] = []
function store(notes: Record<string, string>) {
  disk.clear()
  for (const [path, text] of Object.entries(notes)) disk.set(path, text)
  const shown: string[] = []
  const ws = {
    notes: Object.keys(notes).map((path) => ({ path, name: path.split('/').pop() ?? path })),
    activeSpace: { id: 's', name: 'Space', root: SPACE },
    protection: { copied: () => undefined },
    rootHolding: () => SPACE,
    entryAt: (path: string) => (disk.has(path) ? ({ path } as Entry) : null),
    documentAt: () => null,
    isOpen: (path: string) => open.has(path),
    freeNameOnDisk: async (dir: string, wanted: string) => {
      let at = 1
      let name = wanted
      while (disk.has(dir ? `${dir}/${name}` : name)) {
        at += 1
        name = wanted.replace(/(\.[^.]+)?$/, ` ${at}$1`)
      }
      return name
    },
    showEntry: (entry: Entry) => void shown.push(entry.path),
    freshEntry: (path: string, isFolder: boolean) => ({ path, is_dir: isFolder }) as Entry,
    fileGone: (path: string, _kind: string, back?: string) => {
      told.push(`gone ${path} from ${back ?? 'nowhere'}`)
      return Promise.resolve()
    },
    loadTree: () => Promise.resolve(),
    bin: (path: string) => {
      binned.push(path)
      disk.delete(path)
      return Promise.resolve({ trashId: `bin-${path}` })
    },
  }
  return { ws: ws as unknown as Converts, shown }
}
beforeEach(() => {
  sent.length = 0
  told.length = 0
  open.clear()
  signedIn = true
})
afterEach(() => vi.restoreAllMocks())
async function refusedFor(notes: Record<string, string>, path: string) {
  const { needPort, providePort } = await import('@orden/contracts')
  const { SHARED_TO_READ } = await import('../../platform/src/api')
  const { ws } = store(notes)
  const said: string[] = []
  const open = needPort('writes.gate')
  providePort('writes.gate', {
    refuses: (one) => (one.startsWith(`${SPACE}/`) ? 'read' : null),
    holdsSpaceAt: () => false,
  })
  const heard = providePort('shell.notice', { say: (words: string) => said.push(words) })
  const before = [...disk.entries()]
  try {
    expect(await asShortcut(ws, path)).toBeNull()
  } finally {
    providePort('writes.gate', open)
    heard()
  }
  expect(said).toEqual([SHARED_TO_READ])
  expect([...disk.entries()]).toEqual(before)
}
describe('a note that is a website', () => {
  const NOTE = `${SPACE}/Svelte docs.md`
  test('is written as a shortcut beside it, and the note goes', async () => {
    const { ws, shown } = store({ [NOTE]: urlNote('https://svelte.dev', 'Svelte docs') })
    const target = await asShortcut(ws, NOTE)
    expect(target).toBe(`${SPACE}/Svelte docs.url`)
    expect(disk.get(target ?? '')).toContain('URL=https://svelte.dev')
    expect(disk.has(NOTE)).toBe(false)
    expect(shown).toEqual([`${SPACE}/Svelte docs.url`])
    expect(told).toEqual([`saved ${SPACE}/Svelte docs.url`, `gone ${NOTE} from bin-${NOTE}`])
  })
  test('in a space shared to be read is told so, and neither the shortcut nor a change is written', async () => {
    await refusedFor({ [NOTE]: urlNote('https://svelte.dev', 'Svelte docs') }, NOTE)
  })
  test('in a space shared to be read with its shortcut already there is told so, and the note keeps its words', async () => {
    const there = '[InternetShortcut]\r\nURL=https://svelte.dev\r\nTitle=Svelte docs\r\n'
    await refusedFor(
      {
        [NOTE]: urlNote('https://svelte.dev', 'Svelte docs', '\nMy own words.\n'),
        [`${SPACE}/Svelte docs.url`]: there,
      },
      NOTE,
    )
  })
  test('locked, leaves a shortcut as locked', async () => {
    const { Protection } = await import('../../protect/src/protection.svelte')
    const protection = new Protection()
    protection.set(SPACE, NOTE, 'password')
    const { ws } = store({ [NOTE]: urlNote('https://bank.example/?session=s3cret', 'Bank') })
    const target = await asShortcut({ ...ws, protection }, NOTE)
    expect(protection.agentsMay(target)).toBe(false)
    protection.set(SPACE, NOTE, null)
    protection.set(SPACE, target ?? '', null)
  })
  test('that cannot be put in Recently deleted keeps its lock where it stays', async () => {
    const made = store({ [NOTE]: urlNote('https://bank.example/?session=s3cret', 'Bank') })
    await asShortcut({ ...made.ws, bin: () => Promise.reject(new Error('no trash')) }, NOTE)
    expect(told).toEqual([`saved ${SPACE}/Svelte docs.url`])
  })
  test('and its file goes the way a deleted note goes', async () => {
    binned.length = 0
    const made = store({ [NOTE]: urlNote('https://svelte.dev', 'Svelte docs') })
    await asShortcut(made.ws, NOTE)
    expect(binned).toEqual([NOTE])
    expect(sent.map((one) => one.command)).not.toContain('delete_note')
  })
})
describe('a note in a space that is not on screen', () => {
  const NOTE = `${SPACE}/Svelte docs.md`
  test('steps past a file of the same name the listing here has not read', async () => {
    const { ws } = store({
      [NOTE]: urlNote('https://svelte.dev', 'Svelte docs'),
      [`${SPACE}/Svelte docs.url`]: "somebody else's file",
    })
    const away = { ...ws, entryAt: () => null } as Converts
    const target = await asShortcut(away, NOTE)
    expect(target).toBe(`${SPACE}/Svelte docs 2.url`)
    expect(disk.get(`${SPACE}/Svelte docs.url`)).toBe("somebody else's file")
  })
})
describe('a note that only looks like one', () => {
  test('is left alone when it has no url', async () => {
    const NOTE = `${SPACE}/Plan.md`
    const { ws, shown } = store({ [NOTE]: '# Plan\n\njust words\n' })
    expect(await asShortcut(ws, NOTE)).toBeNull()
    expect(disk.get(NOTE)).toBe('# Plan\n\njust words\n')
    expect(shown).toEqual([])
    expect(told).toEqual([])
  })
  test('and a note that is not there at all', async () => {
    const { ws } = store({})
    expect(await asShortcut(ws, `${SPACE}/gone.md`)).toBeNull()
  })
})
describe('a note somebody also wrote in', () => {
  const NOTE = `${SPACE}/Svelte.md`
  test('stays a note with the url line taken out, beside its new shortcut', async () => {
    const { ws } = store({
      [NOTE]: urlNote('https://svelte.dev', 'Svelte', '\nMy own notes on it.\n'),
    })
    const target = await asShortcut(ws, NOTE)
    expect(disk.has(target ?? '')).toBe(true)
    expect(disk.has(NOTE)).toBe(true)
    expect(disk.get(NOTE)).toContain('My own notes on it.')
    expect(disk.get(NOTE)).not.toContain('url: https://svelte.dev')
    expect(told).toEqual([`saved ${target}`, `saved ${NOTE}`])
  })
  test.each(['', '\nMy own notes on it.\n'])('holding %j keeps what is written meanwhile', async (own) => {
    const { ws } = store({ [NOTE]: urlNote('https://svelte.dev', 'Svelte', own) })
    const copied = () => void disk.set(NOTE, `${disk.get(NOTE) ?? ''}From the other device.\n`)
    await asShortcut({ ...ws, protection: { copied } }, NOTE)
    expect(disk.get(NOTE)).toContain(`${own}From the other device.\n`)
    expect(disk.get(NOTE)).not.toContain('url: https://svelte.dev')
  })
  test('is left where it is when somebody opens it meanwhile', async () => {
    const { ws } = store({ [NOTE]: urlNote('https://svelte.dev', 'Svelte') })
    await asShortcut({ ...ws, protection: { copied: () => void open.add(NOTE) } }, NOTE)
    expect(disk.get(NOTE)).toBe(urlNote('https://svelte.dev', 'Svelte'))
  })
})
describe('a shortcut name already taken', () => {
  test('the note keeps its own name, stepped aside', async () => {
    const NOTE = `${SPACE}/Svelte docs.md`
    const { ws } = store({
      [NOTE]: urlNote('https://svelte.dev', 'Svelte docs'),
      [`${SPACE}/Svelte docs.url`]: 'a shortcut somebody else put here',
    })
    const target = await asShortcut(ws, NOTE)
    expect(target).toBe(`${SPACE}/Svelte docs 2.url`)
    expect(disk.get(`${SPACE}/Svelte docs.url`)).toBe('a shortcut somebody else put here')
  })
  test('the shortcut it would become is that shortcut already, so no second one', async () => {
    const NOTE = `${SPACE}/Svelte docs.md`
    const SHORTCUT = `${SPACE}/Svelte docs.url`
    const there = '[InternetShortcut]\r\nURL=https://www.svelte.dev/docs\r\nTitle=Svelte docs\r\n'
    const { ws, shown } = store({
      [NOTE]: urlNote('https://svelte.dev', 'Svelte docs'),
      [SHORTCUT]: there,
    })
    const target = await asShortcut(ws, NOTE)
    expect(target).toBe(SHORTCUT)
    expect(disk.get(SHORTCUT)).toBe(there)
    expect(disk.has(`${SPACE}/Svelte docs 2.url`)).toBe(false)
    expect(disk.has(NOTE)).toBe(false)
    expect(shown).toEqual([])
  })
})
describe('converting a whole space', () => {
  test('turns every url-note into a shortcut and counts them', async () => {
    const { ws } = store({
      [`${SPACE}/A.md`]: urlNote('https://a.dev', 'A'),
      [`${SPACE}/B.md`]: urlNote('https://b.dev', 'B'),
      [`${SPACE}/Plan.md`]: '# Plan\n\nwords\n',
    })
    expect(await convertWebsites(ws)).toBe(2)
    expect(disk.has(`${SPACE}/A.url`)).toBe(true)
    expect(disk.has(`${SPACE}/B.url`)).toBe(true)
    expect(disk.has(`${SPACE}/Plan.md`)).toBe(true)
  })
  test('and does nothing where there is no open space', async () => {
    const { ws } = store({ [`${SPACE}/A.md`]: urlNote('https://a.dev', 'A') })
    ;(ws as { activeSpace: unknown }).activeSpace = null
    expect(await convertWebsites(ws)).toBe(0)
    expect(sent).toEqual([])
  })
})
describe('a website a document is open on', () => {
  const NOTE = `${SPACE}/Open.md`
  test('is left exactly as it is, file and all', async () => {
    const { ws, shown } = store({ [NOTE]: urlNote('https://svelte.dev', 'Open') })
    open.add(NOTE)
    expect(await asShortcut(ws, NOTE)).toBeNull()
    expect(disk.has(NOTE)).toBe(true)
    expect(disk.has(`${SPACE}/Open.url`)).toBe(false)
    expect(shown).toEqual([])
    expect(sent).toEqual([])
    expect(told).toEqual([])
  })
  test('and a pass over the space converts the rest and steps around it', async () => {
    const { ws } = store({
      [NOTE]: urlNote('https://svelte.dev', 'Open'),
      [`${SPACE}/A.md`]: urlNote('https://a.dev', 'A'),
    })
    open.add(NOTE)
    expect(await convertWebsites(ws)).toBe(1)
    expect(disk.has(`${SPACE}/A.url`)).toBe(true)
    expect(disk.has(`${SPACE}/Open.url`)).toBe(false)
    expect(disk.get(NOTE)).toContain('url: https://svelte.dev')
  })
})
