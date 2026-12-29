import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { ai, complete, listModels, localCli, type Provider, providerFetch, signOut, wasStopped } from '../src/api'

vi.hoisted(() => {
  const held = new Map<string, string>()
  const storage = {
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => void held.set(key, value),
    removeItem: (key: string) => void held.delete(key),
    key: (index: number) => [...held.keys()][index] ?? null,
    get length() {
      return held.size
    },
    clear: () => held.clear(),
  }
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true })
})
const road = vi.hoisted(() => ({
  desktop: false,
  ring: Object.fromEntries<string>([]),
  asked: [] as { command: string; args: Record<string, unknown> }[],
  answer: (_args: Record<string, unknown>): Promise<unknown> => Promise.resolve(null),
}))
const FakeChannel = vi.hoisted(
  () =>
    class {
      onmessage: (value: unknown) => void = () => undefined
    },
)
vi.mock('../../crate/src/native', () => ({
  Channel: FakeChannel,
}))
vi.mock('../../platform/src/tauri', async (original) => {
  const real = await original<{ invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown> }>()
  return {
    get isDesktop() {
      return road.desktop
    },
    invoke: (command: string, args: Record<string, unknown> = {}) => {
      const name = String(args.name)
      if (command === 'secret_read') return Promise.resolve(road.ring[name] ?? null)
      if (command === 'secret_write') road.ring[name] = String(args.secret)
      if (command === 'secret_forget') Reflect.deleteProperty(road.ring, name)
      if (/^secret_(write|forget)/.test(command)) return Promise.resolve(null)
      if (!/^ai_fetch|^secret_copies/.test(command)) return real.invoke(command, args)
      road.asked.push({ command, args })
      return command === 'ai_fetch' ? road.answer(args) : Promise.resolve(null)
    },
  }
})

describe('the module stands on its own', () => {
  test('signing in to a local program says it could not while no module lends a terminal', async () => {
    const account = { id: 'claude-code', kind: 'claude-code' } as const
    await expect(localCli.signIn(account, '/usr/bin/claude')).rejects.toThrow('Could not sign in.')
  })
})
describe('an Orden account leaving the device', () => {
  test('takes the AI accounts of its vault with it, and keeps for it the ones its vault does not have', async () => {
    const theirs = ai.add('anthropic')
    const unsent = ai.add('openai')
    const accounts = { accounts: [theirs], active: {}, defaultVendor: '' as const, uses: {} }
    const seen = { [theirs.id]: 'a@example.com' }
    await ai.change(({ tables, ...shelf }) => ({
      ...shelf,
      owner: 'u1',
      tables: Object.fromEntries(
        Object.values(tables).map((table) => ['u1', { ...table, base: { accounts, keys: {}, seen } }]),
      ),
    }))
    expect(ai.seen).toEqual(seen)
    road.desktop = true
    await signOut()
    await vi.waitFor(() => expect(road.asked.map((one) => one.command)).toContain('secret_copies_forget'))
    road.desktop = false
    expect(ai.owner).toBe('')
    expect(ai.accounts).toEqual([])
    const { u1 } = (await ai.fresh()).tables
    expect(u1?.accounts.accounts.map((one) => one.id)).toEqual([unsent.id])
    expect(ai.seen).toEqual({})
  })
})
describe('two tabs of the web app', () => {
  test('both keep what they do: a key typed in one is there after the other, which has not looked since, names its account', async () => {
    const tab = async () => {
      vi.resetModules()
      const opened = await import('../src/api')
      await opened.ai.written()
      return opened
    }
    const first = await tab()
    const { id } = first.ai.add('openai')
    await first.writeKey(id, 'sk-1')
    const second = await tab()
    expect(await second.readSecret(id)).toBe('sk-1')
    await first.writeKey(id, 'sk-2')
    second.ai.update(id, { name: 'Named' })
    await second.ai.written()
    const again = await tab()
    expect(await again.readSecret(id)).toBe('sk-2')
    expect(again.ai.provider(id)?.name).toBe('Named')
    await first.ai.fresh()
    second.ai.update(id, { name: 'Named again' })
    await second.ai.written()
    await first.ai.fresh()
    expect(first.ai.provider(id)?.name).toBe('Named again')
  })
})
describe('a request to a provider', () => {
  const local: Provider = {
    id: 'compatible-1',
    kind: 'compatible',
    name: 'Ollama',
    model: 'llama',
    baseUrl: 'http://localhost:11434/v1',
  }
  const said = (text: string) => ({ data: btoa(text) })
  function answering(status: number, chunks: unknown[], after = true) {
    road.asked.length = 0
    road.answer = (args) => {
      const output = args.output as InstanceType<typeof FakeChannel>
      if (!after) for (const one of chunks) output.onmessage(one)
      if (after) setTimeout(() => chunks.forEach((one) => output.onmessage(one)), 0)
      return Promise.resolve({ status, headers: [['content-type', 'text/event-stream']] })
    }
  }
  const fetchAsked = () => road.asked.filter((one) => one.command === 'ai_fetch')
  const headersOf = (index = 0) => new Map(fetchAsked()[index]?.args.headers as [string, string][])
  test('leaves a desktop from the app, not the page, so no server sees the page’s origin, and the answer streams piece by piece in order', async () => {
    road.desktop = true
    const page = vi.spyOn(globalThis, 'fetch')
    const pieces = ['Hel', 'lo', ' there']
    const lines = pieces.map((one) => said(`data: ${JSON.stringify({ choices: [{ delta: { content: one } }] })}\n\n`))
    answering(200, [...lines, said('data: [DONE]\n\n'), { end: true }], false)
    const heard: string[] = []
    await expect(
      complete({
        provider: local,
        model: 'llama',
        messages: [{ role: 'user', content: 'hi' }],
        stream: (one) => heard.push(one),
      }),
    ).resolves.toBe('Hello there')
    expect(heard).toEqual(pieces)
    expect(fetchAsked()[0]?.args).toMatchObject({ url: 'http://localhost:11434/v1/chat/completions', method: 'POST' })
    const id = fetchAsked()[0]?.args.id
    expect(Number.isInteger(id) && (id as number) >= 0 && (id as number) < 2 ** 32).toBe(true)
    expect(headersOf().has('origin')).toBe(false)
    answering(200, [said(JSON.stringify({ data: [{ id: 'llama' }] })), { end: true }])
    await expect(listModels(local)).resolves.toEqual(['llama'])
    expect(fetchAsked()[0]?.args).toMatchObject({ url: 'http://localhost:11434/v1/models', method: 'GET', body: null })
    expect(headersOf().has('origin')).toBe(false)
    expect(page).not.toHaveBeenCalled()
    page.mockRestore()
    road.desktop = false
  })
  test('leaves anywhere else by the page’s own fetch, and never asks the app', async () => {
    road.desktop = false
    road.asked.length = 0
    const page = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ data: [{ id: 'llama' }] }), { status: 200 }))
    await expect(listModels(local)).resolves.toEqual(['llama'])
    expect(page).toHaveBeenCalledOnce()
    expect(road.asked).toEqual([])
    page.mockRestore()
  })
  test('sends a form as multipart, with its boundary named', async () => {
    road.desktop = true
    answering(200, [{ end: true }])
    const form = new FormData()
    form.append('model', 'whisper-1')
    await providerFetch('http://localhost:8000/v1/audio/transcriptions', { method: 'POST', body: form })
    const type = headersOf().get('content-type') ?? ''
    expect(type).toMatch(/^multipart\/form-data; boundary=/)
    const body = atob(String(fetchAsked()[0]?.args.body))
    expect(body).toContain(type.split('boundary=')[1])
    expect(body).toContain('whisper-1')
    road.desktop = false
  })
  test('stopped, says AbortError and stops the app’s request, before the answer starts and in the middle of it', async () => {
    road.desktop = true
    road.asked.length = 0
    road.answer = () => new Promise(() => undefined)
    const before = new AbortController()
    const waiting = providerFetch('http://localhost:11434/v1/models', { signal: before.signal })
    await vi.waitFor(() => expect(fetchAsked()).toHaveLength(1))
    before.abort()
    const early = await waiting.catch((error: unknown) => error)
    expect(wasStopped(early)).toBe(true)
    const id = fetchAsked()[0]?.args.id
    await vi.waitFor(() => expect(road.asked).toContainEqual({ command: 'ai_fetch_stop', args: { id } }))
    answering(200, [said('data: one\n\n')], false)
    const during = new AbortController()
    const response = await providerFetch('http://localhost:11434/v1/chat/completions', {
      method: 'POST',
      body: '{}',
      signal: during.signal,
    })
    const reader = (response.body as ReadableStream<Uint8Array>).getReader()
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('data: one\n\n')
    during.abort()
    expect(wasStopped(await reader.read().catch((error: unknown) => error))).toBe(true)
    await vi.waitFor(() =>
      expect(road.asked).toContainEqual({ command: 'ai_fetch_stop', args: { id: fetchAsked()[0]?.args.id } }),
    )
    road.desktop = false
  })
  test('that cannot reach the server fails as fetch does, with a TypeError', async () => {
    road.desktop = true
    road.answer = () => Promise.reject(new Error('connection refused'))
    await expect(providerFetch('http://localhost:1/v1/models')).rejects.toBeInstanceOf(TypeError)
    road.desktop = false
  })
  test('ends as the account is left, keeps what was said, and one still on its way to ask never does', async () => {
    road.desktop = true
    answering(200, [said(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Herons' } }] })}\n\n`)])
    const heard: string[] = []
    const { signal } = new AbortController()
    const asking = () =>
      complete({ provider: local, model: 'llama', messages: [], signal, stream: (piece) => heard.push(piece) }).catch(
        wasStopped,
      )
    const first = asking()
    await vi.waitFor(() => expect(heard).toEqual(['Herons']))
    const second = asking()
    await signOut()
    expect(await Promise.all([first, second])).toEqual([true, true])
    expect(fetchAsked()).toHaveLength(1)
    expect(heard).toEqual(['Herons'])
  })
  test('starts an answer nowhere but in the engines the chats are given and in `complete`', () => {
    const root = join(import.meta.dirname, '../..')
    const files = (readdirSync(root, { recursive: true }) as string[]).filter(
      (one) => /\.(ts|svelte)$/.test(one) && !/\.test\.ts$|\.drive\.ts$|^ai-providers\/|\/test\//.test(one),
    )
    const holding = (what: RegExp) => files.filter((one) => what.test(readFileSync(join(root, one), 'utf8'))).sort()
    expect(holding(/\bproviderFetch\b/)).toEqual([
      'ai-chat/src/chat/request.ts',
      'dictation/src/recorder/transcribe.ts',
    ])
    expect(holding(/\bopenSession\b/)).toEqual(['ai-chat/src/local/engine.ts'])
    expect(holding(/'ai_cli_(ask|open)'/)).toEqual([])
    expect(holding(/import.*\bcreate(Api|Local|OpenCode)Engine\b|\/engine'\)/)).toEqual(['ai-chat/src/store/setup.ts'])
    expect(holding(/from '.*\/request'/).every((one) => one.startsWith('ai-chat/src/chat/'))).toBe(true)
  })
  test('is never the page’s own fetch anywhere in the module but the one road', () => {
    const root = join(import.meta.dirname, '../src')
    const files = (readdirSync(root, { recursive: true }) as string[]).filter(
      (one) => /\.(ts|svelte)$/.test(one) && !one.endsWith('.test.ts') && one !== 'fetching.ts',
    )
    const bare = files.filter((one) =>
      /(?<![.\w]|async\s|function\s)fetch\(/.test(readFileSync(join(root, one), 'utf8')),
    )
    expect(bare).toEqual([])
  })
})
