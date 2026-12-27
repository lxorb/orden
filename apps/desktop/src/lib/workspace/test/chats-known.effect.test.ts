import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const [ANA, SPACE] = [{ id: 'ana', email: 'ana@example.com', name: 'Ana' }, 's-team']
const answer = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)))
let listing: { spaces: object[]; deleted: string[] } | null = null
async function started(kept: Record<string, string>) {
  for (const [key, text] of Object.entries(kept)) localStorage.setItem(key, text)
  vi.resetModules()
  const { featureGates, workspace } = await import('../src/api')
  const { account } = await import('../../accounts/src/api')
  const { whenChatsOn } = await featureGates()
  workspace.openView('', 'Talk', '/space/Talk.chat', {}, 'channel')
  const open = () => {
    flushSync()
    return workspace.tabs.some((one) => one.kind === 'channel')
  }
  const wakes = vi.fn()
  whenChatsOn(wakes)
  return { account, open, wakes }
}
const reached = (chats: boolean) => {
  listing = { spaces: [{ id: SPACE, name: 'Team', role: 'owner', shared: false, chats }], deleted: [] }
}
beforeEach(() => {
  localStorage.clear()
  listing = null
  vi.stubGlobal('fetch', (asked: string | URL | Request) => {
    if (!listing) return Promise.reject(new TypeError('offline'))
    const { pathname } = new URL(asked instanceof Request ? asked.url : asked, 'https://api.orden.so')
    return answer(pathname === '/v1/me' ? { user: ANA } : pathname === '/v1/spaces' ? listing : {})
  })
})
afterEach(() => vi.unstubAllGlobals())
const SESSION = { 'orden:session': 'kept' }
const BEFORE = { ...SESSION, 'orden:todos-owner': 'ana' }
describe('an open chat at the start of the app (lxorb/orden-issues#3091)', () => {
  test('stays when a version that kept the account in other keys was here before and the server is away', async () => {
    const { account, open, wakes } = await started({ ...BEFORE, 'orden:chat-spaces': JSON.stringify([SPACE]) })
    void account.restore()
    await account.looked
    expect([open(), account.chatSpaces]).toEqual([true, [SPACE]])
    expect(wakes).toHaveBeenCalledOnce()
  })
  test.each([
    ['whose account is known', BEFORE],
    ['whose account is not', SESSION],
  ])('stays in a session %s until the account says that no space has chats', async (_which, kept) => {
    const { account, open } = await started(kept)
    expect(open()).toBe(true)
    void account.restore()
    await account.looked
    expect([open(), account.chatSpaces]).toEqual([true, undefined])
    reached(false)
    await account.recheck()
    expect([open(), account.chatSpaces]).toEqual([false, []])
  })
  test('stays when the server answers after the tabs are drawn', async () => {
    reached(true)
    const { account, open, wakes } = await started(SESSION)
    expect(open()).toBe(true)
    const restored = account.restore()
    await account.looked
    expect(open()).toBe(true)
    await restored
    expect(open()).toBe(true)
    expect(wakes).toHaveBeenCalledOnce()
  })
  test('is closed when nobody is signed in', async () => {
    const { account, open, wakes } = await started({})
    expect(open()).toBe(true)
    await account.restore()
    expect(open()).toBe(false)
    expect(wakes).not.toHaveBeenCalled()
  })
})
