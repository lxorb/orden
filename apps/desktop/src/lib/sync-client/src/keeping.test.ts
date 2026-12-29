import { describe, expect, test } from 'vitest'
import { TEXT } from '@orden/rooms'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { HERE } from './docs'
import { Engine } from './engine'
import { MemoryDisk } from './memory-disk'
import { MemoryStore } from './memory-store'
import { scan } from './store'
import { indexed } from '@orden/scan/indexed'
import { Matcher } from '@orden/scan/search/match'
import { parseQuery } from '@orden/scan/search/query'
import type { IndexItem, SearchAnswer, SearchRequest } from '@orden/scan/wire'
import type { IndexRow, IndexStore } from './index-store'
import { Indexing } from './indexing'
import type { Leaving } from './keeping'
import type { Reading } from './transport'
import type { World } from './world'
import { overOrHeldUp } from '../test/hearing'
import { pageSaves } from '../test/page-saves'
import { seededStore, spaceRows } from '../test/sim-device'
import { testWorld, through } from '../test/test-world'

const ROOT = '/browser/space'
const SPACE = 'sim'
const WORK = 'work'
const WORK_ROOT = '/browser/work'
const PLAN = 'n1'
const IDEAS = 'n2'
interface Device {
  disk: MemoryDisk
  store: MemoryStore
  routes: string[]
  pulled: string[]
  online: boolean
  unanswered: string[]
  engine: Engine
}
async function fresh(
  account: ReferenceAccount,
  id: string,
  {
    lazy = true,
    index = true,
    work,
    few,
  }: {
    lazy?: boolean
    index?: { on: boolean } | boolean
    work?: ReferenceAccount
    few?: number
  } = {},
): Promise<Device> {
  const store = await seededStore(id, [...spaceRows(SPACE, ROOT), ...(work ? spaceRows(WORK, WORK_ROOT) : [])])
  const disk = new MemoryDisk()
  const saying = typeof index === 'boolean' ? { on: index } : index
  let tick = 1000
  const made: Device = {
    disk,
    store,
    routes: [],
    pulled: [],
    online: true,
    unanswered: ['prepare'],
    engine: null as unknown as Engine,
  }
  const world = testWorld(disk, {
    account: {
      ask: async (route, body, space) => {
        if (!made.online || made.unanswered.includes(route)) return null
        const to = work && space === WORK ? work : account
        made.routes.push(route)
        if (route === 'pull') {
          const asked = (body as { docs: { id: string }[] }).docs
          made.pulled.push(...asked.map((one) => one.id))
        }
        const answer = (await through(to, id).ask(route, body, space)) as Record<string, unknown>
        if (route === 'pull' && few !== undefined && Array.isArray(answer.docs)) {
          return { ...answer, docs: answer.docs.slice(0, few) }
        }
        return route === 'feed' && saying.on ? { ...answer, index: true } : answer
      },
    },
    name: id,
    now: () => (tick += 1),
    lazy,
  })
  made.engine = await Engine.start(world, store.open())
  return made
}
function letting(disk: MemoryDisk) {
  const told: { path: string; text: string }[] = []
  return {
    told,
    how: {
      drop: (path: string) => {
        disk.files.delete(path)
        return Promise.resolve()
      },
      leaving: (one: Leaving) => {
        told.push({ path: one.path, text: one.text })
        return Promise.resolve()
      },
    },
  }
}
describe('a browser that keeps only the words it uses', () => {
  test('takes the tree down and no words, and lists every note it keeps none of', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    expect(browser.routes).toContain('feed')
    expect(browser.pulled).toEqual([])
    expect([...browser.disk.files.keys()]).toEqual([])
    expect(
      browser.engine
        .awayFiles()
        .map((one) => one.path)
        .sort(),
    ).toEqual([`${ROOT}/Ideas.md`, `${ROOT}/Plan.md`])
  })
  test('fetches the notes it is handed in one ask, and one that is opened meanwhile does not wait for them', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    const all = browser.engine.fetch(`${ROOT}/Plan.md`, `${ROOT}/Ideas.md`)
    expect(await browser.engine.fetch(`${ROOT}/Ideas.md`)).toBe(true)
    expect(await all).toBe(true)
    expect(browser.pulled.sort()).toEqual([IDEAS, IDEAS, PLAN].sort())
    expect(browser.routes.filter((one) => one === 'pull')).toHaveLength(2)
    expect([...browser.disk.files.keys()].sort()).toEqual([`${ROOT}/Ideas.md`, `${ROOT}/Plan.md`])
  })
  test('a note that would not be written keeps no other note it was fetched with from being let go of', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    const write = browser.disk.write.bind(browser.disk)
    const full = () => Promise.reject(new Error('the storage is full'))
    browser.disk.write = (path, ...rest) => (path === `${ROOT}/Ideas.md` ? full() : write(path, ...rest))
    expect(await browser.engine.fetch(`${ROOT}/Plan.md`, `${ROOT}/Ideas.md`)).toBe(false)
    expect(browser.engine.awayFiles().map((one) => one.path)).toEqual([`${ROOT}/Ideas.md`])
    expect(await browser.engine.trim(0, letting(browser.disk).how)).toBe(1)
    expect(browser.disk.files.has(`${ROOT}/Plan.md`)).toBe(false)
  })
  test('fetches every note it keeps none of under a folder in one ask', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const other = await fresh(account, 'o', { lazy: false })
    await other.engine.pass(SPACE)
    await other.disk.mkdir(`${ROOT}/F`)
    await other.engine.created(`${ROOT}/F`, true)
    for (const name of ['a.md', 'b.md', 'c.md']) {
      await other.disk.typed(`${ROOT}/F/${name}`, `# ${name}\n`)
      await other.engine.created(`${ROOT}/F/${name}`, false, `# ${name}\n`)
    }
    await other.engine.pass(SPACE)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    const before = browser.routes.filter((one) => one === 'pull').length
    expect(await browser.engine.fetch(`${ROOT}/F`)).toBe(true)
    expect(browser.routes.filter((one) => one === 'pull').length - before).toBe(1)
    expect(browser.disk.files.get(`${ROOT}/F/b.md`)).toBe('# b.md\n')
    expect(
      browser.engine
        .awayFiles()
        .map((one) => one.path)
        .sort(),
    ).toEqual([`${ROOT}/Ideas.md`, `${ROOT}/Plan.md`])
    expect(await browser.engine.fetch(`${ROOT}/Nothing`)).toBe('gone')
  })
  test('fetches a folder whole from an account that answers a pull a note at a time', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const other = await fresh(account, 'o', { lazy: false })
    await other.engine.pass(SPACE)
    await other.disk.mkdir(`${ROOT}/F`)
    await other.engine.created(`${ROOT}/F`, true)
    const names = ['a.md', 'b.md', 'c.md', 'd.md', 'e.md', 'f.md']
    for (const name of names) {
      await other.disk.typed(`${ROOT}/F/${name}`, `# ${name}\n`)
      await other.engine.created(`${ROOT}/F/${name}`, false, `# ${name}\n`)
    }
    await other.engine.pass(SPACE)
    const browser = await fresh(account, 'b', { few: 1 })
    await browser.engine.pass(SPACE)
    expect(await browser.engine.fetch(`${ROOT}/F`)).toBe(true)
    for (const name of names) {
      expect(browser.disk.files.get(`${ROOT}/F/${name}`)).toBe(`# ${name}\n`)
    }
  })
  test('puts what it makes in a folder it keeps no words of into that folder, not a new one of its name', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const other = await fresh(account, 'o', { lazy: false })
    await other.engine.pass(SPACE)
    await other.disk.typed(`${ROOT}/Work/Plan.md`, '# Plan\n')
    await other.engine.created(`${ROOT}/Work`, true)
    await other.engine.created(`${ROOT}/Work/Plan.md`, false, '# Plan\n')
    await other.engine.pass(SPACE)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    expect(browser.engine.awayFiles().map((one) => one.path)).toContain(`${ROOT}/Work/Plan.md`)
    const space = browser.engine.core.spaces.get(SPACE)
    const work = [...(space?.entries.values() ?? [])].find((one) => one.name === 'Work')
    await browser.disk.typed(`${ROOT}/Work/Idea.md`, '# Idea\n')
    await browser.engine.created(`${ROOT}/Work`, true)
    await browser.engine.created(`${ROOT}/Work/Idea.md`, false, '# Idea\n')
    const ops = (space?.outbox ?? []).flatMap((one) => (one.record.t === 'op' ? [one.record.op] : []))
    expect(ops.map((one) => one.t)).toEqual(['create'])
    expect(ops[0] && 'parent' in ops[0] ? ops[0].parent : null).toBe(work?.id)
    await browser.engine.pass(SPACE)
    await other.engine.pass(SPACE)
    expect([...other.disk.files.keys()].filter((one) => one.startsWith(`${ROOT}/Work`)).sort()).toEqual([
      `${ROOT}/Work/Idea.md`,
      `${ROOT}/Work/Plan.md`,
    ])
  })
  test('pass after pass leaves away what it was never asked for, so another window open fetches nothing', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    expect(browser.engine.awayFiles()).toHaveLength(2)
    await browser.engine.pass(SPACE)
    expect(browser.engine.awayFiles()).toHaveLength(2)
    expect(browser.pulled).toEqual([])
  })
  test("fetches a note's words when it is asked for, and keeps them in step from then on", async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    expect(await browser.engine.fetch(`${ROOT}/Plan.md`)).toBe(true)
    expect(browser.disk.files.get(`${ROOT}/Plan.md`)).toBe(SEEDED[0]?.text)
    expect(browser.pulled).toEqual([PLAN])
    expect(browser.engine.awayFiles().map((one) => one.path)).toEqual([`${ROOT}/Ideas.md`])
    const other = await fresh(account, 'o', { lazy: false })
    await other.engine.pass(SPACE)
    for (const id of [PLAN, IDEAS]) {
      const doc = await other.engine.hold(id)
      doc?.live?.transact(() => doc.live?.getText(TEXT).insert(0, 'Later. '), HERE)
      const name = id === PLAN ? 'Plan.md' : 'Ideas.md'
      await other.disk.typed(`${ROOT}/${name}`, doc?.text() ?? '')
      await pageSaves(other, `${ROOT}/${name}`, doc?.text() ?? '')
      await other.engine.letGo(id)
    }
    await other.engine.pass(SPACE)
    browser.pulled.length = 0
    await browser.engine.pass(SPACE)
    expect(browser.pulled).toEqual([PLAN])
    expect(browser.disk.files.get(`${ROOT}/Plan.md`)?.startsWith('Later. ')).toBe(true)
    expect(browser.disk.files.has(`${ROOT}/Ideas.md`)).toBe(false)
    expect(await browser.engine.fetch(`${ROOT}/Ideas.md`)).toBe(true)
    expect(browser.disk.files.get(`${ROOT}/Ideas.md`)?.startsWith('Later. # Ideas')).toBe(true)
  })
  test('a note asked for while a pass is bringing it too still comes, and its file is written (#2116)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    const { account: talk } = browser.engine.core.world as World
    const ask = talk.ask.bind(talk)
    let answered!: () => void
    const answering = new Promise<void>((go) => (answered = go))
    let asking!: () => void
    const asked = new Promise<void>((go) => (asking = go))
    let first = true
    talk.ask = async (route, body, space) => {
      const answer = await ask(route, body, space)
      if (route === 'pull' && first) {
        first = false
        asking()
        await answering
      }
      return answer
    }
    const write = browser.disk.write.bind(browser.disk)
    let written!: () => void
    const writing = new Promise<void>((go) => (written = go))
    let writes!: () => void
    const wrote = new Promise<void>((go) => (writes = go))
    let held = true
    browser.disk.write = async (path, text, was) => {
      if (held) {
        held = false
        writes()
        await writing
      }
      return write(path, text, was)
    }
    const fetching = browser.engine.fetch(`${ROOT}/Plan.md`)
    await asked
    const passing = browser.engine.pass(SPACE)
    await wrote
    await overOrHeldUp(browser.engine, () => {
      answered()
      return fetching
    })
    written()
    const here = await fetching
    await passing
    expect(here).toBe(true)
    expect(browser.disk.files.get(`${ROOT}/Plan.md`)).toBe(SEEDED[0]?.text)
  })
  test('a note the account deleted is gone, not out of reach, and one it cannot give is out of reach (#2348)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const other = await fresh(account, 'o', { lazy: false })
    await other.engine.pass(SPACE)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    await other.engine.removing(`${ROOT}/Plan.md`, async () => {
      await other.disk.remove(`${ROOT}/Plan.md`)
      return PLAN
    })
    await other.engine.pass(SPACE)
    await browser.engine.pass(SPACE)
    expect(await browser.engine.fetch(`${ROOT}/Plan.md`)).toBe('gone')
    expect(await browser.engine.fetch('/elsewhere/Plan.md')).toBe('gone')
    browser.online = false
    expect(await browser.engine.fetch(`${ROOT}/Ideas.md`)).toBe(false)
  })
  test('offline, a note kept away stays asked for, the next pass brings it, and it is let go of in its turn', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    browser.online = false
    expect(await browser.engine.fetch(`${ROOT}/Plan.md`)).toBe(false)
    expect(browser.disk.files.has(`${ROOT}/Plan.md`)).toBe(false)
    browser.online = true
    await browser.engine.pass(SPACE)
    expect(browser.disk.files.get(`${ROOT}/Plan.md`)).toBe(SEEDED[0]?.text)
    expect(browser.disk.files.has(`${ROOT}/Ideas.md`)).toBe(false)
    await browser.engine.fetch(`${ROOT}/Ideas.md`)
    const { told, how } = letting(browser.disk)
    expect(await browser.engine.trim(SEEDED[1]?.text.length ?? 0, how)).toBe(1)
    expect(told.map((one) => one.path)).toEqual(['Plan.md'])
    await browser.engine.pass(SPACE)
    expect([...browser.disk.files.keys()]).toEqual([`${ROOT}/Ideas.md`])
  })
  test('a note whose words came and whose file would not be written stays listed', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    const write = browser.disk.write.bind(browser.disk)
    browser.disk.write = () => Promise.reject(new Error('the storage is full'))
    const there = { exists: browser.disk.exists.bind(browser.disk) }
    browser.disk.exists = (path) => (path === `${ROOT}/Ideas.md` ? Promise.resolve(true) : there.exists(path))
    expect(await browser.engine.fetch(`${ROOT}/Plan.md`)).toBe(false)
    expect(await browser.engine.fetch(`${ROOT}/Ideas.md`)).toBe(false)
    expect(browser.pulled).toEqual([PLAN, IDEAS])
    expect(
      browser.engine
        .awayFiles()
        .map((one) => one.path)
        .sort(),
    ).toEqual([`${ROOT}/Ideas.md`, `${ROOT}/Plan.md`])
    browser.disk.write = write
    browser.disk.exists = there.exists
    expect(await browser.engine.fetch(`${ROOT}/Plan.md`)).toBe(true)
    expect(await browser.engine.fetch(`${ROOT}/Ideas.md`)).toBe(true)
    expect(browser.disk.files.get(`${ROOT}/Plan.md`)).toBe(SEEDED[0]?.text)
    expect(browser.disk.files.has(`${ROOT}/Ideas.md`)).toBe(true)
    expect(browser.engine.awayFiles()).toEqual([])
  })
  test('lets go of the least recently used past the budget, and fetches it again whole', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    await browser.engine.fetch(`${ROOT}/Plan.md`)
    await browser.engine.fetch(`${ROOT}/Ideas.md`)
    await browser.engine.hold(PLAN)
    await browser.engine.letGo(PLAN)
    const { told, how } = letting(browser.disk)
    const ideas = SEEDED[1]?.text.length ?? 0
    const plan = SEEDED[0]?.text.length ?? 0
    expect(await browser.engine.trim(plan + ideas - 1, how)).toBe(1)
    expect(told).toEqual([{ path: 'Ideas.md', text: SEEDED[1]?.text }])
    expect(browser.disk.files.has(`${ROOT}/Ideas.md`)).toBe(false)
    expect(browser.disk.files.has(`${ROOT}/Plan.md`)).toBe(true)
    expect(browser.engine.core.hasDoc(IDEAS)).toBe(false)
    const [written] = await browser.store.open().read([scan('written')])
    expect(written.map((one) => one.id)).toEqual([PLAN])
    expect(browser.engine.awayFiles().map((one) => one.path)).toEqual([`${ROOT}/Ideas.md`])
    expect((await account.view()).texts[IDEAS]).toBe(SEEDED[1]?.text)
    expect(await browser.engine.fetch(`${ROOT}/Ideas.md`)).toBe(true)
    expect(browser.disk.files.get(`${ROOT}/Ideas.md`)).toBe(SEEDED[1]?.text)
  })
  test('counts the words kept of a deleted note, and lets go of them in their turn (lxorb/orden-issues#2615)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    await browser.engine.fetch(`${ROOT}/Plan.md`)
    await browser.engine.fetch(`${ROOT}/Ideas.md`)
    await browser.engine.removing(`${ROOT}/Plan.md`, () => browser.disk.remove(`${ROOT}/Plan.md`))
    await browser.engine.pass(SPACE)
    expect([...browser.engine.core.binned.keys()]).toEqual([PLAN])
    const { how } = letting(browser.disk)
    const words = (SEEDED[0]?.text.length ?? 0) + (SEEDED[1]?.text.length ?? 0)
    expect(await browser.engine.trim(words, how)).toBe(0)
    expect(await browser.engine.trim(words - 1, how)).toBe(1)
    expect(browser.engine.core.binned.size).toBe(0)
    expect(browser.disk.files.has(`${ROOT}/Ideas.md`)).toBe(true)
  })
  test('never lets go of a note with anything of this device in it, nor an open one', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    await browser.engine.fetch(`${ROOT}/Plan.md`)
    await browser.engine.fetch(`${ROOT}/Ideas.md`)
    const plan = await browser.engine.hold(PLAN)
    plan?.live?.transact(() => plan.live?.getText(TEXT).insert(0, 'Mine. '), HERE)
    await browser.disk.typed(`${ROOT}/Plan.md`, plan?.text() ?? '')
    await pageSaves(browser, `${ROOT}/Plan.md`, plan?.text() ?? '')
    await browser.engine.letGo(PLAN)
    await browser.engine.hold(IDEAS)
    const { how } = letting(browser.disk)
    expect(await browser.engine.trim(0, how)).toBe(0)
    expect(browser.disk.files.get(`${ROOT}/Plan.md`)?.startsWith('Mine. ')).toBe(true)
    await browser.engine.pass(SPACE)
    await browser.engine.letGo(IDEAS)
    expect(await browser.engine.trim(0, how)).toBe(2)
    expect((await account.view()).texts[PLAN]).toMatch(/^Mine\. /)
  })
  test('never lets go of a note whose file does not read as words', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    await browser.engine.fetch(`${ROOT}/Plan.md`)
    await browser.engine.fetch(`${ROOT}/Ideas.md`)
    const latin = new Uint8Array([0x23, 0x20, 0xe9, 0x0a])
    browser.disk.files.delete(`${ROOT}/Ideas.md`)
    browser.disk.bytes.set(`${ROOT}/Ideas.md`, latin)
    const { how } = letting(browser.disk)
    expect(await browser.engine.trim(0, how)).toBe(1)
    expect(browser.disk.bytes.get(`${ROOT}/Ideas.md`)).toEqual(latin)
    expect(browser.disk.files.has(`${ROOT}/Plan.md`)).toBe(false)
  })
  test('never lets go of a note whose file holds words it has not taken in', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    await browser.engine.fetch(`${ROOT}/Plan.md`)
    await browser.engine.fetch(`${ROOT}/Ideas.md`)
    const ideas = `${SEEDED[1]?.text ?? ''}\nwritten by the app\n`
    await browser.disk.typed(`${ROOT}/Ideas.md`, ideas)
    const { how } = letting(browser.disk)
    expect(await browser.engine.trim(0, how)).toBe(1)
    expect(browser.disk.files.get(`${ROOT}/Ideas.md`)).toBe(ideas)
    expect(browser.disk.files.has(`${ROOT}/Plan.md`)).toBe(false)
  })
  test('never drops words the app writes into a note while letting go of it', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    await browser.engine.fetch(`${ROOT}/Ideas.md`)
    const at = `${ROOT}/Ideas.md`
    const later = `${SEEDED[1]?.text ?? ''}\nwritten by the app meanwhile\n`
    let queue = Promise.resolve()
    const turn = <T>(_path: string, run: (turn: { write<W>(work: () => Promise<W>): Promise<W> }) => Promise<T>) => {
      const going = queue.then(() => run({ write: (work) => work() }))
      queue = going.then(
        () => undefined,
        () => undefined,
      )
      return going
    }
    let writing: Promise<void> = Promise.resolve()
    const how = {
      drop: (path: string) => {
        browser.disk.files.delete(path)
        return Promise.resolve()
      },
      leaving: () => {
        writing = turn(at, () => browser.disk.typed(at, later))
        return Promise.resolve()
      },
      turn,
    }
    await browser.engine.trim(0, how)
    await writing
    expect(browser.disk.files.get(at)).toBe(later)
  })
  test('a let-go cut short drops the rest of the row at the next pass', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    await browser.engine.fetch(`${ROOT}/Plan.md`)
    const how = { drop: () => Promise.reject(new Error('the tab closed')) }
    await expect(browser.engine.trim(0, how)).rejects.toThrow('the tab closed')
    expect(browser.disk.files.has(`${ROOT}/Plan.md`)).toBe(true)
    expect(browser.engine.awayFiles().map((one) => one.path)).toContain(`${ROOT}/Plan.md`)
    await browser.engine.pass(SPACE)
    expect(browser.disk.files.has(`${ROOT}/Plan.md`)).toBe(false)
    expect(await browser.engine.fetch(`${ROOT}/Plan.md`)).toBe(true)
    expect(browser.disk.files.get(`${ROOT}/Plan.md`)).toBe(SEEDED[0]?.text)
  })
  test('a note kept away is renamed and deleted by its id, with no words fetched', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    await browser.engine.moving(`${ROOT}/Plan.md`, `${ROOT}/Later.md`, () => Promise.resolve())
    await browser.engine.removing(`${ROOT}/Ideas.md`, () => Promise.resolve())
    expect(browser.engine.awayFiles().map((one) => one.path)).toEqual([`${ROOT}/Later.md`])
    await browser.engine.pass(SPACE)
    const tree = account.tree.entries
    expect(tree.get(PLAN)?.name).toBe('Later.md')
    expect(tree.get(IDEAS)?.deleted).toBe(true)
    expect(browser.pulled).toEqual([])
    expect(browser.disk.files.size).toBe(0)
  })
  test.each([
    ['a note put back', 'Box/Plan.md'],
    ['a note put back with its folder', 'Box'],
  ])(
    '%s where another of its name is listed is the note it was, and no file is left alone (lxorb/orden-issues#3068)',
    async (_, gone) => {
      const account = new ReferenceAccount(new Clock(), SEEDED)
      const other = await fresh(account, 'o', { lazy: false })
      await other.engine.pass(SPACE)
      const [plan, boxed] = [`${ROOT}/Plan.md`, `${ROOT}/Box/Plan.md`]
      await other.disk.mkdir(`${ROOT}/Box`)
      await other.engine.created(`${ROOT}/Box`, true)
      await other.engine.moving(plan, boxed, () => other.disk.move(plan, boxed))
      await other.engine.pass(SPACE)
      const browser = await fresh(account, 'b')
      await browser.engine.pass(SPACE)
      await browser.engine.fetch(boxed)
      const words = (await browser.disk.read(boxed)) ?? ''
      await browser.engine.removing(`${ROOT}/${gone}`, async () => {
        await browser.disk.remove(`${ROOT}/${gone}`)
        return 'back'
      })
      await other.engine.moving(boxed, plan, () => other.disk.move(boxed, plan))
      await other.disk.typed(boxed, 'another')
      await other.engine.created(boxed, false, 'another')
      await other.engine.pass(SPACE)
      await browser.engine.pass(SPACE)
      expect(browser.engine.awayFiles().map((one) => one.path)).toContain(boxed)
      await browser.disk.typed(boxed, words)
      expect(await browser.engine.restored(`${ROOT}/${gone}`, 'back')).toBe(true)
      for (const one of [browser, other, browser, other]) await one.engine.pass(SPACE)
      const live = [...account.tree.entries.values()].filter((one) => one.kind === 'note' && !one.deleted)
      expect(live).toHaveLength(3)
      for (const path of browser.disk.files.keys()) expect(browser.engine.entryAt(path)?.local_path).toBeTruthy()
      expect(browser.disk.files.get(`${ROOT}/${browser.engine.core.entry(PLAN)?.local_path ?? ''}`)).toBe(words)
    },
  )
  test('a note made where another of its name was listed meanwhile is a note of its own, and is sent (lxorb/orden-issues#3068)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    await browser.disk.typed(`${ROOT}/Plan.md`, 'mine')
    const made = await browser.engine.created(`${ROOT}/Plan.md`, false, 'mine')
    for (let round = 0; round < 3; round += 1) await browser.engine.pass(SPACE)
    const names = [PLAN, made ?? ''].map((id) => account.tree.entries.get(id)?.name)
    expect(names).toEqual(['Plan.md', 'Plan 2.md'])
    expect([...browser.disk.files]).toEqual([[`${ROOT}/Plan 2.md`, 'mine']])
    expect(browser.engine.awayFiles().map((one) => one.path)).toContain(`${ROOT}/Plan.md`)
  })
  test.each(['deleted', 'renamed'])(
    'a file %s before its making is through is told as changed, and the listed note of its name stays (lxorb/orden-issues#3068)',
    async (how) => {
      const account = new ReferenceAccount(new Clock(), SEEDED)
      const browser = await fresh(account, 'b')
      await browser.engine.pass(SPACE)
      const [plan, mine] = [`${ROOT}/Plan.md`, `${ROOT}/Mine.md`]
      await browser.disk.typed(plan, 'mine')
      const made = browser.engine.created(plan, false, 'mine')
      const acts =
        how === 'deleted'
          ? browser.engine.removing(plan, () => browser.disk.remove(plan))
          : browser.engine.moving(plan, mine, () => browser.disk.move(plan, mine))
      await expect(acts).rejects.toThrow('changed since it was read')
      await made
      for (let round = 0; round < 3; round += 1) await browser.engine.pass(SPACE)
      const live = [...account.tree.entries.values()].filter((one) => !one.deleted)
      expect(live.map((one) => one.name).sort()).toEqual(['Ideas.md', 'Plan 2.md', 'Plan.md'])
      expect(account.tree.entries.get(PLAN)?.name).toBe('Plan.md')
      expect([...browser.disk.files]).toEqual([[`${ROOT}/Plan 2.md`, 'mine']])
    },
  )
  test('a delete of a note kept away takes the words it was listed with, and no later ones', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const other = await fresh(account, 'o', { lazy: false })
    await other.engine.pass(SPACE)
    const write = async (id: string, name: string, words: string) => {
      const doc = await other.engine.hold(id)
      doc?.live?.transact(() => doc.live?.getText(TEXT).insert(0, words), HERE)
      await other.disk.typed(`${ROOT}/${name}`, doc?.text() ?? '')
      await pageSaves(other, `${ROOT}/${name}`, doc?.text() ?? '')
      await other.engine.letGo(id)
      await other.engine.pass(SPACE)
      await other.engine.pass(SPACE)
    }
    await write(IDEAS, 'Ideas.md', 'Earlier. ')
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    await write(PLAN, 'Plan.md', 'Later. ')
    await browser.engine.removing(`${ROOT}/Ideas.md`, () => Promise.resolve())
    await browser.engine.removing(`${ROOT}/Plan.md`, () => Promise.resolve())
    await browser.engine.pass(SPACE)
    await browser.engine.pass(SPACE)
    expect(account.tree.entries.get(IDEAS)?.deleted).toBe(true)
    expect(account.tree.entries.get(PLAN)?.deleted).toBe(false)
    expect(browser.engine.awayFiles().map((one) => one.path)).toEqual([`${ROOT}/Plan.md`])
  })
  test('and a folder deleted takes the notes kept away inside it, as they were listed', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const other = await fresh(account, 'o', { lazy: false })
    await other.engine.pass(SPACE)
    await other.disk.mkdir(`${ROOT}/Box`)
    await other.engine.created(`${ROOT}/Box`, true)
    await other.engine.moving(`${ROOT}/Ideas.md`, `${ROOT}/Box/Ideas.md`, () =>
      other.disk.move(`${ROOT}/Ideas.md`, `${ROOT}/Box/Ideas.md`),
    )
    await other.engine.pass(SPACE)
    await other.engine.pass(SPACE)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    expect(browser.engine.awayFiles().map((one) => one.path)).toContain(`${ROOT}/Box/Ideas.md`)
    await browser.engine.removing(`${ROOT}/Box`, () => Promise.resolve())
    await browser.engine.pass(SPACE)
    await browser.engine.pass(SPACE)
    expect(account.tree.entries.get(IDEAS)?.deleted).toBe(true)
    expect(browser.engine.awayFiles().map((one) => one.path)).toEqual([`${ROOT}/Plan.md`])
  })
  test.each([
    ['one that lists its notes lets the listed go', true],
    ['one that keeps them all leaves a note that has not come yet', false],
  ])('where the account keeps another note of the folder, %s', async (_, lazy) => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const other = await fresh(account, 'o', { lazy: false })
    await other.engine.pass(SPACE)
    await other.disk.mkdir(`${ROOT}/Box`)
    await other.engine.created(`${ROOT}/Box`, true)
    for (const name of ['Ideas.md', 'Plan.md']) {
      await other.engine.moving(`${ROOT}/${name}`, `${ROOT}/Box/${name}`, () =>
        other.disk.move(`${ROOT}/${name}`, `${ROOT}/Box/${name}`),
      )
    }
    await other.engine.pass(SPACE)
    const browser = await fresh(account, 'b', { lazy, index: lazy })
    await browser.engine.pass(SPACE)
    await browser.engine.fetch(`${ROOT}/Box/Plan.md`)
    const doc = await other.engine.hold(PLAN)
    doc?.live?.transact(() => doc.live?.getText(TEXT).insert(0, 'Later. '), HERE)
    await pageSaves(other, `${ROOT}/Box/Plan.md`, doc?.text() ?? '')
    await other.engine.letGo(PLAN)
    await other.disk.typed(`${ROOT}/Box/New.md`, 'new')
    await other.engine.created(`${ROOT}/Box/New.md`, false, 'new')
    await other.engine.pass(SPACE)
    browser.unanswered.push('pull')
    await browser.engine.pass(SPACE)
    browser.unanswered.pop()
    await browser.engine.removing(`${ROOT}/Box`, () => browser.disk.remove(`${ROOT}/Box`))
    await browser.engine.pass(SPACE)
    await browser.engine.pass(SPACE)
    expect(account.tree.entries.get(IDEAS)?.deleted).toBe(true)
    expect(account.tree.entries.get(PLAN)?.deleted).toBe(false)
    expect([...account.tree.entries.values()].find((one) => one.name === 'New.md')?.deleted).toBe(lazy)
  })
  test('a canvas, a pages file and a folder never fetched move to another space whole (#1187)', async () => {
    const { account, work, browser } = await keptAwayInHome()
    for (const name of MOVED) {
      const from = `${ROOT}/${name}`
      const to = `${WORK_ROOT}/${name}`
      await browser.engine.holding(
        () => from,
        (at) => browser.engine.moving(at, to, () => browser.disk.move(at, to)),
      )
      await browser.engine.moved(from, to)
    }
    await settledBoth(browser)
    expect(await wordsOn(work)).toEqual(drawn(AWAY))
    const home = await wordsOn(account)
    for (const name of Object.keys(AWAY)) expect(home[name]).toBeUndefined()
    expect(Object.keys(home).sort()).toEqual(['Ideas.md', 'Plan.md'])
  })
  test.each(
    [true, false].flatMap((lazy) =>
      ['moved to another space', 'deleted'].flatMap((act) =>
        ['none', 'typed here', 'typed elsewhere', 'typed elsewhere and saved'].map(
          (more) => [act, lazy, more] as const,
        ),
      ),
    ),
  )(
    'a note whose words the account has from its open page before its file was read again goes whole when it is %s, and stays only for words of others its file lacks (lists only: %s, words beside them: %s) (lxorb/orden-issues#3342)',
    async (act, lazy, more) => {
      const [account, work] = [new ReferenceAccount(new Clock(), SEEDED), new ReferenceAccount(new Clock(), [])]
      const browser = await fresh(account, 'b', { lazy, work })
      await settledBoth(browser)
      const [from, to] = [`${ROOT}/Plan.md`, `${WORK_ROOT}/Plan.md`]
      await browser.engine.fetch(from)
      const doc = await browser.engine.hold(PLAN)
      const typed = (into: typeof doc, words: string) =>
        into?.live?.transact(() => into.live?.getText(TEXT).insert(0, words), HERE)
      typed(doc, 'Typed mk31z. ')
      let words = doc?.text() ?? ''
      if (more === 'typed here') typed(doc, 'Later mk32z. ')
      await settledBoth(browser)
      if (more.startsWith('typed elsewhere')) {
        const other = await fresh(account, 'o', { lazy, work })
        await settledBoth(other)
        await other.engine.fetch(from)
        typed(await other.engine.hold(PLAN), 'Later mk32z. ')
        await settledBoth(other)
        await settledBoth(browser)
      }
      if (more === 'typed elsewhere and saved') words = doc?.text() ?? ''
      await browser.disk.typed(from, words)
      if (act === 'deleted') await browser.engine.removing(from, () => browser.disk.remove(from))
      else {
        await browser.engine.moving(from, to, () => browser.disk.move(from, to))
        await browser.engine.moved(from, to)
      }
      await browser.engine.letGo(PLAN)
      await settledBoth(browser)
      const stays = more === 'typed elsewhere'
      expect((await wordsOn(account))['Plan.md']?.includes('mk32z') ?? false).toBe(stays)
      expect(Object.keys(await wordsOn(account)).includes('Plan.md')).toBe(stays)
      expect(Object.values(await wordsOn(work))).toEqual(act === 'deleted' ? [] : [words])
    },
  )
  test('offline, a move to another space of what was never fetched stops and deletes nothing', async () => {
    const { account, work, browser } = await keptAwayInHome()
    browser.online = false
    for (const name of MOVED) {
      const from = `${ROOT}/${name}`
      const to = `${WORK_ROOT}/${name}`
      let ran = false
      await expect(
        browser.engine.moving(from, to, () => {
          ran = true
          return browser.disk.move(from, to)
        }),
      ).rejects.toThrow()
      expect(ran).toBe(false)
    }
    browser.online = true
    await settledBoth(browser)
    expect(await wordsOn(account)).toEqual(drawn({ ...AWAY, ...seededWords() }))
    expect(await wordsOn(work)).toEqual({})
  })
  test('a move to another space told after the files went still brings what was kept away', async () => {
    const { work, browser } = await keptAwayInHome()
    await browser.engine.moved(`${ROOT}/Trip`, `${WORK_ROOT}/Trip`)
    await settledBoth(browser)
    const there = await wordsOn(work)
    expect(there['Trip/Map.md']).toBe(AWAY['Trip/Map.md'])
    expect(there['Trip/Trip.md']).toBe(AWAY['Trip/Trip.md'])
  })
  test('and offline puts the files back where they were, and deletes nothing', async () => {
    const { account, work, browser } = await keptAwayInHome()
    await browser.disk.move(`${ROOT}/Trip`, `${WORK_ROOT}/Trip`)
    browser.online = false
    await browser.engine.moved(`${ROOT}/Trip`, `${WORK_ROOT}/Trip`)
    expect(await browser.disk.exists(`${ROOT}/Trip`)).toBe(true)
    expect(await browser.disk.exists(`${WORK_ROOT}/Trip`)).toBe(false)
    browser.online = true
    await settledBoth(browser)
    expect(await wordsOn(account)).toEqual(drawn({ ...AWAY, ...seededWords() }))
    expect(await wordsOn(work)).toEqual({})
  })
  test('an account that does not say it serves the rest, and a desktop, are kept whole', async () => {
    for (const how of [{ index: false }, { lazy: false }]) {
      const account = new ReferenceAccount(new Clock(), SEEDED)
      const device = await fresh(account, 'b', how)
      await device.engine.pass(SPACE)
      expect(device.pulled.sort()).toEqual([PLAN, IDEAS])
      expect(device.disk.files.size).toBe(2)
      expect(device.engine.awayFiles()).toEqual([])
    }
  })
  test('an account that stops saying so is kept whole again from the next pass', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const saying = { on: true }
    const browser = await fresh(account, 'b', { index: saying })
    await browser.engine.pass(SPACE)
    expect(browser.pulled).toEqual([])
    saying.on = false
    const other = await fresh(account, 'o', { lazy: false })
    await other.engine.pass(SPACE)
    const doc = await other.engine.hold(PLAN)
    doc?.live?.transact(() => doc.live?.getText(TEXT).insert(0, 'Now. '), HERE)
    await other.disk.typed(`${ROOT}/Plan.md`, doc?.text() ?? '')
    await pageSaves(other, `${ROOT}/Plan.md`, doc?.text() ?? '')
    await other.engine.pass(SPACE)
    await browser.engine.pass(SPACE)
    await browser.engine.pass(SPACE)
    expect(browser.disk.files.size).toBe(2)
    expect(browser.engine.awayFiles()).toEqual([])
  })
  test.each([true, false])(
    'a note deleted (told: %s) and put back has the words written elsewhere meanwhile, and sends its own',
    async (told) => {
      const account = new ReferenceAccount(new Clock(), SEEDED)
      const browser = await fresh(account, 'b')
      const other = await fresh(account, 'o', { lazy: false })
      for (const one of [browser, other]) await one.engine.pass(SPACE)
      const path = `${ROOT}/Plan.md`
      await browser.engine.fetch(path)
      const was = browser.disk.files.get(path) ?? ''
      await browser.engine.removing(path, async () => {
        await browser.disk.remove(path)
        return PLAN
      })
      await other.disk.typed(path, `${was}\nmk77z\n`)
      await other.engine.foreign(path)
      await other.engine.pass(SPACE)
      if (told) await browser.engine.pass(SPACE)
      if (!(await browser.disk.exists(path))) await browser.disk.typed(path, was)
      expect(await browser.engine.restored(path, PLAN)).toBe(true)
      await browser.engine.pass(SPACE)
      expect(browser.disk.files.get(path)).toContain('mk77z')
      await browser.disk.typed(path, `mk88z\n${browser.disk.files.get(path) ?? ''}`)
      await browser.engine.foreign(path)
      for (const one of [browser, other]) await one.engine.pass(SPACE)
      for (const one of [browser, other]) {
        expect(one.disk.files.get(path)).toContain('mk77z')
        expect(one.disk.files.get(path)).toContain('mk88z')
      }
    },
  )
})
const AWAY: Record<string, string> = {
  'Board.canvas':
    '{"nodes":[{"id":"a","type":"text","x":0,"y":0,"width":200,"height":80,"text":"On the board"}],"edges":[]}',
  'Lecture.pages':
    '{"nodes":[{"id":"p1","type":"group","x":-397,"y":0,"width":794,"height":1123,"label":"Page 1"}],"edges":[],"orden":{"version":1,"pages":[{"id":"p1","paper":"a4","pattern":"blank"}]}}',
  'Trip/Trip.md': '# Trip\n\nThe trip.\n',
  'Trip/Map.md': '# Map\n\nThe map.\n',
}
const MOVED = ['Board.canvas', 'Lecture.pages', 'Trip']
function drawn(words: Record<string, string>): Record<string, string> {
  const plain = (name: string, text: string) => {
    if (!/\.(canvas|pages)$/.test(name)) return text
    const { nodes, edges, orden } = JSON.parse(text) as {
      nodes: unknown
      edges: unknown
      orden?: { pages?: unknown }
    }
    return JSON.stringify({ nodes, edges, pages: orden?.pages })
  }
  return Object.fromEntries(Object.entries(words).map(([name, text]) => [name, plain(name, text)]))
}
function seededWords(): Record<string, string> {
  return Object.fromEntries(SEEDED.map((one) => [one.name, one.text]))
}
async function keptAwayInHome() {
  const account = new ReferenceAccount(new Clock(), SEEDED)
  const work = new ReferenceAccount(new Clock(), [])
  const other = await fresh(account, 'o', { lazy: false })
  await other.engine.pass(SPACE)
  await other.disk.mkdir(`${ROOT}/Trip`)
  await other.engine.created(`${ROOT}/Trip`, true)
  for (const [name, text] of Object.entries(AWAY)) {
    await other.disk.typed(`${ROOT}/${name}`, text)
    await other.engine.created(`${ROOT}/${name}`, false, text)
  }
  await other.engine.pass(SPACE)
  await other.engine.pass(SPACE)
  const browser = await fresh(account, 'b', { work })
  await browser.engine.pass(SPACE)
  await browser.engine.pass(WORK)
  expect(
    browser.engine
      .awayFiles()
      .map((one) => one.relative)
      .sort(),
  ).toEqual([...Object.keys(AWAY), 'Ideas.md', 'Plan.md'].sort())
  expect(browser.pulled).toEqual([])
  return { account, work, browser }
}
async function settledBoth(browser: Device) {
  for (let round = 0; round < 3; round += 1) {
    await browser.engine.pass(SPACE)
    await browser.engine.pass(WORK)
  }
}
async function wordsOn(account: ReferenceAccount): Promise<Record<string, string>> {
  const reader = await fresh(account, `r${String(Math.random())}`, { lazy: false })
  await reader.engine.pass(SPACE)
  await reader.engine.pass(SPACE)
  const out: Record<string, string> = {}
  for (const [path, text] of reader.disk.files) out[path.slice(ROOT.length + 1)] = text
  return drawn(out)
}
function readingOf(account: ReferenceAccount, how: { missing?: boolean; skipless?: boolean } = {}) {
  const asked: { route: string; ids: string[] }[] = []
  const reading: Reading = {
    async index(_space, ids) {
      asked.push({ route: 'index', ids: [...ids] })
      if (how.missing) return 'missing'
      const { texts } = await account.view()
      return ids.map((id): IndexItem => {
        const entry = account.tree.entries.get(id)
        if (!entry || entry.deleted) return { id, refused: 'gone' }
        const stamp = { size: 0, mtime: 0, ctime: 0 }
        return { id, docSeq: entry.docSeq, scan: indexed(entry.name, texts[id] ?? '', stamp) }
      })
    },
    async search(_space, request: SearchRequest): Promise<SearchAnswer | 'missing' | null> {
      asked.push({ route: 'search', ids: request.skip ?? [] })
      if (how.missing) return 'missing'
      const { texts } = await account.view()
      const notes = [...account.tree.entries.values()]
        .filter(
          (one) =>
            !one.deleted &&
            one.id > (request.after ?? '') &&
            (how.skipless === true || !request.skip?.includes(one.id)),
        )
        .sort((a, b) => (a.id < b.id ? -1 : 1))
      const one = notes[0]
      if (!one) return { hits: [], loose: [], after: null, ended: 'whole' }
      const note = { path: one.name, relative: one.name, name: one.name, body: texts[one.id] ?? '' }
      const matcher = new Matcher(request.query)
      const hits = matcher.hits(note, request.limit).map((hit) => ({ ...hit, id: one.id }))
      return { hits, loose: [], after: notes.length > 1 ? one.id : null, ended: matcher.ended }
    },
  }
  return { reading, asked }
}
function memoryIndex(): IndexStore & { rows: Map<string, IndexRow> } {
  const rows = new Map<string, IndexRow>()
  return {
    rows,
    of: (space) => Promise.resolve([...rows.values()].filter((one) => one.space === space)),
    put: (some) => {
      for (const one of some) rows.set(one.id, one)
      return Promise.resolve()
    },
    remove: (ids) => {
      for (const id of ids) rows.delete(id)
      return Promise.resolve()
    },
    close: () => undefined,
  }
}
describe('what a browser knows of the notes it keeps no words of', () => {
  test("asks for each one's scan once per version of its words", async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    const { reading, asked } = readingOf(account)
    const store = memoryIndex()
    const indexing = new Indexing(browser.engine, reading, store)
    const first = await indexing.refresh()
    expect(asked).toEqual([{ route: 'index', ids: [PLAN, IDEAS] }])
    expect(first[0]?.root).toBe(ROOT)
    expect(first[0]?.scans.map((one) => one.path).sort()).toEqual(['Ideas.md', 'Plan.md'])
    expect(indexing.scans().get(IDEAS)?.headings).toEqual(['Ideas'])
    expect(await indexing.refresh()).toEqual([])
    expect(asked).toHaveLength(1)
    const other = await fresh(account, 'o', { lazy: false })
    await other.engine.pass(SPACE)
    const doc = await other.engine.hold(IDEAS)
    doc?.live?.transact(() => doc.live?.getText(TEXT).insert(0, '# New\n'), HERE)
    await other.disk.typed(`${ROOT}/Ideas.md`, doc?.text() ?? '')
    await pageSaves(other, `${ROOT}/Ideas.md`, doc?.text() ?? '')
    await other.engine.letGo(IDEAS)
    await other.engine.pass(SPACE)
    await other.engine.pass(SPACE)
    await browser.engine.pass(SPACE)
    await indexing.refresh()
    expect(asked.at(-1)).toEqual({ route: 'index', ids: [IDEAS] })
    expect(indexing.scans().get(IDEAS)?.headings).toEqual(['New', 'Ideas'])
    const again = new Indexing(browser.engine, reading, store)
    const kept = await again.refresh()
    expect(kept.flatMap((one) => one.scans.map(({ path }) => path)).sort()).toEqual(['Ideas.md', 'Plan.md'])
    expect(await again.refresh()).toEqual([])
  })
  test('a note let go of leaves its scan made here, and nothing is asked for it', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    await browser.engine.fetch(`${ROOT}/Plan.md`)
    const { reading, asked } = readingOf(account)
    const indexing = new Indexing(browser.engine, reading, memoryIndex())
    await browser.engine.trim(0, {
      drop: (path) => Promise.resolve(void browser.disk.files.delete(path)),
      leaving: (one) => indexing.leaving(one),
    })
    expect(indexing.scans().get(PLAN)?.path).toBe('Plan.md')
    await indexing.refresh()
    expect(asked).toEqual([{ route: 'index', ids: [IDEAS] }])
  })
  test('a search of them pages through the account, by the path each is shown at', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    await browser.engine.moving(`${ROOT}/Plan.md`, `${ROOT}/Later.md`, () => Promise.resolve())
    const { reading, asked } = readingOf(account)
    const indexing = new Indexing(browser.engine, reading, memoryIndex())
    const found: string[] = []
    await indexing.search(
      ROOT,
      parseQuery('e'),
      [],
      10,
      (batch) => {
        found.push(...batch.hits.map((hit) => `${hit.path}:${String(hit.line)}`))
      },
      [],
    )
    expect(asked.map((one) => one.route)).toEqual(['search', 'search'])
    expect(found.some((one) => one.startsWith(`${ROOT}/Later.md:`))).toBe(true)
    expect(found.some((one) => one.startsWith(`${ROOT}/Ideas.md:`))).toBe(true)
    await browser.engine.fetch(`${ROOT}/Ideas.md`)
    asked.length = 0
    await indexing.search(ROOT, parseQuery('e'), [], 1, () => undefined, [])
    expect(asked).toEqual([{ route: 'search', ids: [IDEAS] }])
  })
  test('a search of them shows nothing this browser keeps the words of, even where the account sends it', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    await browser.engine.fetch(`${ROOT}/Ideas.md`)
    const { reading } = readingOf(account, { skipless: true })
    const indexing = new Indexing(browser.engine, reading, memoryIndex())
    const found: string[] = []
    await indexing.search(
      ROOT,
      parseQuery('e'),
      [],
      10,
      (batch) => found.push(...[...batch.hits, ...batch.loose].map((hit) => hit.path)),
      [],
    )
    expect(found.some((one) => one.endsWith('/Plan.md'))).toBe(true)
    expect(found.filter((one) => one.endsWith('/Ideas.md'))).toEqual([])
  })
  test('an account with no route for it keeps the space whole from the next pass', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const browser = await fresh(account, 'b')
    await browser.engine.pass(SPACE)
    const { reading } = readingOf(account, { missing: true })
    const indexing = new Indexing(browser.engine, reading, memoryIndex())
    expect(await indexing.refresh()).toEqual([])
    expect(browser.engine.keepingFew()).toEqual([])
    await browser.engine.pass(SPACE)
    expect(browser.disk.files.size).toBe(2)
    expect(browser.engine.awayFiles()).toEqual([])
    const launched = await Engine.start(browser.engine.core.world as World, browser.store.open())
    expect(launched.keepingFew()).toEqual([])
  })
})
