import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'

const store = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(store))
const answers: unknown[] = []
const invoke = vi.fn((command: string) => {
  if (command !== 'terminal_shells') return Promise.reject(new Error(command))
  return answers.length ? Promise.resolve(answers.shift()) : Promise.reject(new Error('no crate'))
})
vi.mock('../../platform/src/tauri', async (original) => ({ ...(await original<object>()), isDesktop: true, invoke }))
const { shellName, SIZES, waysOf } = await import('./shells.svelte')
let shells: (typeof import('./shells.svelte'))['shells']
beforeEach(async () => {
  invoke.mockClear()
  answers.length = 0
  store.clear()
  vi.resetModules()
  shells = (await import('./shells.svelte')).shells
})
describe('the shells', () => {
  test('are asked for once, and read rather than trusted', async () => {
    answers.push([
      { id: 'pwsh', name: 'PowerShell' },
      { id: 'cmd', name: 'Command Prompt' },
      { id: 3, name: 'broken' },
      'nonsense',
    ])
    const found = await shells.ask()
    await shells.ask()
    expect(found.map((one) => one.id)).toEqual(['pwsh', 'cmd'])
    expect(invoke).toHaveBeenCalledTimes(1)
  })
  test('open the chosen one, and the platform’s own otherwise', async () => {
    answers.push([
      { id: 'pwsh', name: 'PowerShell' },
      { id: 'cmd', name: 'Command Prompt' },
    ])
    await shells.ask()
    expect(shells.chosen?.id).toBe('pwsh')
    shells.choose('cmd')
    expect(shells.chosen?.id).toBe('cmd')
    expect(store.get('orden:terminal-shell')).toBe('cmd')
    shells.choose('wsl:Gone')
    expect(shells.chosen?.id).toBe('pwsh')
  })
  test('Command Prompt is called what Windows calls it, the rest their own names', () => {
    expect(shellName({ id: 'cmd', name: 'Command Prompt' })).toBe('Command Prompt')
    expect(shellName({ id: '/bin/zsh', name: 'zsh' })).toBe('zsh')
  })
  test('the type size stays inside what Settings offers', () => {
    shells.setSize(100)
    expect(shells.size).toBe(SIZES.most)
    shells.setSize(1)
    expect(shells.size).toBe(SIZES.least)
    shells.setSize(14.4)
    expect(shells.size).toBe(14)
    expect(store.get('orden:terminal-size')).toBe('14')
  })
})
describe('the keys that are both', () => {
  test('are asked about until somebody answers, and the answer is kept', () => {
    expect(shells.ways['app.scratchpad']).toBeUndefined()
    shells.setWay('app.scratchpad', 'shell')
    expect(shells.ways['app.scratchpad']).toBe('shell')
    expect(JSON.parse(store.get('orden:terminal-keys') ?? '{}')).toEqual({
      'app.scratchpad': 'shell',
    })
    shells.setWay('app.scratchpad', null)
    expect(shells.ways['app.scratchpad']).toBeUndefined()
    expect(JSON.parse(store.get('orden:terminal-keys') ?? '{}')).toEqual({})
  })
  test('go back to the defaults all at once', () => {
    shells.setWay('app.scratchpad', 'app')
    shells.setWay('app.close', 'shell')
    shells.forgetWays()
    expect(shells.ways).toEqual({})
    expect(JSON.parse(store.get('orden:terminal-keys') ?? 'null')).toEqual({})
  })
  test('are asked about the first time unless that is turned off', () => {
    expect(shells.asksFirst).toBe(true)
    shells.setAsksFirst(false)
    expect(shells.asksFirst).toBe(false)
    expect(store.get('orden:terminal-ask-keys')).toBe('no')
    shells.setAsksFirst(true)
    expect(store.get('orden:terminal-ask-keys')).toBe('yes')
  })
  test('are read rather than trusted', () => {
    expect(waysOf({ 'app.new-kind': 'app', 'app.scratchpad': 'shell', other: 'both' })).toEqual({
      'app.new-kind': 'app',
      'app.scratchpad': 'shell',
    })
    expect(waysOf(['app'])).toEqual({})
    expect(waysOf(null)).toEqual({})
  })
})
