import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { added, NONE } from '../../src/lib/ai-providers/src/accounts'
import { ai } from '../../src/lib/ai-providers/src/store.svelte'
import AiPane from '../../src/lib/ai-sidebar/src/AiPane.svelte'
import { after, pass, settle } from './settle'

const SIGNED_IN = { program: '/bin/claude', code: 0, out: '{"loggedIn":true}', err: '', timedOut: false }
const world = vi.hoisted(() => ({
  asked: [] as { command: string; args: unknown }[],
  keys: new Map<string, string>(),
  file: { text: null as string | null, stamp: 0 },
  signedIn: Promise.resolve(),
}))
vi.mock('../../src/lib/platform/src/tauri', () => ({
  isDesktop: true,
  invoke: (command: string, args: unknown) => {
    world.asked.push({ command, args })
    if (command === 'ai_cli_usage') return new Promise((_, fail) => after(30_000, () => fail(new Error('late'))))
    if (command === 'ai_cli_status') return Promise.resolve(SIGNED_IN)
    return command === 'chatgpt_sign_in' ? world.signedIn : Promise.resolve(null)
  },
}))
vi.mock('../../src/lib/ai-providers/src/accounts-file', () => ({
  readKept: () => Promise.resolve({ text: world.file.text, stamp: String(world.file.stamp) }),
  writeKept: (text: string) => {
    world.file = { text, stamp: world.file.stamp + 1 }
    return Promise.resolve(String(world.file.stamp))
  },
}))
vi.mock('../../src/lib/ai-providers/src/keys', () => ({
  hasKey: (id: string) => Promise.resolve(world.keys.has(id)),
  writeKey: (id: string, secret: string) => Promise.resolve(void world.keys.set(id, secret)),
  forgetKey: (id: string) => Promise.resolve(void world.keys.delete(id)),
}))
let shown: ReturnType<typeof mount>
async function open(...kinds: Parameters<typeof added>[1][]) {
  const accounts = kinds.reduce((state, kind) => added(state, kind).state, NONE)
  void ai.change(({ tables, ...shelf }) => ({
    ...shelf,
    tables: Object.fromEntries(Object.entries(tables).map(([id, table]) => [id, { ...table, accounts }])),
  }))
  shown = mount(AiPane, { target: document.body })
  flushSync()
  await settle()
}
beforeEach(() => {
  world.asked = []
  world.keys = new Map()
})
afterEach(async () => {
  await unmount(shown)
  document.body.replaceChildren()
})
const button = (account: string, words: string) =>
  [...document.querySelectorAll<HTMLButtonElement>(`[data-account="${account}"] button`)].find(
    (one) => one.textContent.trim() === words,
  )
function press(...steps: string[]) {
  for (const step of steps) {
    document.querySelector<HTMLButtonElement>(step)!.click()
    flushSync()
  }
}
async function add(maker: string, road: string | null, ...words: string[]) {
  await open()
  press('[data-add-account]', `[data-maker="${maker}"]`, ...(road ? [`[data-road="${road}"]`] : []))
  const form = document.querySelector<HTMLFormElement>('[data-step="connect"]')!
  for (const [at, word] of words.entries()) {
    const field = form.querySelectorAll('input')[at]!
    field.value = word
    field.dispatchEvent(new Event('input'))
    flushSync()
  }
  form.requestSubmit()
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull())
  await settle()
  return ai.accounts[0]!
}
test('Remove takes the key and the copies of a damaged secrets file with it', async () => {
  world.keys.set('anthropic', 'made-up')
  await open('anthropic')
  await vi.waitFor(() => expect(button('anthropic', 'Remove')).toBeDefined())
  button('anthropic', 'Remove')!.click()
  await settle()
  expect(world.keys.size).toBe(0)
  expect(world.asked.map((one) => one.command)).toContain('secret_copies_forget')
})
test('a program that never tells its limits is asked every five minutes, not without end', async () => {
  vi.useFakeTimers()
  try {
    await open('claude-code')
    await pass(28 * 60_000)
    await settle()
    expect(document.querySelector('[data-account]')!.textContent).toContain('Limits: Could not be read')
    expect(world.asked.filter((one) => one.command === 'ai_cli_usage')).toHaveLength(6)
  } finally {
    vi.useRealTimers()
  }
})
test('one account is the default, and Make default moves it', async () => {
  await open('claude-code', 'codex')
  expect(button('claude-code', 'Make default')).toBeUndefined()
  button('codex', 'Make default')?.click()
  flushSync()
  expect(ai.defaultAccount?.id).toBe('codex')
  expect(button('codex', 'Make default')).toBeUndefined()
})
test('an account is added with its key, a server with its address, and ChatGPT once signed in', async () => {
  const keyed = await add('openai', 'openai', 'secret-key')
  expect(world.keys.get(keyed.id)).toBe('secret-key')
  await unmount(shown)
  expect(await add('compatible', null, 'Home', 'http://localhost:11434')).toMatchObject({
    name: 'Home',
    baseUrl: 'http://localhost:11434',
  })
  await unmount(shown)
  expect((await add('openai', 'chatgpt')).kind).toBe('chatgpt')
  const { name } = world.asked.find((one) => one.command === 'chatgpt_sign_in')!.args as { name: string }
  expect(ai.logins).toEqual({ chatgpt: `chatgpt/${name}` })
})
test('a sign-in whose sheet was closed says nothing to the sheet opened since', async () => {
  let end: () => void = () => undefined
  world.signedIn = new Promise((done) => (end = done))
  await open()
  const connecting = ['[data-add-account]', '[data-maker="openai"]', '[data-road="chatgpt"]']
  press(...connecting, '[type="submit"]')
  await vi.waitFor(() => expect(world.asked.map((one) => one.command)).toContain('chatgpt_sign_in'))
  press('[aria-label="Close"]')
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull())
  press(...connecting)
  expect(document.querySelector('[type="submit"]')).toHaveProperty('disabled', false)
  end()
  await vi.waitFor(() => expect(ai.accounts).toHaveLength(1))
  await settle()
  expect(document.querySelector('[data-step="connect"]')).not.toBeNull()
})
