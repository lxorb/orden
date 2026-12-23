import { beforeEach, describe, expect, test, vi } from 'vitest'

const hearing = vi.hoisted(() => ({
  then: (payload: string[]): unknown => payload,
  unlistened: 0,
  startup: [] as string[],
}))
vi.mock('./tauri', () => ({
  isNative: true,
  invoke: (command: string) =>
    command === 'take_startup_uris'
      ? Promise.resolve(hearing.startup.length ? { id: 1, what: hearing.startup.shift() } : null)
      : Promise.reject(new Error(command)),
}))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    listen: (event: string, then: (event: { payload: string[] }) => void) => {
      expect(event).toBe('orden://open-url')
      hearing.then = (payload) => then({ payload })
      return Promise.resolve(() => {
        hearing.unlistened += 1
      })
    },
  }),
}))
const { heardLinks } = await import('./mobile-bridge')
const settled = () => new Promise((done) => setTimeout(done, 0))
beforeEach(() => {
  hearing.then = (payload) => payload
  hearing.unlistened = 0
  hearing.startup.length = 0
})

describe('the links a phone app is opened with', () => {
  test('reach it from the start and later, until it stops hearing', async () => {
    hearing.startup.push('orden-chat://chat/c_1')
    const heard: string[] = []
    const stop = heardLinks((link) => heard.push(link))
    await settled()
    expect(heard).toEqual(['orden-chat://chat/c_1'])
    hearing.then(['orden-chat://chat/c_2', 'orden-chat://chat/c_3'])
    expect(heard).toEqual(['orden-chat://chat/c_1', 'orden-chat://chat/c_2', 'orden-chat://chat/c_3'])
    stop()
    expect(hearing.unlistened).toBe(1)
    hearing.then(['orden-chat://chat/c_4'])
    expect(heard).toHaveLength(3)
  })
  test('are not handed on once it stopped before the phone answered', async () => {
    hearing.startup.push('orden-track://day')
    const heard: string[] = []
    heardLinks((link) => heard.push(link))()
    await settled()
    expect(heard).toEqual([])
    expect(hearing.unlistened).toBe(1)
  })
})
