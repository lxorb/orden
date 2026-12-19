import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { AGENT_ALIASES } from '@orden/contracts'
import { call, type RpcView, signIn, testEnv, type TestEnv } from './harness'

type Listed = readonly {
  name: string
  inputSchema: { properties: Record<string, { type: string | readonly string[] }>; required?: readonly string[] }
}[]
const kindOf = (said: string | readonly string[]): string =>
  typeof said === 'string' ? said : said.filter((one) => one !== 'null').join()
const RIGHT: Record<string, unknown> = { string: 'x', integer: 1, boolean: true, object: {}, array: ['x'] }
const WRONG: Record<string, { values: unknown[]; kind: string }> = {
  string: { values: [7], kind: 'words' },
  integer: { values: ['5', 1.5], kind: 'a whole number' },
  boolean: { values: ['true'], kind: 'true or false' },
  object: { values: ['x', ['x']], kind: 'an object' },
  array: { values: ['x', [7], ['a', null]], kind: 'a list of words' },
}
let env: TestEnv
let key: string
beforeEach(async () => {
  env = testEnv()
  const token = await signIn(env, 'a@b.dev')
  await call(env, '/v1/settings', {
    method: 'PATCH',
    token,
    body: { hiddenKinds: ['experimental', 'experimental-bases', 'experimental-chats'] },
  })
  key = (await call(env, '/v1/mcp/token', { token, body: { readOnly: false } })).json.token
})
afterEach(() => env.close())
async function listed(): Promise<Listed> {
  const response = await call<RpcView>(env, '/mcp', {
    token: key,
    body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
  })
  return response.json.result.tools as unknown as Listed
}
async function rawTool(name: string, given: unknown) {
  const response = await call<RpcView>(env, '/mcp', {
    token: key,
    body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: given } },
  })
  return response.json.result.content[0]?.text ?? ''
}
async function tool(name: string, args: Record<string, unknown>) {
  const response = await call<RpcView>(env, '/mcp', {
    token: key,
    body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
  })
  return response.json.result.content[0]?.text ?? ''
}
describe('every tool of the account', () => {
  test('says no to an argument it does not take, by its name, every gate open so every tool is listed', async () => {
    const all = await listed()
    expect(all).toHaveLength(18)
    for (const { name } of all) expect(await tool(name, { nonsense: 1 }), name).toBe(`${name} takes no nonsense.`)
  })
  test('says no to an argument of the wrong kind, by its name and the kind it takes', async () => {
    for (const { name, inputSchema } of await listed()) {
      for (const [argument, { type: said }] of Object.entries(inputSchema.properties)) {
        const type = kindOf(said)
        const wrong = WRONG[type]
        if (!wrong) throw new Error(`no wrong value for a ${type}`)
        for (const value of wrong.values) {
          expect(await tool(name, { [argument]: value }), `${name}.${argument}`).toBe(
            `${name} takes ${argument} as ${wrong.kind}.`,
          )
        }
      }
    }
  })
  test('says in its schema that it takes nothing else', async () => {
    for (const { name, inputSchema } of await listed())
      expect(inputSchema, name).toHaveProperty('additionalProperties', false)
  })
  test('reads every alias of the one table Orden reads as the argument it stands for', async () => {
    const shared = (await listed()).filter(({ name }) => AGENT_ALIASES[name])
    expect(shared.map(({ name }) => name)).toEqual(expect.arrayContaining(['add_task', 'update_task', 'write_note']))
    for (const { name, inputSchema } of shared) {
      for (const [alias, { to }] of Object.entries(AGENT_ALIASES[name] ?? {})) {
        expect(Object.keys(inputSchema.properties), `${name}.${alias} stands for ${to}`).toContain(to)
        const type = kindOf(inputSchema.properties[to]?.type ?? [])
        const value = WRONG[type]?.values[0]
        const answer = await tool(name, { [alias]: value })
        expect(answer, `${name}.${alias}`).toBe(await tool(name, { [to]: value }))
        expect(answer, `${name}.${alias}`).toBe(`${name} takes ${to} as ${WRONG[type]?.kind}.`)
      }
    }
  })
  test('says which argument it needs when one it needs is not given or null, before it runs', async () => {
    for (const { name, inputSchema } of await listed()) {
      const needed = inputSchema.required ?? []
      for (const missing of needed) {
        const others = needed.filter((one) => one !== missing)
        const valueOf = (one: string) => RIGHT[kindOf(inputSchema.properties[one]?.type ?? [])]
        const given = Object.fromEntries(others.map((one) => [one, valueOf(one)]))
        expect(await tool(name, given), `${name} without ${missing}`).toBe(`say ${missing}`)
        expect(await tool(name, { ...given, [missing]: null }), `${name} with ${missing} null`).toBe(`say ${missing}`)
      }
    }
  })
})
describe('a call', () => {
  test('to a tool nobody has is answered as such, with arguments or without', async () => {
    expect(await tool('list_task', { label: 'home' })).toBe('No tool called list_task.')
    expect(await tool('list_task', {})).toBe('No tool called list_task.')
  })
  test('with arguments that are not an object is refused, and with none or null is a call with none', async () => {
    for (const given of [['x'], 'x', 7]) {
      expect(await rawTool('list_chats', given)).toBe('list_chats takes its arguments as an object.')
    }
    expect(await rawTool('list_spaces', null)).not.toMatch(/takes/)
    expect(await rawTool('list_spaces', undefined)).not.toMatch(/takes/)
  })
})
describe('a chat tool', () => {
  test('refuses a word for a flag or a number rather than reading it the other way', async () => {
    expect(await tool('react', { chat: 'x', message: 'y', emoji: '👍', on: 'false' })).toBe(
      'react takes on as true or false.',
    )
    expect(await tool('read_chat', { chat: 'x', limit: '5' })).toBe('read_chat takes limit as a whole number.')
    expect(await tool('list_chats', { unread: 'true' })).toBe('list_chats takes unread as true or false.')
  })
  test('takes null as not given', async () => {
    expect(await tool('list_chats', { space: null, unread: null })).not.toMatch(/takes/)
  })
})
