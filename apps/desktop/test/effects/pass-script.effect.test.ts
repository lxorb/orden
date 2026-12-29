import { createRequire } from 'node:module'
import { join } from 'node:path'
import { JSDOM } from 'jsdom'
import { expect, test, vi } from 'vitest'
import script from '../../src-tauri/crates/web/src/web_pass.js?raw'
import corpus from './pass-corpus.jsonl?raw'
import { idle } from './settle'

const jsdomUtils = createRequire(join(process.cwd(), 'package.json'))('jsdom/lib/generated/idl/utils.js') as {
  implForWrapper(wrapper: unknown): { isTrusted: boolean; _dispatch(event: unknown): boolean }
}
interface Form {
  form: string
  kind: string
  fields: { field: string; role: string; visible: boolean }[]
}
interface Said {
  kind: string
  forms?: Form[]
  field?: string
  formKind?: string
  username?: string | null
  password?: string | null
  newPassword?: string | null
}
type Inside = Window &
  typeof globalThis & { ordenPass?: (words: string) => void; __ordenPass: { fill(asked: unknown): boolean } }
async function page(html: string, url = 'https://a.example/login') {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url, pretendToBeVisual: true })
  const inside = dom.window as unknown as Inside
  inside.HTMLElement.prototype.getBoundingClientRect = function box(this: HTMLElement) {
    return new DOMRect(10, 10, parseFloat(this.style.width || '200'), parseFloat(this.style.height || '30'))
  }
  const said: Said[] = []
  const closed: ShadowRoot[] = []
  const attachShadow = Object.getOwnPropertyDescriptor(inside.Element.prototype, 'attachShadow')!.value as (
    this: Element,
    init: ShadowRootInit,
  ) => ShadowRoot
  inside.Element.prototype.attachShadow = function attached(this: Element, init: ShadowRootInit) {
    const root = attachShadow.call(this, init)
    if (init.mode === 'closed') closed.push(root)
    return root
  }
  const names = new Map<object, string>()
  inside.WeakMap = class Naming<K extends WeakKey, V> extends inside.WeakMap<K, V> {
    override set(key: K, value: V) {
      if (typeof value === 'string') names.set(key, value)
      return super.set(key, value)
    }
  }
  inside.ordenPass = (words: string) => void said.push(JSON.parse(words) as Said)
  inside.eval(script)
  const { document } = inside
  if (document.readyState === 'loading') {
    await new Promise((done) => document.addEventListener('DOMContentLoaded', done, { once: true }))
  }
  await idle(0)
  const forms = () => said.filter((one) => one.kind === 'forms').at(-1)?.forms ?? []
  const only = () => {
    expect(forms()).toHaveLength(1)
    return forms()[0]!
  }
  const shape = () => [only().kind, ...only().fields.map((one) => one.role)]
  const fill = (words: string[], more: Record<string, unknown> = {}) => {
    const { form, fields } = only()
    const values = Object.fromEntries(words.map((word, at) => [fields[at]!.field, word]))
    return inside.__ordenPass.fill({ form, values, submit: false, ...more })
  }
  const input = (name: string) => document.querySelector<HTMLInputElement>(`[name=${name}]`)!
  const trusted = (target: EventTarget, event: Event) => {
    const said = jsdomUtils.implForWrapper(event)
    said.isTrusted = true
    jsdomUtils.implForWrapper(target)._dispatch(said)
  }
  const sent = () =>
    said
      .filter((one) => one.kind === 'submitted')
      .map((one) => [one.formKind, one.username, one.password, one.newPassword])
  const marks = () => said.filter((one) => one.kind === 'mark').map((one) => one.field)
  return { inside, said, closed, names, document, forms, only, shape, fill, input, trusted, sent, marks }
}
const LOGIN = '<form><input name="user"><input type="password" name="pw"><button>Sign in</button></form>'
const SIGNING = new Set(['login', 'username', 'password', 'signup', 'change', 'totp'])
const CLASS: Record<string, string> = {
  username: 'user',
  email: 'user',
  password: 'password',
  'new-password': 'new-password',
  totp: 'totp',
}
test('real pages are filled where they sign in and nowhere else', async () => {
  const wrong: unknown[] = []
  let kinds = 0
  let kindsWrong = 0
  let fields = 0
  for (const line of corpus.trim().split('\n')) {
    const { url, title, html } = JSON.parse(line) as Record<'url' | 'title' | 'html', string>
    const read = await page(`<!doctype html><title>${title}</title><body>${html}</body>`, url)
    const found = new Map(
      read.forms().flatMap(({ kind, fields }) => fields.map((one) => [one.field, { kind, role: one.role }])),
    )
    for (const el of read.document.querySelectorAll<HTMLElement>('[data-truth]')) {
      if (el.hidden) continue
      const kind = el.closest<HTMLElement>('[data-truth-kind]')?.dataset.truthKind ?? 'none'
      const got = found.get(read.names.get(el) ?? '') ?? { kind: 'none', role: 'none' }
      const meant = SIGNING.has(kind) ? (CLASS[el.dataset.truth ?? ''] ?? 'none') : 'none'
      const filled = SIGNING.has(got.kind) ? (CLASS[got.role] ?? 'none') : 'none'
      if (filled !== meant) wrong.push([url, el.getAttribute('name') ?? el.id, meant, filled])
      if (kind !== 'none') kinds++
      if (kind !== 'none' && got.kind !== kind) kindsWrong++
      fields++
    }
  }
  expect(fields).toBeGreaterThan(100)
  expect(wrong).toEqual([])
  expect(kindsWrong / kinds).toBeLessThan(0.02)
})
test.each([
  ['<form><input name="x1"><input type="password" name="x2"></form>', 'login username password'],
  [
    '<form><input type="email" name="email"><input type="password" name="h" style="display: none"></form>',
    'username email password',
  ],
  ['<form><label for="c">Bestätigungscode</label><input id="c"></form>', 'totp totp'],
  [
    `<form><input type="password" name="current_password"><input type="password" name="new_password">
      <input type="password" name="confirm"></form>`,
    'change password new-password new-password',
  ],
  [
    `<form><input autocomplete="cc-name"><input name="cardnumber"><input placeholder="MM / YY">
      <input name="cvc" maxlength="4"></form>`,
    'card cc-name cc-number cc-exp cc-csc',
  ],
])('%s is read as what it asks for', async (html, shape) => {
  expect((await page(html)).shape().join(' ')).toBe(shape)
})
test('a code fills across boxes of one digit, and a select by what it shows', async () => {
  const code = await page(`<form>${'<input maxlength="1" inputmode="numeric">'.repeat(6)}</form>`)
  expect(code.fill(['123456'])).toBe(true)
  expect([...code.document.querySelectorAll('input')].map((one) => one.value).join('')).toBe('123456')
  const home = await page(`<form><input name="firstName"><input name="street"><input name="zip">
    <select name="country"><option value="">-</option><option value="CH">Switzerland</option></select></form>`)
  expect(home.fill(['Ada', 'Road 1', '8000', 'switzerland'])).toBe(true)
  expect(home.document.querySelector('select')?.value).toBe('CH')
})
test('a field nobody could see or read is never filled', async () => {
  const { only, fill, input, document } = await page(`<form>
    <input name="username"><input name="hidden" style="visibility: hidden"><input name="tiny" style="width: 1px">
    <div style="opacity: 0.3"><input name="faint" autocomplete="email"></div>
    <input type="password" name="password">
    <div style="display: none"><input type="password" name="old" autocomplete="current-password"></div></form>`)
  const all = only().fields.map(() => 'x')
  const values = () => ['username', 'hidden', 'tiny', 'faint', 'password', 'old'].map((one) => input(one).value)
  expect(fill(all)).toBe(true)
  expect(values()).toEqual(['x', '', '', '', 'x', ''])
  input('password').getBoundingClientRect = () => new DOMRect(10, 5000, 200, 30)
  Object.assign(document, { elementFromPoint: () => document.body })
  expect(fill(all.map(() => 'y'))).toBe(false)
  Object.assign(document, { elementFromPoint: () => input('username') })
  expect(fill(all.map(() => 'y'))).toBe(true)
  expect(values()).toEqual(['y', '', '', '', 'x', ''])
})
test('a fill for another site or form fills nothing', async () => {
  const { fill, input } = await page(LOGIN)
  for (const other of [{ origin: 'https://b.example' }, { form: 'f999' }]) {
    expect(fill(['alice'], other)).toBe(false)
  }
  expect(input('user').value).toBe('')
  expect(fill(['alice'], { origin: 'https://a.example' })).toBe(true)
  expect(input('user').value).toBe('alice')
})
test('the names of forms belong to one document', async () => {
  const before = (await page(LOGIN)).only()
  const next = await page('<form><input name="search"><input type="password" name="pin"></form>')
  const values = Object.fromEntries(before.fields.map((one) => [one.field, 'secret']))
  const asked = { form: before.form, origin: 'https://a.example', values, submit: false }
  expect(next.inside.__ordenPass.fill(asked)).toBe(false)
  expect(next.input('search').value).toBe('')
})
test('the page learns nothing: its markup stays, and each mark is a closed root', async () => {
  const { document, closed } = await page(LOGIN)
  expect(document.body.innerHTML).toBe(LOGIN)
  const marks = [...document.documentElement.querySelectorAll(':scope > orden-pass-mark')]
  expect(marks.map((one) => one.shadowRoot)).toEqual([null, null])
  expect(closed).toHaveLength(2)
})
test('only a person asks for a fill, by the mark or by Ctrl+Shift+L', async () => {
  const { closed, only, trusted, inside, input, marks } = await page(LOGIN)
  const button = closed[1]!.querySelector('button')!
  input('pw').focus()
  const presses: [EventTarget, () => Event][] = [
    [button, () => new inside.MouseEvent('click', { bubbles: true, composed: true })],
    [
      input('pw'),
      () =>
        new inside.KeyboardEvent('keydown', { key: 'L', code: 'KeyL', ctrlKey: true, shiftKey: true, bubbles: true }),
    ],
  ]
  for (const [at, press] of presses) at.dispatchEvent(press())
  expect(marks()).toEqual([])
  for (const [at, press] of presses) trusted(at, press())
  const field = only().fields[1]?.field
  expect(marks()).toEqual([field, field])
})
test('what a person typed is said once the form is sent, and never before', async () => {
  const { input, said, trusted, inside, document, sent } = await page(LOGIN)
  input('user').value = 'bob'
  input('pw').value = 'swordfish'
  document.body.append(document.createElement('p'))
  await idle(400)
  expect(JSON.stringify(said)).not.toContain('swordfish')
  trusted(input('pw'), new inside.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }))
  expect(sent()).toEqual([['login', 'bob', 'swordfish', null]])
})
test('a fill that sends, a sign-up and a form its app takes away are said as sent, once', async () => {
  const filled = await page(LOGIN)
  filled.document.querySelector('form')?.addEventListener('submit', (event) => event.preventDefault())
  expect(filled.fill(['alice', 'hunter2'], { submit: true })).toBe(true)
  expect(filled.sent()).toEqual([['login', 'alice', 'hunter2', null]])
  const signup = await page(`<form action="/signup"><input name="username"><input type="email" name="email">
    <input type="password" name="password"><input type="password" name="password2"></form>`)
  for (const [name, value] of Object.entries({ username: 'carol', password: 'n3w', password2: 'n3w' })) {
    signup.input(name).value = value
  }
  signup.document.querySelector('form')?.dispatchEvent(new signup.inside.Event('submit', { bubbles: true }))
  expect(signup.sent()).toEqual([['signup', 'carol', null, 'n3w']])
  const app = await page(
    '<div><input name="user"><input type="password" name="pw"><div role="button">Log in</div></div>',
  )
  app.input('user').value = 'dan'
  app.input('pw').value = 'secret'
  app.document.body.replaceChildren(app.document.createElement('main'))
  await vi.waitFor(() => expect(app.sent()).toEqual([['login', 'dan', 'secret', null]]))
})
test('fields drawn late or inside open shadow roots are found, and said again only as they change', async () => {
  const { forms, shape, document, said } = await page('<div id="app"></div>')
  expect(forms()).toEqual([])
  const form = document.createElement('form')
  for (const type of ['text', 'password']) {
    const field = document.createElement('input')
    field.type = type
    const host = document.createElement('fancy-input')
    host.attachShadow({ mode: 'open' }).append(field)
    form.append(host)
  }
  document.getElementById('app')?.append(form)
  await vi.waitFor(() => expect(shape()).toEqual(['login', 'username', 'password']))
  const before = said.length
  document.body.className = 'busy'
  await idle(400)
  expect(said).toHaveLength(before)
})
test('a fill gets past a framework that watches the value it set itself', async () => {
  const { fill, input, inside } = await page(LOGIN)
  const field = input('user')
  const native = Object.getOwnPropertyDescriptor(inside.HTMLInputElement.prototype, 'value')!
  let tracked = ''
  Object.defineProperty(field, 'value', {
    configurable: true,
    get: () => native.get?.call(field) as string,
    set: (value: string) => native.set?.call(field, (tracked = value)),
  })
  const heard: string[] = []
  field.addEventListener('input', () => heard.push(native.get?.call(field) === tracked ? 'unseen' : 'seen'))
  for (const type of ['change', 'blur']) field.addEventListener(type, () => heard.push(type))
  expect(fill(['alice'])).toBe(true)
  expect(heard).toEqual(['seen', 'change', 'blur'])
})
