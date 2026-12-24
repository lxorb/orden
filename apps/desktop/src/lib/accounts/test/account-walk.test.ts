import { afterEach, expect, test, vi } from 'vitest'
import { type Dice, seeded } from '../../../../test/dice'
import { Device, type Life, tagsIn } from './account-world'

vi.mock('../../kept-for-good/src/api', () => ({ keptForGood: { ask: () => Promise.resolve() } }))
vi.mock('../src/encode', () => ({
  faceFrom: (picture: string) => {
    const one = { type: 'image/webp', bytes: new TextEncoder().encode(picture).buffer }
    return Promise.resolve({ s: one, l: one })
  },
}))
const [FROM, MANY, STEPS] = (process.env.ACCOUNT_WALK ?? '1,12,40').split(',').map(Number) as [number, number, number]
const idOf = (who: string | null) => who?.replace('guest:', '') ?? null

async function walk(device: Device, dice: Dice) {
  device.install()
  const { log, server } = device
  const typed = new Map<string, unknown>()
  let made = 0
  const say = (life: Life, what: string) => log.push(`${String(Date.now() % 1e7)} ${life.name} ${what}`)
  const seen = (life: Life) =>
    device.in(life, () => {
      const { account, people, connectors, usage } = life
      return {
        user: account.user,
        guest: account.guest,
        name: account.name,
        known: account.known,
        spaces: account.spaces,
        chats: account.chatSpaces,
        people: people.known,
        nicks: people.nicknames,
        mine: people.mine,
        clients: connectors.clients,
        limit: usage.limit,
      }
    })
  const look = () => {
    if (strange.length) throw new Error(strange.join('; '))
    for (const life of device.lives) {
      const mine = idOf(life.account.who)
      const shown = seen(life)
      const picture = server.pictures.get(shown.user?.avatar?.s ?? '')
      const others = [...tagsIn(shown), ...(picture ? [picture] : [])].filter(
        (one) => one !== mine && !server.handedOver.has(`${one} to ${String(mine)}`),
      )
      const limit = mine?.startsWith('ua') ? 1000 : 2000
      if (others.length || (shown.limit && shown.limit !== limit)) {
        throw new Error(`${life.name} of ${String(mine)} shows ${others.join()} ${JSON.stringify(shown)}`)
      }
    }
  }
  const pass = async (ms: number) => {
    for (let left = ms; left > 0; left -= 50) {
      await vi.advanceTimersByTimeAsync(Math.min(50, left))
      look()
    }
  }
  const removed = new Map<string, Set<Life>>()
  const strange: string[] = []
  const opened = async () => {
    const life = await device.start()
    say(life, 'opens')
    life.account.forgetWithSession((how, user) => {
      const untold = removed.get(user ?? '')
      if (how === 'deleted' && !untold) strange.push(`${life.name} heard ${String(user)} as deleted`)
      if (how === 'expired' && untold?.has(life)) strange.push(`${life.name} did not hear that ${String(user)} is gone`)
      untold?.delete(life)
    })
    return life
  }
  const quiet = (work: Promise<unknown>) => void work.catch(() => undefined)
  const acts: Record<string, (life: Life) => void> = {
    signIn: (life) => {
      const letter = dice.pick(['a', 'b'])
      say(life, `signs in as ${letter}`)
      life.account.form.email = letter
      quiet(life.account.form.verify('123456').then((ok) => (ok ? life.settle() : undefined)))
    },
    guest: (life) => {
      if (life.account.token) return
      const { token, guest } = server.newGuest()
      say(life, `is let in as ${guest.id}`)
      quiet(life.account.arrive(token, { guest }))
    },
    signOut: (life) => {
      if (!life.account.token) return
      say(life, 'signs out')
      quiet(life.account.signOut('asked'))
    },
    remove: (life) => {
      const { user } = life.account
      if (!user || !device.online || dice.below(3)) return
      say(life, `deletes ${user.id}`)
      server.remove(user.id)
      removed.set(user.id, new Set(device.lives.filter((one) => one.account.accountId === user.id)))
      typed.delete(user.id)
      quiet(life.account.signOut('deleted'))
    },
    endedElsewhere: (life) => {
      const who = life.account.user?.id
      if (!who) return
      say(life, `${who} is signed out by another device`)
      server.endOf(who)
      quiet(life.account.recheck())
    },
    rename: (life) => {
      const { who } = life.account
      if (!life.account.signedIn || !who) return
      const id = idOf(who) ?? ''
      const name = `Name ${String(++made)} [${id}]`
      say(life, `renames ${id} to ${name}`)
      quiet(life.account.rename(name))
    },
    status: (life) => {
      if (life.account.me) quiet(life.wish(dice.pick(['online', 'away', 'dnd', 'offline'] as const)))
    },
    picture: (life) => {
      const { me, accountId } = life.account
      if (me) quiet(life.wear(`${String(++made)} ${String(accountId)}` as never, { left: 0, top: 0, side: 1 }))
    },
    setting: (life) => {
      const { accountId } = life.account
      if (!accountId) return
      const preset = `preset ${String(++made)} [${accountId}]`
      say(life, `sets ${preset}`)
      typed.set(accountId, preset)
      life.owed.send({ preset })
    },
    look: (life) => {
      life.people.of('pal')
      life.people.nickIn(life.account.spaces[0]?.id ?? 'none')
      quiet(life.connectors.load())
      quiet(life.usage.refresh())
    },
    recheck: (life) => quiet(life.account.recheck()),
    reread: (life) => quiet(life.account.reread()),
    cable: () => {
      device.online = !device.online
      log.push(`${String(Date.now() % 1e7)} ${device.online ? 'online' : 'offline'}`)
    },
  }
  const names = [...Object.keys(acts), 'signIn', 'signIn', 'rename', 'status', 'picture', 'picture', 'setting']
  await opened()
  for (let step = 0; step < STEPS; step += 1) {
    const life = dice.pick(device.lives)
    const turn = dice.below(20)
    if (turn === 0 && device.lives.length < 3) await opened()
    else if (turn === 1) {
      say(life, 'reloads')
      device.end(life)
      await opened()
    } else device.in(life, () => acts[dice.pick(names)]?.(life))
    if (dice.below(3)) await pass(dice.below(5) ? dice.below(300) : dice.below(8000))
  }
  device.online = true
  log.push('the end')
  await pass(90_000)
  const stored = device.kept.get('orden:session') ?? null
  expect(
    device.lives.map((life) => life.account.token),
    'every window holds the session of the device',
  ).toEqual(device.lives.map(() => stored))
  expect(
    device.lives.map((life) => life.account.syncable),
    'every window goes on by itself',
  ).toEqual(device.lives.map(() => stored !== null))
  for (const life of device.lives) device.in(life, () => quiet(life.account.recheck()))
  await pass(20_000)
  const now = device.kept.get('orden:session') ?? null
  expect(now === null || server.sessions.has(now), 'the session of the device is one the server knows').toBe(true)
  expect(device.lives.map((life) => life.account.token)).toEqual(device.lives.map(() => now))
  const who = now && (server.sessions.get(now)?.who ?? null)
  expect(device.lives.map((life) => idOf(life.account.who))).toEqual(device.lives.map(() => who))
  if (who) {
    const person = server.people.get(who)
    const said = [person?.name ?? server.guests.get(who), person?.availability, person?.avatar]
    expect(device.lives.map(({ account }) => [account.name, account.user?.availability, account.user?.avatar])).toEqual(
      device.lives.map(() => said),
    )
  }
  const [last] = device.lives
  if (last && now) device.in(last, () => quiet(last.account.signOut('asked')))
  await pass(20_000)
  expect(device.lives.map((life) => life.account.token)).toEqual(device.lives.map(() => null))
  expect(
    [...device.stored].filter((one) => server.sessions.has(one)),
    'every session this device let go of has ended',
  ).toEqual([])
  const settings = JSON.parse(device.kept.get('orden:account-settings') ?? '{}') as object
  device.kept.set('orden:account-settings', JSON.stringify({ ...settings, owed: {} }))
  const left = Object.fromEntries([...device.kept].filter(([, value]) => tagsIn(value).size))
  device.kept.set('orden:account-settings', JSON.stringify(settings))
  expect(left).toEqual({})
  for (const [id, preset] of typed) {
    if (!last || !server.people.has(id)) continue
    device.in(last, () => {
      last.account.form.email = id.charAt(1)
      quiet(last.account.form.verify('123456').then(() => last.settle()))
    })
    await pass(5_000)
    device.in(last, () => last.account.me && quiet(last.owed.settle(last.account.me)))
    await pass(20_000)
    expect(server.people.get(id)?.settings.preset, `what ${id} set last`).toBe(preset)
  }
  for (const life of [...device.lives]) device.end(life)
}
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
test.each(Array.from({ length: MANY }, (_, at) => FROM + at))('walk %i', { timeout: 60_000 }, async (seed) => {
  const dice = seeded(seed)
  const device = new Device(dice)
  try {
    await walk(device, dice)
  } catch (error) {
    throw new Error(`${String(error)}\n${device.log.join('\n')}`, { cause: error })
  }
})
test('the same account signed in anew in one window goes on in the other, though the line was away just then', async () => {
  const device = new Device(seeded(7))
  device.install()
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
  const one = await device.start()
  const signIn = () => {
    device.in(one, () => {
      one.account.form.email = 'a'
      void one.account.form.verify('123456').then(() => one.settle())
    })
  }
  signIn()
  await pass(5_000)
  const two = await device.start()
  await pass(5_000)
  const before = device.kept.get('orden:session')
  signIn()
  while (device.kept.get('orden:session') === before) await pass(5)
  device.online = false
  await pass(8_000)
  device.online = true
  await pass(60_000)
  expect(two.account.token).toBe(device.kept.get('orden:session'))
  expect([one.account.syncable, two.account.syncable]).toEqual([true, true])
})
test.each([false, true])(
  'signed out offline is signed out here at once, and on the server when the line is back, whoever is in by then (another window open: %s)',
  async (open) => {
    const device = new Device(seeded(3))
    device.install()
    const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
    const signIn = (life: Life, email: string) => {
      device.in(life, () => {
        life.account.form.email = email
        void life.account.form.verify('123456').then(() => life.settle())
      })
    }
    const one = await device.start()
    signIn(one, 'a')
    await pass(5_000)
    const [left = ''] = device.stored
    const other = open ? await device.start() : null
    await pass(5_000)
    device.online = false
    device.in(one, () => void one.account.signOut())
    expect([one.account.token, device.kept.get('orden:session')]).toEqual([null, undefined])
    await pass(5_000)
    device.end(one)
    expect(
      [...device.kept.values()].filter((one) => one.includes(left)),
      'nothing here signs in again',
    ).toEqual([])
    const two = other ?? (await device.start())
    await pass(30_000)
    expect([two.account.token, device.server.sessions.has(left)]).toEqual([null, true])
    device.online = true
    signIn(two, 'b')
    await pass(130_000)
    expect(device.server.sessions.has(left)).toBe(false)
    expect([two.account.syncable, two.account.token]).toEqual([true, device.kept.get('orden:session')])
    expect(device.kept.has('orden:sign-outs-owed')).toBe(false)
  },
)
