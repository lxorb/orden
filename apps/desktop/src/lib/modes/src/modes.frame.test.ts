import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

const shell = vi.hoisted(() => ({
  os: 'linux',
  takes: true,
  worn: false,
  asked: [] as boolean[],
}))
vi.mock('../../platform/src/tauri', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../platform/src/tauri')>()
  return {
    ...real,
    isDesktop: true,
    platform: () => shell.os,
    invoke: (command: string, args?: Record<string, unknown>) => {
      if (command !== 'set_frame') return Promise.resolve(undefined)
      const system = args?.system === true
      shell.asked.push(system)
      if (shell.takes) shell.worn = system
      return Promise.resolve(shell.worn)
    },
  }
})
vi.mock('../../spelling/src/api', () => ({ tellEngine: () => undefined, inForceNow: () => [] }))
async function launched(os: string) {
  shell.os = os
  vi.resetModules()
  const { modes } = await import('./modes.svelte')
  const { dataset } = document.documentElement
  delete dataset.frame
  modes.restore()
  await vi.waitFor(() => expect(dataset.frame).toBeDefined())
  return modes
}
const kept = () => JSON.parse(localStorage.getItem('orden:modes') ?? '{}') as Record<string, unknown>
beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('document', {
    documentElement: {
      style: { setProperty: () => undefined },
      dataset: {} as Record<string, string>,
      toggleAttribute: () => true,
    },
  })
  shell.takes = true
  shell.worn = false
  shell.asked = []
})
describe('on Linux the frame is the reader’s', () => {
  test('the system’s is put on the window at once and kept for the next launch', async () => {
    const modes = await launched('linux')
    expect(modes.frame).toBe('orden')
    expect(await modes.setFrame('system')).toBe(false)
    expect(shell.asked.at(-1)).toBe(true)
    expect(modes.worn).toBe('system')
    expect(kept().frame).toBe('system')
    const again = await launched('linux')
    expect(again.frame).toBe('system')
    expect(shell.asked.at(-1)).toBe(true)
  })
  test('a window that cannot change its frame while open asks for a restart, and keeps its own buttons', async () => {
    const modes = await launched('linux')
    shell.takes = false
    expect(await modes.setFrame('system')).toBe(true)
    expect(modes.frame).toBe('system')
    expect(modes.worn).toBe('orden')
    expect(document.documentElement.dataset.frame).toBe('orden')
    expect(await modes.setFrame('orden')).toBe(false)
    expect(modes.worn).toBe('orden')
  })
  test('a frame the window took is said on the root', async () => {
    const modes = await launched('linux')
    await modes.setFrame('system')
    expect(document.documentElement.dataset.frame).toBe('system')
  })
})
describe.each(['macos', 'windows'])('on %s the frame is always Orden’s own', (os) => {
  test('a kept choice of the system’s is let be, and the window is never asked', async () => {
    localStorage.setItem('orden:modes', JSON.stringify({ frame: 'system' }))
    const modes = await launched(os)
    expect(modes.frame).toBe('orden')
    expect(modes.worn).toBe('orden')
    expect(document.documentElement.dataset.frame).toBe('orden')
    expect(await modes.setFrame('system')).toBe(false)
    expect(modes.frame).toBe('orden')
    expect(shell.asked).toEqual([])
  })
})
