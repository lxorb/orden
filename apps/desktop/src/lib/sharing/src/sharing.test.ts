import { beforeEach, describe, expect, test, vi } from 'vitest'
import { comesBack, goesAway } from '../../../../test/away'
import { elapse, settle } from '../../../../test/effects/settle'
import { serveSyncStore } from '../../../../test/sync-store'
import { needPort, providePort, workspaceView } from '@orden/contracts'
import '../../sharing-ports'

interface Held {
  email: string | null
  guest: string | null
  name: string | null
  role: string
}
const member = (email: string, role = 'write') => ({
  email,
  guest: null,
  name: null,
  role,
  pending: false,
})
const guest = (id: string, name: string, role = 'write') => ({ email: null, guest: id, name, role })
interface Who {
  owner: { email: string; name: string | null }
  members: (Held & { pending: boolean })[]
  requests: (Held & { at: number })[]
  link: { url: string; role: string; mode: string } | null
  seats?: unknown
}
interface World {
  mirrors: Record<string, string>
  locals: string[]
  kept: Record<string, string>
  sharing: Who
  sharingOf: Record<string, Who>
  holding: boolean
  held: (() => void)[]
  refuse: string | null
  refuseStatus: number
  asked: string[]
  tabs: { kind: string; path: string | null; note: { key: string; shared?: string } }[]
  notes: Record<string, string>
  shared: SharedItem[]
  words: Record<string, string>
  trees: Record<string, SharedTree>
  files: Record<string, string>
  delivered: string[]
  opened: { id: string; name: string; path: string; text: string }[]
  closed: string[]
  showing: string[]
  listing: RemoteSpace[] | null
  offline?: boolean
}
vi.hoisted(() => vi.stubGlobal('window', new EventTarget()))
const world = vi.hoisted((): World => ({
  mirrors: {},
  locals: [],
  kept: {},
  sharing: {
    owner: { email: 'owner@example.com', name: 'Emil' },
    members: [],
    requests: [],
    link: null,
  },
  sharingOf: {},
  holding: false,
  held: [],
  refuse: null,
  refuseStatus: 403,
  asked: [],
  tabs: [],
  notes: {},
  shared: [],
  words: {},
  trees: {},
  files: {},
  delivered: [],
  opened: [],
  closed: [],
  showing: [],
  listing: null,
}))
vi.mock('../../accounts/src/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../accounts/src/client')>()
  const answer = (what: string, who = world.sharing) => {
    world.asked.push(what)
    const refuse = world.refuse
    const status = world.refuseStatus
    const settle = () =>
      refuse
        ? Promise.reject(new original.ApiError(status, refuse, status < 500 ? { error: refuse } : null))
        : Promise.resolve(who)
    if (!world.holding) return settle()
    return new Promise<Who>((go, stop) => {
      world.held.push(() => void settle().then(go, stop))
    })
  }
  const about = (item: string) => (item ? ` about ${item}` : '')
  return {
    api: {
      sharing: (_token: string, id: string, item = '') =>
        answer(`read ${id}${about(item)}`, world.sharingOf[item] ?? world.sharing),
      invite: (_token: string, id: string, email: string, role: string, item = '') =>
        answer(`invite ${email} as ${role} to ${id}${about(item)}`),
      setRole: (_token: string, id: string, seat: Seat, role: string, item = '') =>
        answer(`${seat.join(' ')} is now ${role} in ${id}${about(item)}`),
      letIn: (_token: string, _id: string, seat: Seat, item = '') => answer(`let in ${seat.join(' ')}${about(item)}`),
      putOut: (_token: string, _id: string, seat: Seat, item = '') => answer(`put out ${seat.join(' ')}${about(item)}`),
      setShareLink: (_token: string, _id: string, role: string, mode: string, item = '') =>
        answer(`link ${role} ${mode}${about(item)}`),
      listSpaces: () => Promise.resolve({ spaces: world.listing ?? account.spaces, deleted: [] }),
      trustSpace: (_token: string, id: string) => {
        world.asked.push(`trust ${id}`)
        for (const one of account.spaces) {
          if (one.id === id) Object.assign(one, { onceShared: false, onceSharedItems: [], onceSharedFolders: [] })
        }
        return Promise.resolve({ ok: true as const })
      },
      shared: () => {
        if (world.offline) return Promise.reject(new TypeError('offline'))
        if (world.refuse) {
          return Promise.reject(new original.ApiError(world.refuseStatus, world.refuse))
        }
        const listing = { shared: world.shared }
        if (!world.holding) return Promise.resolve(listing)
        return new Promise<typeof listing>((go) => world.held.push(() => go(listing)))
      },
      sharedTree: (_token: string, id: string) => {
        const tree = world.trees[id]
        return tree ? Promise.resolve(tree) : Promise.reject(new original.ApiError(404, 'no such note'))
      },
      sharedFile: (_token: string, id: string, src: string, plain: boolean) => {
        world.asked.push(`${plain ? 'plain ' : ''}file ${src} from ${id}`)
        if (world.offline) return Promise.reject(new TypeError('offline'))
        const held = world.files[`${id} ${src}`]
        return held === undefined
          ? Promise.reject(new original.ApiError(404, 'no such file', { error: 'no such file' }))
          : Promise.resolve(new TextEncoder().encode(held))
      },
      makeShared: (_token: string, id: string, path: string) => {
        world.asked.push(`make ${path} in ${id}`)
        if (world.refuse) return Promise.reject(new original.ApiError(world.refuseStatus, world.refuse))
        const tree = world.trees[id]
        const made = { id: `new-${path}`, path, title: path.replace(/\.md$/, ''), kind: 'note', updatedAt: 2 }
        if (tree) world.trees[id] = { ...tree, notes: [...tree.notes, made] }
        return Promise.resolve({ note: { id: made.id }, path })
      },
      readNote: (_token: string, id: string) => {
        world.asked.push(`words of ${id}`)
        if (world.offline) return Promise.reject(new TypeError('offline'))
        const content = world.words[id]
        if (content === undefined) {
          return Promise.reject(new original.ApiError(404, 'no such note', { error: 'no such note' }))
        }
        return Promise.resolve({ note: { id }, content })
      },
      leaveShared: (_token: string, id: string) => {
        world.asked.push(`leave ${id}`)
        if (world.offline) return Promise.reject(new TypeError('offline'))
        return Promise.resolve({ ok: true as const })
      },
    },
  }
})
const spacesOf = vi.hoisted(
  () => () =>
    [...Object.keys(world.mirrors), ...world.locals].map((root) => ({
      id: root,
      name: root,
      root,
    })),
)
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    get spaces() {
      return spacesOf()
    },
    restored: true,
    spacesKnown: () => Promise.resolve(),
    adoptSpace: (name: string) => Promise.resolve(name),
    device: { applyIcon: () => null, remember: () => undefined },
    applySpaceOrder: () => false,
    bookmarks: { adopt: () => null },
  },
}))
serveSyncStore({
  remoteIdFor: (root) => world.mirrors[root] ?? null,
  roleKept: (root) => world.kept[root] ?? null,
  idOf: (path) => world.notes[path] ?? null,
  pathOf: (id) => Object.keys(world.notes).find((path) => world.notes[path] === id) ?? null,
  idsIn: (at) => Object.entries(world.notes).flatMap(([path, id]) => (`${path}/`.startsWith(`${at}/`) ? [id] : [])),
})
providePort('workspace.view', {
  ...workspaceView(),
  get spaces() {
    return spacesOf()
  },
  get tabs() {
    return world.tabs
  },
  openShared: (item, text) => world.opened.push({ id: item.id, name: item.name, path: item.path, text }),
  sharedAs: (id, name) => name === null && world.closed.push(id),
  showingShared: (id) => world.showing.includes(id),
})
vi.mock('../../platform/src/api', async (original) =>
  (await import('../../../../test/away')).awayFrom(await original<typeof import('../../platform/src/api')>()),
)
import { account } from '../../accounts/src/account.svelte'
import { rooms } from '../../collab/src/api'
import { workspace } from '../../workspace/src/api'
import { accentFor } from '../../theme/src/accents'
import { addressesIn, looksLikeAddress, members, share } from './late'
import {
  canShare,
  canShareItem,
  canTrustAgain,
  canWriteAt,
  canWriteWordsAt,
  isShared,
  hasOwnLink,
  isSharedItem,
  managesSpace,
  othersWords,
  reachedByOthers,
  reachedAs,
  reachedByOthersIn,
  roleOf,
  shareThisFile,
  sharedWithYou,
  trustsHtmlAt,
  trustsHtmlIn,
  trustAgain,
} from './sharing.svelte'
import type { SyncPairing } from '@orden/contracts'
import { pairSpaces } from '../../space-pairing/src/api'
import type { RemoteSpace, Seat, SharedItem, SharedTree } from '../../accounts/src/routes'
import type { NoteDoc } from '../../documents/src/api'
import { memoryStorage } from '../../../../test/storage'
import { protection } from '../../protect/src/api'
protection.beside = othersWords
const storage = memoryStorage()
vi.stubGlobal('localStorage', storage)
const kept = (key: string) => window.dispatchEvent(Object.assign(new Event('storage'), { key }))
function rolesOnDevice(roles: Record<string, unknown>) {
  storage.setItem('orden:space-roles', JSON.stringify(roles))
  kept('orden:space-roles')
}
function remote(id: string, role: 'owner' | 'write' | 'read', shared = false, sharedItems: string[] = []): RemoteSpace {
  return { id, name: id, role, shared, sharedItems } as RemoteSpace
}
function sharedFile(id: string, path: string, owner: string, role = 'write'): SharedItem {
  return {
    id,
    path,
    name: path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, ''),
    role: role as 'write' | 'read',
    updatedAt: 1,
    owner: { name: owner },
    space: { id: 'theirs', name: 'Theirs' },
  }
}
const reading = (...ids: string[]) =>
  (world.tabs = ids.map((id) => ({ kind: 'note', path: null, note: { key: `tab-${id}`, shared: id } })))
const treeWith = (root: string, ...below: string[]): SharedTree => ({
  root: { id: root, path: `${root}.md` },
  notes: [root, ...below].map((id) => ({ id, path: `${id}.md`, title: id, kind: 'note', updatedAt: 1 })),
})
const local = (name: string) => ({ id: name, name, root: name })
async function land(...order: number[]) {
  const held = world.held
  const when = order.length ? order : held.map((_one, at) => at)
  world.held = held.filter((_one, at) => !when.includes(at))
  for (const at of when) {
    held[at]?.()
    await settle()
  }
}
beforeEach(() => {
  world.mirrors = {}
  world.locals = []
  world.kept = {}
  world.sharing = {
    owner: { email: 'owner@example.com', name: 'Emil' },
    members: [],
    requests: [],
    link: null,
  }
  world.sharingOf = {}
  world.holding = false
  world.held = []
  world.refuse = null
  world.refuseStatus = 403
  world.asked = []
  world.tabs = []
  world.notes = {}
  world.shared = []
  world.words = {}
  world.files = {}
  world.delivered = []
  world.opened = []
  world.closed = []
  world.showing = []
  world.listing = null
  rooms.people = {}
  sharedWithYou.stop()
  sharedWithYou.items = []
  sharedWithYou.trees = {}
  world.trees = {}
  account.token = 'session'
  account.user = { id: 'u1', email: 'owner@example.com', name: 'Emil' }
  account.spaces = []
  Object.assign(account, { listed: false })
  storage.clear()
  kept('orden:words-carried')
  rolesOnDevice({})
  share.forget()
  share.role = 'write'
})
describe('the addresses in the field', () => {
  test('are separated by a comma, a semicolon or a space, in any mixture', () => {
    expect(addressesIn('ada@example.com, bob@example.com')).toEqual(['ada@example.com', 'bob@example.com'])
    expect(addressesIn('ada@example.com; bob@example.com grace@example.com')).toEqual([
      'ada@example.com',
      'bob@example.com',
      'grace@example.com',
    ])
    expect(addressesIn('   ')).toEqual([])
  })
  test('are read out of a name pasted from a mail program, a comma inside quotes and all', () => {
    expect(addressesIn('Ada Lovelace <ada@example.com>, "Hopper, Grace" <grace@example.com>')).toEqual([
      'ada@example.com',
      'grace@example.com',
    ])
    expect(addressesIn('<bob@example.com>; ada@example.com')).toEqual(['bob@example.com', 'ada@example.com'])
  })
  test('are each asked once, however often they were typed', () => {
    expect(addressesIn('ada@example.com, Ada@Example.com bob@example.com ada@example.com')).toEqual([
      'ada@example.com',
      'bob@example.com',
    ])
  })
  test('and each of them is looked at before anybody waits on the server', () => {
    expect(looksLikeAddress('ada@example.com')).toBe(true)
    expect(looksLikeAddress('ada@mail.example.co.uk')).toBe(true)
    expect(looksLikeAddress('nonsense')).toBe(false)
    expect(looksLikeAddress('ada@example')).toBe(false)
    expect(looksLikeAddress('ada @example.com')).toBe(false)
    expect(looksLikeAddress('@example.com')).toBe(false)
  })
})
describe('the colour somebody wears in the list', () => {
  test('is the same for the same person, another for somebody else, and there for somebody with no name yet', () => {
    expect(accentFor('Ada@Example.com ', 'dark')).toBe(accentFor('ada@example.com', 'dark'))
    expect(accentFor('ada@example.com', 'dark')).not.toBe(accentFor('bob@example.com', 'dark'))
    expect(accentFor('ada@example.com', 'dark')).not.toBe(accentFor('ada@example.com', 'light'))
    expect(accentFor('', 'dark')).toMatch(/^#[0-9a-f]{6}$/)
  })
})
describe('what may be done in a space', () => {
  type Role = Parameters<typeof remote>[1]
  test.each<[string, { listed?: Role; kept?: Role; paired?: false; gone?: true }, Role | null]>([
    ['everything, in a folder that mirrors nothing', { paired: false }, 'owner'],
    ['what the account says of one shared to read', { listed: 'read' }, 'read'],
    ['what the account says of one shared to write', { listed: 'write' }, 'write'],
    ['what was kept of one shared to read, before the listing', { kept: 'read' }, 'read'],
    ['what was kept of one shared to write, before the listing', { kept: 'write' }, 'write'],
    ['what was kept of the reader’s own, before the listing', { kept: 'owner' }, 'owner'],
    ['nothing, in a paired one whose role nobody kept', {}, null],
    ['nothing, in one the reader was taken out of', { kept: 'write', gone: true }, null],
    [
      'everything, in the reader’s own the account does not list, as one just made',
      { kept: 'owner', gone: true },
      'owner',
    ],
  ])('is %s', (_what, { listed, kept, paired = true, gone = false }, role) => {
    Object.assign(account, { listed: gone })
    if (paired) world.mirrors = { Notes: 'space-1' }
    if (kept) world.kept = { Notes: kept }
    if (listed) account.spaces = [remote('space-1', listed, true)]
    expect(roleOf('Notes')).toBe(role)
    expect(isShared('Notes')).toBe(listed !== undefined)
    for (const at of ['Notes', 'Notes/plan.md']) expect(canWriteAt(at)).toBe(role === 'owner' || role === 'write')
  })
  test('is what the one write gate answers, which every write into a space asks', () => {
    world.mirrors = { Theirs: 'space-1', Mine: 'space-2' }
    account.spaces = [remote('space-1', 'read', true), remote('space-2', 'owner')]
    const gate = needPort('writes.gate')
    expect(gate.refuses('Theirs/plan.md', 'words')).toBe('read')
    expect(gate.refuses('Theirs', 'words')).toBe('read')
    expect(gate.refuses('Mine/plan.md', 'words')).toBeNull()
    expect(gate.refuses('/elsewhere/loose.md', 'words')).toBeNull()
  })
})
describe('a page of a space shared to read, given to write', () => {
  test('takes words, and those below a folder given with it, though neither may be moved or deleted', async () => {
    world.mirrors = { Theirs: 'space-1' }
    account.spaces = [remote('space-1', 'read', true)]
    world.notes = {
      'Theirs/plan.md': 'n1',
      'Theirs/next.md': 'n2',
      'Theirs/Work/Work.md': 'n3',
      'Theirs/Work/draft.md': 'n4',
      'Theirs/seen.md': 'n5',
    }
    const of = (id: string, path: string, role = 'write', folder = false): SharedItem => ({
      ...sharedFile(id, path, 'Ada', role),
      space: { id: 'space-1', name: 'Theirs' },
      folder,
    })
    world.shared = [of('n1', 'plan.md'), of('n3', 'Work/Work.md', 'write', true), of('n5', 'seen.md', 'read')]
    expect(canWriteWordsAt('Theirs/plan.md')).toBe(false)
    await sharedWithYou.load()
    const words = [...Object.keys(world.notes), 'Theirs/Work/new.md'].filter(canWriteWordsAt)
    expect(words).toEqual(['Theirs/plan.md', 'Theirs/Work/Work.md', 'Theirs/Work/draft.md'])
    expect(Object.keys(world.notes).filter(canWriteAt)).toEqual([])
    const gate = needPort('writes.gate')
    expect([gate.refuses('Theirs/plan.md', 'words'), gate.refuses('Theirs/plan.md', 'place')]).toEqual([null, 'read'])
  })
})
describe('what may be done before the account has listed its spaces', () => {
  test('and the write gate says it does not know, not that the space is shared to read, and knows a whole space by its root', () => {
    world.mirrors = { Notes: 'space-1', Theirs: 'space-2' }
    world.kept = { Theirs: 'read' }
    const gate = needPort('writes.gate')
    expect(gate.refuses('Notes/plan.md', 'words')).toBe('unguarded')
    expect(gate.refuses('Theirs/plan.md', 'words')).toBe('read')
    expect(gate.holdsSpaceAt('Theirs')).toBe(true)
    expect(gate.holdsSpaceAt('Theirs/plan.md')).toBe(false)
  })
  test('changes once the listing comes back', async () => {
    world.mirrors = { Theirs: 'space-1', Mine: 'space-2' }
    expect(canWriteAt('Theirs/plan.md')).toBe(false)
    expect(canWriteAt('Mine/plan.md')).toBe(false)
    account.spaces = [remote('space-1', 'read', true), remote('space-2', 'owner')]
    await account.loadSpaces()
    expect(canWriteAt('Theirs/plan.md')).toBe(false)
    expect(canWriteAt('Mine/plan.md')).toBe(true)
  })
  test('is what the last listing said, on a launch that cannot ask the account', async () => {
    world.mirrors = { Theirs: 'space-1', Mine: 'space-2' }
    account.spaces = [remote('space-1', 'read', true), remote('space-2', 'owner')]
    await account.loadSpaces()
    account.spaces = []
    Object.assign(account, { listed: false })
    world.mirrors = {}
    world.locals = ['Theirs', 'Mine']
    expect(roleOf('Theirs')).toBe('read')
    expect(canWriteAt('Theirs/plan.md')).toBe(false)
    expect(canWriteAt('Mine/plan.md')).toBe(true)
  })
  test('counts the reader’s own shared space and the notes in it as shared, from what the last listing kept', async () => {
    world.mirrors = { Team: 'space-1', Solo: 'space-2', Items: 'space-3' }
    world.notes = { 'Items/plan.md': 'n1', 'Items/other.md': 'n2' }
    account.spaces = [
      remote('space-1', 'owner', true),
      remote('space-2', 'owner'),
      remote('space-3', 'owner', false, ['n1']),
    ]
    const whole = () => ['Team', 'Items', 'Solo'].map(reachedByOthersIn)
    await account.loadSpaces()
    expect(whole()).toEqual([true, true, false])
    account.spaces = []
    Object.assign(account, { listed: false })
    account.user = null
    world.mirrors = {}
    world.locals = ['Team', 'Solo', 'Items']
    expect(whole()).toEqual([true, true, false])
    expect(roleOf('Team')).toBe('owner')
    expect(reachedByOthers('Team/weekly.md')).toBe(true)
    expect(trustsHtmlAt('Team/weekly.md')).toBe(false)
    expect(reachedByOthers('Solo/plan.md')).toBe(false)
    expect(reachedByOthers('Items/plan.md')).toBe(true)
    expect(reachedByOthers('Items/other.md')).toBe(false)
    expect(reachedByOthers('Items/new.md')).toBe(true)
  })
  test('counts it as shared while the listing is in and nothing is paired yet', async () => {
    world.mirrors = { Team: 'space-1' }
    account.spaces = [remote('space-1', 'owner', true)]
    await account.loadSpaces()
    world.mirrors = {}
    world.locals = ['Team', 'Local']
    account.spaces = [remote('space-1', 'owner', true)]
    Object.assign(account, { listed: true })
    expect(reachedByOthers('Team/weekly.md')).toBe(true)
    expect(reachedByOthers('Local/plan.md')).toBe(false)
  })
  test('keeps what the listing said of a space paired after it, for the next launch', async () => {
    world.mirrors = { Local: 'space-0' }
    account.spaces = [remote('space-0', 'owner'), { ...remote('space-1', 'write', true), name: 'Team' }]
    await account.loadSpaces()
    const pairing: SyncPairing = {
      pairs: () => Object.entries(world.mirrors).map(([root, spaceId]) => ({ root, spaceId, shared: false })),
      pair: (root, spaceId) => {
        world.mirrors = { ...world.mirrors, [root]: spaceId }
      },
      unpair: (root) => {
        world.mirrors = Object.fromEntries(Object.entries(world.mirrors).filter(([one]) => one !== root))
      },
      share: () => undefined,
    }
    await pairSpaces('session', pairing)
    expect(world.mirrors).toEqual({ Local: 'space-0', Team: 'space-1' })
    account.spaces = []
    Object.assign(account, { listed: false })
    account.user = null
    world.mirrors = {}
    world.locals = ['Team', 'Local']
    expect(roleOf('Team')).toBe('write')
    expect(reachedByOthers('Team/weekly.md')).toBe(true)
    expect(trustsHtmlAt('Team/weekly.md')).toBe(false)
    expect(reachedByOthers('Local/plan.md')).toBe(false)
  })
  test('keeps what the listing said of a space renamed after it, for the next launch', async () => {
    world.mirrors = { Team: 'space-1' }
    account.spaces = [remote('space-1', 'owner', true)]
    await account.loadSpaces()
    world.mirrors = { Crew: 'space-1' }
    await workspace.fileOps.tell({ op: 'moved', kind: 'space', from: 'Team', to: 'Crew', root: null })
    account.spaces = []
    Object.assign(account, { listed: false })
    account.user = null
    world.mirrors = {}
    world.locals = ['Crew']
    expect(reachedByOthers('Crew/weekly.md')).toBe(true)
    expect(trustsHtmlAt('Crew/weekly.md')).toBe(false)
  })
  test('forgets what was kept of a space once its folder goes', async () => {
    world.mirrors = { Theirs: 'space-1' }
    account.spaces = [remote('space-1', 'read', true)]
    await account.loadSpaces()
    world.mirrors = {}
    await workspace.fileOps.tell({ op: 'removed', kind: 'space', path: 'Theirs', root: null })
    account.spaces = []
    Object.assign(account, { listed: false })
    account.user = null
    world.locals = ['Theirs']
    expect(roleOf('Theirs')).toBe('owner')
    expect(canWriteAt('Theirs/plan.md')).toBe(true)
  })
  test('takes a role an older build kept, which says nothing of who else is in, as shared', () => {
    world.locals = ['Team', 'Local']
    account.user = null
    rolesOnDevice({ Team: 'owner' })
    expect(roleOf('Team')).toBe('owner')
    expect(reachedByOthers('Team/weekly.md')).toBe(true)
    expect(reachedByOthers('Local/plan.md')).toBe(false)
  })
  test('and forgets that with the session', async () => {
    world.mirrors = { Theirs: 'space-1' }
    account.spaces = [remote('space-1', 'read', true)]
    await account.loadSpaces()
    await account.signOut()
    world.mirrors = {}
    world.locals = ['Theirs']
    expect(canWriteAt('Theirs/plan.md')).toBe(true)
  })
})
describe('the people mark on a sidebar row (lxorb/orden-issues#1924)', () => {
  const linked = (sharedItems: string[], linkedItems: string[], shared = false) =>
    ({ ...remote('space-1', 'owner', shared, sharedItems), linkedItems }) as RemoteSpace
  beforeEach(() => {
    world.mirrors = { Notes: 'space-1' }
    world.notes = {
      'Notes/A/A.md': 'root',
      'Notes/A/B.md': 'below',
      'Notes/A/C.md': 'own-link',
      'Notes/plan.md': 'invited',
    }
  })
  test('shows on a note and a subnote with a link of their own, not on the subnotes that inherit one', () => {
    account.spaces = [linked([], ['root', 'own-link'])]
    expect(hasOwnLink('Notes/A/A.md')).toBe(true)
    expect(hasOwnLink('Notes/A/C.md')).toBe(true)
    expect(hasOwnLink('Notes/A/B.md')).toBe(false)
    expect(hasOwnLink('Notes/elsewhere.md')).toBe(false)
  })
  test('does not show for a note shared only by invitation', () => {
    account.spaces = [linked(['invited'], [])]
    expect(isSharedItem('Notes/plan.md')).toBe(true)
    expect(isSharedItem('Notes/A/A.md')).toBe(false)
    expect(hasOwnLink('Notes/plan.md')).toBe(false)
  })
  test('does not show for the notes of a space shared with its members', () => {
    account.spaces = [linked([], [], true)]
    expect(isShared('Notes')).toBe(true)
    for (const path of Object.keys(world.notes)) {
      expect([hasOwnLink(path), isSharedItem(path)]).toEqual([false, false])
    }
  })
  test('comes as a link is made and goes as it is taken back', async () => {
    account.spaces = [linked([], [])]
    world.listing = [linked([], ['root'])]
    await share.look(local('Notes'), 'Notes/A/A.md')
    await share.setLink('read', 'open')
    expect(hasOwnLink('Notes/A/A.md')).toBe(true)
    world.listing = [linked([], [])]
    await share.setLink('read', 'approval')
    expect(hasOwnLink('Notes/A/A.md')).toBe(false)
  })
})
describe('where a document’s words came from', () => {
  const document = (path: string | null, pasted = false, shared: string | null = null) =>
    ({ path, key: 'k1', pasted, shared }) as unknown as NoteDoc
  const paired = (...listed: Parameters<typeof remote> | []) => {
    world.mirrors = { Notes: 'space-1' }
    if (listed.length) account.spaces = [remote(...listed)]
  }
  const NOTE = document('Notes/plan.md')
  const LOOSE = document('/elsewhere/loose.md')
  test.each<[string, NoteDoc, boolean, () => void]>([
    ['the reader’s own, in a space nobody else is in', NOTE, true, () => paired('space-1', 'owner')],
    ['the reader’s own, in no space', LOOSE, true, () => undefined],
    ['the reader’s own, on no disk', document(null), true, () => undefined],
    ['in a space somebody else is in', NOTE, false, () => paired('space-1', 'owner', true)],
    ['in a space shared with the reader', NOTE, false, () => paired('space-1', 'read')],
    ['one file shared with the reader', document(null, false, 'item-1'), false, () => undefined],
    ['the reader’s own, with markup put in', document('/elsewhere/loose.md', true), false, () => undefined],
    [
      'what a guest sees, whom a link let in',
      LOOSE,
      false,
      () => {
        account.user = null
        account.heardGuest({ id: 'g1', name: 'Someone' })
      },
    ],
  ])('%s is trusted with its HTML: %s', async (_what, note, trusted, arrange) => {
    arrange()
    const found = trustsHtmlIn(note)
    await account.signOut()
    expect(found).toBe(trusted)
  })
  test('is the space, for a note of the reader’s own shared on its own', () => {
    world.mirrors = { Notes: 'space-1' }
    world.notes = { 'Notes/plan.md': 'n1', 'Notes/other.md': 'n2' }
    account.spaces = [remote('space-1', 'owner', false, ['n1'])]
    Object.assign(account, { listed: true })
    expect(trustsHtmlIn(document('Notes/plan.md'))).toBe(false)
    expect(trustsHtmlAt('Notes/plan.md')).toBe(false)
    expect(reachedByOthers('Notes/plan.md')).toBe(true)
    expect(reachedByOthers('Notes/other.md')).toBe(false)
  })
  test('is the space, for a paired space of the reader’s own before the listing is in', () => {
    world.mirrors = { Notes: 'space-1' }
    world.kept = { Notes: 'owner' }
    expect(roleOf('Notes')).toBe('owner')
    expect(trustsHtmlIn(document('Notes/plan.md'))).toBe(false)
    expect(trustsHtmlAt('Notes/plan.md')).toBe(false)
    expect(reachedByOthers('Notes/plan.md')).toBe(true)
    account.spaces = [remote('space-1', 'owner')]
    Object.assign(account, { listed: true })
    expect(reachedByOthers('Notes/plan.md')).toBe(false)
  })
})
describe('a space somebody has left', () => {
  test('stays reached by others, as the account says it once was', () => {
    world.mirrors = { Home: 'space-1' }
    account.spaces = [{ ...remote('space-1', 'owner'), onceShared: true }]
    Object.assign(account, { listed: true })
    expect(isShared('Home')).toBe(false)
    expect(reachedByOthers('Home/evil.md')).toBe(true)
    expect(reachedAs('Home/evil.md')).toBe('space')
    expect(reachedByOthersIn('Home')).toBe(true)
    expect(trustsHtmlAt('Home/evil.md')).toBe(false)
  })
  test('and a note handed back stays reached, the one beside it does not', () => {
    world.mirrors = { Home: 'space-1' }
    world.notes = { 'Home/shared.md': 'n1', 'Home/other.md': 'n2' }
    account.spaces = [{ ...remote('space-1', 'owner'), onceSharedItems: ['n1'] }]
    Object.assign(account, { listed: true })
    expect(isSharedItem('Home/shared.md')).toBe(false)
    expect(reachedByOthers('Home/shared.md')).toBe(true)
    expect(reachedAs('Home/shared.md')).toBe('note')
    expect(reachedByOthers('Home/other.md')).toBe(false)
    expect(reachedByOthersIn('Home')).toBe(true)
  })
  test('and so does what lies in a folder that went with it, also taken out of it or before anything is synced', async () => {
    world.mirrors = { Home: 'space-1' }
    world.notes = { 'Home/Team': 'f1', 'Home/Team/deep': 'f2', 'Home/Team/deep/below.md': 'n1', 'Home/other.md': 'n2' }
    account.spaces = [{ ...remote('space-1', 'owner'), onceSharedFolders: ['f1'] }]
    await account.loadSpaces()
    expect(reachedAs('Home/Team/deep/below.md')).toBe('note')
    expect(reachedAs('Home/Team/new.md')).toBe('note')
    expect(trustsHtmlAt('Home/other.md')).toBe(true)
    world.notes = { 'Home/Team': 'f1', 'Home/below.md': 'n1' }
    await workspace.fileOps.tell({
      op: 'moved',
      kind: 'file',
      root: 'Home',
      from: 'Home/Team/deep/below.md',
      to: 'Home/below.md',
    })
    expect(reachedAs('Home/below.md')).toBe('note')
    rolesOnDevice({})
    expect(reachedAs('Home/below.md')).toBe(null)
    rolesOnDevice({ Home: { role: 'owner', shared: false, once: false, items: [], left: ['n1'] } })
    expect(reachedAs('Home/below.md')).toBe('note')
    rolesOnDevice({})
    world.notes = { 'Home/Crew/deep/below.md': 'n1' }
    expect(reachedAs('Home/Crew/deep/below.md')).toBe('note')
    expect(reachedAs('Home/unknown.md')).toBe('note')
    const own = { op: 'moved', kind: 'file', root: 'Home', from: 'Home/a/own.md', to: 'Home/own.md' } as const
    rolesOnDevice({ Home: { role: 'owner', shared: false, once: false, items: [], left: ['f8'] } })
    for (const known of [{}, { 'Home/a': 'f8' }]) {
      world.notes = { ...known, 'Home/own.md': 'n8' }
      await workspace.fileOps.tell(own)
      expect(reachedAs('Home/own.md')).toBe(null)
    }
    rolesOnDevice({})
    world.notes = { 'Home/Team': 'f1', 'Home/new/deep': 'f2', 'Home/new/deep/below.md': 'n1', 'Home/other.md': 'n2' }
    const to = 'Home/new/deep'
    await workspace.fileOps.tell({ op: 'moved', kind: 'folder', root: 'Home', from: 'Home/Team/deep', to })
    expect(trustsHtmlAt('Home/new/deep/below.md')).toBe(false)
    Object.assign(world.notes, { 'Home/new': 'f3', 'Home/new/deep/own.md': 'n3' })
    expect(trustsHtmlAt('Home/new/deep/own.md')).toBe(true)
    await account.loadSpaces()
    expect(trustsHtmlAt('Home/new/deep/below.md')).toBe(false)
    expect(trustsHtmlAt('Home/other.md')).toBe(true)
    const { mirrors, notes } = world
    const { spaces } = account
    Object.assign(world, { mirrors: {}, notes: {}, locals: ['Home'] })
    Object.assign(account, { spaces: [], listed: false })
    expect(trustsHtmlAt('Home/new/deep/below.md')).toBe(false)
    Object.assign(world, { mirrors, notes, locals: [] })
    Object.assign(account, { spaces, listed: true })
    await trustAgain(local('Home'))
    expect(trustsHtmlAt('Home/new/deep/below.md')).toBe(true)
  })
  test('and an account or a record that names no folders is believed as before', async () => {
    world.mirrors = { Home: 'space-1' }
    world.notes = { 'Home/Team': 'f1', 'Home/Team/Team.md': 'n1', 'Home/other.md': 'n2' }
    rolesOnDevice({ Home: { role: 'owner', shared: false, items: ['n1'], once: false, onceItems: ['n1'] } })
    const reach = () => ['Home/Team/Team.md', 'Home/other.md'].map(reachedAs)
    expect(reach()).toEqual(['note', null])
    account.spaces = [{ ...remote('space-1', 'owner'), onceSharedItems: ['n1'] }]
    await account.loadSpaces()
    expect(reach()).toEqual(['note', null])
    account.spaces = [{ ...remote('space-1', 'owner'), onceShared: true }]
    await account.loadSpaces()
    expect(reach()).toEqual(['space', 'space'])
  })
  test('is what the account last said, also before it is heard again and for a folder that is no longer paired', async () => {
    world.mirrors = { Home: 'space-1' }
    rolesOnDevice({ Home: { role: 'owner', shared: true, items: [] } })
    expect(reachedByOthers('Home/evil.md')).toBe(true)
    account.spaces = [{ ...remote('space-1', 'owner'), onceShared: true }]
    await account.loadSpaces()
    account.spaces = []
    Object.assign(account, { listed: false })
    expect(reachedByOthers('Home/evil.md')).toBe(true)
    account.spaces = [remote('space-1', 'owner')]
    await account.loadSpaces()
    world.mirrors = {}
    world.locals = ['Home']
    expect(reachedByOthers('Home/evil.md')).toBe(false)
  })
  test('is the reader’s own again once its owner says so, here and on the account', async () => {
    world.mirrors = { Home: 'space-1' }
    account.spaces = [remote('space-1', 'owner', true)]
    await account.loadSpaces()
    account.spaces = [{ ...remote('space-1', 'owner'), onceShared: true }]
    await account.loadSpaces()
    const space = local('Home')
    expect(canTrustAgain(space)).toBe(true)
    await trustAgain(space)
    expect(world.asked).toContain('trust space-1')
    expect(reachedByOthers('Home/evil.md')).toBe(false)
    expect(canTrustAgain(space)).toBe(false)
    await account.loadSpaces()
    expect(reachedByOthers('Home/evil.md')).toBe(false)
    account.spaces = []
    Object.assign(account, { listed: false })
    world.mirrors = {}
    world.locals = ['Home']
    expect(reachedByOthers('Home/evil.md')).toBe(false)
  })
  test('is not offered to be trusted while somebody is still in it, or for somebody else’s', () => {
    world.mirrors = { Home: 'space-1', Theirs: 'space-2', Solo: 'space-3' }
    account.spaces = [
      { ...remote('space-1', 'owner', true), onceShared: true },
      remote('space-2', 'write', true),
      remote('space-3', 'owner'),
    ]
    Object.assign(account, { listed: true })
    expect(canTrustAgain(local('Home'))).toBe(false)
    expect(canTrustAgain(local('Theirs'))).toBe(false)
    expect(canTrustAgain(local('Solo'))).toBe(false)
  })
})
describe('what others could write, once it lies elsewhere', () => {
  const moves = (
    from: string,
    to: string,
    root: string | null,
    into: string | null,
    kind: 'file' | 'folder' = 'file',
  ) => workspace.fileOps.tell({ op: 'moved', kind, from, to, root, into })
  function twoSpaces(home: Partial<RemoteSpace>): void {
    world.mirrors = { Home: 'space-1', Work: 'space-2' }
    world.locals = ['Disk']
    account.spaces = [{ ...remote('space-1', 'owner'), ...home }, remote('space-2', 'owner')]
    Object.assign(account, { listed: true })
  }
  test('stays reached by others in another space, one never synced and none, and in the trash and back', async () => {
    twoSpaces({ onceShared: true })
    await moves('Home/a.md', 'Work/a.md', 'Home', 'Work')
    expect([reachedAs('Work/a.md'), reachedAs('Work/own.md'), reachedByOthersIn('Work')]).toEqual(['note', null, true])
    await moves('Work/a.md', 'Disk/In/a.md', 'Work', 'Disk')
    expect([reachedAs('Work/a.md'), reachedAs('Disk/In/a.md')]).toEqual([null, 'note'])
    await moves('Disk/In', 'Disk/Out', 'Disk', 'Disk', 'folder')
    expect([reachedAs('Disk/In/a.md'), trustsHtmlAt('Disk/Out/a.md')]).toEqual([null, false])
    const folder = { kind: 'folder', path: 'Disk/Out', root: 'Disk', back: 'b1' } as const
    await workspace.fileOps.tell({ op: 'removed', ...folder })
    expect(reachedAs('Disk/Out/a.md')).toBe(null)
    await workspace.fileOps.tell({ op: 'created', ...folder })
    expect(reachedAs('Disk/Out/a.md')).toBe('note')
    await moves('Disk/Out/a.md', 'Loose/a.md', 'Disk', null)
    expect([reachedAs('Disk/Out/a.md'), reachedAs('Loose/a.md')]).toEqual([null, 'note'])
    await workspace.fileOps.tell({ op: 'removed', kind: 'file', path: 'Loose/a.md', root: null })
    expect(reachedAs('Loose/a.md')).toBe(null)
  })
  test('is told apart from the reader’s own words that go with it', async () => {
    twoSpaces({ onceSharedItems: ['n1'], onceSharedFolders: ['f1'] })
    world.notes = { 'Home/Trip': 'f0', 'Home/Trip/Team': 'f1', 'Home/Trip/note.md': 'n1', 'Home/Trip/own.md': 'n2' }
    await moves('Home/Trip', 'Work/Trip', 'Home', 'Work', 'folder')
    const there = ['note.md', 'own.md', 'Team/below.md'].map((one) => reachedAs(`Work/Trip/${one}`))
    expect(there).toEqual(['note', null, 'note'])
    await moves('Home/Trip/own.md', 'Work/own.md', 'Home', 'Work')
    expect(reachedAs('Work/own.md')).toBe(null)
    world.notes = {}
    await moves('Home/unknown.md', 'Work/unknown.md', 'Home', 'Work')
    expect(reachedAs('Work/unknown.md')).toBe('note')
  })
  test('and a copy of it is no more the reader’s own', () => {
    twoSpaces({ onceSharedItems: ['n1'] })
    world.notes = { 'Home/note.md': 'n1', 'Home/own.md': 'n2' }
    othersWords.copied('Home/note.md', 'Home/note 2.md')
    othersWords.copied('Home/own.md', 'Home/own 2.md')
    othersWords.copied('Home/note 2.md', 'Work/note.md')
    Object.assign(world.notes, { 'Home/note 2.md': 'n3', 'Home/own 2.md': 'n4' })
    expect(['Home/note 2.md', 'Home/own 2.md', 'Work/note.md'].map(reachedAs)).toEqual(['note', null, 'note'])
  })
  test('and a copy that stays in a space others reach as a whole needs no mark of its own', () => {
    twoSpaces({ onceShared: true })
    othersWords.copied('Home/note.md', 'Home/note 2.md')
    expect([reachedAs('Home/note 2.md'), storage.getItem('orden:words-carried')]).toEqual(['space', null])
  })
  test('is known where only this device saw it leave the folder, and where sync knows the new place already', async () => {
    twoSpaces({ onceSharedItems: ['n1', 'n2'] })
    rolesOnDevice({ Home: { role: 'owner', shared: false, once: false, items: [], left: ['n3'] } })
    world.notes = { 'Home/left.md': 'n3', 'Work/note.md': 'n1', 'Work/Trip/note.md': 'n2', 'Home/own.md': 'n4' }
    await moves('Home/left.md', 'Work/left.md', 'Home', 'Work')
    expect(reachedAs('Work/left.md')).toBe('note')
    rolesOnDevice({ Home: { role: 'owner', shared: false, once: false, items: [], onceItems: ['n1', 'n2'] } })
    await moves('Home/note.md', 'Work/note.md', 'Home', 'Work')
    await moves('Home/Trip', 'Work/Trip', 'Home', 'Work', 'folder')
    const there = ['Work/note.md', 'Work/Trip/note.md', 'Work/Trip/own.md'].map(reachedAs)
    expect(there).toEqual(['note', 'note', null])
    world.notes = { 'Work/own.md': 'n4' }
    await moves('Home/own.md', 'Work/own.md', 'Home', 'Work')
    expect(reachedAs('Work/own.md')).toBe(null)
  })
  test('comes back with a space others could reach, out of the trash', async () => {
    twoSpaces({ onceShared: true })
    await account.loadSpaces()
    await workspace.fileOps.tell({ op: 'removed', kind: 'space', path: 'Home', root: null, back: 'b9' })
    world.mirrors = { Work: 'space-2' }
    world.locals = ['Home']
    account.spaces = [remote('space-2', 'owner')]
    expect(reachedAs('Home/a.md')).toBe(null)
    protection.spaceMoved('b9', 'Home')
    expect(reachedAs('Home/a.md')).toBe('note')
  })
  test('is the reader’s own again once its owner says so, in that space alone, but for what comes meanwhile', async () => {
    twoSpaces({ onceShared: true })
    await moves('Home/a.md', 'Work/a.md', 'Home', 'Work')
    await moves('Home/b.md', 'Disk/b.md', 'Home', 'Disk')
    expect(canTrustAgain(local('Work'))).toBe(true)
    const trusting = trustAgain(local('Work'))
    const coming = moves('Home/c.md', 'Work/c.md', 'Home', 'Work')
    await Promise.all([trusting, coming])
    expect(['Work/a.md', 'Disk/b.md', 'Work/c.md'].map(reachedAs)).toEqual([null, 'note', 'note'])
  })
})
test('nobody may open the Share sheet while signed out', () => {
  account.token = null
  account.user = null
  world.mirrors = { Notes: 'space-1' }
  account.spaces = [remote('space-1', 'owner')]
  expect(canShare(local('Notes'))).toBe(false)
})
describe('the Share sheet', () => {
  beforeEach(async () => {
    world.mirrors = { Notes: 'space-1' }
    account.spaces = [remote('space-1', 'owner')]
    await share.look(local('Notes'))
    world.asked = []
  })
  test('asks nothing about a folder the account has never seen', async () => {
    world.mirrors = {}
    await share.look(local('Elsewhere'))
    expect(world.asked).toEqual([])
  })
  test('asks nothing when the address is empty', async () => {
    share.email = '   '
    await share.invite()
    expect(world.asked).toEqual([])
  })
  test('invites everybody in the field, in the order they were typed, at the role beside it', async () => {
    share.email = '  Ada@example.com , bob@example.com grace@example.com '
    share.role = 'read'
    await share.invite()
    expect(world.asked).toEqual([
      'invite Ada@example.com as read to space-1',
      'invite bob@example.com as read to space-1',
      'invite grace@example.com as read to space-1',
    ])
    expect(share.email).toBe('')
  })
  test('keeps whatever has not gone in when one of them is refused', async () => {
    share.email = 'ada@example.com, bob@example.com, grace@example.com'
    world.refuse = 'that is as many people as one space holds'
    await share.invite()
    expect(world.asked).toEqual(['invite ada@example.com as write to space-1'])
    expect(share.error).toBe('that is as many people as one space holds')
    expect(share.email).toBe('ada@example.com, bob@example.com, grace@example.com')
  })
  test('keeps an address the server could not invite for want of the space, and says so', async () => {
    share.email = 'ada@example.com, bob@example.com'
    world.refuse = 'no such note'
    world.refuseStatus = 404
    const inviting = share.invite()
    world.refuse = null
    await inviting
    expect(world.asked).toEqual(['invite ada@example.com as write to space-1', 'read space-1'])
    expect(share.email).toBe('ada@example.com, bob@example.com')
    expect(share.error).toBe('no such note')
  })
  test('says what went wrong when the space is gone and cannot be read again either', async () => {
    share.email = 'ada@example.com'
    world.refuse = 'no such space'
    world.refuseStatus = 404
    await share.invite()
    expect(share.email).toBe('ada@example.com')
    expect(share.error).toBe('no such space')
  })
  test('refuses the whole field when one address in it is not one', async () => {
    share.email = 'ada@example.com, nonsense'
    await share.invite()
    expect(world.asked).toEqual([])
    expect(share.wrongAddress).toBe(true)
    expect(share.error).toBeNull()
    expect(share.email).toBe('ada@example.com, nonsense')
  })
  test('a change whose answer is lost is asked for again, and only its own answer makes it done (lxorb/orden-issues#2946)', async () => {
    await share.look(local('Notes'))
    world.asked = []
    share.email = 'ada@example.com'
    world.refuse = 'could not reach the server - try again'
    world.refuseStatus = 502
    world.sharing = { ...world.sharing, members: [member('bob@example.com')] }
    await share.invite()
    expect(world.asked).toEqual(Array(2).fill('invite ada@example.com as write to space-1'))
    expect(share.error).toBe('could not reach the server - try again')
    expect(share.email).toBe('ada@example.com')
    const arrived = share.invite()
    world.refuse = null
    await arrived
    expect(share.error).toBeNull()
    expect(share.email).toBe('')
  })
  test('says what went wrong and keeps showing what it had', async () => {
    world.sharing.members = [{ ...member('ada@example.com', 'read'), pending: false }]
    await share.setRole(member('ada@example.com'), 'read')
    world.refuse = 'only the owner can do that'
    expect(await share.remove(member('ada@example.com'))).toBe(false)
    expect(share.error).toBe('only the owner can do that')
    expect(share.who?.members).toHaveLength(1)
  })
  test('takes one change at a time, and says which row it is about', async () => {
    world.sharing.members = [member('ada@example.com')]
    await share.look(local('Notes'))
    expect(share.busy).toBe(false)
    const removing = share.remove(member('ada@example.com'))
    expect(share.busy).toBe(true)
    expect(share.waiting('person:ada@example.com')).toBe(true)
    expect(share.waiting('person:bob@example.com')).toBe(false)
    expect(await share.remove(member('ada@example.com'))).toBe(false)
    await removing
    expect(share.busy).toBe(false)
    expect(world.asked.filter((one) => one.startsWith('put out'))).toEqual(['put out members ada@example.com'])
  })
  test('reads the list again rather than complaining when they are already out', async () => {
    world.sharing.members = [member('ada@example.com')]
    await share.look(local('Notes'))
    world.refuse = 'nobody by that address'
    world.refuseStatus = 404
    const done = share.setRole(member('ada@example.com'), 'read')
    world.refuse = null
    world.sharing.members = []
    expect(await done).toBe(true)
    expect(share.error).toBeNull()
    expect(share.who?.members).toEqual([])
  })
})
describe('who manages a space', () => {
  beforeEach(() => {
    world.mirrors = { Notes: 'space-1' }
    world.notes = { 'Notes/plan.md': 'note-1' }
  })
  test.each<[string, Partial<RemoteSpace>, boolean]>([
    ['the owner', { role: 'owner' }, true],
    ['an admin', { role: 'write', admin: true }, true],
    ['nobody who only writes', { role: 'write', admin: false }, false],
    ['nobody who only reads', { role: 'read' }, false],
    ['nobody on a server that says nothing of admins', { role: 'write' }, false],
  ])('%s, who then may share it', (_who, seat, manages) => {
    account.spaces = [{ ...remote('space-1', 'write', true), ...seat }]
    expect([managesSpace('Notes'), canShare(local('Notes'))]).toEqual([manages, manages])
  })
  test('the reader, for a folder that never reached the account, though nothing in it can be shared yet', () => {
    expect(managesSpace('Elsewhere')).toBe(true)
    expect(canShare(local('Elsewhere'))).toBe(false)
  })
  test('makes somebody an admin, and asks again whoever has not answered, an admin or not', async () => {
    account.spaces = [remote('space-1', 'owner')]
    await share.look(local('Notes'))
    world.asked = []
    await share.setRole(member('ada@example.com'), 'admin')
    await share.resend({ email: 'bob@example.com', guest: null, role: 'write', admin: true })
    await share.resend({ email: 'cy@example.com', guest: null, role: 'read' })
    share.email = 'grace@example.com'
    share.role = 'admin'
    await share.invite()
    expect(world.asked).toEqual([
      'members ada@example.com is now admin in space-1',
      'invite bob@example.com as admin to space-1',
      'invite cy@example.com as read to space-1',
      'invite grace@example.com as admin to space-1',
    ])
  })
  test('makes no guest an admin, nor anybody on the sheet about one file', async () => {
    account.spaces = [remote('space-1', 'owner')]
    await share.look(local('Notes'))
    world.asked = []
    expect(await share.setRole(guest('g1', 'Windows wren'), 'admin')).toBe(false)
    await share.look(local('Notes'), 'Notes/plan.md')
    world.asked = []
    expect(await share.setRole(member('ada@example.com'), 'admin')).toBe(false)
    share.email = 'grace@example.com'
    share.role = 'admin'
    await share.invite()
    expect(world.asked).toEqual(['invite grace@example.com as write to space-1 about note-1'])
  })
  test('reads who is in the space for Settings without opening the sheet', async () => {
    account.spaces = [remote('space-1', 'owner')]
    world.sharing.members = [member('ada@example.com')]
    await members.look(local('Notes'))
    expect(share.who).toBeNull()
    expect(members.who?.members).toEqual([member('ada@example.com')])
    await members.setRole(member('ada@example.com'), 'read')
    expect(world.asked).toContain('members ada@example.com is now read in space-1')
  })
})
describe('the people of a space read for one account', () => {
  test('are gone once the account goes, and an answer still on its way for it is dropped', async () => {
    world.mirrors = { Notes: 'space-1' }
    account.spaces = [remote('space-1', 'owner')]
    world.sharing.members = [member('ada@example.com')]
    await share.look(local('Notes'))
    share.email = 'bob@example.com'
    world.holding = true
    const looking = members.look(local('Notes'))
    await account.signOut()
    await land()
    await looking
    expect(share.who).toBeNull()
    expect(share.email).toBe('')
    expect(members.who).toBeNull()
  })
})
describe('the places in a shared space', () => {
  beforeEach(() => {
    world.mirrors = { Notes: 'space-1' }
    world.notes = { 'Notes/plan.md': 'note-1' }
    account.spaces = [remote('space-1', 'owner')]
  })
  test('once all taken, leave the space full and nobody is invited', async () => {
    world.sharing.seats = { used: 10, most: 10 }
    await share.look(local('Notes'))
    world.asked = []
    share.email = 'ada@example.com'
    await share.invite()
    expect(share.full).toBe(true)
    expect(world.asked).toEqual([])
    expect(share.email).toBe('ada@example.com')
  })
  test('stop the invitations the moment the last one is taken', async () => {
    world.sharing.seats = { used: 9, most: 10 }
    await share.look(local('Notes'))
    world.asked = []
    world.sharing = { ...world.sharing, seats: { used: 10, most: 10 } }
    share.email = 'ada@example.com, bob@example.com'
    expect(share.full).toBe(false)
    await share.invite()
    expect(share.seats).toEqual({ used: 10, most: 10 })
    expect(world.asked).toEqual(['invite ada@example.com as write to space-1'])
    expect(share.email).toBe('bob@example.com')
  })
  test('are not counted by a server that says nothing of them', async () => {
    await share.look(local('Notes'))
    world.asked = []
    expect(share.seats).toBeNull()
    expect(share.full).toBe(false)
    share.email = 'ada@example.com'
    await share.invite()
    expect(world.asked).toEqual(['invite ada@example.com as write to space-1'])
  })
  test('are not counted on the sheet about one file', async () => {
    world.sharingOf['note-1'] = { ...world.sharing, seats: { used: 10, most: 10 } }
    await share.look(local('Notes'), 'Notes/plan.md')
    world.asked = []
    expect(share.seats).toBeNull()
    share.email = 'ada@example.com'
    await share.invite()
    expect(world.asked).toEqual(['invite ada@example.com as write to space-1 about note-1'])
  })
})
describe('the sheet about one file', () => {
  beforeEach(() => {
    world.mirrors = { Notes: 'space-1' }
    world.notes = { 'Notes/plan.md': 'note-1' }
    account.spaces = [remote('space-1', 'owner')]
  })
  test('asks about the file, and says which file it is about', async () => {
    await share.look(local('Notes'), 'Notes/plan.md')
    expect(share.item).toBe('note-1')
    expect(world.asked).toEqual(['read space-1 about note-1'])
  })
  test('carries the file through every control on it', async () => {
    await share.look(local('Notes'), 'Notes/plan.md')
    world.asked = []
    share.email = 'ada@example.com'
    await share.invite()
    await share.setRole(member('ada@example.com'), 'read')
    await share.remove(member('ada@example.com'))
    await share.setRole(guest('g1', 'Ada'), 'read')
    await share.remove(guest('g1', 'Ada'))
    await share.accept(guest('g1', 'Ada'))
    await share.decline(guest('g1', 'Ada'))
    await share.accept(member('bob@example.com'))
    await share.decline(member('bob@example.com'))
    await share.setLink('read', 'approval')
    expect(world.asked).toEqual([
      'invite ada@example.com as write to space-1 about note-1',
      'members ada@example.com is now read in space-1 about note-1',
      'put out members ada@example.com about note-1',
      'guests g1 is now read in space-1 about note-1',
      'put out guests g1 about note-1',
      'let in guests g1 about note-1',
      'put out guests g1 about note-1',
      'let in requests bob@example.com about note-1',
      'put out requests bob@example.com about note-1',
      'link read approval about note-1',
    ])
  })
  test('opens on nothing at all where the file never reached the account', async () => {
    world.notes = {}
    await share.look(local('Notes'), 'Notes/plan.md')
    expect(world.asked).toEqual([])
  })
})
describe('a sheet opened on another file while the first is still being read', () => {
  const PLAN = 'Notes/plan.md'
  const DIARY = 'Notes/diary.md'
  const shareOf = (email: string, url: string): Who => ({
    owner: { email: 'owner@example.com', name: 'Emil' },
    members: [member(email)],
    requests: [],
    link: { url, role: 'read', mode: 'open' },
  })
  const twoSheets = () => {
    const first = share.look(local('Notes'), PLAN)
    const second = share.look(local('Notes'), DIARY)
    return Promise.all([first, second])
  }
  beforeEach(() => {
    world.mirrors = { Notes: 'space-1' }
    world.notes = { [PLAN]: 'note-1', [DIARY]: 'note-2' }
    account.spaces = [remote('space-1', 'owner')]
    world.sharingOf = {
      'note-1': shareOf('ada@example.com', 'https://orden.test/plan'),
      'note-2': shareOf('bob@example.com', 'https://orden.test/diary'),
    }
    world.holding = true
  })
  test('shows the people and the link of that file, and changes that file, even when the first answer lands last', async () => {
    const both = twoSheets()
    await land(1, 0)
    await both
    expect(share.item).toBe('note-2')
    expect(share.who?.members.map((one) => one.email)).toEqual(['bob@example.com'])
    expect(share.who?.link?.url).toBe('https://orden.test/diary')
    world.holding = false
    world.asked = []
    await share.remove(member('bob@example.com'))
    expect(world.asked).toEqual(['put out members bob@example.com about note-2'])
  })
  test('and the first answer landing leaves the sheet waiting on its own', async () => {
    const both = twoSheets()
    await land(0)
    expect(share.who).toBeNull()
    expect(share.waiting('sheet')).toBe(true)
    await land()
    await both
    expect(share.who?.members.map((one) => one.email)).toEqual(['bob@example.com'])
  })
  test('is read again while it is open, but an answer asked for before a change is dropped', async () => {
    world.holding = false
    await share.look(local('Notes'), PLAN)
    world.sharingOf['note-1'] = shareOf('cy@example.com', 'https://orden.test/plan')
    await share.lookAgain()
    expect(share.who?.members.map((one) => one.email)).toEqual(['cy@example.com'])
    world.holding = true
    const again = share.lookAgain()
    world.holding = false
    await share.remove(member('cy@example.com'))
    const left = share.who
    await land()
    await again
    expect(share.who).toBe(left)
  })
  test('and a list read again after a change had already happened is dropped as well', async () => {
    world.holding = false
    await share.look(local('Notes'), PLAN)
    world.holding = true
    world.refuse = 'nobody by that address'
    world.refuseStatus = 404
    const removing = share.remove(member('ada@example.com'))
    world.refuse = null
    await land()
    const second = share.look(local('Notes'), DIARY)
    await land()
    await Promise.all([removing, second])
    expect(share.item).toBe('note-2')
    expect(share.who?.members.map((one) => one.email)).toEqual(['bob@example.com'])
  })
})
describe('whether a file can be shared from here', () => {
  beforeEach(() => {
    world.mirrors = { Notes: 'space-1', Theirs: 'space-2' }
    world.notes = { 'Notes/plan.md': 'note-1', 'Theirs/plan.md': 'note-2' }
    account.spaces = [remote('space-1', 'owner'), remote('space-2', 'write')]
  })
  test.each([
    ['yes, in the reader’s own space', 'Notes/plan.md', false, true],
    ['no, in a space somebody else owns', 'Theirs/plan.md', false, false],
    ['yes, in a space the reader is an admin of', 'Theirs/plan.md', true, true],
    ['no, for a file the account was never handed', 'Notes/fresh.md', false, false],
    ['no, for a file in no space', '/elsewhere/loose.md', false, false],
    ['no, for nothing', null, false, false],
  ] as const)('%s', (_what, path, admin, may) => {
    account.spaces = [remote('space-1', 'owner'), { ...remote('space-2', 'write', true), admin }]
    expect(canShareItem(path)).toBe(may)
  })
  test('never, for a web page, whose site profile stays with the one who made it (#2475)', async () => {
    world.notes = { ...world.notes, 'Notes/Docs.url': 'note-3', 'Notes/Mail.URL': 'note-4' }
    expect(canShareItem('Notes/Docs.url')).toBe(false)
    expect(canShareItem('Notes/Mail.URL')).toBe(false)
    expect(canShareItem('Notes/plan.md')).toBe(true)
    const was = share.item
    await shareThisFile('Notes/Docs.url')
    expect(share.item).toBe(was)
  })
})
describe('the files other people shared with you', () => {
  test('an answer about them never puts an older one back', async () => {
    const [one, two] = [sharedFile('n1', 'Plans/meeting.md', 'Ada'), sharedFile('n2', 'Plans/next.md', 'Ada')]
    Object.assign(world, { shared: [one], holding: true })
    const older = sharedWithYou.load()
    Object.assign(world, { shared: [one, two], holding: false })
    await sharedWithYou.load()
    await land()
    await older
    expect(sharedWithYou.items).toEqual([one, two])
  })
  test('arrive grouped under whoever shared them, in the order they came', async () => {
    world.shared = [
      sharedFile('n1', 'Plans/meeting.md', 'Ada'),
      sharedFile('n2', 'Plans/next.md', 'Ada'),
      sharedFile('n3', 'Work/board.canvas', 'Grace'),
    ]
    await sharedWithYou.load()
    expect(sharedWithYou.byOwner.map((one) => one.owner)).toEqual(['Ada', 'Grace'])
    expect(sharedWithYou.byOwner[0]?.items.map((one) => one.name)).toEqual(['meeting', 'next'])
    expect(sharedWithYou.byOwner[1]?.items.map((one) => one.name)).toEqual(['board.canvas'])
  })
  test('open in a tab whose words came down once, and a canvas as a canvas', async () => {
    world.shared = [sharedFile('n1', 'Plans/meeting.md', 'Ada'), sharedFile('n3', 'Work/b.canvas', 'Ada')]
    world.words = { n1: '# the meeting', n3: '{}' }
    await sharedWithYou.load()
    await sharedWithYou.open(world.shared[0]!)
    await sharedWithYou.open(world.shared[1]!)
    expect(world.opened).toEqual([
      { id: 'n1', name: 'meeting', path: 'Plans/meeting.md', text: '# the meeting' },
      { id: 'n3', name: 'b.canvas', path: 'Work/b.canvas', text: '{}' },
    ])
  })
  test('and one already open is brought forward rather than read again', async () => {
    world.shared = [sharedFile('n1', 'Plans/meeting.md', 'Ada')]
    world.words = { n1: '# the meeting' }
    world.showing = ['n1']
    await sharedWithYou.load()
    world.asked = []
    await sharedWithYou.open(world.shared[0]!)
    expect(world.asked).toEqual([])
    expect(world.opened).toHaveLength(1)
  })
  test('stop being listed once they are taken back, and their tabs close', async () => {
    reading('n1', 'sub', 'n2')
    world.shared = [sharedFile('n1', 'Plans/meeting.md', 'Ada'), sharedFile('n2', 'next.md', 'Ada')]
    world.trees = { n1: treeWith('n1', 'sub'), n2: treeWith('n2') }
    await sharedWithYou.load()
    await settle()
    expect(world.closed).toEqual([])
    world.shared = world.shared.slice(1)
    await sharedWithYou.load()
    await settle()
    expect(sharedWithYou.items.map((one) => one.id)).toEqual(['n2'])
    expect(world.closed).toEqual(['n1', 'sub'])
  })
  test('and none closes while the notes below a shared one could not be read', async () => {
    reading('n1', 'sub')
    world.shared = [sharedFile('n1', 'Plans/meeting.md', 'Ada')]
    await sharedWithYou.load()
    await settle()
    expect(world.closed).toEqual([])
  })
  test('and can be handed back from the row, which closes its tabs at once', async () => {
    world.shared = [sharedFile('n1', 'Plans/meeting.md', 'Ada')]
    world.trees = { n1: treeWith('n1', 'sub') }
    await sharedWithYou.load()
    await settle()
    await sharedWithYou.leave(world.shared[0]!)
    expect(sharedWithYou.items).toEqual([])
    expect(world.closed).toEqual(['n1', 'sub'])
    expect(world.asked).toContain('leave n1')
  })
  test('and what the server did not answer is said, and nothing looks done that is not', async () => {
    const said: string[] = []
    const away = providePort('shell.notice', { say: (words: string) => said.push(words) })
    world.shared = [sharedFile('n1', 'Plans/meeting.md', 'Ada')]
    world.trees = { n1: treeWith('n1', 'sub') }
    await sharedWithYou.load()
    await settle()
    const [item] = world.shared
    const file = { id: 'f1', path: 'menu.pdf', title: 'menu.pdf', kind: 'file' as const, updatedAt: 1 }
    const keep = () => Promise.resolve()
    world.offline = true
    await sharedWithYou.leave(item!)
    expect(sharedWithYou.items.map((one) => one.id)).toEqual(['n1'])
    expect(world.closed).toEqual([])
    await sharedWithYou.open(item!)
    await sharedWithYou.openBelow(item!, file, keep)
    world.offline = false
    await sharedWithYou.open(item!)
    await sharedWithYou.openBelow(item!, file, keep)
    away()
    expect(said).toEqual([
      'meeting could not be removed from your list',
      'That note could not be opened',
      'That file could not be read',
      'No access',
      'No access',
    ])
  })
  test('and a first listing that did not come is asked for again', async () => {
    vi.useFakeTimers()
    try {
      world.shared = [sharedFile('n1', 'Plans/meeting.md', 'Ada')]
      world.offline = true
      await sharedWithYou.load()
      expect(sharedWithYou.items).toEqual([])
      world.offline = false
      await elapse(15_000)
      expect(sharedWithYou.items).toHaveLength(1)
    } finally {
      world.offline = false
      sharedWithYou.stop()
      vi.useRealTimers()
    }
  })
  test('and a listing that could not be read leaves the last one standing', async () => {
    world.shared = [sharedFile('n1', 'Plans/meeting.md', 'Ada')]
    await sharedWithYou.load()
    world.refuse = 'could not reach the server'
    await sharedWithYou.load()
    expect(sharedWithYou.items).toHaveLength(1)
    expect(world.closed).toEqual([])
  })
  test('are not listed again while the phone has the app in the background, and once when it is back', async () => {
    vi.useFakeTimers()
    try {
      world.shared = [sharedFile('n1', 'Plans/meeting.md', 'Ada')]
      await sharedWithYou.load()
      const listed = vi.spyOn(sharedWithYou, 'load')
      goesAway()
      await elapse(60 * 60_000)
      expect(listed).not.toHaveBeenCalled()
      comesBack()
      expect(listed).toHaveBeenCalledOnce()
      listed.mockRestore()
    } finally {
      sharedWithYou.stop()
      vi.useRealTimers()
    }
  })
  test('and one handed back while a listing was in the air stays gone', async () => {
    world.shared = [sharedFile('n1', 'Plans/meeting.md', 'Ada'), sharedFile('n2', 'Plans/next.md', 'Ada')]
    await sharedWithYou.load()
    world.holding = true
    const listing = sharedWithYou.load()
    world.holding = false
    await sharedWithYou.leave(world.shared[0]!)
    await land()
    await listing
    expect(sharedWithYou.items.map((one) => one.id)).toEqual(['n2'])
  })
})
describe('a shared note with subnotes', () => {
  const tree = (rootId: string, notes: [string, string][]): SharedTree => ({
    root: { id: rootId, path: notes[0]?.[1] ?? '' },
    notes: notes.map(([id, path]) => ({
      id,
      path,
      title: path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, ''),
      kind: 'note',
      updatedAt: 1,
    })),
  })
  test('arrives as one tree under its root, and a subnote opens in its own tab', async () => {
    world.shared = [sharedFile('r', 'Trip/Trip.md', 'Ada', 'read')]
    world.trees = {
      r: tree('r', [
        ['r', 'Trip.md'],
        ['s1', 'Days.md'],
        ['s2', 'Food/Food.md'],
      ]),
    }
    world.words = { s1: '# Days' }
    await sharedWithYou.load()
    await vi.waitFor(() =>
      expect(sharedWithYou.below(world.shared[0]!).map((one) => one.title)).toEqual(['Days', 'Food']),
    )
    await sharedWithYou.openBelow(world.shared[0]!, sharedWithYou.below(world.shared[0]!)[0]!)
    expect(world.opened.at(-1)).toMatchObject({ id: 's1', name: 'Days', text: '# Days' })
  })
  test('a subnote may be written only as far as its root may be', async () => {
    world.shared = [sharedFile('r', 'Trip/Trip.md', 'Ada', 'read'), sharedFile('w', 'Work/Work.md', 'Ada', 'write')]
    world.trees = {
      r: tree('r', [
        ['r', 'Trip.md'],
        ['s1', 'Days.md'],
      ]),
      w: tree('w', [
        ['w', 'Work.md'],
        ['s2', 'Plan.md'],
      ]),
    }
    await sharedWithYou.load()
    await vi.waitFor(() => expect(Object.keys(sharedWithYou.trees)).toHaveLength(2))
    expect(sharedWithYou.mayWrite('s1')).toBe(false)
    expect(sharedWithYou.mayWrite('s2')).toBe(true)
    expect(sharedWithYou.mayWrite('elsewhere')).toBe(false)
  })
  test('a link inside the tree opens its note, a link outside it opens nothing', async () => {
    world.shared = [sharedFile('r', 'Trip/Trip.md', 'Ada')]
    world.trees = {
      r: tree('r', [
        ['r', 'Trip.md'],
        ['s1', 'Days.md'],
      ]),
    }
    world.words = { s1: '# Days', secret: '# Secret' }
    await sharedWithYou.load()
    await vi.waitFor(() => expect(sharedWithYou.trees.r).toBeDefined())
    world.asked = []
    await sharedWithYou.follow('r', 'Days')
    expect(world.opened.at(-1)).toMatchObject({ id: 's1' })
    const opened = world.opened.length
    world.asked = []
    await sharedWithYou.follow('r', 'Secret')
    await sharedWithYou.follow('s1', 'Trip/../Other')
    expect(world.opened).toHaveLength(opened)
    expect(world.asked).toEqual([])
  })
  const deep = () =>
    tree('r', [
      ['r', 'Trip.md'],
      ['s1', 'Days.md'],
      ['s2', 'Food/Food.md'],
      ['s3', 'Food/Lunch.md'],
      ['s4', 'Plain/Note.md'],
    ])
  test('a subnote names the way down from the root, and each note on it opens', async () => {
    world.shared = [sharedFile('r', 'Trip/Trip.md', 'Ada')]
    world.trees = { r: deep() }
    world.words = { r: '# Trip', s2: '# Food' }
    await sharedWithYou.load()
    await vi.waitFor(() => expect(sharedWithYou.trees.r).toBeDefined())
    expect(sharedWithYou.crumbs('r')).toEqual([])
    expect(sharedWithYou.crumbs('s1')).toEqual([
      { name: 'Trip', id: 'r' },
      { name: 'Days', id: null },
    ])
    expect(sharedWithYou.crumbs('s2')).toEqual([
      { name: 'Trip', id: 'r' },
      { name: 'Food', id: null },
    ])
    expect(sharedWithYou.crumbs('s3')).toEqual([
      { name: 'Trip', id: 'r' },
      { name: 'Food', id: 's2' },
      { name: 'Lunch', id: null },
    ])
    expect(sharedWithYou.crumbs('s4')).toEqual([
      { name: 'Trip', id: 'r' },
      { name: 'Plain', id: null },
      { name: 'Note', id: null },
    ])
    expect(sharedWithYou.crumbs('elsewhere')).toEqual([])
    await sharedWithYou.openIn('s2')
    expect(world.opened.at(-1)).toMatchObject({ id: 's2' })
    await sharedWithYou.openIn('r')
    expect(world.opened.at(-1)).toMatchObject({ id: 'r' })
  })
  test('a new note goes into a folder shared to write, and nowhere else', async () => {
    world.shared = [
      sharedFile('r', 'Trip/Trip.md', 'Ada', 'read'),
      sharedFile('w', 'Work/Work.md', 'Ada', 'write'),
      sharedFile('one', 'Alone.md', 'Ada', 'write'),
    ]
    world.trees = {
      w: tree('w', [
        ['w', 'Work.md'],
        ['u', 'Untitled.md'],
      ]),
    }
    await sharedWithYou.load()
    await vi.waitFor(() => expect(sharedWithYou.trees.w).toBeDefined())
    const [read, write, alone] = world.shared as [SharedItem, SharedItem, SharedItem]
    const renamed = { ...write, path: 'Work/Intro.md', folder: true }
    const narrow = { ...write, folder: false }
    const may = [read, write, alone, renamed, narrow].map((one) => sharedWithYou.mayMake(one))
    expect(may).toEqual([false, true, false, true, false])
    world.asked = []
    await sharedWithYou.makeNote(read)
    await sharedWithYou.makeNote(alone)
    expect(world.asked).toEqual([])
    await sharedWithYou.makeNote(write)
    expect(world.asked).toContain('make Untitled 2.md in w')
    expect(world.opened.at(-1)).toMatchObject({ id: 'new-Untitled 2.md', name: 'Untitled 2', text: '' })
    expect(sharedWithYou.below(write).map((one) => one.path)).toContain('Untitled 2.md')
  })
  test('a file in the tree is handed out, and one the server refuses says No access', async () => {
    const keep = (name: string, bytes: Uint8Array, mime: string) => {
      world.delivered.push(`${name} ${mime} ${new TextDecoder().decode(bytes)}`)
      return Promise.resolve()
    }
    world.shared = [sharedFile('r', 'Trip/Trip.md', 'Ada', 'read')]
    world.trees = {
      r: {
        ...deep(),
        notes: [...deep().notes, { id: 'f1', path: 'Food/menu.pdf', title: 'menu.pdf', kind: 'file', updatedAt: 1 }],
      },
    }
    world.files = { 'r Food/menu.pdf': 'menu', 's1 ../assets/0123456789abcdef.pdf': 'kept' }
    await sharedWithYou.load()
    await vi.waitFor(() => expect(sharedWithYou.trees.r).toBeDefined())
    const opened = world.opened.length
    await sharedWithYou.openBelow(world.shared[0]!, sharedWithYou.below(world.shared[0]!).at(-1)!, keep)
    await sharedWithYou.follow('s1', '../assets/0123456789abcdef.pdf#page=2', keep)
    await sharedWithYou.follow('s1', '../../Secret/plan.pdf', keep)
    expect(world.delivered).toEqual(['menu.pdf application/pdf menu', '0123456789abcdef.pdf application/pdf kept'])
    expect(world.opened).toHaveLength(opened)
    expect(world.asked).toContain('plain file ../../Secret/plan.pdf from s1')
  })
  test('a picture in a shared note is read from the server once, then shown', async () => {
    const made = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:picture')
    world.files = { 's1 ../assets/cat.png': 'png' }
    expect(sharedWithYou.picture('s1', '../assets/cat.png')).toBeNull()
    await vi.waitFor(() => expect(sharedWithYou.picture('s1', '../assets/cat.png')).toBe('blob:picture'))
    expect(sharedWithYou.picture('s1', '../assets/dog.png')).toBeNull()
    expect(sharedWithYou.picture('s1', '50% x.png', true)).toBeNull()
    await Promise.resolve()
    expect(sharedWithYou.picture('s1', '../assets/dog.png')).toBeNull()
    expect(world.asked.filter((one) => one.includes('file '))).toEqual([
      'file ../assets/cat.png from s1',
      'file ../assets/dog.png from s1',
      'plain file 50% x.png from s1',
    ])
    made.mockRestore()
  })
})
test('a picture that could not be reached is asked for again when it is next drawn', async () => {
  const made = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:late')
  world.offline = true
  expect(sharedWithYou.picture('s1', 'late.png')).toBeNull()
  await settle()
  world.offline = false
  world.files = { 's1 late.png': 'png' }
  expect(sharedWithYou.picture('s1', 'late.png')).toBeNull()
  await settle()
  expect(sharedWithYou.picture('s1', 'late.png')).toBe('blob:late')
  made.mockRestore()
})
