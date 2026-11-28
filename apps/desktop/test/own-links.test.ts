import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { isOpenable, isOwnLink, OWN_SCHEMES } from '../src/lib/platform/src/api'

const FIVE = ['orden', 'orden-notes', 'orden-todo', 'orden-chat', 'orden-track']
type Granted = string | { identifier: string; allow?: { url?: string }[]; deny?: unknown[] }
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
const mobile = JSON.parse(read('../src-tauri/capabilities/mobile.json')) as { permissions: Granted[] }
describe('the links one Orden app may hand to another on a phone (#2286)', () => {
  test('are the five schemes of Orden’s own apps, named one by one', () => {
    expect([...OWN_SCHEMES]).toEqual(FIVE)
  })
  test('are the only addresses the phone build may open beside the web, mail and telephone ones', () => {
    const named = mobile.permissions.map((one) => (typeof one === 'string' ? one : one.identifier))
    expect(named).toEqual(['core:default', 'opener:allow-open-url', 'opener:allow-default-urls'])
    const scoped = mobile.permissions.filter((one) => typeof one !== 'string')
    expect(scoped).toHaveLength(1)
    const opening = scoped[0]
    if (typeof opening !== 'object') throw new Error('the opener has no scope')
    expect(Object.keys(opening).sort()).toEqual(['allow', 'identifier'])
    const urls = (opening.allow ?? []).map((one) => one.url ?? '')
    expect(urls).toEqual(FIVE.map((scheme) => `${scheme}://*`))
    for (const [at, url] of urls.entries()) {
      const [scheme, rest] = url.split('://')
      expect(scheme, url).toBe(FIVE[at])
      expect(scheme, url).not.toContain('*')
      expect(rest, url).toBe('*')
    }
  })
  test('are told from every other address by the page before it asks the phone', () => {
    for (const scheme of FIVE) expect(isOwnLink(`${scheme}://open?path=Plan`), scheme).toBe(true)
    for (const other of [
      'intent://scan/#Intent;scheme=zxing;end',
      'file:///data/data/so.orden.todo/files/secret',
      'javascript:alert(1)',
      'orden-x://open',
      'orden-pass://open',
      'ordenx://open',
      'xorden://open',
      ' orden://open',
      'orden:open',
      'ORDEN://open',
      'https://orden.so',
      'content://so.orden.Orden/files',
      '',
    ])
      expect(isOwnLink(other), other).toBe(false)
    for (const scheme of FIVE) expect(isOpenable(`${scheme}://open`), scheme).toBe(false)
  })
  test('go out only through openOwn, which no link written in a note reaches', () => {
    const tauri = read('../src/lib/platform/src/tauri.ts')
    expect(tauri).toContain('if (!isOwnLink(url)) return false')
    expect(tauri).toContain('const OPENABLE = /^(?:https?|mailto|tel):/i')
    const root = fileURLToPath(new URL('../src/', import.meta.url))
    const users = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .map((name) => name.replaceAll('\\', '/'))
      .filter((name) => /\.(ts|svelte)$/.test(name) && !name.includes('.test.') && !name.startsWith('lib/platform/'))
      .filter((name) => readFileSync(`${root}${name}`, 'utf8').includes('openOwn('))
    expect(users).toEqual(['lib/tasks-views/src/notes.ts'])
  })
})
