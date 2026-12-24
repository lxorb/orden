import '../../no-workspace-ports'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { type Entry, providePort } from '@orden/contracts'
import { rootIdOf, sha256 } from '../../platform/src/api'
import { withLook } from '../../../../test/look'
import { call, signIn, testEnv, worker } from '../test/service'
import { type Mirror, newMirror, backHere, notePass, readMirror, removedHere } from './api'

const world = (() => {
  interface Drive {
    id: string | null
    files: Map<string, string>
    folders: Set<string>
  }
  const at = {
    drive: null as unknown as Drive,
    other: null as unknown as Drive,
    listing: null as (() => void) | null,
    due: [] as { after: number; run: () => unknown }[],
    unread: new Set<string>(),
    stick: null as string | null,
  }
  const step = async () => {
    const [next] = at.due
    if (!next) return
    next.after -= 1
    if (next.after > 0) return
    at.due.shift()
    await next.run()
  }
  const text = (value: unknown) => (typeof value === 'string' ? value : '')
  const entry = (path: string, is_dir: boolean): Entry => ({
    name: path.split('/').pop() ?? path,
    path,
    is_dir,
    modified: 0,
    created: 0,
    children: [],
  })
  async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
    await step()
    const path = text(args.path)
    const { files, folders, id } = (path || text(args.root)).startsWith('/Other') ? at.other : at.drive
    const shut = at.unread.has(path)
    const held = shut ? undefined : files.get(path)
    const answer = (value: unknown) => Promise.resolve(value as T)
    switch (command) {
      case 'root_identity':
        return answer(path.endsWith('/Stick') ? (at.stick ?? 'mount point') : id)
      case 'read_note':
        return held === undefined ? Promise.reject(new Error(`no ${path}`)) : answer(held)
      case 'file_there':
        return answer(shut || held !== undefined)
      case 'write_note':
        files.set(path, text(args.content))
        return answer(undefined)
      case 'rename_note': {
        const from = files.get(text(args.from))
        if (from === undefined || files.has(text(args.to))) return Promise.reject(new Error('not renamed'))
        files.delete(text(args.from))
        files.set(text(args.to), from)
        return answer(undefined)
      }
      case 'create_folder':
      case 'snapshot_note':
        return answer(undefined)
      case 'list_snapshots':
        return answer([])
      case 'file_stamp':
        return answer(held === undefined ? null : { modified: 7, len: held.length })
      case 'trash_item':
      case 'delete_note':
        files.delete(path)
        return answer(undefined)
      case 'read_file':
        return answer(new TextEncoder().encode(held ?? '').buffer)
      case 'read_tree': {
        const root = text(args.root)
        const children = [
          ...[...folders].map((one) => ({ ...entry(one, true), ...(at.stick === null ? {} : { drive: at.stick }) })),
          ...[...files.keys()].filter((one) => !at.unread.has(one)).map((one) => entry(one, false)),
        ]
        const during = at.listing
        at.listing = null
        during?.()
        return id === null ? Promise.reject(new Error('gone')) : answer({ ...entry(root, true), children })
      }
    }
    throw new Error(`no such command: ${command}`)
  }
  return { at, invoke, step }
})()
providePort('backend.web', { invoke: withLook(world.invoke) })
const { pull, push, movedHere } = await notePass()
type Drive = typeof world.at.drive
const ROOT = '/Plans'
const NOBODY = new Set<string>()
const unseen = (mirror: Mirror) => Object.assign(mirror, { rootId: undefined })
const full = (name: string) => `${ROOT}/${name}`
const words = (name: string) => `words of ${name}\n`
const driveOf = (id: string | null, names: readonly string[] = []): Drive => ({
  id,
  files: new Map(names.map((name) => [full(name), words(name)])),
  folders: new Set(),
})
let env: ReturnType<typeof testEnv>
let manifest: string[] = []
let refusing = false
beforeEach(() => {
  env = testEnv()
  manifest = []
  refusing = false
  world.at.listing = null
  world.at.due = []
  world.at.unread = new Set()
  world.at.stick = null
  world.at.other = driveOf('other')
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    await world.step()
    const asked = new Request(url, init)
    if (refusing && (asked.method === 'DELETE' || asked.url.endsWith('/said')))
      return new Response('{"error":"away"}', { status: 503 })
    if (asked.method === 'PUT' && asked.url.endsWith('/files')) {
      const { files } = (await asked.clone().json()) as { files: { path: string }[] }
      manifest = files.map((one) => one.path).sort()
    }
    return await worker.fetch(asked, env)
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  env.close()
})
async function synced(names: readonly string[], id = 'drive') {
  const token = await signIn(env, 'm@example.com')
  const made = await call<{ space: { id: string } }>(env, '/v1/spaces', { token, body: { name: 'Plans' } })
  const spaceId = made.json.space.id
  const drive = driveOf(id, names)
  world.at.drive = drive
  const mirror: Mirror = newMirror(spaceId, ROOT)
  const pass = async (which = mirror) => {
    await pull(which, token, NOBODY)
    await push(which, token, NOBODY)
  }
  const live = async (which = spaceId) => {
    const page = await call<{ notes: { id: string; path: string; version: number; deleted: boolean }[] }>(
      env,
      `/v1/spaces/${which}/changes?since=0`,
      { token },
    )
    return page.json.notes.filter((one) => !one.deleted)
  }
  const paths = async () => (await live()).map((one) => one.path).sort()
  const elsewhere = (path: string) =>
    call(env, `/v1/spaces/${spaceId}/notes`, { token, body: { path, content: words(path) } })
  await pass()
  return { token, spaceId, drive, mirror, pass, live, paths, elsewhere }
}
const STEPS = Array.from({ length: 40 }, (_, at) => at + 1)
const NAMES = ['one.md', 'three.md', 'two.md']
const MANY = Array.from({ length: 24 }, (_, at) => `note ${String(at).padStart(2, '0')}.md`)
describe('a root that is not the one its notes were last seen in', () => {
  test('that is empty, or holds only empty folders, or a stranger’s files, has nothing deleted and nothing written', async () => {
    const { drive, mirror, pass, paths, elsewhere } = await synced(NAMES)
    await elsewhere('new.md')
    const bare = driveOf('mount point')
    const folders = { ...driveOf('mount point'), folders: new Set([full('Work')]) }
    const stranger = driveOf('another drive', ['their.md'])
    for (const root of [bare, folders, stranger, driveOf(null)]) {
      const held = [...root.files.keys()]
      world.at.drive = root
      for (let round = 0; round < 3; round += 1) await pass()
      expect([...root.files.keys()]).toEqual(held)
      expect(await paths()).toEqual(['new.md', ...NAMES])
      expect(mirror.rootId).toBe('drive')
    }
    world.at.drive = drive
    drive.files.delete(full('two.md'))
    await pass()
    expect(drive.files.get(full('new.md'))).toBe(words('new.md'))
    expect(await paths()).toEqual(['new.md', 'one.md', 'three.md'])
  })
  test('that is gone from its place has the only note of the space kept in the account (lxorb/orden-issues#2552)', async () => {
    const { mirror, pass, paths } = await synced(['one.md'])
    world.at.drive = driveOf(null)
    for (let round = 0; round < 3; round += 1) await pass()
    expect(await paths()).toEqual(['one.md'])
    expect(mirror.rootId).toBe('drive')
    world.at.drive = driveOf('drive')
    await pass()
    expect(await paths()).toEqual([])
  })
  test('that holds one of its notes takes the others from the account, and deletes from then on', async () => {
    for (const names of [NAMES, MANY]) {
      const { mirror, pass, paths } = await synced(names)
      const copy = driveOf('copy', names.slice(0, 1))
      world.at.drive = copy
      await pass()
      expect(mirror.rootId).toBe('copy')
      await pass()
      expect(await paths()).toEqual(names)
      expect([...copy.files.keys()].sort()).toEqual(names.map(full))
      copy.files.delete(full(names[1] ?? ''))
      await pass()
      expect(await paths()).toEqual(names.filter((_, at) => at !== 1))
    }
  })
  test('is told from it when nothing was known of the root, as after an update', async () => {
    const { drive, mirror, pass, paths } = await synced(NAMES)
    unseen(mirror)
    for (const held of [[], ['their.md']]) {
      world.at.drive = { ...driveOf('mount point', held), folders: new Set([full('Work')]) }
      await pass()
      await pass()
      expect(world.at.drive.files.size).toBe(held.length)
      expect(mirror.rootId).toBeUndefined()
      expect(await paths()).toEqual(NAMES)
    }
    world.at.drive = drive
    drive.files.delete(full('one.md'))
    await pass()
    await pass()
    expect(await paths(), 'it comes back once').toEqual(NAMES)
    expect(drive.files.has(full('one.md'))).toBe(true)
    drive.files.delete(full('one.md'))
    await pass()
    expect(await paths()).toEqual(['three.md', 'two.md'])
  })
  test('that cannot be told from another never has a note deleted for being missing', async () => {
    const { drive, mirror, pass, paths } = await synced(NAMES, '')
    drive.files.delete(full('one.md'))
    await pass()
    await pass()
    expect(await paths()).toEqual(NAMES)
    expect(drive.files.size).toBe(3)
    removedHere(mirror, full('one.md'))
    drive.files.delete(full('one.md'))
    await pass()
    await pass()
    expect(await paths()).toEqual(['three.md', 'two.md'])
    expect(drive.files.size).toBe(2)
  })
  test('that cannot be told from another keeps its PDFs on the list until a person deletes them in Orden', async () => {
    const { drive, mirror, pass } = await synced([...NAMES, 'paper.pdf', 'two.pdf'], '')
    drive.files.delete(full('paper.pdf'))
    await pass()
    await pass()
    expect(manifest).toEqual(['paper.pdf', 'two.pdf'])
    drive.files.set(full('paper.pdf'), 'put back\n')
    await pass()
    for (const after of STEPS) {
      world.at.due = [{ after, run: () => (world.at.drive = driveOf('')) }]
      await pass()
      world.at.due = []
      expect(manifest, `at ${String(after)}`).toEqual(['paper.pdf', 'two.pdf'])
      world.at.drive = drive
      await pass()
    }
    drive.files.delete(full('paper.pdf'))
    removedHere(mirror, full('paper.pdf'))
    await pass()
    expect(manifest).toEqual(['two.pdf'])
  })
  test('that cannot be told from another keeps a note whose new name is missing and whose old one has other words', async () => {
    const { drive, mirror, token, live } = await synced(NAMES, '')
    const id = mirror.notes['one.md']?.id ?? ''
    mirror.untold = { [id]: { from: 'one.md', to: 'New.md', tries: 1 } }
    drive.files.set(full('one.md'), 'another note\n')
    await pull(mirror, token, NOBODY)
    expect((await live()).map((one) => one.id)).toContain(id)
  })
  test('is not taken for a new one when the question fails for once', async () => {
    const { drive, mirror, pass, paths } = await synced(NAMES)
    drive.id = ''
    drive.files.delete(full('one.md'))
    await pass()
    expect(mirror.rootId).toBe('drive')
    expect(await paths()).toEqual(NAMES)
    drive.id = 'drive'
    await pass()
    expect(await paths()).toEqual(['three.md', 'two.md'])
  })
  test('that came while the space was listed ends the pass', async () => {
    const { drive, pass, paths } = await synced(NAMES)
    const half = driveOf('drive', ['one.md'])
    world.at.drive = half
    world.at.listing = () => (world.at.drive = driveOf('mount point'))
    await pass()
    expect(await paths()).toEqual(NAMES)
    world.at.drive = drive
    await pass()
    expect(await paths()).toEqual(NAMES)
  })
  test('keeps its PDFs on the list of the account, also once they are the only ones missing', async () => {
    const { drive, pass } = await synced([...NAMES, 'paper.pdf'])
    expect(manifest).toEqual(['paper.pdf'])
    const copy = driveOf('copy', ['one.md', 'other.pdf'])
    world.at.drive = copy
    for (let round = 0; round < 3; round += 1) await pass()
    expect(manifest).toEqual(['other.pdf', 'paper.pdf'])
    copy.files.set(full('paper.pdf'), 'put back\n')
    await pass()
    copy.files.delete(full('paper.pdf'))
    await pass()
    expect(manifest).toEqual(['other.pdf'])
    world.at.drive = drive
  })
  test.each([
    ['the drive', 'drive'],
    ['a drive that cannot be told from another', ''],
  ])('that a space without files took on gives way to %s again, with the notes made meanwhile', async (_, id) => {
    const { drive, mirror, token, pass, paths } = await synced([], id)
    world.at.drive = driveOf('mount point')
    await pass()
    world.at.drive.files.set(full('new.md'), words('new.md'))
    await pass()
    expect(await paths()).toEqual(['new.md'])
    const again = readMirror(ROOT, JSON.parse(JSON.stringify(mirror))) ?? mirror
    expect(readMirror(ROOT, { ...mirror, rootId: id })?.rootId, 'as an earlier version wrote it').toBe(rootIdOf(id))
    world.at.drive = driveOf('another drive')
    await pass(again)
    expect(again.rootId).toBe('mount point')
    world.at.drive = drive
    await push(again, token, NOBODY)
    for (let round = 0; round < 2; round += 1) await pass(again)
    expect(again.rootId).toBe(rootIdOf(id))
    expect([...drive.files]).toEqual([[full('new.md'), words('new.md')]])
    expect(await paths()).toEqual(['new.md'])
    world.at.drive = driveOf('mount point')
    await pass(again)
    expect(again.rootId, 'with files it waits for its drive').toBe(rootIdOf(id))
  })
  test('is known when the disk spells accented names in its own way, and each note stays one', async () => {
    class Decomposed extends Map<string, string> {
      override get(path: string) {
        return super.get(path.normalize('NFD'))
      }
      override has(path: string) {
        return super.has(path.normalize('NFD'))
      }
      override set(path: string, text: string) {
        return super.set(path.normalize('NFD'), text)
      }
      override delete(path: string) {
        return super.delete(path.normalize('NFD'))
      }
    }
    const accented = ['Café.md', 'Übung.md', 'größer.pdf'].map((name) => name.normalize('NFC'))
    const { drive, mirror, pass, paths, elsewhere } = await synced(accented)
    const files = new Decomposed()
    for (const [path, text] of drive.files) files.set(path, text)
    world.at.drive = { ...drive, files }
    unseen(mirror)
    const [cafe = '', ubung = '', paper = ''] = accented
    for (let round = 0; round < 2; round += 1) await pass()
    expect(mirror.rootId).toBe('drive')
    expect(await paths()).toEqual([cafe, ubung])
    expect(manifest).toEqual([paper])
    files.set(full(cafe), 'typed since\n')
    await elsewhere('Später.md'.normalize('NFC'))
    for (let round = 0; round < 2; round += 1) await pass()
    expect(await paths()).toEqual([cafe, 'Später.md'.normalize('NFC'), ubung])
    expect(files.size).toBe(4)
    files.delete(full(ubung))
    files.delete(full(paper))
    await pass()
    expect(await paths()).toEqual([cafe, 'Später.md'.normalize('NFC')])
    expect(manifest).toEqual([])
  })
  test('that began empty is not written to once the space had a root with notes, nor taken again after one', async () => {
    const { mirror, pass, paths } = await synced([], 'mount point')
    const mount = world.at.drive
    const drive = driveOf('drive', NAMES)
    for (const next of [drive, mount]) {
      world.at.drive = next
      for (let round = 0; round < 2; round += 1) await pass()
      expect(mirror.rootId).toBe('drive')
    }
    expect(mount.files.size).toBe(0)
    world.at.drive = driveOf('copy', NAMES)
    await pass()
    world.at.drive = driveOf('drive')
    await pass()
    expect(mirror.rootId).toBe('copy')
    expect(world.at.drive.files.size).toBe(0)
    expect(await paths()).toEqual(NAMES)
  })
  test('that the space left and came back from without a note is not taken again once it has one', async () => {
    const { drive, mirror, pass } = await synced([])
    const mount = driveOf('mount point')
    for (const next of [mount, drive]) {
      world.at.drive = next
      await pass()
    }
    drive.files.set(full('new.md'), words('new.md'))
    await pass()
    world.at.drive = mount
    await pass()
    expect(mirror.rootId).toBe('drive')
    expect(mount.files.size).toBe(0)
  })
  test.each(Array.from({ length: 30 }, (_, seed) => seed + 1))(
    'and keeps its files loses no line and doubles no note when the two are swapped at any step (run %i)',
    { timeout: 60_000 },
    async (seed) => {
      let state = seed
      const pick = (below: number) => {
        state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
        return (state >> 8) % below
      }
      const { token, mirror, pass, live } = await synced([])
      const both = [world.at.drive, driveOf('mount point')] as const
      const swap = () => (world.at.drive = world.at.drive === both[0] ? both[1] : both[0])
      const held = async () => {
        const read = (await live()).map(({ id }) => call<{ content: string }>(env, `/v1/notes/${id}`, { token }))
        return (await Promise.all(read)).map(({ json }) => json.content)
      }
      const names = new Set<string>()
      const lines = new Set<string>()
      for (let turn = 0; turn < 14; turn += 1) {
        env.db.exec('update note_versions set at = at - 3600000')
        const stood = world.at.drive.id === mirror.rootId
        const kind = pick(4)
        if (kind === 0) swap()
        if (kind === 1) world.at.due = [{ after: 1 + pick(30), run: swap }]
        if (kind > 1) {
          const { files } = world.at.drive
          const path = [...files.keys()][pick(files.size + 1)] ?? full(`note ${String(turn)}.md`)
          files.set(path, `${files.get(path) ?? ''}line ${String(turn)}.\n`)
          if (stood) lines.add(`line ${String(turn)}.\n`)
          if (stood) names.add(path.slice(ROOT.length + 1))
        }
        await pass()
        world.at.due = []
        await pass()
        const now = (await held()).join('')
        for (const line of lines) expect(now, `turn ${String(turn)}`).toContain(line)
      }
      expect((await live()).map((one) => one.path).sort()).toEqual([...names].sort())
    },
  )
  test('is not known by a file the disk keeps apart from the note of that name', async () => {
    const [mine, theirs] = (['NFC', 'NFD'] as const).map((form) => 'Café.md'.normalize(form)) as [string, string]
    const { token, drive, pass, live } = await synced([mine, 'one.md'])
    drive.files.delete(full(mine))
    drive.files.set(full(theirs), 'another note\n')
    for (let round = 0; round < 2; round += 1) await pass()
    const [cafe, ...rest] = (await live()).filter((one) => one.path !== 'one.md')
    expect(rest).toEqual([])
    expect(drive.files.get(full(cafe?.path ?? ''))).toBe('another note\n')
    const body = { path: cafe?.path, content: 'typed elsewhere\n', version: cafe?.version }
    expect((await call(env, `/v1/notes/${cafe?.id ?? ''}`, { token, method: 'PUT', body })).status).toBe(200)
    for (let round = 0; round < 2; round += 1) await pass()
    expect(Object.fromEntries(drive.files)).toEqual({
      [full(cafe?.path ?? '')]: 'typed elsewhere\n',
      [full('one.md')]: words('one.md'),
    })
  })
  test('has nothing deleted that nobody could look at', async () => {
    const { drive, pass, paths } = await synced([...NAMES, 'paper.pdf'])
    world.at.unread = new Set([full('one.md'), full('paper.pdf')])
    drive.files.delete(full('two.md'))
    for (let round = 0; round < 2; round += 1) await pass()
    expect(await paths()).toEqual(['one.md', 'three.md'])
    expect(manifest).toEqual(['paper.pdf'])
  })
})
describe('an older copy that took the place of the space', () => {
  const there = (name: string) => `/Other/${name}`
  async function aged(id = 'drive') {
    const one = await synced([...NAMES, 'four.md'], id)
    const other = newMirror(one.spaceId, '/Other')
    const { files } = world.at.other
    const round = async () => {
      env.db.exec('update note_versions set at = at - 3600000')
      await one.pass(other)
      await one.pass()
    }
    await round()
    const old = driveOf('copy', [...NAMES, 'four.md'])
    one.drive.files.set(full('one.md'), 'typed since\n')
    await one.pass()
    await round()
    files.set(there('two.md'), 'shorter\n')
    await round()
    files.delete(there('three.md'))
    await round()
    files.delete(there('four.md'))
    files.set(there('renamed.md'), words('four.md'))
    await movedHere(other, one.token, there('four.md'), there('renamed.md'))
    await round()
    const now = { 'one.md': 'typed since\n', 'renamed.md': words('four.md'), 'two.md': 'shorter\n' }
    const at = (root: string, drive: Drive) =>
      Object.fromEntries([...drive.files].map(([path, text]) => [path.slice(root.length + 1), text]))
    const here = () => at(ROOT, world.at.drive)
    const elsewhere = () => at('/Other', world.at.other)
    expect(here()).toEqual(now)
    expect(elsewhere()).toEqual(now)
    const both = { ...now, 'three.md': words('three.md') }
    return { ...one, old, now, both, here, elsewhere, round }
  }
  test.each(['drive', ''])('takes the newer words and brings back only a deleted note, after "%s"', async (id) => {
    const { old, both, here, elsewhere, round, live } = await aged(id)
    const before = await live()
    world.at.drive = old
    for (let time = 0; time < 3; time += 1) await round()
    expect(elsewhere()).toEqual(both)
    expect(here()).toEqual(both)
    expect((await live()).filter(({ path }) => path !== 'three.md')).toEqual(before)
  })
  test('has words the account never had kept beside the newer ones, and a new note in it is taken', async () => {
    const { old, now, here, elsewhere, round } = await aged()
    old.files.set(full('two.md'), 'typed in the copy\n')
    old.files.set(full('mine.md'), words('mine.md'))
    world.at.drive = old
    for (let time = 0; time < 3; time += 1) await round()
    expect(here()).toEqual(elsewhere())
    expect(here()).toMatchObject({
      'one.md': now['one.md'],
      'renamed.md': words('four.md'),
      'mine.md': words('mine.md'),
    })
    expect(Object.values(here())).toEqual(expect.arrayContaining(['shorter\n', 'typed in the copy\n']))
    expect(Object.keys(here())).toHaveLength(6)
  })
  test('is not taken on by a push, and has none sent while the account cannot say what it once held', async () => {
    const { old, both, token, mirror, here, elsewhere, round, live } = await aged()
    const before = await live()
    world.at.drive = old
    await push(mirror, token, NOBODY)
    expect(mirror.rootId).toBe('drive')
    refusing = true
    await expect(pull(mirror, token, NOBODY)).rejects.toThrow()
    await expect(push(mirror, token, NOBODY)).rejects.toThrow()
    refusing = false
    expect(await live()).toEqual(before)
    for (let time = 0; time < 3; time += 1) await round()
    expect(here()).toEqual(both)
    expect(elsewhere()).toEqual(both)
  })
  test.each(STEPS.flatMap((after) => [[after, 'stays away'] as const, [after, 'comes back'] as const]))(
    'that goes at step %i as it is taken on, and %s, wins over no newer words',
    async (after, then) => {
      const { drive, old, now, both, mirror, token, here, elsewhere, round } = await aged()
      world.at.drive = old
      world.at.due = [{ after, run: () => (world.at.drive = drive) }]
      await pull(mirror, token, NOBODY)
      world.at.due = []
      if (then === 'comes back') world.at.drive = old
      await push(mirror, token, NOBODY)
      for (let time = 0; time < 2; time += 1) await round()
      expect(elsewhere()).toMatchObject(now)
      expect(here()).toMatchObject(now)
      const left = world.at.drive === old ? both : now
      if (then === 'stays away') expect([elsewhere(), here()]).toEqual([left, left])
    },
  )
  test('has a file it could not read at first, or one the record of notes no longer knows, give way to the newer words', async () => {
    const unread = await aged()
    world.at.drive = unread.old
    const first = unread.old.files.get(full('one.md')) ?? ''
    unread.old.files.delete(full('one.md'))
    unread.old.folders.add(full('one.md'))
    await pull(unread.mirror, unread.token, NOBODY)
    unread.old.folders.clear()
    unread.old.files.set(full('one.md'), first)
    unread.mirror.notes = Object.fromEntries(Object.entries(unread.mirror.notes).filter(([path]) => path !== 'one.md'))
    refusing = true
    await expect(push(unread.mirror, unread.token, NOBODY)).rejects.toThrow()
    refusing = false
    await push(unread.mirror, unread.token, NOBODY)
    for (let time = 0; time < 2; time += 1) await unread.round()
    expect(unread.here()).toEqual(unread.both)
    expect(unread.elsewhere()).toEqual(unread.both)
  })
  test('has the newer words win too when the storage was full and the record of notes was let go', async () => {
    const { old, now, here, elsewhere, round, mirror } = await aged()
    world.at.drive = old
    const offered = { 'one.md': await sha256(now['one.md']) }
    Object.assign(mirror, { notes: {}, offered, files: {}, dropped: true })
    await round()
    await round()
    expect(elsewhere()).toMatchObject(now)
    expect(here()).toMatchObject(now)
  })
  test('has a new note in it that only looks like another one stay a note of its own', async () => {
    const { drive, now, mirror, here, elsewhere, round } = await aged()
    drive.files.set(full('idea.md'), '')
    await round()
    await round()
    const files = new Map(drive.files).set(full('buy milk.md'), '').set(full('again.md'), 'typed since\n')
    files.delete(full('idea.md'))
    files.delete(full('one.md'))
    removedHere(mirror, full('one.md'))
    world.at.drive = { ...driveOf('new'), files }
    for (let time = 0; time < 3; time += 1) await round()
    const left = Object.fromEntries(Object.entries(now).filter(([name]) => name !== 'one.md'))
    expect(here()).toEqual({ ...left, 'idea.md': '', 'buy milk.md': '', 'again.md': 'typed since\n' })
    expect(elsewhere()).toEqual(here())
  })
  test('is not what one file put back to its older words by hand is: that one is an edit', async () => {
    const { drive, now, here, elsewhere, round } = await aged()
    drive.files.set(full('one.md'), words('one.md'))
    await round()
    await round()
    expect(here()).toEqual({ ...now, 'one.md': words('one.md') })
    expect(elsewhere()).toEqual(here())
  })
})
describe('a drive that goes', () => {
  test.each(STEPS)(
    'at step %i of a pass leaves nothing recorded that is not on it, and nothing deleted',
    async (after) => {
      for (const held of [[], ['new.md']]) {
        const { token, drive, mirror, pass, live, elsewhere } = await synced(NAMES)
        const id = mirror.notes['three.md']?.id ?? ''
        const body = { path: 'four.md', content: words('three.md'), baseVersion: 1 }
        await call(env, `/v1/notes/${id}`, { token, method: 'PUT', body })
        await elsewhere('new.md')
        world.at.due = [{ after, run: () => (world.at.drive = driveOf('another drive', held)) }]
        await pass()
        for (const path of Object.keys(mirror.notes)) {
          const at = path === mirror.moving?.from && !drive.files.has(full(path)) ? mirror.moving.to : path
          expect([...drive.files.keys()]).toContain(full(at))
        }
        world.at.due = []
        world.at.drive = drive
        await pass()
        await pass()
        const names = ['four.md', 'new.md', 'one.md', 'two.md']
        const now = await live()
        expect(now.map((one) => one.path).sort()).toEqual(names)
        expect(now.find((one) => one.path === 'four.md')?.id).toBe(id)
        const [four, ...others] = [words('three.md'), ...names.slice(1).map(words)]
        expect([...drive.files].sort()).toEqual([four, ...others].map((text, at) => [full(names[at] ?? ''), text]))
      }
    },
  )
  test('while a push reads it has no words of another drive sent', async () => {
    const { token, drive, mirror } = await synced(NAMES)
    const known = structuredClone(mirror.notes)
    const other = driveOf('another drive')
    for (const name of NAMES) other.files.set(full(name), 'words of a stranger\n')
    for (const after of STEPS.slice(1, 24)) {
      world.at.due = [{ after, run: () => (world.at.drive = other) }]
      await push(mirror, token, NOBODY)
      world.at.due = []
      world.at.drive = drive
    }
    expect(mirror.notes, 'no note was written again').toEqual(known)
  })
  test('with only PDFs on it leaves the list of the account as it was', async () => {
    const { mirror, pass } = await synced(['paper.pdf', 'two.pdf'])
    unseen(mirror)
    world.at.drive = driveOf('mount point')
    await pass()
    await pass()
    expect(manifest).toEqual(['paper.pdf', 'two.pdf'])
    expect(mirror.rootId).toBeUndefined()
  })
  test('while a new PDF is read has the one of another drive listed under no name of its own', async () => {
    const { drive, mirror, pass } = await synced(['one.md'])
    for (let after = 1; after < 24; after += 1) {
      const name = `new ${String(after)}.pdf`
      drive.files.set(full(name), words(name))
      const other = driveOf('another drive')
      other.files.set(full(name), 'another paper\n')
      world.at.due = [{ after, run: () => (world.at.drive = other) }]
      await pass()
      world.at.due = []
      world.at.drive = drive
      await pass()
      expect(mirror.files[name]?.hash, `step ${String(after)}`).toBe(await sha256(words(name)))
    }
  })
  test('while a PDF is being listed takes none off the list', async () => {
    const { drive, pass } = await synced(['paper.pdf', 'two.pdf'])
    for (let after = 1; after < 24; after += 1) {
      world.at.due = [
        { after, run: () => (world.at.drive = driveOf('mount point')) },
        { after: 1, run: () => (world.at.drive = drive) },
      ]
      await pass()
      expect(manifest, `step ${after}`).toEqual(['paper.pdf', 'two.pdf'])
    }
  })
})
test('a space that may only be read is still brought up to date once its root was never written down', async () => {
  const { token, drive, mirror, elsewhere } = await synced(NAMES)
  unseen(mirror)
  await elsewhere('new.md')
  await pull(mirror, token, NOBODY)
  expect(drive.files.get(full('new.md'))).toBe(words('new.md'))
  expect(mirror.rootId).toBe('drive')
})
test.each(STEPS)('a note renamed in Orden at step %i of a push keeps its note', async (after) => {
  for (const text of [words('one.md'), 'written in since\n']) {
    const { token, drive, mirror, pass, live } = await synced(NAMES)
    const id = mirror.notes['one.md']?.id ?? ''
    drive.files.set(full('one.md'), text)
    drive.files.set(full('zz.md'), 'new one\n')
    const renaming = { done: null as Promise<unknown> | null }
    const rename = () => {
      drive.files.delete(full('one.md'))
      drive.files.set(full('Renamed.md'), text)
      renaming.done = movedHere(mirror, token, full('one.md'), full('Renamed.md'))
    }
    world.at.due = [{ after, run: rename }]
    await push(mirror, token, NOBODY)
    world.at.due = []
    if (!renaming.done) rename()
    await renaming.done
    await pass()
    await pass()
    const now = await live()
    expect(now.map((one) => one.path).sort()).toEqual(['Renamed.md', 'three.md', 'two.md', 'zz.md'])
    expect(now.find((one) => one.path === 'Renamed.md')?.id).toBe(id)
    const read = await call<{ content: string }>(env, `/v1/notes/${id}`, { token })
    expect(read.json.content).toBe(text)
    expect([...drive.files.keys()].sort()).toEqual(now.map((one) => full(one.path)).sort())
  }
})
test('a note whose rename the account has not answered yet is not deleted by a push', async () => {
  const { token, drive, mirror, pass, live } = await synced(NAMES)
  const id = mirror.notes['one.md']?.id
  drive.files.delete(full('one.md'))
  drive.files.set(full('Renamed.md'), words('one.md'))
  const answered = globalThis.fetch
  let pushed: Promise<boolean> | null = null
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT' && !pushed) await (pushed = push(mirror, token, NOBODY))
    return await answered(url, init)
  })
  await movedHere(mirror, token, full('one.md'), full('Renamed.md'))
  expect(pushed).not.toBeNull()
  await pass()
  const now = await live()
  expect(now.map((one) => one.path).sort()).toEqual(['Renamed.md', 'three.md', 'two.md'])
  expect(now.find((one) => one.path === 'Renamed.md')?.id).toBe(id)
})
test('a note recorded under a second name too is not deleted when that name is missing or was deleted', async () => {
  const { mirror, pass, paths } = await synced(NAMES)
  const { 'one.md': one } = mirror.notes
  if (!one) throw new Error('one.md is not recorded')
  for (const removed of [{}, { removed: true as const }]) {
    mirror.notes['once.md'] = { ...one, ...removed }
    await pass()
    expect(await paths()).toEqual(NAMES)
    expect(Object.keys(mirror.notes).sort()).toEqual(NAMES)
  }
})
test('a note moved to another space in Orden leaves the first one, also where the root cannot be told from another', async () => {
  const { token, drive, mirror, pass, paths } = await synced(NAMES, '')
  drive.files.delete(full('one.md'))
  expect(await movedHere(mirror, token, full('one.md'), '/Other/one.md')).toBe(true)
  await pass()
  await pass()
  expect(await paths()).toEqual(['three.md', 'two.md'])
  expect(drive.files.has(full('one.md'))).toBe(false)
})
describe('the root its notes were last seen in', () => {
  test('sends a few notes deleted in it outside Orden, and gets ten or all of them back', async () => {
    for (const names of [NAMES, MANY]) {
      const { drive, pass, paths } = await synced(names)
      drive.files.delete(full(names[0] ?? ''))
      await pass()
      expect(await paths()).toEqual(names.slice(1))
      const left = names.slice(1)
      for (const lost of [left.slice(0, 10), left]) {
        for (const name of lost) drive.files.delete(full(name))
        await pass()
        await pass()
        expect(await paths()).toEqual(left)
        expect([...drive.files.keys()].sort()).toEqual(left.map(full))
      }
    }
  })
  test('has nothing deleted for a drive mounted inside it that is away, and its deletes sent once it is back', async () => {
    const inside = ['Stick/a.md', 'Stick/b.md', 'Stick/c.md']
    world.at.stick = 'stick'
    const { drive, pass, paths } = await synced(['stays.md'])
    drive.folders.add(full('Stick'))
    for (const name of inside) drive.files.set(full(name), words(name))
    await pass()
    world.at.stick = null
    for (const name of inside) drive.files.delete(full(name))
    await pass()
    await pass()
    expect(await paths()).toEqual([...inside, 'stays.md'])
    expect([...drive.files.keys()]).toEqual([full('stays.md')])
    world.at.stick = 'stick'
    for (const name of inside.slice(1)) drive.files.set(full(name), words(name))
    await pass()
    expect(await paths()).toEqual([...inside.slice(1), 'stays.md'])
  })
  test('is known from the first pass on, though it was empty then', async () => {
    const { drive, mirror, pass, paths, elsewhere } = await synced([])
    expect(mirror.rootId).toBe('drive')
    await elsewhere('first.md')
    await pass()
    drive.files.clear()
    await pass()
    expect(await paths()).toEqual([])
  })
  test('emptied while the account would not take the deletes, and gone since, has none sent', async () => {
    const { drive, pass, paths } = await synced(NAMES)
    refusing = true
    world.at.drive = driveOf('mount point')
    await pass()
    refusing = false
    await pass()
    expect(await paths()).toEqual(NAMES)
    world.at.drive = drive
    await pass()
    expect(await paths()).toEqual(NAMES)
  })
})
describe('a note a person deleted in Orden', () => {
  test('is deleted in the account whatever the root is, also the last one, and after a restart', async () => {
    for (const known of [true, false]) {
      const { drive, mirror, pass, paths } = await synced([...NAMES, 'Old/kept.md'])
      expect(removedHere(mirror, full('Old'))).toBe(true)
      for (const name of NAMES) expect(removedHere(mirror, full(name))).toBe(true)
      drive.files.clear()
      const kept = readMirror(ROOT, JSON.parse(JSON.stringify(mirror)))
      if (!kept) throw new Error('the mirror was not read back')
      if (!known) unseen(kept)
      await pass(kept)
      expect(await paths()).toEqual([])
    }
  })
  test('is not deleted once that is undone, though the drive goes', async () => {
    const { mirror, pass, paths } = await synced(['one.md'])
    removedHere(mirror, full('one.md'))
    expect(backHere(mirror, full('one.md'))).toBe(true)
    world.at.drive = driveOf('mount point')
    await pass()
    expect(await paths()).toEqual(['one.md'])
  })
  test('is still a deleted one when it is all the space held and the drive is another', async () => {
    const { mirror, token, elsewhere, pass, paths } = await synced(['one.md'])
    removedHere(mirror, full('one.md'))
    await elsewhere('new.md')
    world.at.drive = driveOf('mount point')
    await pull(mirror, token, NOBODY)
    expect(world.at.drive.files.size).toBe(0)
    expect(mirror.rootId).toBe('drive')
    await pass()
    expect(await paths()).toEqual(['new.md'])
  })
  test('and a PDF too, after a restart and with the drive gone', async () => {
    const { mirror, pass } = await synced(['one.md', 'paper.pdf', 'two.pdf'])
    removedHere(mirror, full('paper.pdf'))
    const kept = readMirror(ROOT, JSON.parse(JSON.stringify(mirror)))
    if (!kept) throw new Error('the mirror was not read back')
    world.at.drive = driveOf('mount point')
    await pass(kept)
    expect(manifest).toEqual(['two.pdf'])
  })
  test('that is back is not deleted when the drive goes', async () => {
    const { mirror, pass, paths } = await synced(NAMES)
    removedHere(mirror, full('one.md'))
    await pass()
    world.at.drive = driveOf('copy', ['two.md'])
    await pass()
    expect(await paths()).toEqual(NAMES)
  })
})
test('a drive whose notes an earlier version deleted in the account sends them up again, changed words too', async () => {
  const { token, drive, mirror, pass, live, paths } = await synced(NAMES)
  for (const { id } of await live()) await call(env, `/v1/notes/${id}`, { token, method: 'DELETE' })
  mirror.notes = {}
  drive.files.set(full('two.md'), 'written while the space was away\n')
  await pass()
  await pass()
  expect(await paths()).toEqual(NAMES)
  expect(Object.fromEntries(drive.files)).toEqual({
    [full('one.md')]: words('one.md'),
    [full('three.md')]: words('three.md'),
    [full('two.md')]: 'written while the space was away\n',
  })
})
const chance = (seed: number) => {
  let at = seed
  return (below: number) => {
    at = (Math.imul(at, 1103515245) + 12345) & 0x7fffffff
    return (at >> 8) % below
  }
}
test.each(STEPS.slice(0, 24))(
  'whatever a person does while the drive comes and goes, every word they did not delete stays (run %i)',
  async (seed) => {
    const pick = chance(seed)
    const reads = seed % 4 === 0
    const names = MANY.slice(0, 2 + pick(5))
    const { token, drive, mirror, live, elsewhere } = await synced(
      [...names, 'paper.pdf'],
      seed % 5 === 0 ? '' : 'drive',
    )
    const made = await call<{ space: { id: string } }>(env, '/v1/spaces', { token, body: { name: 'Other' } })
    const second = newMirror(made.json.space.id, '/Other')
    if (reads) unseen(mirror)
    const pass = async (which: Mirror) => {
      await pull(which, token, NOBODY)
      if (!reads) await push(which, token, NOBODY)
    }
    const said = async () => {
      const notes = [...(await live()), ...(await live(second.spaceId))]
      return await Promise.all(
        notes.map(async ({ id }) => (await call<{ content: string }>(env, `/v1/notes/${id}`, { token })).json.content),
      )
    }
    const stays = new Set(names.map(words))
    const deleted = new Set<string>()
    const doing: Promise<unknown>[] = []
    const acts: ((path: string, text: string, step: number) => void)[] = [
      (path, text, step) => {
        const to = full(`renamed ${String(step)}.md`)
        drive.files.delete(path)
        drive.files.set(to, text)
        doing.push(movedHere(mirror, token, path, to))
      },
      (path, text) => {
        const to = `/Other/${path.slice(ROOT.length + 1)}`
        drive.files.delete(path)
        world.at.other.files.set(to, text)
        doing.push(movedHere(mirror, token, path, to))
      },
      (path) => {
        removedHere(mirror, path)
        backHere(mirror, path)
      },
    ]
    for (let step = 0; step < 10; step += 1) {
      const act = acts[pick(acts.length)]
      const which = pick(50)
      const acting = {
        after: 1 + pick(30),
        run: () => {
          const files = [...drive.files].filter(([path]) => path.endsWith('.md'))
          const [path, text] = files[which % Math.max(1, files.length)] ?? []
          if (path && text !== undefined && world.at.drive === drive) act?.(path, text, step)
        },
      }
      const going = { after: 1 + pick(30), run: () => (world.at.drive = driveOf('mount point')) }
      const back = { after: 1 + pick(30), run: () => (world.at.drive = drive) }
      world.at.due = [...(reads ? [] : [acting]), ...(pick(2) ? [going, ...(pick(2) ? [back] : [])] : [])]
      if (reads || !pick(3)) {
        await elsewhere(`far ${String(step)}.md`)
        stays.add(words(`far ${String(step)}.md`))
      }
      for (const one of [mirror, second, mirror]) await pass(one)
      world.at.due = []
      await Promise.all(doing.splice(0))
      for (const one of [second, mirror]) await pass(one)
      const now = await said()
      for (const text of stays) expect(now, `step ${String(step)}`).toContain(text)
      expect(manifest).toEqual(['paper.pdf'])
      world.at.drive = pick(3) ? drive : world.at.drive
      const [path, text] = [...world.at.drive.files].find(([one]) => one.endsWith('.md')) ?? []
      if (!reads && path && text && !pick(4) && removedHere(mirror, path)) {
        drive.files.delete(path)
        stays.delete(text)
        deleted.add(text)
      }
    }
    world.at.drive = drive
    for (let round = 0; round < 3; round += 1) for (const one of [second, mirror]) await pass(one)
    const now = await said()
    expect([...stays].filter((text) => !now.includes(text))).toEqual([])
    expect(now.filter((text) => deleted.has(text))).toEqual([])
    const here = [...drive.files, ...world.at.other.files].filter(([path]) => path.endsWith('.md'))
    expect(here.map(([, text]) => text).sort()).toEqual(now.sort())
  },
)
describe('whatever happens to the root', () => {
  test.each(Array.from({ length: 24 }, (_, seed) => seed + 1))(
    'no note goes that nobody deleted, and one deleted in the known root does (run %i)',
    async (seed) => {
      const pick = chance(seed)
      const names = MANY.slice(0, 1 + pick(14))
      const { drive, mirror, pass, paths } = await synced(names)
      const expected = new Set(names)
      let made = 0
      const roots: (() => Drive)[] = [
        () => drive,
        () => drive,
        () => driveOf('mount point'),
        () => ({ ...driveOf('mount point'), folders: new Set([full('Work')]) }),
        () => driveOf('another drive', ['their.md']),
        () => driveOf(`copy ${String(made++)}`, [...expected].slice(0, pick(expected.size + 1))),
        () => driveOf(''),
        () => driveOf(null),
      ]
      for (let step = 0; step < 16; step += 1) {
        const here = world.at.drive
        const [first] = [...here.files.keys()].filter((path) => path !== full('their.md'))
        const next = roots[pick(roots.length)]?.() ?? drive
        switch (pick(4)) {
          case 0:
            world.at.drive = next
            break
          case 1:
            world.at.listing = () => (world.at.drive = next)
            break
          case 2: {
            const name = first?.slice(ROOT.length + 1)
            if (!first || !name || !mirror.notes[name]) break
            here.files.delete(first)
            if (here.id && mirror.rootId === here.id) {
              await pass()
              expected.delete(name)
              expect(await paths()).not.toContain(name)
            }
            break
          }
          default: {
            const name = first?.slice(ROOT.length + 1)
            if (!first || !name || !removedHere(mirror, first)) break
            here.files.delete(first)
            expected.delete(name)
            if (here.id && mirror.rootId === here.id) {
              await pass()
              expect(await paths()).not.toContain(name)
            }
          }
        }
        await pass()
        expect(await paths()).toEqual(expect.arrayContaining([...expected]))
      }
    },
  )
})
