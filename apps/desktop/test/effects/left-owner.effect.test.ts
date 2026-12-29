import { expect, test, vi } from 'vitest'
import { stored } from '../../src/lib/platform/src/api'

const KEYS = ['orden:left-record', 'orden:guests-became', 'orden:session', 'orden:account-known']
const refused = new Set<string>()
const site: { me: object | null } = { me: null }
vi.stubGlobal('fetch', (url: string) => {
  if (!site.me) return new Promise(() => undefined)
  const said = url.endsWith('/v1/me') ? site.me : { spaces: [], deleted: [] }
  return Promise.resolve(new Response(JSON.stringify(said)))
})
const { account, storeRenewed } = await import('../../src/lib/accounts/src/api')
const { leftRecord } = await import('../../src/lib/sync-left/src/api')
const { leaveRecord, spacesLeft } = await leftRecord()

const SPACE = { spaceId: 's', root: '/Here', cursor: 9, shared: true, notes: {} }
const LEFT = { '/Here': SPACE }
const PEOPLE = ['a', 'b']
interface State {
  keys: (string | null)[]
  here: string | null
  wrote: { by: string; since: boolean } | null
  guest: { became: string; since: boolean } | null
  stale: Readonly<Record<string, boolean>>
}
const START: State = { keys: KEYS.map(() => null), here: null, wrote: null, guest: null, stale: {} }
const faceOf = (who: string) =>
  who === 'guest:g'
    ? { guest: { id: 'g', name: 'Guest' } }
    : { user: { id: who, email: `${who}@example.com`, name: null, nicks: {} } }
const readKeys = () => KEYS.map((key) => localStorage.getItem(key))
async function standAt({ keys, here }: State, isOnline = true) {
  KEYS.forEach((key, at) => {
    const text = keys[at] ?? null
    if (text === null) localStorage.removeItem(key)
    else localStorage.setItem(key, text)
  })
  const hasSession = localStorage.getItem('orden:session') !== null
  await account.signOut()
  KEYS.forEach((key, at) => {
    if (keys[at]) localStorage.setItem(key, keys[at])
  })
  if (here !== null && hasSession) {
    site.me = isOnline ? faceOf(here) : null
    const started = account.restore()
    if (here === 'guest:g') account.heardGuest({ id: 'g', name: 'Guest' })
    if (isOnline) await started
  }
  expect(account.who).toBe(here)
}
const entered = (state: State, who: string): State => ({
  ...state,
  here: who,
  wrote: state.wrote && { ...state.wrote, since: state.wrote.since || state.wrote.by !== who },
  guest: state.guest && { ...state.guest, since: state.guest.since || state.guest.became !== who },
  stale: Object.fromEntries(PEOPLE.map((one) => [one, one === who ? !!state.stale[one] : true])),
})
const writes = (state: State, before: string | null, wrote: State['wrote']): State =>
  localStorage.getItem('orden:left-record') === before ? state : { ...state, wrote }
async function heard(state: State, by: string): Promise<State> {
  await standAt({ ...state, keys: readKeys() }, false)
  await account.signOut()
  return { ...state, here: null, wrote: { by, since: true }, stale: { a: true, b: true } }
}
type Step = readonly [name: string, run: (state: State) => Promise<State | null> | State | null]
const arrive = (who: string, was?: string) => account.arrive(account.question(), `session-${who}`, faceOf(who), { was })
const STEPS: Step[] = [
  ...[...PEOPLE, 'guest:g'].flatMap((who) =>
    [[], ['orden:session'], KEYS].map((full): Step => [
      `${who} comes in${full.length ? `, storage taking no ${full.join(' ')}` : ''}`,
      async (state) => {
        if (state.here !== null && (!full.length || state.here === who)) return null
        full.forEach((key) => refused.add(key))
        await arrive(who)
        const owner = (stored('orden:left-record') as { account?: string } | undefined)?.account
        expect([undefined, owner], 'may sync').toContain(account.claim()?.who)
        refused.clear()
        const next = entered(state, who)
        const isKept = localStorage.getItem('orden:session') === `session-${who}`
        const guest = who === 'guest:g' && next.guest ? { ...next.guest, since: false } : next.guest
        return { ...next, guest, here: isKept ? who : null }
      },
    ]),
  ),
  ...PEOPLE.map((who): Step => [
    `the guest becomes ${who}`,
    async (state) => {
      if (state.here !== 'guest:g') return null
      await arrive(who, 'guest:g')
      return { ...entered(state, who), guest: { became: who, since: false } }
    },
  ]),
  ...PEOPLE.map((who): Step => [
    `the record of ${who} is written, on time or late`,
    (state) => {
      const before = localStorage.getItem('orden:left-record')
      leaveRecord(who, () => ({ '/Here': { ...SPACE, spaceId: `of ${who}` } }))
      return writes(state, before, { by: who, since: state.here !== null && state.here !== who })
    },
  ]),
  ...PEOPLE.map((who): Step => [
    `what the guest left is handed to ${who}, on time or late`,
    (state) => {
      const before = localStorage.getItem('orden:left-record')
      leaveRecord(who, (held) => ({ ...LEFT, ...held }), 'guest:g')
      const { guest } = state
      return writes(state, before, { by: who, since: guest?.became !== who || guest.since })
    },
  ]),
  [
    'the store of whoever is in is opened',
    (state) => {
      const claimed = account.claim()
      if (state.here === null || !claimed) return null
      if (state.stale[state.here]) expect(claimed.isStoreStale).toBe(true)
      storeRenewed(claimed)
      return { ...state, stale: { ...state.stale, [state.here]: false } }
    },
  ],
  ...PEOPLE.map((who): Step => [
    `the app is updated with the record of ${who}, hears of a guest before it knows who is in, and is closed`,
    (state) => {
      if (state.here !== 'guest:g') return null
      localStorage.setItem('orden:left-record', JSON.stringify({ account: who, mirrors: LEFT }))
      localStorage.removeItem('orden:account-known')
      return heard(state, who)
    },
  ]),
  [
    'signed out, or cut off before a record',
    async (state) => {
      if (state.here === null) return null
      await account.signOut()
      return { ...state, here: null }
    },
  ],
  ...[{ account: 'a', mirrors: LEFT }, { account: 'b', mirrors: LEFT }, LEFT].flatMap((left): Step[] => {
    const by = 'account' in left ? left.account : 'nobody knows'
    return [true, false].map((isOnline): Step => [
      `the app is updated with ${JSON.stringify(left).slice(0, 14)}, starts ${isOnline ? 'not knowing who is in' : 'offline'} and is signed out`,
      async ({ here, ...state }) => {
        localStorage.setItem('orden:left-record', JSON.stringify(left))
        if (isOnline) localStorage.removeItem('orden:account-known')
        await standAt({ ...state, here, keys: readKeys() }, isOnline)
        await account.signOut()
        const since = here !== null && here !== by
        const stale = Object.fromEntries(PEOPLE.map((one) => [one, since || one !== by]))
        return { ...state, here: null, wrote: { by, since }, stale }
      },
    ])
  }),
]
test('no account reads a record another one was here after, whatever happened in whatever order', async () => {
  const kept = localStorage
  const setItem = (key: string, value: string) => {
    if (refused.has(key)) throw new DOMException('full', 'QuotaExceededError')
    kept.setItem(key, value)
  }
  vi.stubGlobal('localStorage', Object.create(kept, { setItem: { value: setItem } }))
  const seen = new Set<string>()
  const open: { state: State; path: string[] }[] = [{ state: START, path: [] }]
  for (let next = open.shift(); next; next = open.shift()) {
    for (const [name, run] of STEPS) {
      await standAt(next.state)
      site.me = {}
      const state = await run(next.state)
      if (!state) continue
      state.keys = readKeys()
      const path = [...next.path, name]
      const { here, wrote } = state
      const reads = here !== null && Object.keys(spacesLeft(here)).length > 0
      expect(reads && wrote?.since !== false, path.join(', ')).toBe(false)
      const id = JSON.stringify(state)
      if (seen.has(id)) continue
      seen.add(id)
      open.push({ state, path })
    }
  }
  expect(seen.size).toBeGreaterThan(50)
}, 300_000)
