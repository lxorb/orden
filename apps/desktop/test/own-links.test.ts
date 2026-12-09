import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { chatPushLinkOf } from '@orden/chats/push'
import { ORDEN_APPS, SCHEMES } from '../app-build'
import { isOwnLink, openableAddress, OWN_SCHEMES } from '../src/lib/platform/src/api'
import { placeOf } from '../src/lib/todo-app/src/phone'
import { screenOf } from '../src/lib/track-app/src/links'

const REGISTERED = [...new Set(ORDEN_APPS.map((app) => SCHEMES[app]))]
type Granted = string | { identifier: string; allow?: { url?: string }[]; deny?: unknown[] }
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
const mobile = JSON.parse(read('../src-tauri/capabilities/mobile.json')) as { permissions: Granted[] }
describe('the links one Orden app may hand to another on a phone (#2286)', () => {
  test('are the schemes Orden’s own apps register, named one by one', () => {
    expect(REGISTERED).toEqual(['orden', 'orden-todo', 'orden-chat', 'orden-track'])
    expect([...OWN_SCHEMES]).toEqual(REGISTERED)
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
    expect(urls).toEqual(REGISTERED.map((scheme) => `${scheme}://*`))
    for (const [at, url] of urls.entries()) {
      const [scheme, rest] = url.split('://')
      expect(scheme, url).toBe(REGISTERED[at])
      expect(scheme, url).not.toContain('*')
      expect(rest, url).toBe('*')
    }
  })
  test('are told from every other address by the page before it asks the phone', () => {
    for (const scheme of REGISTERED) expect(isOwnLink(`${scheme}://open?path=Plan`), scheme).toBe(true)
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
    for (const scheme of REGISTERED) expect(openableAddress(`${scheme}://open`), scheme).toBeNull()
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
  test('each open the app that registers their scheme, and no other app reads them', () => {
    const chat = `c_${'a'.repeat(32)}`
    const readers: Record<string, (scheme: string) => boolean> = {
      [SCHEMES.chat]: (scheme) => chatPushLinkOf(`${scheme}://chat/${chat}?message=m1`) !== null,
      [SCHEMES.track]: (scheme) => screenOf(`${scheme}://day`) === 'day',
      [SCHEMES.todo]: (scheme) => placeOf(`${scheme}://board`) === 'board',
    }
    for (const [own, reads] of Object.entries(readers)) {
      for (const scheme of REGISTERED) expect(reads(scheme), `${own} reading ${scheme}`).toBe(scheme === own)
    }
  })
  test('are heard by every app with a scheme of its own, as Orden and Orden Notes hear orden:// through automation', () => {
    const root = fileURLToPath(new URL('../src/', import.meta.url))
    const hearing = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .map((name) => name.replaceAll('\\', '/'))
      .filter((name) => /\.(ts|svelte)$/.test(name) && !name.includes('.test.') && !name.startsWith('lib/platform/'))
      .filter((name) => readFileSync(`${root}${name}`, 'utf8').includes('heardLinks('))
      .map((name) => name.split('/')[1])
    const own = ORDEN_APPS.filter((app) => SCHEMES[app] !== SCHEMES.orden).map((app) => `${app}-app`)
    expect(hearing.sort()).toEqual(own.sort())
    expect(read('../src/lib/automation/src/start.ts')).toContain("hearHere<string[]>('orden://open-url'")
  })
})
