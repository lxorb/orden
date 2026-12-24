import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { base64UrlOf, digestOf } from '../src/sync-server/src/crypto'
import { expireClients } from '../src/sync-server-chats/src/oauth/clients'
import { call, mail, type RpcView, signIn, testEnv, type TestEnv } from './harness'

let env: TestEnv
beforeEach(() => {
  env = testEnv()
})
afterEach(() => {
  env.close()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
const ORIGIN = 'https://orden.so'
const CHATGPT = 'https://chatgpt.com/connector/oauth/abc123'
const CHALLENGE = 'c'.repeat(43)
const EMAIL = 'a@b.dev'
const form = (path: string, fields: Record<string, string>) =>
  call(env, path, {
    raw: new URLSearchParams(fields).toString(),
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
  })
const submit = (fields: Record<string, string>) => form('/oauth/authorize', { redirect_uri: CHATGPT, ...fields })
const exchange = (fields: Record<string, string>) =>
  form('/oauth/token', { grant_type: 'authorization_code', ...fields })
const refresh = (clientId: string, token: string) =>
  form('/oauth/token', { grant_type: 'refresh_token', refresh_token: token, client_id: clientId })
const register = (redirectUris = [CHATGPT], extra: Record<string, unknown> = {}, machine = '203.0.113.7') =>
  call(env, '/oauth/register', {
    body: { client_name: 'ChatGPT', redirect_uris: redirectUris, token_endpoint_auth_method: 'none', ...extra },
    headers: { 'cf-connecting-ip': machine },
  })
const registered = async (...given: Parameters<typeof register>) => (await register(...given)).json.client_id
const authorize = (params: Record<string, string>) =>
  call(
    env,
    `/oauth/authorize?${new URLSearchParams({
      response_type: 'code',
      redirect_uri: CHATGPT,
      state: 'xyz',
      code_challenge: CHALLENGE,
      code_challenge_method: 'S256',
      resource: `${ORIGIN}/mcp`,
      ...params,
    }).toString()}`,
  )
const sentTo = (answer: { headers: Headers }) => new URL(answer.headers.get('location')!)
const count = (table: string) => (env.db.prepare(`select count(*) as n from ${table}`).get() as { n: number }).n
interface Wanted {
  write?: boolean
  email?: string
  clientId?: string
  redirect?: string
}
async function consent({ write = false, email = EMAIL, clientId, redirect = CHATGPT }: Wanted = {}) {
  const client_id = clientId ?? (await registered())
  const verifier = 'v'.repeat(20) + Math.random().toString(36).slice(2).padEnd(30, 'x')
  const ask = {
    client_id,
    redirect_uri: redirect,
    state: 'xyz',
    code_challenge: base64UrlOf(await digestOf(verifier)),
    resource: `${ORIGIN}/mcp`,
    email,
  }
  const mailed = /(\d{3}) (\d{3})/.exec(await mail(() => submit({ ...ask, action: 'send' })))
  const answer = await submit({
    ...ask,
    action: 'allow',
    code: `${mailed?.[1]}${mailed?.[2]}`,
    ...(write ? { write: '1' } : {}),
  })
  return { answer, client_id, verifier }
}
async function allowed(wanted: Wanted = {}) {
  const { answer, client_id, verifier } = await consent(wanted)
  expect(answer.status).toBe(302)
  const ask = { client_id, code_verifier: verifier, code: sentTo(answer).searchParams.get('code')! }
  return { ask, at: sentTo(answer) }
}
async function connect(wanted: Wanted = {}) {
  const { ask, at } = await allowed(wanted)
  const tokens = await exchange({ ...ask, redirect_uri: wanted.redirect ?? CHATGPT, resource: `${ORIGIN}/mcp` })
  return { tokens, at, clientId: ask.client_id }
}
const rpc = (token: string, method: string, params?: Record<string, unknown>) =>
  call<RpcView>(env, '/mcp', { token, body: { jsonrpc: '2.0', id: 1, method, params } })
const tool = async (token: string, name: string, given: Record<string, unknown> = {}) =>
  (await rpc(token, 'tools/call', { name, arguments: given })).json.result.content[0]!.text
describe('what a client can find out on its own', () => {
  test('the authorization server describes itself, to a browser as well', async () => {
    const response = await call(env, '/.well-known/oauth-authorization-server', {
      headers: { origin: 'http://localhost:6274' },
    })
    expect(response.headers.get('access-control-allow-origin')).toBe('*')
    expect(response.json).toMatchObject({
      issuer: ORIGIN,
      authorization_endpoint: `${ORIGIN}/oauth/authorize`,
      token_endpoint: `${ORIGIN}/oauth/token`,
      registration_endpoint: `${ORIGIN}/oauth/register`,
      code_challenge_methods_supported: ['S256'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    })
  })
  test('the connector says which server signs people in, at both well-known paths', async () => {
    for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
      expect((await call(env, path)).json, path).toMatchObject({
        resource: `${ORIGIN}/mcp`,
        authorization_servers: [ORIGIN],
        scopes_supported: ['notes:read', 'notes:write'],
        resource_name: 'Orden',
      })
    }
  })
  test('a refused connector request points at the metadata, and a bad token is called that', async () => {
    const nobody = await call(env, '/mcp', { body: { jsonrpc: '2.0', id: 1, method: 'ping' } })
    expect(nobody.status).toBe(401)
    const said = nobody.headers.get('www-authenticate')
    expect(said).toContain(`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`)
    expect(said).not.toContain('invalid_token')
    const bad = await rpc('orden_nonsense', 'ping')
    expect(bad.status).toBe(401)
    expect(bad.headers.get('www-authenticate')).toContain('error="invalid_token"')
  })
  test('there is no stream to open', async () => {
    expect((await call(env, '/mcp')).status).toBe(405)
  })
})
describe('registering', () => {
  test('hands a public client an id and no secret, and the same id when it asks again', async () => {
    const response = await register()
    expect(response.status).toBe(201)
    expect(response.json.client_id).toBeTruthy()
    expect(response.json.client_secret).toBeUndefined()
    expect(response.json).toMatchObject({ token_endpoint_auth_method: 'none', redirect_uris: [CHATGPT] })
    expect(await registered()).toBe(response.json.client_id)
  })
  test('takes the callbacks the apps use, up to twenty', async () => {
    const used = [
      'https://claude.ai/api/mcp/auth_callback',
      'http://localhost:3118/callback',
      'http://127.0.0.1:33418',
      'cursor://anysphere.cursor-mcp/oauth/callback',
    ]
    const more = (many: number) => Array.from({ length: many }, (_, index) => `https://claude.ai/cb/${index}`)
    expect((await register([...used, ...more(16)])).status).toBe(201)
    for (const refused of [['http://example.com/callback'], [], more(21)]) {
      const response = await register(refused)
      expect(response.status).toBe(400)
      expect(response.json.error).toBe('invalid_redirect_uri')
    }
  })
  test('mints a secret for a client that wants one, and then insists on it', async () => {
    const { json } = await register([CHATGPT], { token_endpoint_auth_method: 'client_secret_post' })
    expect(json.client_secret).toMatch(/^[0-9a-f]{64}$/)
    expect(json.token_endpoint_auth_method).toBe('client_secret_post')
    const asked = { client_id: json.client_id, code: 'x', code_verifier: 'y'.repeat(43) }
    for (const sent of [asked, { ...asked, client_secret: 'nope' }]) {
      const refused = await exchange(sent)
      expect(refused.status).toBe(401)
      expect(refused.json.error).toBe('invalid_client')
    }
    expect((await exchange({ ...asked, client_secret: json.client_secret })).json.error).toBe('invalid_grant')
  })
  test('stops at a number of new ones an hour from one machine, and at none it already knows', async () => {
    for (let at = 0; at < 20; at++) await registered([CHATGPT], { client_name: `One ${at}` })
    const refused = await register([CHATGPT], { client_name: 'One more' })
    expect(refused.status).toBe(429)
    expect(refused.json.error).toBe('temporarily_unavailable')
    expect((await register([CHATGPT], { client_name: 'One 0' })).status).toBe(201)
    expect((await register([CHATGPT], { client_name: 'Elsewhere' }, '198.51.100.4')).status).toBe(201)
  })
  test('stops altogether at as many as the table keeps, also when another takes the last place', async () => {
    const insert = env.db.prepare(
      `insert into oauth_clients (id, name, redirect_uris, created_at, used_at)
       values (?, 'Client', '["https://example.com/cb"]', 1, 1)`,
    )
    for (let at = 0; at < 4999; at++) insert.run(`c-${at}`)
    env.justBefore(/insert into oauth_clients/, () => insert.run('quicker'))
    for (const when of ['raced', 'full']) expect((await register()).status, when).toBe(503)
    expect(count('oauth_clients')).toBe(5000)
  })
})
describe('asking for consent', () => {
  test('shows the client by name, in no frame', async () => {
    const response = await authorize({ client_id: await registered() })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(response.headers.get('x-frame-options')).toBe('DENY')
    expect(response.text).toContain('Connect ChatGPT')
  })
  test('keeps on a page, and never redirects, what it cannot trust an address of', async () => {
    const client_id = await registered()
    for (const params of [
      { client_id: 'nobody' },
      { client_id, redirect_uri: 'https://evil.example/cb' },
      { client_id, state: 'x'.repeat(2000) },
    ]) {
      const response = await authorize(params)
      expect(response.status).toBe(400)
      expect(response.headers.get('location')).toBeNull()
    }
  })
  test('sends the client an error when its request is not one this server takes', async () => {
    const client_id = await registered()
    for (const [params, error] of [
      [{ code_challenge: '' }, 'invalid_request'],
      [{ code_challenge: 'x'.repeat(42) }, 'invalid_request'],
      [{ code_challenge: 'x'.repeat(44) }, 'invalid_request'],
      [{ resource: 'https://other.example/mcp' }, 'invalid_target'],
    ] as const) {
      const at = sentTo(await authorize({ client_id, ...params }))
      expect(at.origin + at.pathname).toBe(CHATGPT)
      expect(Object.fromEntries(at.searchParams)).toMatchObject({ error, state: 'xyz', iss: ORIGIN })
    }
  })
  test('takes nothing in the second step that the first would refuse', async () => {
    const asked = { client_id: await registered(), code_challenge: CHALLENGE, action: 'send', email: EMAIL }
    for (const smuggled of [{ scope: 'notes:read notes:everything' }, { code_challenge: 'short' }]) {
      const response = await submit({ ...asked, ...smuggled })
      expect(response.status).toBe(400)
      expect(response.text).toContain('not complete')
    }
  })
  test('lets a local app answer on whichever port it has', async () => {
    const response = await authorize({
      client_id: await registered(['http://localhost/callback']),
      redirect_uri: 'http://localhost:3118/callback',
    })
    expect(response.status).toBe(200)
    expect(response.text).toContain('value="http://localhost:3118/callback"')
  })
  test('offers writing only when the client asked for it', async () => {
    const asked = { client_id: await registered(), code_challenge: CHALLENGE, action: 'send', email: EMAIL }
    const offered = async (scope: string) => (await submit({ ...asked, scope })).text.includes('change my notes')
    expect(await offered('notes:read')).toBe(false)
    expect(await offered('notes:read notes:write')).toBe(true)
  })
  test('says no to the client when the person does', async () => {
    const response = await submit({
      client_id: await registered(),
      state: 'xyz',
      code_challenge: CHALLENGE,
      action: 'deny',
    })
    const { searchParams } = sentTo(response)
    expect(searchParams.get('error')).toBe('access_denied')
    expect(searchParams.get('state')).toBe('xyz')
  })
  test('keeps a wrong code on the page', async () => {
    const ask = { client_id: await registered(), code_challenge: CHALLENGE, email: EMAIL }
    await mail(() => submit({ ...ask, action: 'send' }))
    const response = await submit({ ...ask, action: 'allow', code: '000000' })
    expect(response.status).toBe(200)
    expect(response.text).toContain('not right')
  })
})
describe('connecting', () => {
  test('ends with a token that reaches the notes, of an address never seen before too', async () => {
    const { tokens, at } = await connect({ email: 'new@b.dev' })
    expect(at.searchParams.get('state')).toBe('xyz')
    expect(at.searchParams.get('iss')).toBe(ORIGIN)
    expect(tokens.status).toBe(200)
    expect(tokens.json).toMatchObject({ token_type: 'Bearer', scope: 'notes:read' })
    expect(tokens.json.access_token).toMatch(/^orden_/)
    expect(tokens.headers.get('cache-control')).toBe('no-store')
    expect(await tool(tokens.json.access_token, 'list_spaces')).toBe('Notes')
  })
  test('reads and writes only what the person allowed', async () => {
    const session = await signIn(env, EMAIL)
    await call(env, '/v1/spaces', { token: session, body: { name: 'Work' } })
    const note = { space: 'Work', path: 'a.md', content: 'x' }
    const wrote = async (write: boolean) =>
      tool((await connect({ write })).tokens.json.access_token, 'write_note', note)
    expect(await wrote(false)).toContain('only read')
    expect(await wrote(true)).toContain('Saved')
  })
  test('takes the token request as JSON too', async () => {
    const { ask } = await allowed()
    const tokens = await call(env, '/oauth/token', { body: { grant_type: 'authorization_code', ...ask } })
    expect(tokens.status).toBe(200)
  })
  test('refuses the wrong verifier, another client and a token for somewhere else', async () => {
    const other = await registered([CHATGPT], { client_name: 'Other' })
    for (const [wrong, error] of [
      [{ code_verifier: 'w'.repeat(50) }, 'invalid_grant'],
      [{ client_id: other }, 'invalid_grant'],
      [{ resource: 'https://other.example' }, 'invalid_target'],
    ] as const) {
      const tokens = await exchange({ ...(await allowed()).ask, ...wrong })
      expect(tokens.status).toBe(400)
      expect(tokens.json.error).toBe(error)
    }
  })
  test('spends a code once when it is presented twice at the same moment', async () => {
    const { ask } = await allowed()
    const prepare = env.DB.prepare.bind(env.DB)
    env.DB.prepare = (sql: string) => {
      const statement = prepare(sql)
      if (!sql.includes('oauth_codes where code_hash')) return statement
      const first = statement.first.bind(statement)
      return Object.assign(statement, {
        first: async () => {
          const row: unknown = await first()
          await new Promise((resolve) => setTimeout(resolve, 20))
          return row
        },
      })
    }
    const answers = await Promise.all([exchange(ask), exchange(ask)])
    expect(answers.map((one) => one.status).sort()).toEqual([200, 400])
    expect(count('oauth_grants')).toBe(1)
  })
  test('clears away the codes nobody redeemed as the next one is written', async () => {
    await connect()
    env.db
      .prepare(
        `insert into oauth_codes (code_hash, client_id, user_id, redirect_uri, challenge, read_only, expires_at)
         select 'stale', 'someone', id, 'https://chatgpt.com/cb', 'x', 1, 1 from users`,
      )
      .run()
    await connect()
    expect(count('oauth_codes')).toBe(0)
  })
})
describe('refreshing', () => {
  test('hands out new tokens and retires the old access token, time after time', async () => {
    const { tokens, clientId } = await connect()
    const first = await refresh(clientId, tokens.json.refresh_token)
    const second = await refresh(clientId, first.json.refresh_token)
    expect(second.status).toBe(200)
    expect((await rpc(tokens.json.access_token, 'ping')).status).toBe(401)
    expect((await rpc(first.json.access_token, 'ping')).status).toBe(401)
    expect((await rpc(second.json.access_token, 'ping')).status).toBe(200)
  })
  test('revokes the whole grant when a rotated token comes back, whichever client brings it', async () => {
    const other = await registered([CHATGPT], { client_name: 'Other' })
    for (const back of [null, other]) {
      const { tokens, clientId } = await connect()
      const first = await refresh(clientId, tokens.json.refresh_token)
      const again = await refresh(back ?? clientId, tokens.json.refresh_token)
      expect(again.status).toBe(401)
      expect(again.json.error).toBe('invalid_grant')
      expect((await rpc(first.json.access_token, 'ping')).status).toBe(401)
      expect(count('oauth_grants')).toBe(0)
    }
  })
  test('refuses another client and a token it never issued, and leaves the grant alone', async () => {
    const { tokens, clientId } = await connect()
    const other = await registered([CHATGPT], { client_name: 'Other' })
    expect((await refresh(other, tokens.json.refresh_token)).json.error).toBe('invalid_grant')
    expect((await refresh(clientId, 'ordenr_made_up')).json.error).toBe('invalid_grant')
    expect((await rpc(tokens.json.access_token, 'ping')).status).toBe(200)
  })
  test('treats a token another request rotated meanwhile as spent', async () => {
    const { tokens, clientId } = await connect()
    env.justBefore(/update oauth_grants\s+set access_hash/, () =>
      env.db.prepare("update oauth_grants set previous_refresh_hash = refresh_hash, refresh_hash = 'won'").run(),
    )
    const refreshed = await refresh(clientId, tokens.json.refresh_token)
    expect(refreshed.status).toBe(401)
    expect(refreshed.json.error).toBe('invalid_grant')
    expect(count('oauth_grants')).toBe(0)
  })
})
describe('a client that describes itself at a URL', () => {
  const CLAUDE_CODE = 'https://claude.ai/oauth/claude-code-client-metadata'
  const DOCUMENT = {
    client_id: CLAUDE_CODE,
    client_name: 'Claude Code',
    redirect_uris: ['http://localhost/callback', CHATGPT],
  }
  function answering(answer: () => Response) {
    const asked = vi.fn(() => Promise.resolve(answer()))
    vi.stubGlobal('fetch', asked)
    return asked
  }
  test('is taken at its word, port and all', async () => {
    answering(() => Response.json(DOCUMENT))
    const { tokens, at } = await connect({ clientId: CLAUDE_CODE, redirect: 'http://localhost:3118/callback' })
    expect(at.origin).toBe('http://localhost:3118')
    expect(tokens.status).toBe(200)
    const listed = await call(env, '/v1/mcp/token', { token: await signIn(env, EMAIL) })
    expect(listed.json.clients[0]!.name).toBe('Claude Code')
  })
  test('is refused when the document is missing, names another or is too large, said or not', async () => {
    const long = JSON.stringify({ ...DOCUMENT, client_name: 'x'.repeat(80_000) })
    for (const answer of [
      () => new Response('not found', { status: 404 }),
      () => Response.json({ ...DOCUMENT, client_id: 'https://elsewhere.example/x' }),
      () => Response.json(DOCUMENT, { headers: { 'content-length': String(64 * 1024 * 1024) } }),
      () => new Response(new Blob([long]).stream()),
    ]) {
      const asked = answering(answer)
      expect((await authorize({ client_id: CLAUDE_CODE })).status).toBe(400)
      expect(asked).toHaveBeenCalledOnce()
    }
  })
  test('is not fetched when it names this machine or an address', async () => {
    const asked = answering(() => Response.json({}))
    for (const host of ['127.0.0.1', 'localhost', '[::1]', '10.0.0.1']) {
      expect((await authorize({ client_id: `https://${host}/metadata` })).status, host).toBe(400)
    }
    expect(asked).not.toHaveBeenCalled()
  })
})
describe('what the settings show', () => {
  const clientsOf = async (token: string) => (await call(env, '/v1/mcp/token', { token })).json.clients
  test('is the connected clients, which their own account and no other lets go', async () => {
    const session = await signIn(env, EMAIL)
    const { tokens } = await connect({ write: true })
    const [client, ...more] = await clientsOf(session)
    expect(more).toEqual([])
    expect(client).toMatchObject({ name: 'ChatGPT', readOnly: false })
    const letGo = (token: string) => call(env, `/v1/mcp/clients/${client!.id}`, { token, method: 'DELETE' })
    await letGo(await signIn(env, 'other@b.dev'))
    expect((await rpc(tokens.json.access_token, 'ping')).status).toBe(200)
    expect((await letGo(session)).status).toBe(200)
    expect(await clientsOf(session)).toEqual([])
    expect((await rpc(tokens.json.access_token, 'ping')).status).toBe(401)
  })
  test('takes no new one through an address that left the account while the program was being let in', async () => {
    const session = await signIn(env, EMAIL)
    env.db
      .prepare("insert into user_addresses (email, user_id, created_at) select 'second@b.dev', id, 1 from users")
      .run()
    env.beforeBatch(/insert into oauth_codes/, async () => {
      const gone = await call(env, '/v1/account/addresses/second', { token: session, method: 'DELETE' })
      expect(gone.status).toBe(200)
    })
    expect((await consent({ email: 'second@b.dev' })).answer.text).toContain('That code has expired')
    expect(count('oauth_codes')).toBe(0)
  })
  test('is empty too when every other session is ended while a program is being let in', async () => {
    const session = await signIn(env, EMAIL)
    const { ask } = await allowed()
    env.beforeBatch(/insert into oauth_grants/, async () => {
      expect((await call(env, '/v1/sessions', { token: session, method: 'DELETE' })).status).toBe(200)
    })
    expect((await exchange(ask)).json.error).toBe('invalid_grant')
    expect(count('oauth_grants')).toBe(0)
  })
  test('is empty once every other session is ended, and no code waits to be exchanged', async () => {
    const session = await signIn(env, EMAIL)
    const { tokens, clientId } = await connect({ write: true })
    const { ask } = await allowed({ clientId })
    expect((await call(env, '/v1/sessions', { token: session, method: 'DELETE' })).status).toBe(200)
    expect((await rpc(tokens.json.access_token, 'ping')).status).toBe(401)
    expect((await refresh(clientId, tokens.json.refresh_token)).status).toBe(400)
    expect((await exchange(ask)).json.error).toBe('invalid_grant')
    expect(await clientsOf(session)).toEqual([])
    expect((await call(env, '/v1/me', { token: session })).status).toBe(200)
  })
})
describe('how many apps one account connects', () => {
  beforeEach(() => signIn(env, EMAIL))
  let made = 0
  function connected(...clients: string[]) {
    const insert = env.db.prepare(
      `insert into oauth_grants
         (id, user_id, client_id, client_name, read_only, access_hash, access_expires_at, refresh_hash, created_at)
       select ?1, id, ?2, 'Something', 1, ?1, ?3, ?1, ?3 from users`,
    )
    for (const client of clients) insert.run(`g-${made++}`, client, Date.now())
  }
  const others = (many: number) => Array.from({ length: many }, (_, at) => `other-${at}`)
  test('stops at a number of them, but not for an app that is already there', async () => {
    const clientId = await registered()
    connected(...others(19), clientId)
    expect((await consent({ clientId })).answer.status).toBe(302)
    const { answer } = await consent({ clientId: await registered([CHATGPT], { client_name: 'New' }) })
    expect(answer.status).toBe(409)
    expect(answer.text).toContain('as many apps as one account connects')
  })
  test('stops at as many connections as the settings can list, also when the last one is taken meanwhile', async () => {
    const clientId = await registered()
    connected(...Array.from({ length: 199 }, () => clientId))
    const { ask } = await allowed({ clientId })
    env.justBefore(/insert into oauth_grants/, () => connected(clientId))
    expect((await exchange(ask)).json.error).toBe('invalid_grant')
    expect((await consent({ clientId })).answer.status).toBe(409)
    expect(count('oauth_grants')).toBe(200)
  })
})
describe('a client that registered and never came back', () => {
  const longAgo = () =>
    env.db.prepare('update oauth_clients set used_at = ?').run(Date.now() - 30 * 24 * 60 * 60 * 1000 - 1000)
  const expired = () => expireClients(env, Date.now())
  test('is let go once a month has passed, and not before', async () => {
    const client_id = await registered()
    expect(await expired()).toBe(0)
    longAgo()
    expect(await expired()).toBe(1)
    expect((await authorize({ client_id })).text).toContain('not known here')
  })
  test('stays while somebody is connected through it, or halfway there', async () => {
    const { ask } = await allowed()
    longAgo()
    expect(await expired()).toBe(0)
    await exchange(ask)
    longAgo()
    expect(await expired()).toBe(0)
  })
  test('is stamped again by a consent, so signing in keeps it', async () => {
    const clientId = await registered()
    longAgo()
    await connect({ clientId })
    env.db.prepare('delete from oauth_grants').run()
    expect(await expired()).toBe(0)
  })
})
