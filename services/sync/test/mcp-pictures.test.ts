import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { call, joined, type RpcView, signIn, testEnv, type TestEnv } from './harness'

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
const write = (path: string, content: string) => said('write_note', { space: 'Work', path, content })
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
    const made = await call(env, `/v1/spaces/${space}/notes`, {
      token,
      body: { path: 'Old.md', content: '![](assets/gone.png)\n' },
    })
    expect(made.status).toBe(201)
    expect(await write('Old.md', '![](assets/gone.png)\n\nMore.\n')).toContain('Saved')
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
