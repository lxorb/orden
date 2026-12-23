import { mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'

const world = vi.hoisted(() => ({
  token: null as string | null,
  provider: null as null | { id: string; kind: string; name: string; baseUrl?: string },
  started: [] as { engine: string; words: readonly string[] }[],
  finished: 0,
  cancelled: 0,
  slow: false,
  fails: false,
  again: [] as unknown[],
  left: 0,
  signOut: (): void => undefined,
  done: [] as (() => void)[],
  stored: new Map<string, string>(),
  local: { fits: false, ready: false, keepsUp: true, fetched: 0 },
}))
vi.mock('./listening', () => ({
  listen: (_field: unknown, engine: string, words: readonly string[]) => {
    world.started.push({ engine, words })
    const finish = () => {
      world.finished++
      if (world.fails) return Promise.reject(new Error('That key was refused.'))
      return world.slow ? new Promise<void>((resolve) => world.done.push(resolve)) : Promise.resolve()
    }
    const cancel = () => world.cancelled++
    const again = (field: unknown) => {
      world.again.push(field)
      return finish()
    }
    return Promise.resolve({ finish, cancel, kept: { again, cancel, leave: () => world.left++ } })
  },
}))
vi.mock('./local.svelte', () => ({
  local: {
    get fits() {
      return world.local.fits
    },
    get ready() {
      return world.local.ready
    },
    get keepsUp() {
      return world.local.keepsUp
    },
    machine: { fit: 'fits', model: { id: 'parakeet', name: 'Parakeet', bytes: 670_000_000 } },
    fetch: () => {
      world.local.fetched++
      return Promise.resolve()
    },
  },
}))
vi.mock('./device', () => ({
  listenOnDevice: () => {
    world.started.push({ engine: 'device', words: [] })
    return Promise.resolve({
      finish: () => {
        world.finished++
        return Promise.resolve()
      },
      cancel: () => world.cancelled++,
    })
  },
}))
vi.mock('../../accounts/src/account.svelte', () => ({
  account: {
    get me() {
      return world.token
    },
    forgetWithSession: (clear: () => void) => (world.signOut = clear),
  },
}))
vi.mock('../../ai-providers/src/api', () => ({ transcriberNow: () => world.provider }))
vi.mock('../../platform/src/stored', () => ({
  storedText: (key: string) => world.stored.get(key) ?? null,
  keep: (key: string, value: string) => world.stored.set(key, value),
  forget: (key: string) => world.stored.delete(key),
}))
vi.mock('../../shortcuts/src/api', () => ({
  shortcuts: {
    pressed: (id: string, event: KeyboardEvent) =>
      id === 'field.dictate' && event.altKey && event.key.toLowerCase() === 'v',
    tip: () => () => () => undefined,
  },
}))
vi.mock('../../ui-kit/src/message', () => ({
  message: (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback),
}))
const { engines } = await import('./engines.svelte')
const { voice } = await import('./voice.svelte')
const { dictating, HOLD } = await import('./keys')
const DictateButton = (await import('./DictateButton.svelte')).default
let target: HTMLElement
let field: HTMLTextAreaElement
let drawn: ReturnType<typeof mount> | undefined
let action: { destroy: () => void } | undefined
let entered: number
const owner = { field: () => field, words: () => ['Sync Worker'] }
function button(): HTMLButtonElement {
  return target.querySelector<HTMLButtonElement>('button.mic')!
}
function press(held: number) {
  const at = performance.now()
  vi.spyOn(performance, 'now').mockReturnValue(at)
  button().dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }))
  vi.spyOn(performance, 'now').mockReturnValue(at + held)
  button().dispatchEvent(new PointerEvent('pointerup', { button: 0, bubbles: true }))
  vi.restoreAllMocks()
}
const chooser = () => [...target.querySelectorAll('[role="dialog"] button')].map((one) => one.textContent)
async function click() {
  press(0)
  await settle()
}
function key(type: 'keydown' | 'keyup', init: KeyboardEventInit) {
  field.dispatchEvent(new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init }))
}
beforeEach(() => {
  target = document.createElement('div')
  document.body.append(target)
  field = document.createElement('textarea')
  target.append(field)
  entered = 0
  target.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') entered++
  })
  action = dictating(field, owner)
  drawn = mount(DictateButton, { target, props: { owner } })
  Object.assign(world, { token: 'a token', provider: null, started: [], done: [] })
  Object.assign(world, { finished: 0, cancelled: 0, slow: false, fails: false, again: [], left: 0 })
  world.local = { fits: false, ready: false, keepsUp: true, fetched: 0 }
  world.stored.clear()
  engines.choose(null)
})
afterEach(() => {
  voice.cancel()
  voice.discard()
  voice.asking = null
  action?.destroy()
  if (drawn) void unmount(drawn)
  target.remove()
})
describe('with no engine chosen', () => {
  test('a press asks where the voice goes, and opens nothing', async () => {
    await click()
    expect(world.started).toEqual([])
    expect(target.querySelector('[role="dialog"]')?.textContent).toContain('Orden account')
  })
  test('the key asks too', async () => {
    key('keydown', { key: 'v', altKey: true })
    await settle()
    expect(world.started).toEqual([])
    expect(voice.asking).toBe(owner)
  })
  test('the chooser offers the provider first, and says where audio goes', async () => {
    world.provider = {
      id: 'p',
      kind: 'compatible',
      name: 'Whisper here',
      baseUrl: 'http://localhost:8080',
    }
    await click()
    const rows = chooser()
    expect(rows[0]).toContain('Whisper here')
    expect(rows[0]).toContain('Stays on this computer')
    expect(rows[1]).toContain('Orden account')
  })
  test('a choice is kept for this device and starts listening on that road', async () => {
    await click()
    target.querySelector<HTMLElement>('[role="dialog"] button')!.click()
    await settle()
    expect(world.stored.get('orden:dictation-engine')).toBe('account')
    expect(world.started).toEqual([{ engine: 'account', words: ['Sync Worker'] }])
  })
})
describe('on a computer that can hear on its own (#1151)', () => {
  beforeEach(() => {
    world.local.fits = true
  })
  test('the chooser offers Auto first, saying where the voice goes until the model is here', async () => {
    await click()
    const rows = chooser()
    expect(rows[0]).toContain('Auto')
    expect(rows[0]).toContain('670 MB')
    expect(rows[0]).toContain('until then Orden account')
    expect(rows[1]).toContain('This computer')
    expect(rows[1]).toContain('Stays on this computer')
    expect(rows[2]).toContain('Orden account')
    expect(world.local.fetched).toBe(0)
  })
  test('Auto downloads the model and listens on the network road meanwhile', async () => {
    await click()
    target.querySelector<HTMLElement>('[role="dialog"] button')!.click()
    await settle()
    expect(world.stored.get('orden:dictation-engine')).toBe('auto')
    expect(world.local.fetched).toBe(1)
    expect(world.started).toEqual([{ engine: 'account', words: ['Sync Worker'] }])
  })
  test('and on this computer once the model is here', async () => {
    world.local.ready = true
    engines.choose('auto')
    await click()
    expect(world.started).toEqual([{ engine: 'local', words: ['Sync Worker'] }])
  })
})
describe('with an engine chosen', () => {
  beforeEach(() => engines.choose('account'))
  test('a click starts and a second click finishes', async () => {
    await click()
    expect(voice.of(owner)).toBe('listening')
    expect(button().getAttribute('aria-pressed')).toBe('true')
    await click()
    expect(world.finished).toBe(1)
    expect(voice.of(owner)).toBe('idle')
  })
  test('a press held is push-to-talk: letting go finishes', async () => {
    press(HOLD + 50)
    await settle()
    expect(world.started).toHaveLength(1)
    expect(world.finished).toBe(1)
  })
  test('the key reads a tap and a hold the same way', async () => {
    key('keydown', { key: 'v', altKey: true })
    key('keyup', { key: 'v', altKey: true })
    await settle()
    expect(voice.of(owner)).toBe('listening')
    key('keydown', { key: 'v', altKey: true })
    await settle()
    expect(world.finished).toBe(1)
    const at = performance.now()
    vi.spyOn(performance, 'now').mockReturnValue(at)
    key('keydown', { key: 'v', altKey: true })
    await settle()
    vi.spyOn(performance, 'now').mockReturnValue(at + HOLD + 10)
    key('keyup', { key: 'v', altKey: true })
    vi.restoreAllMocks()
    await settle()
    expect(world.finished).toBe(2)
  })
  test('Escape cancels, and is spent', async () => {
    await click()
    let reached = false
    target.addEventListener('keydown', () => (reached = true))
    key('keydown', { key: 'Escape' })
    expect(world.cancelled).toBe(1)
    expect(voice.of(owner)).toBe('idle')
    expect(reached).toBe(false)
  })
  test('a finish still writing down when Escape and a new start come leaves the new listening alone', async () => {
    world.slow = true
    await click()
    key('keydown', { key: 'v', altKey: true })
    await settle()
    expect(voice.of(owner)).toBe('finishing')
    key('keydown', { key: 'Escape' })
    expect(voice.of(owner)).toBe('idle')
    await click()
    expect(voice.of(owner)).toBe('listening')
    const cancelled = world.cancelled
    for (const done of world.done) done()
    await settle()
    expect(voice.of(owner)).toBe('listening')
    expect(world.cancelled).toBe(cancelled)
  })
  test('Enter finishes, then is the field’s own Enter', async () => {
    await click()
    key('keydown', { key: 'Enter' })
    expect(entered).toBe(0)
    await settle()
    expect(world.finished).toBe(1)
    expect(entered).toBe(1)
  })
  test('a chosen road that cannot be taken any more asks again', async () => {
    world.token = null
    world.provider = { id: 'p', kind: 'openai', name: 'OpenAI' }
    await click()
    expect(world.started).toEqual([])
    expect(voice.asking).toBe(owner)
  })
  test('a field going away takes its dictation with it', async () => {
    await click()
    action?.destroy()
    action = undefined
    expect(world.cancelled).toBe(1)
  })
})
describe('a dictation that could not be written down (#2536)', () => {
  const discard = () => target.querySelector<HTMLButtonElement>('button[aria-label="Discard"]')
  beforeEach(async () => {
    engines.choose('account')
    world.fails = true
    await click()
    await click()
  })
  test('is offered again, and no new one starts until it is written or discarded', async () => {
    expect(button().getAttribute('aria-label')).toBe('Try again')
    await click()
    expect(world.again).toEqual([field])
    expect(button().getAttribute('aria-label')).toBe('Try again')
    world.fails = false
    await click()
    expect(world.again).toHaveLength(2)
    expect(world.started).toHaveLength(1)
    expect(button().getAttribute('aria-label')).toBe('Dictate')
    expect(discard()).toBeNull()
  })
  test('is let go by Discard', async () => {
    discard()?.click()
    await settle()
    expect(world.left).toBe(1)
    expect(button().getAttribute('aria-label')).toBe('Dictate')
  })
  test('waits for the next field when its own goes away while it is tried again', async () => {
    Object.assign(world, { fails: false, slow: true })
    await click()
    expect(voice.of(owner)).toBe('finishing')
    action?.destroy()
    action = undefined
    await settle()
    expect(world.cancelled).toBe(0)
    expect(button().getAttribute('aria-label')).toBe('Try again')
  })
  test('goes with the account that spoke it', async () => {
    world.signOut()
    await settle()
    expect(button().getAttribute('aria-label')).toBe('Dictate')
  })
})
describe('the device’s own recogniser', () => {
  afterEach(() => {
    delete (globalThis as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
  })
  test('is offered where there is one, saying whose it is', async () => {
    Object.assign(globalThis, { webkitSpeechRecognition: vi.fn() })
    await click()
    const rows = chooser()
    expect(rows.at(-1)).toContain('This device')
    expect(rows.at(-1)).toContain('maker’s servers')
  })
  test('is the road taken once chosen, and none of Whisper’s', async () => {
    Object.assign(globalThis, { webkitSpeechRecognition: vi.fn() })
    engines.choose('device')
    await click()
    expect(world.started).toEqual([{ engine: 'device', words: [] }])
  })
})
