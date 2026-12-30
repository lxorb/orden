import { providePort } from '@orden/contracts'
import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { withTook } from '../../../../test/look'

const sent: { command: string; args: Record<string, unknown> }[] = []
let listed: { name: string; path: string }[] = []
let refuses = false
let reading: (() => void) | null = null
let filtering: (() => void) | null = null
let copied: (() => Promise<void>) | null = null
const who = vi.hoisted(() => ({ user: null as { id: string } | null, desktop: false, picks: null as string | null }))
const heard: string[] = []
vi.mock('../../platform/src/tauri', () => ({
  isNative: false,
  get isDesktop() {
    return who.desktop
  },
  invoke: withTook((command: string, args?: Record<string, unknown>) => {
    sent.push({ command, args: args ?? {} })
    if (command === 'list_spaces') {
      const shown = [...listed]
      reading?.()
      return Promise.resolve(shown)
    }
    if (refuses) return Promise.reject(new Error('the disk said no'))
    if (command === 'space_from') {
      listed.push({ name: 'Found', path: '/spaces/Found' })
      return Promise.resolve(copied?.()).then(() => ({ name: 'Found', path: '/spaces/Found' }))
    }
    if (command === 'create_space') {
      const wanted = typeof args?.name === 'string' ? args.name : ''
      let name = wanted
      for (let count = 2; listed.some((one) => one.name === name); count += 1) {
        name = `${wanted} ${count}`
      }
      return Promise.resolve({ name, path: `/spaces/${name}` })
    }
    if (command === 'rename_space') {
      const name = typeof args?.name === 'string' ? args.name : ''
      return Promise.resolve({ name, path: `/spaces/${name}` })
    }
    return Promise.resolve('')
  }),
}))
vi.mock('../../accounts/src/account.svelte', () => ({
  account: {
    signedIn: false,
    forgetWithSession: () => undefined,
    get user() {
      return who.user
    },
    get accountId() {
      return who.user?.id ?? null
    },
  },
}))
vi.mock('../../sharing/src/api', () => ({ roleAsked: () => Promise.resolve('owner') }))
vi.mock('../../sync-store/src/api', () => ({
  sync: {
    ending: () => Promise.resolve({ owe: () => undefined, tell: () => Promise.resolve() }),
    remoteIdFor: () => null,
    folderChosen: (root: string) => Promise.resolve(heard.push(`chosen ${root}`)),
    spaceRemoved: (root: string) => Promise.resolve(heard.push(`removed ${root}`)),
  },
}))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: () => Promise.resolve(who.picks) }))
vi.mock('../../left-spaces/src/api', () => ({
  leftByAnother: () => {
    const now = filtering
    filtering = null
    now?.()
    return false
  },
}))
const { loadSpaces } = await import('./spaces.svelte')
const { spacesFrom } = await import('../../platform/src/api')
const { forgetAccount, keepApart, keepHomes, leaveSpaces } = await import('../../left-spaces/src/api')
const { addSpace, adoptSpace, applySpaceOrder, deleteSpace, moveSpace, renameSpace } = await import('./space-changes')
const { chooseFolder, removeSpace } = await import('./space-folder')
const { failed } = await import('./api')
const { ArchivedSpaces } = await import('../../space-kept/src/api')
type HoldsSpaces = Parameters<typeof addSpace>[0]
type Space = import('./workspace.svelte').Space
const isRemoved = (one: Space) => one.removed !== undefined
function store(spaces: Space[]) {
  const told: string[] = []
  let held = spaces.map((one) => ({ ...one }))
  const ws = {
    get heldSpaces(): Space[] {
      return held
    },
    get spaces(): Space[] {
      return held.some(isRemoved) ? held.filter((one) => !isRemoved(one)) : held
    },
    changeSpaces(make: (all: Space[]) => Space[]) {
      held = spacesFrom(make(held))
    },
    activeSpaceId: spaces[0]?.id ?? null,
    tree: null,
    panel: null,
    notes: [],
    sets: { drafted: {}, follows: () => undefined, tabsOf: () => [] },
    archivedSpaces: new ArchivedSpaces(),
    fileMoved: async (from: string, to: string, kind: string) => void told.push(`moved ${kind} ${from} -> ${to}`),
    fileGone: async (path: string, kind: string) => void told.push(`gone ${kind} ${path}`),
    holdingUnder: <T>(_path: string, run: () => Promise<T>) => run(),
    close: (id: string) => void told.push(`closed ${id}`),
    showSpace: (id: string) => {
      ws.activeSpaceId = id
      return Promise.resolve()
    },
    loadTree: () => Promise.resolve(),
    persist: () => undefined,
    formerId: () => null,
  }
  return { ws: ws as unknown as HoldsSpaces, told }
}
const WORK = { id: 'w', name: 'Work', root: '/spaces/Work' }
const HOME = { id: 'h', name: 'Home', root: '/spaces/Home' }
const OLD = { id: 'o', name: 'Old', root: '/spaces/Old' }
beforeEach(() => {
  sent.length = 0
  listed = []
  refuses = false
  reading = null
  filtering = null
  who.user = null
  who.desktop = false
  copied = null
  heard.length = 0
  localStorage.clear()
})
describe('reading the spaces folder', () => {
  test('keeps the id of a space that is already known', async () => {
    const { ws } = store([WORK, HOME])
    listed = [
      { name: 'Home', path: '/spaces/Home' },
      { name: 'Work', path: '/spaces/Work' },
    ]
    await loadSpaces(ws)
    expect(ws.spaces.map((one) => one.id)).toEqual(['w', 'h'])
    expect(ws.activeSpaceId).toBe('w')
  })
  test('and a space that is new to this machine gets an id and goes last', async () => {
    const { ws } = store([WORK])
    listed = [
      { name: 'Ideas', path: '/spaces/Ideas' },
      { name: 'Work', path: '/spaces/Work' },
    ]
    await loadSpaces(ws)
    expect(ws.spaces.map((one) => one.name)).toEqual(['Work', 'Ideas'])
    expect(ws.spaces[1]?.id).toBeTruthy()
  })
  test('and a space that has gone leaves the open one settled on what is left', async () => {
    const { ws } = store([WORK, HOME])
    ws.activeSpaceId = 'h'
    listed = [{ name: 'Work', path: '/spaces/Work' }]
    await loadSpaces(ws)
    expect(ws.spaces.map((one) => one.id)).toEqual(['w'])
    expect(ws.activeSpaceId).toBe('w')
  })
  test('and a space that has gone leaves the open one on a space that is not archived', async () => {
    const { ws } = store([OLD, WORK, HOME])
    ws.archivedSpaces.set(OLD.root, true)
    ws.activeSpaceId = 'h'
    listed = [
      { name: 'Old', path: '/spaces/Old' },
      { name: 'Work', path: '/spaces/Work' },
    ]
    await loadSpaces(ws)
    expect(ws.activeSpaceId).toBe('w')
  })
  test('and none at all leaves nothing open', async () => {
    const { ws } = store([WORK])
    await loadSpaces(ws)
    expect(ws.spaces).toEqual([])
    expect(ws.activeSpaceId).toBeNull()
  })
})
describe('a space whose folder is not there (lxorb/orden-issues#2218)', () => {
  const KEPT = { ...WORK, root: '/spaces/.orden/Work/Work' }
  const chosen = { name: 'Work', held: ['Home'], from: '/elsewhere/Work' }
  const FOUND = { id: 'w', name: 'Work', root: '/spaces/Found' }
  beforeEach(() => {
    who.desktop = true
    who.user = { id: 'emil' }
    who.picks = '/elsewhere/Work'
  })
  test('stays in the list and open', async () => {
    const { ws } = store([WORK, HOME])
    listed = [{ name: 'Home', path: '/spaces/Home' }]
    await loadSpaces(ws)
    expect([ws.spaces.map((one) => one.id), ws.activeSpaceId]).toEqual([['w', 'h'], 'w'])
  })
  test('goes on in the folder that is chosen, though the list is read before that is written', async () => {
    const { ws, told } = store([KEPT, HOME])
    who.picks = null
    await chooseFolder(ws, KEPT)
    expect([sent, heard]).toEqual([[], []])
    who.picks = chosen.from
    copied = () => loadSpaces(ws)
    await chooseFolder(ws, KEPT)
    expect(sent.filter((one) => one.command === 'space_from').map((one) => one.args)).toEqual([chosen])
    await loadSpaces(ws)
    expect(ws.heldSpaces).toEqual([FOUND, HOME])
    expect([heard, told]).toEqual([['chosen /spaces/Found'], [`moved space ${KEPT.root} -> /spaces/Found`]])
  })
  test('is off this device once removed, whatever stands in its place, and is had back with a folder', async () => {
    const { homeOf } = await import('../../left-spaces/src/api')
    const { ws } = store([WORK, HOME])
    ws.archivedSpaces.set(WORK.root, true)
    keepHomes('emil', [{ root: WORK.root, spaceId: 's1' }])
    await removeSpace(ws, WORK)
    expect([ws.activeSpaceId, heard]).toEqual(['h', ['removed /spaces/Work']])
    listed = [WORK, HOME].map(({ name, root }) => ({ name, path: root }))
    await loadSpaces(ws)
    expect(await adoptSpace(ws, 'Work')).toBe('/spaces/Work 2')
    expect(ws.spaces.map((one) => one.root)).toEqual(['/spaces/Home', '/spaces/Work 2'])
    const [gone] = ws.heldSpaces
    expect([gone, ws.archivedSpaces.has(WORK.root)]).toEqual([{ ...WORK, removed: 's1' }, true])
    await chooseFolder(ws, gone!)
    expect([ws.spaces[0], ws.activeSpaceId, homeOf(FOUND.root, 'emil')]).toEqual([FOUND, 'w', 's1'])
  })
})
describe('the spaces folder read while a space comes or goes', () => {
  const TEAM = { id: 't', name: 'Team', root: '/spaces/Team' }
  test('keeps a space that came in while the listing was being sorted out', async () => {
    who.user = { id: 'emil' }
    const { ws } = store([WORK])
    listed = [{ name: 'Work', path: '/spaces/Work' }]
    filtering = () => {
      listed = [...listed, { name: 'Team', path: TEAM.root }]
      ws.changeSpaces((all) => [...all, { ...TEAM }])
    }
    await loadSpaces(ws)
    expect(ws.spaces.map((one) => one.root)).toEqual(['/spaces/Work', '/spaces/Team'])
    expect(ws.spaces[1]?.id).toBe('t')
  })
  test('keeps the space made during the last of every read that came too late', async () => {
    const { ws } = store([WORK])
    listed = [{ name: 'Work', path: '/spaces/Work' }]
    const made = ['A', 'B', 'C']
    reading = () => {
      const name = made.shift()
      if (!name) return
      listed = [...listed, { name, path: `/spaces/${name}` }]
      ws.changeSpaces((all) => [...all, { id: name, name, root: `/spaces/${name}` }])
    }
    await loadSpaces(ws)
    expect(ws.spaces.map((one) => one.name)).toEqual(['Work', 'A', 'B', 'C'])
  })
  test('does not bring back a space that went while the listing was being sorted out', async () => {
    who.user = { id: 'emil' }
    const { ws } = store([WORK, HOME])
    listed = [
      { name: 'Home', path: '/spaces/Home' },
      { name: 'Work', path: '/spaces/Work' },
    ]
    filtering = () => {
      listed = listed.filter((one) => one.name !== 'Home')
      ws.changeSpaces((all) => all.filter((one) => one.id !== 'h'))
    }
    await loadSpaces(ws)
    expect(ws.spaces.map((one) => one.id)).toEqual(['w'])
  })
  test('takes a space renamed meanwhile under its new name only', async () => {
    who.user = { id: 'emil' }
    const { ws } = store([WORK, TEAM])
    listed = [
      { name: 'Team', path: TEAM.root },
      { name: 'Work', path: '/spaces/Work' },
    ]
    filtering = () => {
      ws.changeSpaces((all) =>
        all.map((one) => (one.id === 't' ? { ...one, name: 'Crew', root: '/spaces/Crew' } : one)),
      )
    }
    await loadSpaces(ws)
    expect(ws.spaces.map((one) => one.root)).toEqual(['/spaces/Work', '/spaces/Crew'])
  })
})
describe('the order the switcher shows', () => {
  test('takes the account’s, and says it moved', () => {
    const { ws } = store([WORK, HOME])
    expect(applySpaceOrder(ws, [HOME.root, WORK.root])).toBe(true)
    expect(ws.spaces.map((one) => one.name)).toEqual(['Home', 'Work'])
  })
  test('and stays quiet where the account says what is already on show', () => {
    const { ws } = store([WORK, HOME])
    expect(applySpaceOrder(ws, [WORK.root, HOME.root])).toBe(false)
  })
  test('and keeps the place of a space the account has never heard of', () => {
    const { ws } = store([WORK, HOME, { id: 'l', name: 'Local', root: '/spaces/Local' }])
    applySpaceOrder(ws, [HOME.root, WORK.root])
    expect(ws.spaces.map((one) => one.name)).toEqual(['Home', 'Work', 'Local'])
  })
  test('a drag that ends where it started is quiet', () => {
    const { ws } = store([WORK, HOME])
    expect(moveSpace(ws, 'w', 'h')).toBe(false)
    expect(moveSpace(ws, 'w', 'w')).toBe(false)
  })
  test('and a drag to the end moves it', () => {
    const { ws } = store([WORK, HOME])
    expect(moveSpace(ws, 'w', null)).toBe(true)
    expect(ws.spaces.map((one) => one.id)).toEqual(['h', 'w'])
  })
})
describe('a space renamed', () => {
  test('takes everything kept under its root with it', async () => {
    const { ws, told } = store([WORK])
    await renameSpace(ws, 'w', 'Studio')
    expect(ws.spaces[0]).toEqual({ id: 'w', name: 'Studio', root: '/spaces/Studio' })
    expect(told).toEqual(['moved space /spaces/Work -> /spaces/Studio'])
  })
  test('and a name of nothing at all is not a rename', async () => {
    const { ws } = store([WORK])
    await renameSpace(ws, 'w', '   ')
    expect(sent).toEqual([])
    expect(ws.spaces[0]?.name).toBe('Work')
  })
})
describe('a space deleted', () => {
  test('is said once, as a space that went, and the next one opens', async () => {
    const { ws, told } = store([WORK, HOME])
    await deleteSpace(ws, 'w')
    expect(ws.spaces.map((one) => one.id)).toEqual(['h'])
    expect(told).toEqual(['gone space /spaces/Work'])
    expect(ws.activeSpaceId).toBe('h')
  })
  test('opens the next space that is not archived', async () => {
    const { ws } = store([WORK, OLD, HOME])
    ws.archivedSpaces.set(OLD.root, true)
    await deleteSpace(ws, 'w')
    expect(ws.activeSpaceId).toBe('h')
  })
  test('takes its archive mark along, so a new space in its folder is not archived', async () => {
    const { ws } = store([WORK, OLD])
    ws.archivedSpaces.set(OLD.root, true)
    await deleteSpace(ws, 'o')
    expect(ws.archivedSpaces.has(OLD.root)).toBe(false)
  })
  test('goes to this device’s trash while there is no account to keep it', async () => {
    const { ws } = store([WORK])
    await deleteSpace(ws, 'w')
    expect(sent.map((one) => one.command)).toEqual(['trash_item'])
  })
})
test('a space the disk will not make, rename or delete is told once, with the disk’s reason, and changes no list (lxorb/orden-issues#2528)', async () => {
  const { ws, told } = store([WORK, HOME])
  const said: string[] = []
  onTestFinished(providePort('shell.notice', { say: (words) => said.push(words) }))
  refuses = true
  expect(await addSpace(ws, 'New')).toBeUndefined()
  await renameSpace(ws, 'w', 'Studio')
  expect(await deleteSpace(ws, 'w')).toBe(false)
  expect(said).toEqual(Array(3).fill('the disk said no'))
  expect(failed.now).toBeNull()
  const own = addSpace(ws, 'New', '/spaces/.half', (error) => {
    throw error
  })
  await expect(own).rejects.toThrow('the disk said no')
  expect(said).toHaveLength(3)
  expect([ws.spaces, told]).toEqual([[WORK, HOME], []])
  await expect(adoptSpace(ws, 'Notes', true)).rejects.toThrow('the disk said no')
})
describe('a space of the account taken in', () => {
  test('lands in the folder of its name the window has not listed yet, not in a copy beside it', async () => {
    const { ws } = store([])
    listed = [{ name: 'Notes', path: '/spaces/Notes' }]
    const root = await adoptSpace(ws, 'Notes')
    expect(root).toBe('/spaces/Notes')
    expect(sent.map((one) => one.command)).not.toContain('create_space')
    expect(ws.spaces.map((one) => one.root)).toEqual(['/spaces/Notes'])
  })
  test('and in one whose name holds a character that turns text, listed by the window or not', async () => {
    const root = '/spaces/C++\u200E'
    listed = [{ name: 'C++\u200E', path: root }]
    for (const shown of [[], [{ id: 'c', name: 'C++\u200E', root }]]) {
      expect(await adoptSpace(store(shown).ws, 'C++')).toBe(root)
    }
  })
  test('but not in one another account left on this device', async () => {
    const { ws } = store([])
    listed = [{ name: 'Notes', path: '/spaces/Notes' }]
    leaveSpaces('other', ['/spaces/Notes'])
    onTestFinished(() => forgetAccount('other'))
    expect(await adoptSpace(ws, 'Notes')).toBe('/spaces/Notes 2')
  })
  test('nor in one kept separate from the account, listed by the window or not (lxorb/orden-issues#3085)', async () => {
    who.user = { id: 'a' }
    keepApart('a', ['/spaces/Plans'])
    listed = [{ name: 'Plans', path: '/spaces/Plans' }]
    for (const shown of [[], [{ id: 'p', name: 'Plans', root: '/spaces/Plans' }]]) {
      const { ws } = store(shown)
      expect(await adoptSpace(ws, 'Plans', false, 's1')).toBe('/spaces/Plans 2')
    }
  })
  test('and one asked for beside a space of the same name gets a folder of its own', async () => {
    const { ws } = store([])
    listed = [{ name: 'Notes', path: '/spaces/Notes' }]
    expect(await adoptSpace(ws, 'Notes', true)).toBe('/spaces/Notes 2')
  })
})
describe('a space somebody shared taken in afresh', () => {
  test('lands in the folder this device remembers it in, not in a numbered copy', async () => {
    who.user = { id: 'a' }
    keepHomes('a', [{ root: '/spaces/Team', spaceId: 'shared-team' }])
    const { ws } = store([])
    listed = [{ name: 'Team', path: '/spaces/Team' }]
    expect(await adoptSpace(ws, 'Team', true, 'shared-team')).toBe('/spaces/Team')
    expect(sent.map((one) => one.command)).not.toContain('create_space')
  })
  test('but not in a folder of that name remembered for another space', async () => {
    who.user = { id: 'a' }
    keepHomes('a', [{ root: '/spaces/Team', spaceId: 'mine' }])
    const { ws } = store([])
    listed = [{ name: 'Team', path: '/spaces/Team' }]
    expect(await adoptSpace(ws, 'Team', true, 'shared-team')).toBe('/spaces/Team 2')
  })
  test('nor in one remembered for it by another account', async () => {
    who.user = { id: 'b' }
    keepHomes('a', [{ root: '/spaces/Team', spaceId: 'shared-team' }])
    const { ws } = store([])
    listed = [{ name: 'Team', path: '/spaces/Team' }]
    expect(await adoptSpace(ws, 'Team', true, 'shared-team')).toBe('/spaces/Team 2')
  })
})
