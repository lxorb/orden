import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { chatPushLinkOf } from '@orden/chats/push'
import { expect, test } from 'vitest'
import { ORDEN_APPS, SCHEMES } from '../app-build'
import { isOwnLink, openableAddress, OWN_SCHEMES } from '../src/lib/platform/src/api'
import { placeOf } from '../src/lib/todo-app/src/phone'
import { screenOf } from '../src/lib/track-app/src/links'
import mobile from '../src-tauri/capabilities/mobile.json'
import { code, SOURCE, walk } from './files'

const REGISTERED = [...new Set(ORDEN_APPS.map((app) => SCHEMES[app]))]
const using = (words: string) =>
  walk(SOURCE, code)
    .filter((path) => readFileSync(path, 'utf8').includes(words))
    .map((path) => relative(SOURCE, path).replaceAll('\\', '/'))
    .filter((name) => !name.startsWith('lib/platform/'))

test('a phone build may open the schemes its own apps register, the web, mail and telephone, and nothing else', () => {
  expect([...OWN_SCHEMES]).toEqual(REGISTERED)
  expect(mobile.permissions).toEqual([
    'core:default',
    { identifier: 'opener:allow-open-url', allow: REGISTERED.map((scheme) => ({ url: `${scheme}://*` })) },
    'opener:allow-default-urls',
  ])
})
test('an address that is not one of the own schemes, letter for letter, is refused as one', () => {
  for (const scheme of REGISTERED) {
    expect(isOwnLink(`${scheme}://open?path=Plan`), scheme).toBe(true)
    expect(openableAddress(`${scheme}://open`), scheme).toBeNull()
  }
  const others = [
    'intent://scan/#Intent;scheme=zxing;end',
    'file:///data/data/so.orden.todo/files/secret',
    'javascript:alert(1)',
    'orden-x://open',
    'xorden://open',
    ' orden://open',
    'orden:open',
    'ORDEN://open',
    'content://so.orden.Orden/files',
    '',
  ]
  expect(others.filter(isOwnLink)).toEqual([])
})
test('own links go out only through openInOrden, where a link names the note and its place but never the scheme or the action', () => {
  expect(readFileSync(join(SOURCE, 'lib/platform/src/tauri.ts'), 'utf8')).toContain('if (!isOwnLink(url)) throw')
  expect(using('openOwn(')).toEqual([])
  expect(using('openInOrden(').sort()).toEqual(['lib/chats-client/src/view/host.ts', 'lib/tasks-views/src/notes.ts'])
})
test('a phone app opens a link only by the ways that say so when it does not open', () => {
  const phones = /^(?:chat|todo|track)\.ts$|^lib\/(?:(?:chat|todo|track|phone)-app|chats-client|tasks-views|time)\//
  const silent = ['openExternal', 'openOwn', 'plugin-opener', 'window.open('].flatMap(using)
  expect(silent.filter((name) => phones.test(name))).toEqual([])
})
test('each app hears and reads its own scheme alone', () => {
  const apps = ORDEN_APPS.filter((app) => SCHEMES[app] !== 'orden')
  expect(using('heardLinks(').map((name) => name.split('/')[1])).toEqual(
    expect.arrayContaining(apps.map((app) => `${app}-app`)),
  )
  const chat = `c_${'a'.repeat(32)}`
  const readers: [string, (scheme: string) => boolean][] = [
    [SCHEMES.chat, (scheme) => chatPushLinkOf(`${scheme}://chat/${chat}?message=m1`) !== null],
    [SCHEMES.track, (scheme) => screenOf(`${scheme}://day`) === 'day'],
    [SCHEMES.todo, (scheme) => placeOf(`${scheme}://board`) === 'board'],
  ]
  for (const [own, reads] of readers) expect(REGISTERED.filter(reads)).toEqual([own])
})
