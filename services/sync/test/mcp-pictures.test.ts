import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { revOf } from '@orden/contracts'
import type { OpsResponse } from '@orden/sync-core'
import { call, joined, type RpcView, signIn, testEnv, type TestEnv } from './harness'
import { live } from './sync2'

let env: TestEnv
let token: string
let key: string
let space: string
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3])
const base64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes))
const hashOf = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')
const inline = (bytes: Uint8Array, alt = '') => `![${alt}](data:image/png;base64,${base64(bytes)})`
beforeEach(async () => {
  env = testEnv()
  token = await signIn(env, 'a@b.dev')
  space = (await call(env, '/v1/spaces', { token, body: { name: 'Work' } })).json.space.id
  key = (await call(env, '/v1/mcp/token', { token, body: { readOnly: false } })).json.token
})
afterEach(() => env.close())
async function answered(name: string, args: Record<string, unknown>) {
  const response = await call<RpcView>(env, '/mcp', {
    token: key,
    body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
  })
  return response.json.result.content[0] as { type: string; text?: string; data?: string }
}
const said = async (name: string, args: Record<string, unknown>) => (await answered(name, args)).text ?? ''
const noteText = (path: string) => said('read_note', { space: 'Work', path })
const write = (path: string, content: string, over = '') =>
  said('write_note', { space: 'Work', path, content, if_rev: revOf(over) })
describe('a picture an agent writes into a note through the cloud connector (lxorb/orden-issues#1872)', () => {
  test('as data is uploaded like a paste and written as the address the editor writes', async () => {
    expect(await write('Plot.md', `Before.\n\n${inline(PNG, 'The plot')}\n`)).toContain('Saved')
    const address = `https://orden.so/i/${hashOf(PNG)}.png`
    expect(await noteText('Plot.md')).toContain(`Before.\n\n![The plot](${address})`)
    expect(await noteText('Plot.md')).not.toContain('data:')
    const looked = await answered('read_picture', { address })
    expect(looked.type).toBe('image')
    expect(looked.data).toBe(base64(PNG))
  })
  test('named only by a path on its own computer is not saved, and it is told how to add it', async () => {
    const text = await write('Analysis.md', '# A\n\n![](assets/plot1.png)\n')
    expect(text).toContain('Not saved')
    expect(text).toContain('assets/plot1.png')
    expect(text).toContain('data:image/png;base64')
    expect(await noteText('Analysis.md')).toContain('No note at')
  })
  test('that is not a picture, or not in Orden, or one this account cannot see, is not saved', async () => {
    const words = base64(new TextEncoder().encode('words'))
    expect(await write('Odd.md', `![](data:image/png;base64,${words})\n`)).toContain('not a picture')
    const stranger = await signIn(env, 'stranger@b.dev')
    const theirs = new Uint8Array([137, 80, 78, 71, 9, 9, 9])
    const put = await call(env, `/v1/blobs/${hashOf(theirs)}`, {
      method: 'PUT',
      token: stranger,
      raw: theirs,
      headers: { 'content-type': 'image/png' },
    })
    expect(put.status).toBeLessThan(300)
    for (const hash of [hashOf(theirs), 'f'.repeat(64)]) {
      expect(await write('Taken.md', `![](https://orden.so/i/${hash}.png)\n`), hash).toContain('Not saved')
    }
  })
  test('the note already shows is kept, so an older broken one does not lock the note', async () => {
    const content = '![](assets/gone.png)\n'
    const made = await call(env, `/v1/spaces/${space}/notes`, { token, body: { path: 'Old.md', content } })
    expect(made.status).toBe(201)
    expect(await write('Old.md', `${content}\nMore.\n`, content)).toContain('Saved')
  })
})
describe('a picture an agent writes into a shared space (lxorb/orden-issues#1872)', () => {
  test('shows to the space’s members, like a pasted one', async () => {
    const member = await joined(env, token, space, 'member@b.dev', 'read')
    expect(await write('Shared.md', `${inline(PNG)}\n`)).toContain('Saved')
    expect((await call(env, `/i/${hashOf(PNG)}.png`, { token: member })).status).toBe(200)
  })
  test('uploaded before without a space is put into the space its note is written in', async () => {
    const member = await joined(env, token, space, 'member@b.dev', 'read')
    const own = new Uint8Array([137, 80, 78, 71, 5, 5, 5])
    await call(env, `/v1/blobs/${hashOf(own)}`, {
      method: 'PUT',
      token,
      raw: own,
      headers: { 'content-type': 'image/png' },
    })
    expect(await write('Mine.md', `![](https://orden.so/i/${hashOf(own)}.png)\n`)).toContain('Saved')
    expect((await call(env, `/i/${hashOf(own)}.png`, { token: member })).status).toBe(200)
  })
})
async function fileInSpace(name: string, bytes: Uint8Array): Promise<void> {
  live(env)
  await call(env, `/v2/spaces/${space}/prepare`, { token, method: 'POST' })
  const hash = hashOf(bytes)
  await call(env, `/v2/blobs/${hash}`, { method: 'PUT', token, raw: bytes, headers: { 'content-type': 'image/png' } })
  const answer = await call<OpsResponse>(env, `/v2/spaces/${space}/ops`, {
    token,
    body: { ops: [{ op: 'op-f', id: 'f-1', seen: 0, t: 'create', kind: 'file', parent: null, name, hash }] },
  })
  expect(answer.json.results[0], answer.text).toMatchObject({ id: 'f-1' })
}
describe('a picture linked by its file name in the space (lxorb/orden-issues#1959)', () => {
  test('is stored and written as its address, never kept as the name', async () => {
    const plot = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 7, 7, 7])
    await fileInSpace('abb-niveaulinien-g.png', plot)
    expect(await write('Niveaulinien.md', '![Niveaulinien](abb-niveaulinien-g.png)\n')).toContain('Saved')
    const text = await noteText('Niveaulinien.md')
    expect(text).toContain(`![Niveaulinien](https://orden.so/i/${hashOf(plot)}.png)`)
    expect(text).not.toContain('abb-niveaulinien-g.png')
  })
})
describe('add_picture through the cloud connector (lxorb/orden-issues#1959)', () => {
  const add = (args: Record<string, unknown>) => said('add_picture', { space: 'Work', path: 'Plot.md', ...args })
  const address = `https://orden.so/i/${hashOf(PNG)}.png`
  test('stores the bytes and writes the address with its words and size, at the end or after a heading', async () => {
    expect(await write('Plot.md', '# Plots\n\nFirst.\n\n# Later\n\nLast.\n')).toContain('Saved')
    expect(await add({ data: base64(PNG), alt: 'The plot', width: 320 })).toContain(address)
    expect((await noteText('Plot.md')).endsWith(`Last.\n\n![The plot|320](${address})\n`)).toBe(true)
    expect(await add({ data: `data:image/png;base64,${base64(PNG)}`, at: { heading: 'Plots' } })).toContain(address)
    expect(await noteText('Plot.md')).toContain(`First.\n\n![](${address})\n\n# Later`)
    const looked = await answered('read_picture', { address })
    expect(looked.data).toBe(base64(PNG))
  })
  test('makes the note when there is none, and refuses what is not a picture or a place the note lacks', async () => {
    expect(await add({ data: base64(PNG), at: { quote: 'nowhere' } })).toContain('does not say')
    expect(await noteText('Plot.md')).toContain('No note at')
    expect(await add({ data: base64(new TextEncoder().encode('words')) })).toContain('not a picture')
    expect(await add({ data: base64(PNG), width: -3 })).toContain('whole number')
    expect(await add({ data: base64(PNG) })).toContain('Added')
    expect(await noteText('Plot.md')).toContain(`![](${address})`)
  })
  test('is refused to a token that may only read', async () => {
    const reader = (await call(env, '/v1/mcp/token', { token, body: { readOnly: true } })).json.token
    const response = await call<RpcView>(env, '/mcp', {
      token: reader,
      body: {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'add_picture', arguments: { space: 'Work', path: 'Plot.md', data: base64(PNG) } },
      },
    })
    expect(response.json.result.content[0]?.text).toContain('may only read')
  })
})
