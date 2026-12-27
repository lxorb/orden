import { blank } from '@orden/pass/envelope'
import type { Alias, Item } from '@orden/pass/types'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { button, closed, showing, target, typed } from '../test/drawn'
import { opened, pass, PASSWORD } from '../test/opened'

const { startPassSync } = await import('../../pass-sync/src/api')
const { PassUi } = await import('../../pass-sync/src/ui.svelte')
const SettingsAliases = (await import('./SettingsAliases.svelte')).default
const ItemEdit = (await import('./ItemEdit.svelte')).default
const ItemView = (await import('./ItemView.svelte')).default
interface Asked {
  method: string
  url: string
  body: unknown
}
let asked: Asked[] = []
let answers: Record<string, [number, unknown]> = {}
const SL = 'https://app.simplelogin.io'
const OPTIONS: [number, unknown] = [
  200,
  {
    can_create: true,
    prefix_suggestion: '',
    suffixes: [{ suffix: '.cat@slmail.me', signed_suffix: '.cat@slmail.me.SIG', is_premium: false }],
  },
]
const MAILBOXES: [number, unknown] = [200, { mailboxes: [{ id: 1, email: 'me@example.com', default: true }] }]
let vault = ''
beforeAll(async () => {
  await opened()
  vault = pass.vaults[0]?.id ?? ''
})
beforeEach(async () => {
  asked = []
  answers = {
    'GET /api/v5/alias/options': OPTIONS,
    'GET /api/v2/mailboxes': MAILBOXES,
  }
  vi.stubGlobal('fetch', (input: string, init: RequestInit) => {
    const method = init.method ?? 'GET'
    const url = new URL(input)
    asked.push({
      method,
      url: input,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : null,
    })
    const [status, body] = answers[`${method} ${url.pathname}`] ?? [404, { error: 'not here' }]
    return Promise.resolve(new Response(JSON.stringify(body), { status }))
  })
  await pass.catchUp()
  if (pass.state === 'locked') await pass.unlock({ password: PASSWORD })
  await pass.setAliasProvider(null)
})
afterEach(() => {
  closed()
  vi.unstubAllGlobals()
})
describe('Settings > Aliases', () => {
  test('tests a key, connects it and keeps it sealed, then disconnects', async () => {
    showing(SettingsAliases, {})
    const key = await vi.waitFor(() => {
      const field = target.querySelector<HTMLInputElement>('input[type="password"]')
      if (!field) throw new Error('no key field')
      return field
    })
    typed(key, 'sl-key')
    button('Test connection').click()
    await vi.waitFor(() => expect(target.textContent).toContain('Connected. 1 mailboxes.'))
    expect(await pass.aliasProvider()).toBeNull()
    target.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => expect(button('Disconnect')).toBeTruthy())
    expect(await pass.aliasProvider()).toMatchObject({ provider: 'simplelogin', key: 'sl-key' })
    await vi.waitFor(() => expect(target.textContent).toContain('me@example.com'))
    button('Disconnect').click()
    await vi.waitFor(() => expect(target.querySelector('input[type="password"]')).not.toBeNull())
    expect(await pass.aliasProvider()).toBeNull()
  })
  test('says what a wrong key is told', async () => {
    answers['GET /api/v2/mailboxes'] = [401, { error: 'Wrong api key' }]
    showing(SettingsAliases, {})
    const key = await vi.waitFor(() => {
      const field = target.querySelector<HTMLInputElement>('input[type="password"]')
      if (!field) throw new Error('no key field')
      return field
    })
    typed(key, 'bad')
    target.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => expect(target.querySelector('[role="alert"]')?.textContent).toContain('Wrong api key'))
    expect(await pass.aliasProvider()).toBeNull()
  })
})
describe('a new alias', () => {
  test('is made at the alias service from a prefix and a suffix', async () => {
    await pass.setAliasProvider({ provider: 'simplelogin', key: 'k', mailbox: null, suffix: null })
    answers['POST /api/v3/alias/custom/new'] = [
      201,
      {
        id: 9,
        email: 'shop.cat@slmail.me',
        enabled: true,
        name: '',
        note: null,
        mailboxes: [{ id: 1, email: 'me@example.com' }],
      },
    ]
    const ui = new PassUi(null)
    await ui.newItem(blank('alias'))
    showing(ItemEdit, { ui })
    const prefix = await vi.waitFor(() => {
      const field = [...target.querySelectorAll<HTMLInputElement>('input')].find((one) => one.placeholder === 'shop')
      if (!field) throw new Error('no prefix')
      return field
    })
    typed(target.querySelector('input.is-big'), 'Shop')
    typed(prefix, 'Shop!')
    expect(target.querySelector('[data-alias-preview]')?.textContent).toBe('shop.cat@slmail.me')
    vi.spyOn(pass, 'create').mockRejectedValueOnce(new Error('disk full'))
    target.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => expect(target.querySelector('[role="alert"]')?.textContent).toContain('disk full'))
    expect(asked.at(-1)).toMatchObject({ method: 'DELETE', url: `${SL}/api/aliases/9` })
    target.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => expect(ui.editing).toBeNull())
    const made = asked.find((one) => one.method === 'POST')
    expect(made?.body).toMatchObject({
      alias_prefix: 'shop',
      signed_suffix: '.cat@slmail.me.SIG',
      mailbox_ids: [1],
    })
    const item = pass.items.find((one) => one.content.title === 'Shop')
    expect(item?.content).toMatchObject({
      kind: 'alias',
      address: 'shop.cat@slmail.me',
      provider: 'simplelogin',
      remoteId: '9',
      enabled: true,
      mailboxes: ['me@example.com'],
    })
  })
  test('without a service is written by hand', async () => {
    const ui = new PassUi(null)
    await ui.newItem(blank('alias'))
    showing(ItemEdit, { ui })
    await vi.waitFor(() => expect(target.textContent).toContain('Connect an alias service in Settings > Aliases'))
    expect(target.querySelector('input[inputmode="email"]')).not.toBeNull()
  })
})
describe('an alias from a service', () => {
  async function made(remoteId = '9', into = vault): Promise<Item> {
    await pass.setAliasProvider({ provider: 'simplelogin', key: 'k', mailbox: null, suffix: null })
    const content: Alias = {
      ...blank('alias'),
      title: 'News',
      address: 'news.cat@slmail.me',
      provider: 'simplelogin',
      remoteId,
      enabled: true,
      mailboxes: ['me@example.com'],
    }
    return await pass.create(into, content)
  }
  test('shows where it forwards and its last 14 days, and is turned off at the service', async () => {
    const now = Date.now() / 1000
    answers['GET /api/aliases/9/activities'] = [
      200,
      {
        activities: [
          { action: 'forward', timestamp: now - 60 },
          { action: 'block', timestamp: now - 120 },
          { action: 'forward', timestamp: now - 30 * 86_400 },
        ],
      },
    ]
    answers['GET /api/aliases/9'] = [200, { id: 9, email: 'news.cat@slmail.me', enabled: true }]
    answers['POST /api/aliases/9/toggle'] = [200, { enabled: false }]
    const item = await made()
    showing(ItemView, { ui: new PassUi(null), item })
    expect(target.textContent).toContain('me@example.com')
    await vi.waitFor(() =>
      expect(target.querySelector('[data-alias-stats]')?.textContent).toMatch(
        /Last 14 days.*1 forwarded.*0 replied.*1 blocked/,
      ),
    )
    const toggle = target.querySelector<HTMLButtonElement>('button[role="switch"]')
    expect(toggle?.getAttribute('aria-checked')).toBe('true')
    toggle?.click()
    await vi.waitFor(() => {
      const after = pass.items.find((one) => one.id === item.id)?.content
      expect(after?.kind === 'alias' && after.enabled).toBe(false)
    })
    expect(asked.filter((one) => one.url.endsWith('/toggle'))).toHaveLength(1)
  })
  interface Service {
    on: boolean
    answered: Promise<unknown>
    toggled: number
    failing: Record<string, number>
  }
  function service(failing: Record<string, number> = {}): Service {
    const kept: Service = { on: true, answered: Promise.resolve(), toggled: 0, failing }
    vi.stubGlobal('fetch', async (input: string) => {
      const { pathname } = new URL(input)
      const status = kept.failing[pathname.split('/')[3] ?? '']
      if (status === 0) throw new TypeError('Failed to fetch')
      if (status) return new Response('{}', { status })
      if (!pathname.startsWith('/api/aliases/9')) throw new Error(`asked for ${pathname}`)
      if (pathname.endsWith('/toggle')) {
        kept.on = !kept.on
        kept.toggled++
        await kept.answered
      }
      const alias = { id: 9, email: 'news.cat@slmail.me', enabled: kept.on, activities: [] }
      return new Response(JSON.stringify(alias), { status: 200 })
    })
    return kept
  }
  function saysOn(id: string): boolean | undefined {
    const content = pass.items.find((one) => one.id === id)?.content
    return content?.kind === 'alias' ? content.enabled : undefined
  }
  test('is turned off after the next unlock when Pass is locked right after its item went to the trash', async () => {
    startPassSync()
    const { id } = await made()
    const own = await pass.create(vault, { ...blank('alias'), title: 'Mine', enabled: true })
    const kept = service()
    const trashing = pass.trash([own.id, id])
    pass.lock()
    await trashing
    expect(await pass.unlock({ password: PASSWORD })).toBe(true)
    await vi.waitFor(() => expect(saysOn(id)).toBe(false), 5000)
    expect(kept).toMatchObject({ on: false, toggled: 1 })
    expect(saysOn(own.id)).toBe(true)
  })
  test('is said to be off, and asked for once, when the answer comes after the lock', async () => {
    startPassSync()
    const { id } = await made()
    const kept = service()
    let answer: (value: unknown) => void = () => undefined
    kept.answered = new Promise((done) => (answer = done))
    await pass.trash([id])
    await vi.waitFor(() => expect(kept.toggled).toBe(1), 5000)
    pass.lock()
    answer(null)
    expect(await pass.unlock({ password: PASSWORD })).toBe(true)
    await vi.waitFor(() => expect(saysOn(id)).toBe(false), 5000)
    expect(kept).toMatchObject({ on: false, toggled: 1 })
  })
  test('is shown as the service has it when its item comes back from the trash before Pass heard the answer', async () => {
    const item = await made()
    const kept = service()
    await pass.trash([item.id])
    kept.on = false
    await pass.restore([item.id])
    showing(ItemView, { ui: new PassUi(null), item })
    await vi.waitFor(() => expect(saysOn(item.id)).toBe(false), 5000)
    expect(kept.toggled).toBe(0)
  })
  const UNREACHED = 'The alias service could not be reached.'
  const left = (ids: string[]) => ids.map((id) => pass.items.some((one) => one.id === id))
  test('is the only item the emptied trash keeps while its service does not answer, until that is disconnected', async () => {
    const down = await made('7')
    const refused = await made('8')
    const fine = await made()
    const login = await pass.create(vault, { ...blank('login'), title: 'Plain' })
    const ids = [down.id, refused.id, fine.id, login.id]
    const kept = service({ 7: 503, 8: 403 })
    await pass.trash(ids)
    await expect(pass.emptyTrash()).rejects.toThrow(UNREACHED)
    expect(left(ids)).toEqual([true, false, false, false])
    expect(kept.on).toBe(false)
    kept.failing = { 7: 0 }
    await expect(pass.remove(ids)).rejects.toThrow(UNREACHED)
    await pass.setAliasProvider(null)
    await pass.emptyTrash()
    expect(left(ids)).toEqual([false, false, false, false])
  })
  test('is turned off when the vault it is used in is deleted, and one of another account does not stand in the way', async () => {
    const other = await pass.createVault({ name: 'Other' })
    const ids = [(await made('9', other.id)).id, (await made('8', other.id)).id]
    const kept = service({ 8: 0 })
    await expect(pass.deleteVault(other.id)).rejects.toThrow(UNREACHED)
    expect(left(ids)).toEqual([true, true])
    kept.failing = { 8: 403 }
    await pass.deleteVault(other.id)
    expect(left(ids)).toEqual([false, false])
    expect(kept.on).toBe(false)
  })
  test('copies its address', async () => {
    const item = await made()
    showing(ItemView, { ui: new PassUi(null), item })
    expect(target.querySelector('[data-field="Alias address"]')?.textContent).toContain('news.cat@slmail.me')
    expect(asked.every((one) => one.url.startsWith(SL))).toBe(true)
  })
})
