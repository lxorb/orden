import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { seeded } from './dice'
import { saved } from './look'
import { memoryStorage } from './storage'

const disk = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(disk))
const CACHES = ['orden:favicon', 'orden:glass-grounds', 'orden:ai-chat', 'orden:space-roles']
const NOTES = ['/Notes/a.md', '/Notes/b.md', '/Notes/c/d.md']
const SITES = ['https://one.org/', 'https://two.org/x', 'https://two.org/y']
const ROLES = ['owner', 'write', 'read'] as const
const mark = (n: number) => `data:image/png;base64,${btoa(`mark-${String(n)}`)}`
async function launched() {
  vi.resetModules()
  const { webInvoke } = await import('../src/lib/web-backend/src/web/commands')
  const { scans } = await import('../src/lib/web-backend/src/web/scans')
  const { favicons } = await import('../src/lib/web-tab/src/pages.svelte')
  const { later, saw } = await import('../src/lib/web-tab/src/favicons')
  const { grounds } = await import('../src/lib/theme-looks/src/glass/grounds.svelte')
  const { learn, learnt } = await import('../src/lib/ai-chat/src/chat/learned')
  const { serveSyncStore } = await import('./sync-store')
  const { providePort, workspaceView } = await import('@orden/contracts')
  const { account } = await import('../src/lib/accounts/src/api')
  const { rememberRoles, roleOf } = await import('../src/lib/sharing/src/sharing.svelte')
  serveSyncStore({ remoteIdFor: (root) => root.slice(1) })
  const spaces = ['/s1', '/s2'].map((root) => ({ id: root, name: root, root }))
  providePort('workspace.view', { ...workspaceView(), spaces })
  return { webInvoke, scans, favicons, later, saw, grounds, learn, learnt, account, rememberRoles, roleOf }
}
async function lived(seed: number, drops: boolean) {
  await new Promise((done) => (indexedDB.deleteDatabase('orden').onsuccess = done))
  disk.clear()
  const pick = seeded(seed).below
  const icons = [0, 1, 2]
  const roles = [0, 1]
  let app = await launched()
  function said(site: number) {
    const url = SITES[site] ?? ''
    app.saw(url, mark(icons[site] ?? 0))
    app.grounds.said('tab', url, `rgb(${String(icons[site])}, 0, 0)`)
    app.learn('one', `m${String(site)}`, { window: 1000 * (site + 1), tools: site !== 1 })
  }
  function listed() {
    app.account.spaces = roles.map((role, at) => ({ id: `s${String(at + 1)}`, role: ROLES[role] })) as never
    app.rememberRoles()
  }
  async function restarted() {
    app.later.flush()
    await app.webInvoke('scan_links', { root: '/Notes' })
    if (drops) {
      await app.scans.only(new Set())
      for (const key of [...disk.keys()]) if (CACHES.some((one) => key.startsWith(one))) disk.delete(key)
    }
    app = await launched()
  }
  for (let step = 0; step < 24; step++) {
    const [note, other, site] = [NOTES[pick(3)] ?? '', NOTES[pick(3)] ?? '', pick(3)]
    const what = pick(6)
    if (what < 2) {
      const content = `# ${String(pick(9))}\n[[${other.slice(7, -3)}]] #t${String(pick(4))}\n`
      await saved(app.webInvoke, note, content)
    }
    if (what === 2) await app.webInvoke('rename_note', { from: note, to: other }).catch(() => undefined)
    if (what === 3) said((icons[site] = pick(9)) && site)
    if (what === 4) {
      roles[pick(2)] = pick(3)
      listed()
    }
    if (what === 5) await restarted()
  }
  for (const site of [0, 1, 2]) said(site)
  listed()
  drops = false
  await restarted()
  const links = await app.webInvoke<{ notes: { path: string }[] }>('scan_links', { root: '/Notes' })
  return {
    links: links.notes.map((one) => ({ ...one, stamp: null })).sort((one, two) => (one.path < two.path ? -1 : 1)),
    icons: SITES.map((url) => app.favicons.of(url)),
    grounds: SITES.map((url) => app.grounds.of('new', url)),
    models: [0, 1, 2].map((at) => app.learnt('one', `m${String(at)}`)),
    roles: ['/s1', '/s2'].map((root) => app.roleOf(root)),
  }
}
test('the scans dropped at any launch are made again the same, and the icons, colours, models and roles are learnt again the same', async () => {
  for (const seed of [1, 2]) expect(await lived(seed, true)).toEqual(await lived(seed, false))
}, 120_000)
