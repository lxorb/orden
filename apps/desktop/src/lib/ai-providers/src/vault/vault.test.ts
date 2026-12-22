import { describe, expect, test, vi } from 'vitest'
import { type Accounts, added, NONE, resolve, updated } from '../accounts'
import { type Device, device, Machine, opened, Server } from './test-device'

vi.useFakeTimers()
const ifItMay = (happened: () => boolean) =>
  vi.waitUntil(happened, { timeout: 300, interval: 10 }).catch(() => undefined)
const claude = added(NONE, 'anthropic').state
const HELD = { anthropic: 'sk-ant-secret' }
const at = (id: string, baseUrl: string, name = baseUrl) => ({ id, kind: 'compatible', name, baseUrl, model: 'm' })
const text = (accounts: object[], keys: Record<string, string>) =>
  JSON.stringify({ accounts: { accounts, active: {}, defaultVendor: '', uses: {} }, keys, seen: {} })
async function begun(keys = HELD) {
  const server = new Server()
  const laptop = await device(server, claude, { ...keys })
  await laptop.refresh()
  return { server, laptop }
}
const names = (one: Device) => one.machine.accounts.accounts.map((each) => each.name).sort()
const ids = (one: Device) => one.machine.accounts.accounts.map((each) => each.id)
async function diesAt(machine: Machine, dies: number, work: () => Promise<unknown>): Promise<boolean> {
  let steps = 0
  const died = new Promise<void>((done) => {
    machine.step = () => {
      if (steps++ < dies) return Promise.resolve()
      done()
      return new Promise(() => undefined)
    }
  })
  const lived = await Promise.race([died.then(() => false), work().then(() => true)])
  machine.boots()
  return lived
}
async function both() {
  const server = new Server()
  const [laptop, phone] = [await device(server), await device(server)]
  await laptop.refresh()
  const id = await laptop.person.adds('anthropic', 'sk-kept', 'Work')
  await laptop.refresh()
  await phone.refresh()
  return { server, laptop, phone, id }
}
describe('a device signed in to the account', () => {
  test('keeps its AI accounts and keys with the account at once', async () => {
    const { server, laptop } = await begun()
    expect(laptop.vault.standing).toBe('open')
    expect(server.held().keys).toEqual(HELD)
  })
  test('owes the account a refresh from one that failed until one that did not', async () => {
    const { server, laptop } = await begun()
    expect(laptop.vault.owed).toBe(false)
    laptop.machine.line = 'down'
    await laptop.person.types('anthropic', 'sk-changed-offline')
    await laptop.refresh()
    expect(laptop.vault.owed).toBe(true)
    laptop.machine.line = 'up'
    await laptop.refresh()
    expect(laptop.vault.owed).toBe(false)
    expect(server.held().keys).toEqual({ anthropic: 'sk-changed-offline' })
  })
  test('new to the account has its AI accounts and keys on its first look, with nothing asked of another device', async () => {
    const { server } = await begun()
    const phone = await device(server)
    await phone.refresh()
    expect(phone.vault.standing).toBe('open')
    expect(phone.machine.keys).toEqual(HELD)
    expect(ids(phone)).toEqual(['anthropic'])
  })
  test('brings what only it held the first time, and takes what the account holds', async () => {
    const { server, laptop } = await begun()
    const phone = await device(server, added(NONE, 'openai').state, { openai: 'sk-only-on-the-phone' })
    await phone.refresh()
    await laptop.refresh()
    const all = { ...HELD, openai: 'sk-only-on-the-phone' }
    expect(phone.machine.keys).toEqual(all)
    expect(laptop.machine.keys).toEqual(all)
  })
  test('sees a change made on another reach it', async () => {
    const { server, laptop } = await begun()
    const phone = await device(server)
    await phone.refresh()
    await phone.person.types('anthropic', 'sk-typed-on-the-phone')
    const id = await phone.person.adds('openai', 'sk-openai')
    await phone.refresh()
    await laptop.refresh()
    expect(laptop.machine.keys).toEqual({ anthropic: 'sk-typed-on-the-phone', [id]: 'sk-openai' })
    expect(ids(laptop)).toEqual(['anthropic', id])
  })
  test('writing over another device’s write meanwhile takes it in and writes again', async () => {
    const { server, laptop } = await begun()
    const phone = await device(server)
    await phone.refresh()
    const id = await phone.person.adds('openai', 'sk-openai')
    const answer = server.answer.bind(server)
    vi.spyOn(server, 'answer').mockImplementationOnce(async (path) => {
      const said = await answer(path)
      await phone.refresh()
      return said
    })
    await laptop.person.types('anthropic', 'sk-ant-new')
    await laptop.refresh()
    expect(server.held().keys).toEqual({ anthropic: 'sk-ant-new', [id]: 'sk-openai' })
  })
  test('with an account here under the id of a different one there moves it to a fresh id, and what was on it goes with it', async () => {
    const compatible = (name: string, baseUrl: string) =>
      updated(added(NONE, 'compatible').state, 'compatible-1', { name, baseUrl })
    const server = new Server()
    await (await device(server, compatible('OpenRouter', 'https://openrouter.ai/api/v1'))).refresh()
    const phone = await device(server, compatible('Ollama', 'http://localhost:11434/v1'))
    await phone.refresh()
    expect(resolve(phone.machine.accounts, 'compatible-1')?.name).toBe('OpenRouter')
    expect(resolve(phone.machine.accounts, phone.movedTo('compatible-1'))?.name).toBe('Ollama')
  })
  test('with the same key added on two devices before they signed in has one account for it', async () => {
    const server = new Server()
    const [laptop, phone] = [await device(server), await device(server)]
    for (const one of [laptop, phone]) one.machine.who = null
    await laptop.person.adds('anthropic', 'sk-same')
    await phone.person.adds('anthropic', 'sk-same')
    for (const one of [laptop, phone, laptop]) {
      one.machine.who = 'u1'
      await one.refresh()
    }
    expect(ids(phone)).toEqual(ids(laptop))
    expect(Object.values(phone.machine.keys)).toEqual(['sk-same'])
  })
  test('writes nothing when nothing changed', async () => {
    const { server, laptop } = await begun()
    const writes = server.writes
    await laptop.refresh()
    await laptop.refresh()
    expect(server.writes).toBe(writes)
  })
})
describe('an Orden account leaving the device', () => {
  test('takes the AI accounts and keys it kept off the device, and the next account never gets them', async () => {
    const { laptop } = await begun()
    await laptop.person.removesKey('anthropic')
    await laptop.person.signsOut()
    expect(laptop.machine.accounts).toEqual(NONE)
    expect(laptop.machine.keys).toEqual({})
    expect(laptop.machine.ring).toEqual({})
    await laptop.person.adds('openai', 'sk-only-here')
    const other = new Server()
    laptop.person.signsIn('u2', other)
    await laptop.refresh()
    expect(laptop.vault.standing).toBe('open')
    expect(Object.values(other.held().keys)).toEqual(['sk-only-here'])
  })
  test('is noticed when another signs in without the first signing out, before the next account’s are read', async () => {
    const { laptop } = await begun()
    const other = new Server()
    laptop.person.signsIn('u2', other)
    await laptop.refresh()
    expect(laptop.machine.keys).toEqual({})
    expect(other.contents ?? '').not.toContain('sk-ant-secret')
  })
  test('while the server never answers takes them off all the same', async () => {
    const { server, laptop } = await begun()
    vi.spyOn(server, 'answer').mockImplementationOnce(() => {
      void Promise.resolve().then(() => laptop.person.signsOut())
      return new Promise(() => undefined)
    })
    await laptop.refresh()
    await vi.waitFor(() => {
      expect(laptop.served()).toBeNull()
    })
    expect(laptop.machine.keys).toEqual({})
  })
  test('while the account is being read, brings nothing of it back', async () => {
    const { server, laptop } = await begun()
    const answer = server.answer.bind(server)
    let left = Promise.resolve()
    vi.spyOn(server, 'answer').mockImplementationOnce((path) => {
      left = laptop.person.signsOut()
      return answer(path)
    })
    const rev = server.rev
    await laptop.refresh()
    await left
    expect(laptop.machine.keys).toEqual({})
    expect(laptop.machine.accounts).toEqual(NONE)
    expect(server.rev).toBe(rev)
  })
  test.each(['its keys are written', 'its write fails', 'the answer to its write is lost'])(
    'while %s leaves nothing of it for the next account',
    async (when) => {
      const { server, laptop } = await begun()
      await laptop.person.renames('anthropic', 'Renamed')
      server.put(text([at('a', 'https://a'), at('b', 'https://b')], { a: 'sk-a-u1', b: 'sk-b-u1' }))
      let left = Promise.resolve()
      if (when === 'its keys are written') {
        laptop.machine.step = async () => {
          if (!laptop.machine.who || !laptop.machine.keys.a) return
          left = laptop.person.signsOut()
          await ifItMay(() => laptop.served() === null)
        }
      } else laptop.machine.line = when === 'its write fails' ? 'cut' : 'lost'
      await laptop.refresh()
      expect(laptop.machine.keys).toMatchObject({ a: 'sk-a-u1' })
      const other = new Server()
      await (laptop.machine.who ? laptop.person.signsOut() : undefined)
      laptop.person.signsIn('u2', other)
      laptop.machine.line = 'up'
      await laptop.refresh()
      await left
      expect(laptop.machine.keys).toEqual({})
      expect(ids(laptop)).toEqual([])
      expect(other.contents ?? '').not.toContain('u1')
    },
  )
  test('with a key the keyring would not forget knows it as the account’s when it is back, so it stays removed', async () => {
    const { server, laptop, phone, id } = await both()
    laptop.machine.bad.add(id)
    await laptop.person.signsOut()
    expect(ids(laptop)).toEqual([])
    laptop.machine.bad.clear()
    await phone.person.removesKey(id)
    await phone.refresh()
    laptop.person.signsIn('u1', server)
    await laptop.refresh()
    expect(laptop.machine.keys).toEqual({})
    expect(server.held().keys).toEqual({})
  })
  test('finds its AI accounts again when it signs in again', async () => {
    const { server, laptop } = await begun()
    await laptop.person.signsOut()
    laptop.person.signsIn('u1', server)
    await laptop.refresh()
    expect(laptop.machine.keys).toEqual(HELD)
    expect(server.held().keys).toEqual(HELD)
  })
  test('deleted with its data kept here leaves the AI accounts on the device, no longer the account’s', async () => {
    const { laptop } = await begun()
    const before = laptop.refresh()
    await laptop.person.signsOut(true)
    await before
    expect(laptop.machine.keys).toEqual(HELD)
    expect(laptop.base()).toBeNull()
    expect(laptop.served()).toBeNull()
  })
  const one = (id: string) => ({ id, kind: 'openai', name: id, model: 'm' })
  test.each(['before', 'after'])(
    'with a key the keyring forgets only %s the next account came never gives it to an account of the same id there',
    async (when) => {
      const [first, second] = [new Server(), new Server()]
      first.put(text([one('openai')], { openai: 'sk-first' }))
      second.put(text([one('openai')], {}))
      const pc = await device(first, added(NONE, 'openai').state, { openai: 'sk-first' })
      await pc.refresh()
      pc.machine.bad.add('openai')
      await pc.person.signsOut()
      expect(Object.values(pc.machine.ring)).toEqual(['sk-first'])
      if (when === 'before') pc.machine.bad.clear()
      pc.person.signsIn('u2', second)
      await pc.refresh()
      expect(pc.machine.keys).toEqual({})
      pc.machine.bad.clear()
      await pc.refresh()
      await pc.refresh()
      expect(second.contents).not.toContain('sk-first')
      expect(pc.machine.ring).toEqual({})
    },
  )
  test.each(['down', 'cut'] as const)(
    'with what was added, typed and removed while the line was %s keeps it for the account alone, which gets it when it is back',
    async (line) => {
      const [first, second] = [new Server(), new Server()]
      const held = [one('openai'), one('b'), one('c'), one('d')]
      first.put(text(held, { openai: 'sk-1', b: 'sk-2', c: 'sk-3', d: 'sk-named' }))
      const pc = await device(first)
      await pc.refresh()
      pc.machine.line = line
      const id = await pc.person.adds('openai', 'sk-added', 'Work')
      await pc.person.types('openai', 'sk-typed')
      await pc.person.removes('b')
      await pc.person.renames('d', 'Named')
      await pc.refresh()
      await pc.person.signsOut()
      expect(pc.machine.accounts).toEqual(NONE)
      expect(Object.values(pc.machine.ring).sort()).toEqual(['sk-added', 'sk-named', 'sk-typed'])
      pc.machine.line = 'up'
      pc.person.signsIn('u2', second)
      await pc.refresh()
      expect(pc.machine.accounts).toEqual(NONE)
      await pc.person.signsOut()
      expect(second.contents ?? '').not.toContain('sk-')
      pc.person.signsIn('u1', first)
      await pc.refresh()
      expect(first.held().keys).toEqual({ openai: 'sk-typed', c: 'sk-3', d: 'sk-named', [id]: 'sk-added' })
      expect(first.held().accounts.accounts).toContainEqual(expect.objectContaining({ id: 'd', name: 'Named' }))
      expect(pc.machine.keys).toEqual(first.held().keys)
    },
  )
  test('before what the device had reached the account keeps it for the account', async () => {
    const [first, second] = [new Server(), new Server()]
    const pc = await device(first, added(NONE, 'openai').state, { openai: 'sk-mine-before' })
    pc.machine.line = 'cut'
    await pc.refresh()
    await pc.person.signsOut()
    expect(pc.machine.parked()).toEqual({ openai: 'sk-mine-before' })
    pc.machine.line = 'up'
    pc.person.signsIn('u2', second)
    await pc.person.adds('openai', 'sk-second')
    await pc.refresh()
    await pc.person.signsOut()
    expect(Object.values(second.held().keys)).toEqual(['sk-second'])
    pc.person.signsIn('u1', first)
    await pc.refresh()
    expect(first.held().keys).toEqual({ openai: 'sk-mine-before' })
    expect(pc.machine.keys).toEqual({ openai: 'sk-mine-before' })
  })
  test('kept for the account does not meet what the device had under the same id', async () => {
    const [first, second] = [new Server(), new Server()]
    const pc = await device(first, added(NONE, 'openai').state, { openai: 'sk-mine' })
    pc.machine.line = 'cut'
    await pc.refresh()
    await pc.person.signsOut()
    pc.machine.line = 'up'
    second.put(text([one('openai')], { openai: 'sk-kept-here' }))
    pc.person.signsIn('u2', second)
    await pc.refresh()
    await pc.person.signsOut(true)
    pc.person.signsIn('u1', first)
    await pc.refresh()
    expect(first.held().keys).toEqual({ openai: 'sk-mine', [pc.movedTo('openai')]: 'sk-kept-here' })
    expect(pc.machine.keys).toEqual(first.held().keys)
  })
  test('and one coming keeps what a window types for the device meanwhile off the account that has the id', async () => {
    const server = new Server()
    const pc = await device(server, added(NONE, 'openai').state, { openai: 'sk-of-the-account' })
    pc.machine.line = 'cut'
    await pc.refresh()
    await pc.person.signsOut()
    pc.machine.line = 'up'
    pc.machine.accounts = added(NONE, 'openai').state
    pc.machine.keys = { openai: 'sk-of-the-device' }
    const other = await opened(pc.machine)
    pc.person.signsIn('u1', server)
    const typing: Promise<void>[] = []
    pc.machine.step = () => {
      if (!typing.length) typing.push(other.person.types('openai', 'sk-typed'))
      return Promise.resolve()
    }
    await pc.refresh()
    await Promise.all(typing)
    await pc.refresh()
    expect(server.held().keys).toEqual({ openai: 'sk-of-the-account', [pc.movedTo('openai')]: 'sk-typed' })
  })
  test('gives no window that has not heard of it a key to lose: what is typed there then is told as not saved', async () => {
    const { server, laptop } = await begun()
    const other = await opened(laptop.machine)
    laptop.machine.heard.length = 0
    await laptop.person.signsOut()
    await expect(other.person.types('anthropic', 'sk-late')).rejects.toThrow('could not be saved')
    expect(laptop.machine.ring).toEqual({})
    expect(server.held().keys).toEqual(HELD)
  })
  test('that dies at any step has left nothing for the next account', async () => {
    let dies = 0
    for (; ; dies++) {
      const [first, second] = [new Server(), new Server()]
      first.put(text([one('openai'), one('b')], { openai: 'sk-first-1', b: 'sk-first-2' }))
      second.put(text([one('openai')], {}))
      const pc = await device(first)
      await pc.refresh()
      const lived = await diesAt(pc.machine, dies, () => pc.person.signsOut())
      pc.person.signsIn('u2', second)
      const again = await opened(pc.machine)
      await again.refresh()
      await again.refresh()
      expect(second.contents, `step ${dies}`).not.toContain('sk-first')
      expect(pc.machine.ring, `step ${dies}`).toEqual({})
      if (lived) break
    }
    expect(dies).toBeGreaterThan(3)
  })
})
describe('a question reads the key it began with or none', () => {
  const theirs = () => {
    const server = new Server()
    server.put(text([...claude.accounts], { anthropic: 'sk-theirs' }))
    return server
  }
  const enters = async (pc: Device, server: Server) => {
    pc.person.signsIn('u2', server)
    await pc.refresh()
  }
  test.each([
    [
      'another person comes in',
      '',
      'sk-theirs',
      async (pc: Device) => {
        await pc.person.signsOut()
        await enters(pc, theirs())
      },
    ],
    ['the key is changed', '', 'sk-new', (pc: Device) => pc.person.types('anthropic', 'sk-new')],
    ['the key is removed', '', null, (pc: Device) => pc.person.removesKey('anthropic')],
  ])('when %s', async (_when, reads, now, happens) => {
    const pc = await device(new Server(), claude, { anthropic: 'sk-mine' })
    await pc.refresh()
    const asked = await pc.asks('anthropic', 'anthropic')
    expect(await pc.tokenOf(asked)).toBe('sk-mine')
    await happens(pc)
    expect(await pc.reads('anthropic')).toBe(now)
    expect(await pc.tokenOf(asked)).toBe(reads)
  })
  test('when its account moves to another id', async () => {
    const first = new Server()
    const pc = await device(first, claude, { anthropic: 'sk-mine' })
    pc.machine.line = 'cut'
    await pc.refresh()
    await pc.person.signsOut()
    pc.machine.line = 'up'
    await enters(pc, theirs())
    await pc.person.signsOut(true)
    const asked = await pc.asks('anthropic', 'anthropic')
    pc.person.signsIn('u1', first)
    await pc.refresh()
    expect(await pc.reads('anthropic')).toBe('sk-mine')
    expect(await pc.reads(pc.movedTo('anthropic'))).toBe('sk-theirs')
    expect(await pc.tokenOf(asked)).toBe('sk-theirs')
  })
})
describe('a sign-in to a plan', () => {
  const [A, B] = ['a@example.com', 'b@example.com']
  const OUT = { state: 'out', account: null }
  const into = (account: string) => ({ state: 'in', account })
  async function signedIn(pc: Device, who: string) {
    pc.machine.pays = who
    const plan = await pc.person.signsInToPlan()
    await pc.person.addsCli()
    return [plan, await pc.person.addsCli()] as const
  }
  async function shows(pc: Device, plan: unknown, cli = plan) {
    expect(await pc.plan('chatgpt', 'chatgpt')).toMatchObject(plan as object)
    expect(await pc.plan('claude-code-2', 'claude-code')).toMatchObject(cli as object)
  }
  test('is of the one signed in alone, in every window and offline, and is there again when that one is back', async () => {
    const [first, second] = [new Server(), new Server()]
    const behind = await device(first)
    const { machine } = behind
    const pc = await opened(machine)
    await pc.refresh()
    machine.line = 'down'
    expect(await signedIn(pc, A)).toEqual(['chatgpt', 'claude-code-2'])
    await shows(pc, into(A))
    const { home } = pc.standing('claude-code-2')
    await pc.person.signsOut()
    await behind.looks()
    expect(pc.shown()).toEqual([])
    pc.person.signsIn('u2', second)
    await Promise.all([pc.refresh(), behind.refresh()])
    expect(behind.shown()).toEqual([])
    pc.machine.pays = B
    await pc.person.addsCli()
    await pc.person.addsCli()
    const mine = await pc.person.signsInToPlan()
    expect(mine).toBe('chatgpt')
    for (const window of [behind, pc]) {
      await window.looks()
      await shows(window, into(B))
      expect(window.standing('claude-code-2').home).not.toBe(home)
    }
    machine.line = 'up'
    await pc.refresh()
    expect(pc.seen()).toEqual({ chatgpt: B, 'claude-code-2': B })
    await pc.person.signsOut()
    expect(pc.seen()).toEqual({})
    pc.person.signsIn('u1', first)
    await pc.refresh()
    for (const window of [behind, pc]) {
      await window.looks()
      await shows(window, into(A))
      expect(window.standing('claude-code-2').home).toBe(home)
    }
    await pc.refresh()
    expect(first.held().seen).toEqual({ chatgpt: A, 'claude-code-2': A })
    expect(second.held().seen).toEqual({ chatgpt: B, 'claude-code-2': B })
    expect([Object.values(machine.tokens).sort(), Object.values(machine.homes).sort()]).toEqual([
      [A, B],
      [A, B],
    ])
  })
  test('that no one has made is out, whoever had one of the same name', async () => {
    const [first, second] = [new Server(), new Server()]
    second.put(text([...added(added(claudes, 'claude-code').state, 'chatgpt').state.accounts], {}))
    const pc = await device(first)
    await pc.refresh()
    await signedIn(pc, A)
    pc.person.signsIn('u2', second)
    await pc.refresh()
    expect(ids(pc)).toEqual(['claude-code', 'claude-code-2', 'chatgpt'])
    await shows(pc, OUT)
    await pc.refresh()
    expect(second.contents).not.toContain(A)
  })
  test('goes from the device with its account and no other does, once it can', async () => {
    const [first, second] = [new Server(), new Server()]
    const pc = await device(first)
    await pc.refresh()
    await signedIn(pc, A)
    await pc.refresh()
    await pc.person.signsOut()
    pc.person.signsIn('u2', second)
    await pc.refresh()
    const [plan, cli] = await signedIn(pc, B)
    pc.machine.homes['claude-code-9'] = 'nobody Orden knows'
    const { logins } = pc.machine.table
    const [token, home] = [plan, cli].map((id) => logins[id]?.split('/')[1] ?? '')
    pc.machine.goesSilent(token ?? '', home ?? '')
    await pc.person.removes(plan)
    await pc.person.removes(cli)
    expect(Object.values(pc.machine.tokens)).toEqual([A, B])
    pc.machine.bad.clear()
    const again = await opened(pc.machine)
    await again.refresh()
    await again.refresh()
    expect(Object.values(pc.machine.tokens)).toEqual([A])
    expect(Object.values(pc.machine.homes)).toEqual([A, 'nobody Orden knows'])
    expect(pc.machine.shelf.loose).toEqual([])
  })
  test('made on the device before does not meet the one the account has', async () => {
    const first = new Server()
    const pc = await device(first)
    await pc.refresh()
    await signedIn(pc, A)
    await pc.refresh()
    await pc.person.signsOut()
    await signedIn(pc, B)
    pc.person.signsIn('u1', first)
    await pc.refresh()
    await shows(pc, into(A))
    expect(await pc.plan(pc.movedTo('chatgpt'), 'chatgpt')).toMatchObject(into(B))
    expect(await pc.plan(pc.movedTo('claude-code-2'), 'claude-code')).toMatchObject(into(B))
  })
  test('ended here is out, and one made anew leaves nothing of the one before', async () => {
    const pc = await device(new Server())
    const [plan] = await signedIn(pc, A)
    await pc.person.signsOutOfPlan(plan)
    expect(await pc.plan(plan, 'chatgpt')).toMatchObject(OUT)
    pc.machine.pays = B
    await pc.person.signsInToPlan(plan)
    expect(await pc.person.signsInToPlan(plan)).toBe(plan)
    expect(await pc.plan(plan, 'chatgpt')).toMatchObject(into(B))
    expect(Object.values(pc.machine.tokens)).toEqual([B])
  })
  test('is kept on the device only once a table names it, whatever step dies', async () => {
    for (const again of [false, true]) {
      for (let dies = 0; ; dies++) {
        const pc = await device(new Server())
        await pc.refresh()
        const id = again ? await pc.person.signsInToPlan() : undefined
        pc.machine.pays = B
        const lived = await diesAt(pc.machine, dies, () => pc.person.signsInToPlan(id))
        const where = `step ${dies}`
        const { tokens, table } = pc.machine
        const login = table.logins.chatgpt?.split('/')[1]
        expect([[], [login]], where).toContainEqual(Object.keys(tokens))
        if (lived) break
      }
    }
  })
  async function meanwhile(pc: Device, id: string | undefined, happens: () => Promise<unknown>) {
    const asked = new Promise<() => void>((opens) => {
      pc.machine.browser = () => new Promise<void>((done) => opens(done))
    })
    const signing = pc.person.signsInToPlan(id).catch(String)
    const answer = await asked
    await happens()
    answer()
    expect(await signing).toBe('Error: stopped')
  }
  test('that ends after its person left is theirs, and the next one sees nothing of it', async () => {
    for (const again of [false, true]) {
      const [first, second] = [new Server(), new Server()]
      const pc = await device(first)
      await pc.refresh()
      const id = again ? await pc.person.signsInToPlan() : undefined
      await meanwhile(pc, id, async () => {
        await pc.person.signsOut()
        pc.person.signsIn('u2', second)
        await pc.refresh()
      })
      await pc.refresh()
      expect(pc.shown()).toEqual([])
      expect(second.contents ?? '').not.toContain(A)
      await pc.person.signsOut()
      pc.person.signsIn('u1', first)
      await pc.refresh()
      expect(await pc.plan('chatgpt', 'chatgpt')).toMatchObject(into(A))
    }
  })
  test('to an account removed meanwhile is not kept', async () => {
    const pc = await device(new Server())
    const id = await pc.person.signsInToPlan()
    await meanwhile(pc, id, () => pc.person.removes(id))
    expect([pc.machine.tokens, pc.shown()]).toEqual([{}, []])
  })
  test('is the one a question began with to its end, whoever is in by then', async () => {
    const pc = await device(new Server())
    await pc.refresh()
    const id = await pc.person.signsInToPlan()
    const asked = await pc.asks(id, 'chatgpt')
    await pc.person.signsOut()
    pc.person.signsIn('u2', new Server())
    await pc.refresh()
    pc.machine.pays = B
    await pc.person.signsInToPlan()
    expect(await pc.tokenOf(asked)).toBe(`token of ${A}`)
    pc.refused(asked)
    expect(pc.standing(id)).toMatchObject(into(B))
  })
  const claudes = added(NONE, 'claude-code').state
  test.each(['before accounts had owners', 'since accounts have owners'])(
    'that an older version left with no account, %s, goes from the device',
    async (when) => {
      const machine = new Machine(new Server())
      if (when.startsWith('since')) {
        machine.keep(JSON.stringify({ ...claudes, names: {}, owner: 'u1', others: {}, loose: [], came: {} }))
      } else await machine.wasOlder(claudes, {})
      machine.tokens = { refresh: A }
      const pc = await opened(machine)
      await pc.refresh()
      expect([machine.tokens, machine.shelf.loose]).toEqual([{}, []])
    },
  )
  const three = added(added(claudes, 'claude-code').state, 'chatgpt').state
  test.each([
    ['u1', 'before accounts had owners'],
    ['u1', 'since accounts have owners'],
    [null, 'before accounts had owners'],
    [null, 'since accounts have owners'],
  ])('that an older version made while %s was in, %s, stays theirs, whatever step dies', async (who, when) => {
    for (let dies = 0; ; dies++) {
      const [first, second] = [new Server(), new Server()]
      const machine = new Machine(first)
      machine.who = who
      if (when.startsWith('since')) {
        machine.keep(JSON.stringify({ ...three, names: {}, owner: who ?? '', others: {}, loose: [], came: {} }))
      } else await machine.wasOlder(three, {})
      machine.tokens = { refresh: A }
      machine.homes = { 'claude-code-2': A, 'claude-code-9': 'nobody Orden knows' }
      const lived = await diesAt(machine, dies, async () => {
        const pc = await opened(machine)
        await pc.refresh()
        await (who ? pc.person.signsOut() : undefined)
      })
      const where = `step ${dies}`
      if (who) {
        const pc = await opened(machine)
        pc.person.signsIn('u2', second)
        await pc.refresh()
        expect(pc.shown(), where).toEqual([])
        expect(second.contents ?? '', where).not.toContain(A)
        await pc.person.signsOut()
        pc.person.signsIn('u1', first)
      }
      const again = await opened(machine)
      await again.refresh()
      await shows(again, into(A))
      expect([machine.tokens, machine.homes], where).toEqual([
        { refresh: A },
        { 'claude-code-2': A, 'claude-code-9': 'nobody Orden knows' },
      ])
      if (lived) break
    }
  })
  test('removed or left is whole or gone, whatever step dies', async () => {
    for (let dies = 0; ; dies++) {
      const [first, second] = [new Server(), new Server()]
      const pc = await device(first)
      await pc.refresh()
      const [plan] = await signedIn(pc, A)
      await pc.refresh()
      const lived = await diesAt(pc.machine, dies, async () => {
        await pc.person.removes(plan)
        await pc.looks()
        await pc.person.signsOut()
      })
      const where = `step ${dies}`
      const again = await opened(pc.machine)
      again.person.signsIn('u2', second)
      await again.refresh()
      expect(again.shown(), where).toEqual([])
      again.person.signsIn('u1', first)
      await again.refresh()
      await again.refresh()
      const { accounts, logins } = pc.machine.table
      const held = accounts.accounts.some(({ id }) => id === plan)
      expect(Object.values(pc.machine.tokens), where).toEqual(held ? [A] : [])
      expect(Object.values(pc.machine.homes), where).toEqual([A])
      expect(Object.keys(logins).length, where).toBe(held ? 2 : 1)
      if (lived) break
    }
  })
})
describe('a window that has not heard who is signed in now', () => {
  test('takes nothing of the device into the account another window signed out', async () => {
    const { server, laptop } = await begun()
    const other = await opened(laptop.machine)
    await laptop.person.signsOut()
    await laptop.person.adds('openai', 'sk-of-the-device', 'Mine')
    await other.refresh()
    expect(laptop.served()).toBeNull()
    expect(names(laptop)).toEqual(['Mine'])
    await other.person.signsOut()
    expect(Object.values(laptop.machine.keys)).toEqual(['sk-of-the-device'])
    expect(server.held().keys).toEqual(HELD)
  })
  test('does not put what the first account has not sent before the person another window signed in', async () => {
    const { laptop } = await begun()
    const other = await opened(laptop.machine)
    other.goesDeaf()
    laptop.machine.line = 'down'
    const id = await laptop.person.adds('openai', 'sk-not-sent', 'Unsent')
    await laptop.person.signsOut()
    laptop.machine.line = 'up'
    const second = new Server()
    laptop.person.signsIn('u2', second)
    await laptop.refresh()
    await other.refresh()
    await laptop.looks()
    expect(laptop.served()).toBe('u2')
    expect(names(laptop)).toEqual([])
    expect(await laptop.reads(id)).toBeNull()
    expect(laptop.machine.parked()).toEqual({ [id]: 'sk-not-sent' })
    expect(second.contents ?? '').not.toContain('sk-')
  })
})
describe('a device that starts', () => {
  test('with nobody signed in, after it died before the sign-out was written, has only what is its own', async () => {
    const { server, laptop } = await begun()
    const second = new Server()
    laptop.machine.boots()
    laptop.machine.who = null
    const again = await opened(laptop.machine)
    await again.refresh()
    expect(names(again)).toEqual([])
    expect(laptop.machine.ring).toEqual({})
    await again.person.adds('openai', 'sk-second', 'Mine')
    again.person.signsIn('u2', second)
    await again.refresh()
    expect(Object.values(second.held().keys)).toEqual(['sk-second'])
    expect(server.held().keys).toEqual(HELD)
  })
  test('before the server can say who is signed in keeps what it has', async () => {
    const { laptop } = await begun()
    laptop.machine.boots()
    laptop.machine.line = 'down'
    const again = await opened(laptop.machine)
    await again.refresh()
    expect(again.served()).toBe('u1')
    expect(laptop.machine.keys).toEqual(HELD)
  })
})
describe('what an older version kept on the device', () => {
  const accounts = { ...NONE, accounts: [{ id: 'openai', kind: 'openai' as const, name: 'Old', model: 'm' }] }
  const before = async (who: string | null, typed: string) => {
    const server = new Server()
    server.put(text(accounts.accounts, { openai: 'sk-old' }))
    const machine = new Machine(server)
    machine.who = who
    await machine.wasOlder(accounts, { openai: 'sk-old' })
    machine.ring = { openai: typed }
    return { machine, server }
  }
  test.each(['sk-old', 'sk-typed'])('is the account’s that was signed in, whatever step dies (%s)', async (typed) => {
    for (let dies = 0; ; dies++) {
      const { machine, server } = await before('u1', typed)
      const lived = await diesAt(machine, dies, async () => (await opened(machine)).refresh())
      const again = await opened(machine)
      await again.refresh()
      const where = `step ${dies}`
      expect(again.served(), where).toBe('u1')
      expect(machine.keys, where).toEqual({ openai: typed })
      expect(server.held().keys, where).toEqual({ openai: typed })
      expect(
        [...machine.storage.keys()].filter((key) => /base|vault-account/.test(key)),
        where,
      ).toEqual([])
      if (lived) break
    }
  })
  test('stays the account’s when another is signed in now', async () => {
    const { machine } = await before('u1', 'sk-old')
    const second = new Server()
    second.put(text(accounts.accounts, {}))
    const pc = await opened(machine)
    pc.person.signsIn('u2', second)
    await pc.refresh()
    await pc.refresh()
    expect(second.contents).not.toContain('sk-old')
    expect(machine.keys).toEqual({})
    expect(machine.parked()).toEqual({ openai: 'sk-old' })
  })
  test('is the device’s own when nobody was signed in', async () => {
    const { machine } = await before(null, 'sk-own')
    const pc = await opened(machine)
    await pc.refresh()
    expect(pc.served()).toBeNull()
    expect(machine.keys).toEqual({ openai: 'sk-own' })
  })
})
describe('what a device does not have is no removal', () => {
  test('of a key gone from the device, which is given back', async () => {
    const { laptop, phone, id } = await both()
    laptop.machine.keys = {}
    await laptop.refresh()
    await phone.refresh()
    expect(laptop.machine.keys).toEqual({ [id]: 'sk-kept' })
    expect(phone.machine.keys).toEqual({ [id]: 'sk-kept' })
  })
  test('of a key that cannot be read, which stops no other', async () => {
    const { server, laptop, phone, id } = await both()
    const other = await laptop.person.adds('openai', 'sk-other')
    await laptop.refresh()
    await phone.refresh()
    laptop.machine.bad.add(id)
    await laptop.person.types(other, 'sk-other-2')
    await phone.person.types(id, 'sk-new')
    const third = await phone.person.adds('gemini', 'sk-third')
    await phone.refresh()
    await laptop.refresh()
    const all = { [id]: 'sk-new', [other]: 'sk-other-2', [third]: 'sk-third' }
    expect(server.held().keys).toEqual(all)
    expect(laptop.machine.keys).toEqual({ ...all, [id]: 'sk-kept' })
    expect(laptop.vault.owed).toBe(false)
    const writes = server.writes
    await laptop.refresh()
    expect(server.writes).toBe(writes)
    laptop.machine.bad.clear()
    await laptop.refresh()
    expect(laptop.machine.keys).toEqual(all)
    expect(server.held().keys).toEqual(all)
  })
  test('nor a new key, of one that could not be read while a person removed it on another device', async () => {
    const { server, laptop, phone, id } = await both()
    laptop.machine.bad.add(id)
    await phone.person.removesKey(id)
    await phone.refresh()
    await laptop.refresh()
    laptop.machine.bad.clear()
    await laptop.refresh()
    expect(laptop.machine.keys).toEqual({})
    expect(server.held().keys).toEqual({})
  })
  test('of an account, when the list reads as empty', async () => {
    const { laptop, phone, id } = await both()
    laptop.machine.accounts = NONE
    laptop.machine.keys = {}
    await laptop.person.adds('anthropic', 'sk-second', 'Home')
    await laptop.refresh()
    await phone.refresh()
    for (const one of [laptop, phone]) {
      expect(names(one)).toEqual(['Home', 'Work'])
      expect(Object.values(one.machine.keys).sort()).toEqual(['sk-kept', 'sk-second'])
      expect(one.machine.accounts.active).toEqual({ claude: id })
    }
  })
  test.each(['', 'null', '[]', '{"accounts":{}}', '{"accounts":{"accounts":[]},"keys":null,"seen":{}}', '{"acc'])(
    'of anything, when the account answers with "%s"',
    async (contents) => {
      const { server, phone, id } = await both()
      server.put(contents)
      await phone.refresh()
      expect(phone.vault.owed).toBe(true)
      expect(phone.machine.keys).toEqual({ [id]: 'sk-kept' })
      expect(names(phone)).toEqual(['Work'])
      expect(server.contents).toBe(contents)
    },
  )
  test('of anything, when the server cannot open what it keeps', async () => {
    const { server, laptop, id } = await both()
    const { contents } = server
    server.opens = false
    const fresh = await device(server)
    await laptop.person.types(id, 'sk-typed')
    for (const one of [fresh, laptop]) {
      await one.refresh()
      expect(one.vault.owed).toBe(true)
      expect(server.contents).toBe(contents)
    }
    server.opens = true
    await laptop.refresh()
    await fresh.refresh()
    expect(fresh.machine.keys).toEqual({ [id]: 'sk-typed' })
  })
  test('of an account of a kind this version does not know, nor of its key, nor of a field it does not know', async () => {
    const { server, laptop, phone, id } = await both()
    const held = server.held()
    const later = { id: 'mistral', kind: 'mistral', region: { name: 'eu' } }
    const known = held.accounts.accounts.map((one) => ({ ...one, effort: 'high' }))
    server.put(text([...known, later], { ...held.keys, mistral: 'sk-later' }))
    await laptop.refresh()
    expect(names(laptop)).toEqual(['Work'])
    await laptop.person.renames(id, 'Renamed')
    await laptop.refresh()
    expect(server.held().accounts.accounts).toEqual([{ ...known[0], name: 'Renamed' }, later])
    expect(server.held().keys).toEqual({ [id]: 'sk-kept', mistral: 'sk-later' })
    await phone.refresh()
    const writes = server.writes
    await laptop.refresh()
    expect(server.writes).toBe(writes)
  })
})
describe('what a person removes', () => {
  test('is removed on every device, the key alone or the account with it, whatever another changed on it', async () => {
    const { server, laptop, phone, id } = await both()
    await laptop.person.removesKey(id)
    await laptop.refresh()
    await phone.refresh()
    expect(phone.machine.keys).toEqual({})
    expect(names(phone)).toEqual(['Work'])
    await laptop.person.renames(id, 'Renamed')
    await phone.person.removes(id)
    await phone.refresh()
    await laptop.refresh()
    expect(laptop.machine.accounts).toEqual(NONE)
    expect(server.held().keys).toEqual({})
  })
  test('offline is removed once the device is back, and only then forgotten as removed', async () => {
    const { laptop, phone, id } = await both()
    laptop.machine.line = 'down'
    await laptop.person.removes(id)
    await laptop.refresh()
    expect(Object.keys(laptop.removed().accounts)).toEqual([id])
    laptop.machine.line = 'up'
    await laptop.refresh()
    expect(laptop.removed()).toEqual({ accounts: {}, keys: {} })
    await phone.refresh()
    expect(names(phone)).toEqual([])
    expect(phone.machine.keys).toEqual({})
  })
  test('while a round is on its way is removed by the next one', async () => {
    const { server, laptop, phone, id } = await both()
    const answer = server.answer.bind(server)
    await laptop.person.renames(id, 'Renamed')
    vi.spyOn(server, 'answer').mockImplementation(async (path, method, body) => {
      if (method === 'PUT' && laptop.machine.keys[id]) await laptop.person.removes(id)
      return answer(path, method, body)
    })
    await laptop.refresh()
    expect(Object.keys(laptop.removed().accounts)).toEqual([id])
    await laptop.refresh()
    await phone.refresh()
    expect(names(phone)).toEqual([])
    expect(phone.machine.keys).toEqual({})
  })
  test.each(['cut', 'lost'] as const)('stays removed when the write before it was %s', async (line) => {
    const { server, laptop, phone, id } = await both()
    const theirs = await phone.person.adds('openai', 'sk-theirs')
    await phone.refresh()
    const mine = await laptop.person.adds('gemini', 'sk-mine')
    laptop.machine.line = line
    await laptop.refresh()
    if (line === 'lost') {
      await phone.refresh()
      await phone.person.removes(mine)
      await phone.refresh()
    } else await laptop.person.removes(mine)
    await laptop.person.removes(theirs)
    laptop.machine.line = 'up'
    for (const one of [laptop, phone, laptop]) await one.refresh()
    expect(server.held().keys).toEqual({ [id]: 'sk-kept' })
    expect(ids(laptop)).toEqual([id])
    expect(ids(phone)).toEqual([id])
  })
  test('is gone with every key typed for it here, one whose answer was lost and one that was never sent', async () => {
    const { server, laptop, id } = await both()
    await laptop.person.types(id, 'sk-answer-lost')
    laptop.machine.line = 'lost'
    await laptop.refresh()
    laptop.machine.line = 'down'
    await laptop.person.types(id, 'sk-never-sent')
    await laptop.person.removes(id)
    expect(server.held().keys).toEqual({ [id]: 'sk-answer-lost' })
    laptop.machine.line = 'up'
    await laptop.refresh()
    expect(server.held().keys).toEqual({})
    expect(server.held().accounts.accounts).toEqual([])
  })
  test('stays removed when the answer to the write before it was lost and an older version wrote since', async () => {
    const { server, laptop, id } = await both()
    const mine = await laptop.person.adds('gemini', 'sk-mine')
    laptop.machine.line = 'lost'
    await laptop.refresh()
    const { accounts, keys } = server.held()
    server.put(text(accounts.accounts, keys))
    await laptop.person.removes(mine)
    laptop.machine.line = 'up'
    await laptop.refresh()
    expect(server.held().keys).toEqual({ [id]: 'sk-kept' })
    expect(ids(laptop)).toEqual([id])
  })
  test.each(['the key', 'the account'])(
    'is what the person saw: %s removed offline does not take a key typed on another device since, which exists nowhere else',
    async (what) => {
      const { server, laptop, phone, id } = await both()
      laptop.machine.line = 'down'
      await (what === 'the key' ? laptop.person.removesKey(id) : laptop.person.removes(id))
      await laptop.person.signsOut()
      await phone.person.types(id, 'sk-new')
      await phone.refresh()
      laptop.machine.line = 'up'
      laptop.person.signsIn('u1', server)
      for (const one of [laptop, phone, laptop]) await one.refresh()
      expect(server.held().keys).toEqual({ [id]: 'sk-new' })
      expect(names(laptop)).toEqual(['Work'])
      for (const one of [laptop, phone]) expect(one.machine.keys).toEqual({ [id]: 'sk-new' })
      expect(laptop.removed()).toEqual({ accounts: {}, keys: {} })
      await laptop.person.removes(id)
      await laptop.refresh()
      expect(server.held().keys).toEqual({})
    },
  )
  test('is noted anew when a person removes what came back while the round that brought it is still on its way', async () => {
    const { server, laptop, phone, id } = await both()
    laptop.machine.line = 'down'
    await laptop.person.adds('openai', 'sk-other')
    await laptop.person.removes(id)
    await phone.person.types(id, 'sk-new')
    await phone.refresh()
    laptop.machine.line = 'up'
    const answer = server.answer.bind(server)
    vi.spyOn(server, 'answer').mockImplementation(async (path, method, body) => {
      if (method === 'PUT' && laptop.machine.keys[id]) await laptop.person.removes(id)
      return answer(path, method, body)
    })
    await laptop.refresh()
    expect(Object.keys(laptop.removed().accounts)).toEqual([id])
    await laptop.refresh()
    expect(Object.values(server.held().keys)).toEqual(['sk-other'])
  })
  test('is removed with the key it had here or with the account, though another device gave it a name or an address since', async () => {
    const server = new Server()
    server.put(text([at('a', 'https://a'), at('b', 'https://b')], { a: 'k at https://a', b: 'k at https://b' }))
    const pc = await device(server)
    await pc.refresh()
    pc.machine.line = 'down'
    await pc.person.types('a', 'k2 at https://a')
    for (const id of ['a', 'b']) await pc.person.removes(id)
    server.put(text([at('a', 'https://a', 'Named'), at('b', 'https://c')], server.held().keys))
    pc.machine.line = 'up'
    await pc.refresh()
    expect(server.held().accounts.accounts).toEqual([])
    expect(server.held().keys).toEqual({})
  })
  test('leaves another account that an older version, which gives an id again, has under it since', async () => {
    const { server, laptop } = await begun()
    laptop.machine.line = 'down'
    await laptop.person.removes('anthropic')
    const again = claude.accounts.map((one) => ({ ...one, name: 'New' }))
    server.put(text(again, { anthropic: 'sk-of-another' }))
    laptop.machine.line = 'up'
    await laptop.refresh()
    expect(server.held().keys).toEqual({ anthropic: 'sk-of-another' })
    expect(names(laptop)).toEqual(['New'])
  })
  test('in one window stays removed though another window of the device was looking at the account', async () => {
    const { server, laptop, id } = await both()
    const other = await opened(laptop.machine)
    const answer = server.answer.bind(server)
    let removing: Promise<unknown> = Promise.resolve()
    vi.spyOn(server, 'answer').mockImplementationOnce(async (path) => {
      const said = await answer(path)
      await laptop.person.removes(id)
      removing = laptop.refresh()
      await ifItMay(() => !server.contents?.includes('sk-kept'))
      return said
    })
    await other.refresh()
    await removing
    expect(server.held().keys).toEqual({})
    expect(laptop.machine.keys).toEqual({})
    expect(ids(laptop)).toEqual([])
  })
  test('and types again is there again', async () => {
    const { laptop, phone, id } = await both()
    await laptop.person.removesKey(id)
    await laptop.person.types(id, 'sk-again')
    await laptop.refresh()
    await phone.refresh()
    expect(phone.machine.keys).toEqual({ [id]: 'sk-again' })
  })
})
function paired(accounts: Accounts, keys: Record<string, string>, where: string): void {
  for (const { id, baseUrl } of accounts.accounts) {
    const key = keys[id]
    if (baseUrl && key?.includes(' at ')) expect(key.split(' at ')[1], where).toBe(baseUrl)
  }
}
describe('a key typed here while its account got another address elsewhere', () => {
  test.each(['with a key', 'without one'])('is not on that address: %s there', async (there) => {
    const server = new Server()
    server.put(text([at('a', 'https://old')], { a: 'k at https://old' }))
    const pc = await device(server)
    await pc.refresh()
    await pc.person.types('a', 'k2 at https://old')
    server.put(text([at('a', 'https://new')], there === 'with a key' ? { a: 'k at https://new' } : {}))
    await pc.refresh()
    const kept = there === 'with a key' ? 'k at https://new' : 'k2 at https://old'
    expect(server.held().keys).toEqual({ a: kept })
    expect(pc.machine.keys).toEqual({ a: kept })
    paired(server.held().accounts, server.held().keys, 'the account')
    paired(pc.machine.accounts, pc.machine.keys, 'the device')
  })
  test.each(['lost', 'silent', 'none'])('nor is one of there on an address given here with no key: %s', async (key) => {
    const server = new Server()
    const none = key === 'none'
    server.put(text([at('a', 'https://old')], none ? {} : { a: 'k at https://old' }))
    const pc = await device(server)
    await pc.refresh()
    await pc.person.addresses('a', 'https://new')
    if (none) server.put(text([at('a', 'https://old')], { a: 'k at https://old' }))
    else if (key === 'lost') pc.machine.keys = {}
    else pc.machine.bad.add('a')
    await pc.refresh()
    paired(server.held().accounts, server.held().keys, 'the account')
    expect(server.held().keys).toEqual({ a: 'k at https://old' })
  })
})
describe('a key the keyring will not give or take', () => {
  const THERE = [at('b', 'https://b2'), at('compatible-1', 'https://one')]
  const THEIRS = { b: 'b2 at https://b2', 'compatible-1': 'one at https://one', c: 'c at https://c' }
  const MINE = added(NONE, 'compatible').state
  test.each(['given', 'taken'])('is on no other address meanwhile, and in its place once it is %s', async (once) => {
    const server = new Server()
    server.put(text([at('b', 'https://b')], { b: 'b at https://b' }))
    const phone = await device(server)
    await phone.refresh()
    const legacy = updated(MINE, 'compatible-1', { name: 'mine', baseUrl: 'https://mine' }).accounts
    const { machine } = phone
    if (once === 'given') {
      machine.accounts = { ...machine.accounts, accounts: [...machine.accounts.accounts, ...legacy] }
      machine.keys = { ...machine.keys, 'compatible-1': 'mine at https://mine' }
      for (const id of ['b', 'compatible-1']) machine.bad.add(id)
    } else machine.full = true
    server.put(text([...THERE, at('c', 'https://c')], THEIRS))
    const { contents } = server
    for (let round = 0; round < 3; round++) {
      await phone.refresh()
      expect(phone.vault.owed).toBe(false)
      expect(server.contents).toBe(contents)
      paired(machine.accounts, machine.keys, `round ${round}`)
    }
    if (once === 'given') expect(machine.keys.c).toBe('c at https://c')
    machine.bad.clear()
    machine.full = false
    await phone.refresh()
    paired(machine.accounts, machine.keys, 'after')
    const mine = once === 'given' ? ['mine at https://mine'] : []
    const all = [...Object.values(THEIRS), ...mine].sort()
    expect(Object.values(machine.keys).sort()).toEqual(all)
    expect(Object.values(server.held().keys).sort()).toEqual(all)
    expect(machine.accounts.accounts).toHaveLength(all.length)
  })
})
test('a key that a window without a lock forgot before it was in the list is told as not saved', async () => {
  const pc = await device(new Server())
  await pc.refresh()
  const { machine } = pc
  machine.step = () => {
    const name = machine.shelf.loose.find((one) => one in machine.ring)
    if (name) {
      Reflect.deleteProperty(machine.ring, name)
      machine.keep(JSON.stringify({ ...(JSON.parse(machine.text ?? '{}') as object), loose: [] }))
    }
    return Promise.resolve()
  }
  await expect(pc.person.adds('openai', 'sk-new')).rejects.toThrow('could not be saved')
  expect(machine.table.names).toEqual({})
})
describe('a device that dies in the middle of a round', () => {
  const MINE = { 'compatible-1': 'mine at https://mine' }
  const THEIRS = { 'compatible-1': 'one at https://one', b: 'b2 at https://b2', c: 'c at https://c' }
  const moment = async (dies: number, base: boolean) => {
    const server = new Server()
    const machine = new Machine(server)
    if (base) {
      server.put(
        text([at('b', 'https://b'), at('gone', 'https://gone')], { b: 'b at https://b', gone: 'gone at https://gone' }),
      )
      await (await opened(machine)).refresh()
    }
    machine.accounts = {
      ...machine.accounts,
      accounts: [...machine.accounts.accounts, ...one('compatible-1', 'https://mine')],
    }
    machine.keys = { ...machine.keys, ...MINE }
    server.put(text([at('compatible-1', 'https://one'), at('b', 'https://b2'), at('c', 'https://c')], THEIRS))
    const before = await opened(machine)
    const lived = await diesAt(machine, dies, before.refresh)
    return { lived, machine, server }
  }
  const one = (id: string, baseUrl: string) => [{ id, kind: 'compatible' as const, name: baseUrl, baseUrl, model: 'm' }]
  test.each([false, true])(
    'never has a key on the address of another, and loses none (known to the account: %s)',
    async (base) => {
      let dies = 0
      for (; ; dies++) {
        const { lived, machine, server } = await moment(dies, base)
        const where = `died at step ${dies}`
        paired(machine.accounts, machine.keys, where)
        const { accounts, keys } = server.held()
        const others = accounts.accounts.filter(({ id }) => id !== 'c')
        server.put(text(others, { ...keys, b: 'b3 at https://b2' }))
        const again = await opened(machine)
        await again.refresh()
        await again.refresh()
        paired(machine.accounts, machine.keys, where)
        for (const sent of server.every) paired(sent.accounts, sent.keys, where)
        const all = ['b3 at https://b2', 'mine at https://mine', 'one at https://one']
        expect(machine.accounts.accounts.map(({ id }) => machine.keys[id]).sort(), where).toEqual(all)
        const held = server.held()
        expect(held.accounts.accounts.map(({ id }) => held.keys[id]).sort(), where).toEqual(all)
        if (lived) break
      }
      expect(dies).toBeGreaterThan(7)
    },
  )
})
function dice(seed: number) {
  let state = seed
  return (sides: number) => {
    state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0
    return ((state ^ (state >>> 13)) >>> 0) % sides
  }
}
interface Told {
  key: string
  typedOn: Machine[]
  removed: 'nothing' | 'key' | 'account'
  removedOn: Machine[]
}
const newly = (key: string): Told => ({ key, typedOn: [], removed: 'nothing', removedOn: [] })
const users = ['u1', 'u2'] as const
type User = (typeof users)[number]
async function lived(all: readonly Device[], seed: number): Promise<void> {
  const roll = dice(seed)
  const servers = { u1: new Server(), u2: new Server() }
  const told = new Map<string, Told>()
  const refused = new Set<string>()
  const old = { name: 'old account of u2', key: 'key old-u2 at https://old-u2' }
  servers.u2.put(text([at('compatible-1', 'https://old-u2', old.name)], { 'compatible-1': old.key }))
  told.set(old.name, newly(old.key))
  const sentTo = (user: User) =>
    new Set([...(user === 'u2' ? [old.key] : []), ...servers[user].every.flatMap(({ keys }) => Object.values(keys))])
  const apart = (where: string) => {
    const both = [...sentTo('u1')].filter((key) => sentTo('u2').has(key))
    const met = machines.flatMap(({ shelf, keys }) =>
      users.flatMap((user) =>
        shelf.owner && user !== shelf.owner ? Object.values(keys).filter((key) => sentTo(user).has(key)) : [],
      ),
    )
    expect([...both, ...met], where).toEqual([])
  }
  const going: Promise<unknown>[] = []
  const removing: Promise<unknown>[] = []
  const machines = [...new Set(all.map((one) => one.machine))]
  for (const [number, machine] of machines.entries()) {
    machine.starts(servers.u1)
    machine.step = async () => {
      if (roll(2)) await crypto.subtle.digest('SHA-256', new Uint8Array(1))
    }
    if (!roll(2)) continue
    const [name, baseUrl] = [`old account ${number}`, `https://old-${number}`]
    const key = `key old-${number} at ${baseUrl}`
    told.set(name, newly(key))
    machine.accounts = updated(added(NONE, 'compatible').state, 'compatible-1', { name, baseUrl })
    machine.keys = { 'compatible-1': key }
  }
  for (const one of all) await one.refresh()
  for (let step = 0; step < 60; step++) {
    const one = all[roll(all.length)]
    if (!one) continue
    const { machine, person } = one
    const act = roll(17)
    const leaving = !machine.who && one.served() !== null
    if (act === 2 || act === 13 || (leaving && (act === 3 || act === 4))) {
      await Promise.all([...going.splice(0), ...removing.splice(0)])
      await one.looks()
    }
    const held = one.shown()
    const mine = held[roll(Math.max(1, held.length))]
    const was = mine && told.get(mine.name)
    if (act <= 1) {
      const name = `account ${step}`
      const key = `key ${step} at https://${step}`
      told.set(name, newly(key))
      going.push(person.adds('compatible', key, name, `https://${step}`).catch(() => refused.add(name)))
    } else if (act === 2 && mine && was) {
      was.typedOn.push(machine)
      const key = `key ${step} at ${mine.baseUrl ?? ''}`
      going.push(person.types(mine.id, key).catch(() => undefined))
    } else if (act === 3 && mine && was && machine.keys[mine.id] && !machine.bad.has(mine.id)) {
      const removes = person.removesKey(mine.id).then(() => {
        if (was.removed === 'nothing') was.removed = 'key'
      })
      removing.push(removes.catch(() => undefined))
    } else if (act === 4 && mine && was) {
      was.removed = 'account'
      was.removedOn.push(machine)
      removing.push(person.removes(mine.id))
    } else if (act === 5) machine.line = (['up', 'down', 'cut', 'lost'] as const)[roll(4)] ?? 'up'
    else if (act === 6) machine.losesKeys()
    else if (act === 7) machine.losesAccounts()
    else if (act === 8 && mine) machine.bad.add(mine.id)
    else if (act === 9) {
      machine.bad.clear()
      machine.full = !roll(4)
    } else if (act === 10) servers.u1.opens = !servers.u1.opens
    else if (act === 11 && machine.who) {
      await Promise.all(removing.splice(0))
      going.push(...all.filter((each) => each.machine === machine).map((each) => each.person.signsOut()))
    } else if (act === 12 && !machine.who) {
      const who = users[roll(2)] ?? 'u1'
      person.signsIn(who, servers[who])
      going.push(one.refresh())
    } else if (act === 13 && mine && was) {
      was.typedOn.push(machine)
      const baseUrl = `https://${step}`
      going.push(one.refresh())
      await person.moves(mine.id, baseUrl, `key ${step} at ${baseUrl}`).catch(() => refused.add(mine.name))
    } else going.push(one.refresh())
    if (roll(2)) await Promise.all(going.splice(0))
    apart(`seed ${seed}, step ${step}`)
  }
  await Promise.all([...going, ...removing])
  servers.u1.opens = true
  for (const machine of machines) {
    machine.bad.clear()
    machine.full = false
    machine.line = 'up'
  }
  const rounds = async () => {
    for (let round = 0; round < 3; round++) for (const one of all) await one.refresh()
  }
  await rounds()
  for (const user of users) {
    for (const one of all) {
      const { machine, person } = one
      if (machine.who !== user && machine.who) await person.signsOut()
      person.signsIn(user, servers[user])
    }
    await rounds()
    const held = servers[user].held()
    for (const { accounts, keys } of machines) {
      paired(accounts, keys, `seed ${seed}`)
      expect(accounts.accounts, `seed ${seed}`).toEqual(held.accounts.accounts)
      expect(keys, `seed ${seed}`).toEqual(held.keys)
    }
    apart(`seed ${seed}, ${user}`)
  }
  for (const { ring, keys } of machines) expect(Object.values(ring).sort()).toEqual(Object.values(keys).sort())
  const [first, second] = users.map((user) => servers[user].held())
  const keys = new Map(
    [first, second].flatMap((one) => one?.accounts.accounts.map(({ id, name }) => [name, one.keys[id]] as const) ?? []),
  )
  for (const [name, one] of told) {
    const where = `seed ${seed}, ${name}`
    if (one.removed === 'nothing' && !refused.has(name)) expect(keys.get(name) ?? '', where).toMatch(/^key /)
    const { removed, removedOn, typedOn } = one
    if (removed === 'nothing' && !typedOn.length && !refused.has(name)) expect(keys.get(name), where).toBe(one.key)
    if (removed === 'key' && !typedOn.length) expect(keys.get(name), where).toBeUndefined()
    const sawAll = removedOn.some((remover) => typedOn.every((typer) => typer === remover))
    if (sawAll) expect(keys.has(name), where).toBe(false)
  }
  for (const sent of [...servers.u1.every, ...servers.u2.every]) paired(sent.accounts, sent.keys, `seed ${seed}`)
}
test('whatever four windows on three devices fail to read, lose, add, remove and miss, no key dies or comes back without a person, none meets another address or another account', async () => {
  const server = new Server()
  const [laptop, phone, desk] = [await device(server), await device(server), await device(server)]
  const all = [laptop, await opened(laptop.machine), phone, desk]
  for (let seed = 1; seed <= 100; seed++) await lived(all, seed)
}, 120_000)
