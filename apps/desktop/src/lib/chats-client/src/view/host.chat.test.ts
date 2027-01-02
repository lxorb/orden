import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { HERE, providePort } from '@orden/contracts'
import { placeWritten } from '@orden/markdown/links'
import { afterEach, expect, test, vi } from 'vitest'
import type { ChatEntry } from '../shapes'

const CHAT = `c_${'1'.repeat(32)}`
const entry = { id: CHAT, space: 'space-1', root: null, path: null, name: 'Plans' } as ChatEntry
let ready = true
vi.mock('./source.svelte', () => ({
  store: () => ({ ready, me: null, entry: (id: string) => (id === CHAT ? entry : null) }),
}))
const { account } = await import('../../../accounts/src/api')
const { host, hostChats } = await import('./host')
const { openChatLink } = await import('./open')
const { bodyHtml } = await import('./body')
const { chatRowMenu } = await import('./row-menu')
let undo: (() => void) | null = null
afterEach(() => {
  undo?.()
  undo = null
})
test('with no host every chat is here, nothing is a file, and nothing offers what needs the workspace', () => {
  expect(host().here([entry])).toEqual([entry])
  expect([host().opens(entry), host().isOpen(entry), host().makesIn(), host().activeRoot()]).toEqual([
    false,
    false,
    null,
    null,
  ])
  expect([host().saveAsNote, host().addAsTask, host().askOrden]).toEqual([null, null, null])
  expect(chatRowMenu(entry)).toEqual([])
})
test('a chat with no file here but one on the account is renamed and deleted through the account', () => {
  const remote = { makeIn: vi.fn(), rename: vi.fn(), remove: vi.fn() }
  undo = hostChats({ remote })
  const words = (rows: ReturnType<typeof chatRowMenu>) => rows.map((one) => one?.label ?? '-')
  expect(words(chatRowMenu({ ...entry, file: 'n1', role: 'write' }))).toEqual([
    'Rename',
    'Notifications',
    'Copy link',
    '-',
    'Delete',
  ])
  expect(words(chatRowMenu({ ...entry, file: 'n1', role: 'read' }))).toEqual(['Notifications', 'Copy link'])
  expect(chatRowMenu({ ...entry, role: 'write' })).toEqual([])
})
test('a chat with a file here ends with what every other file of the workspace ends with', () => {
  const away = vi.fn(() => [
    null,
    { label: 'Archive', icon: [], run: vi.fn() },
    { label: 'Delete', icon: [], run: vi.fn() },
  ])
  undo = hostChats({ away, canWrite: () => true })
  const said = chatRowMenu({ ...entry, path: '/s/Plans.chat' }).map((one) => one?.label ?? '-')
  expect(said).toEqual(['Rename', 'Notifications', 'Copy link', '-', 'Archive', 'Delete'])
  expect(away).toHaveBeenCalledWith('/s/Plans.chat')
})
test('a note link in a message is a link with no workspace, and words where a workspace finds no note', () => {
  expect(bodyHtml('See [[Work/Trip: plans]] today', HERE)).toContain('<a class="wikilink" href="Work/Trip%3a%20plans">')
  undo = hostChats({ linkTarget: () => null })
  expect(bodyHtml('See [[Plans]] today', HERE)).toContain('Plans')
  expect(bodyHtml('See [[Plans]] today', HERE)).not.toContain('<a')
})
test('with no workspace every link to a note goes to Orden, and one that nothing opens says so', async () => {
  const [opened, said]: [string[], string[]] = [[], []]
  const unhear = providePort('shell.notice', { say: (words) => void said.push(words) })
  const press = { button: 0, ctrlKey: false, metaKey: false, shiftKey: false }
  const jump = { path: null, target: 'A&B', heading: 'Then', block: null, page: null }
  const each = [
    () => host().openPlace(placeWritten('Work/Trip%20plans.md#%5Eday%2D1'), HERE),
    () => host().followNote(HERE, jump, press),
    () => host().openNote('Plan.md'),
    () => host().followHref('https://orden.so/', press),
  ]
  vi.stubGlobal('window', { open: (url: string) => void opened.push(url) })
  for (const one of each) one()
  await vi.waitFor(() => expect(opened).toHaveLength(4))
  expect([opened, said]).toEqual([
    [
      'orden://open?path=Work%2FTrip+plans.md&block=day-1',
      'orden://open?path=A%26B&heading=Then',
      'orden://open?path=Plan.md',
      'https://orden.so/',
    ],
    [],
  ])
  vi.stubGlobal('window', {
    open: () => {
      throw new Error('no app takes it')
    },
  })
  for (const one of [...each, () => host().openPlace(placeWritten('#Then'), HERE)]) one()
  await vi.waitFor(() => expect(said).toHaveLength(5))
  const [orden, link] = ['Could not open Orden.', 'This link can’t be opened']
  expect([...said].sort()).toEqual([orden, orden, orden, link, link])
  unhear()
  vi.unstubAllGlobals()
})
test('a chat link opens the chat by what the host says, with no path to go by', async () => {
  const opened: [string, string | undefined][] = []
  undo = hostChats({ opens: () => true, openEntry: (one, message) => opened.push([one.id, message]) })
  await openChatLink(`orden://chat/${CHAT}/m7`)
  expect(opened).toEqual([[CHAT, 'm7']])
})
test('a chat link is not waited over with nobody signed in', async () => {
  const openEntry = vi.fn()
  undo = hostChats({ opens: () => true, openEntry })
  ready = false
  await account.restore()
  await openChatLink(`orden://chat/c_${'2'.repeat(32)}/m7`)
  expect(openEntry).not.toHaveBeenCalled()
})
test('the host given goes away again when it is taken back', () => {
  hostChats({ activeRoot: () => '/here' })()
  expect(host().activeRoot()).toBeNull()
})
test('no view file reaches the workspace, its tabs, files or links but the one that hosts the full Orden', () => {
  const kept = [
    'workspace',
    'documents',
    'file-writes',
    'file-ops',
    'sidebar',
    'link-index',
    'link-format',
    'sync-store',
  ]
  const beside = new Set(['host-here.ts', 'keep.ts', 'ChatLinks.svelte'])
  const reaching = readdirSync(import.meta.dirname)
    .filter((name) => /\.(ts|svelte)$/.test(name) && !name.includes('.test.') && !beside.has(name))
    .filter((name) => {
      const text = readFileSync(join(import.meta.dirname, name), 'utf8')
      return kept.some((module) =>
        new RegExp(`^\\s*import (?!type ).*'\\.\\./\\.\\./\\.\\./${module}/src/api'`, 'm').test(text),
      )
    })
  expect(reaching).toEqual([])
})
