import { expect, test, vi } from 'vitest'
import { unlocks } from '../src/api'

const crate = vi.hoisted(() => ({
  says: new Map<string, (event: { payload: null }) => void>(),
  hears: vi.fn<(command: string, sent: unknown) => Promise<void>>(() => Promise.resolve()),
}))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    onFocusChanged: () => Promise.resolve(),
    listen: (name: string, run: (event: { payload: null }) => void) => Promise.resolve(crate.says.set(name, run)),
  }),
}))
vi.mock('../../platform/src/api', () => ({ isDesktop: true, invoke: crate.hears }))
test('the crate is answered once what was unlocked is locked, so a machine going to sleep can wait for that', async () => {
  const heard = ['left_heard', { lock: 'orden:protect-lock' }]
  unlocks.unlock([{ root: '/space', key: 'Plans.md', way: 'password' }])
  await vi.waitFor(() => expect(crate.hears.mock.calls).toEqual([heard]))
  expect(unlocks.any).toBe(true)
  crate.hears.mockImplementationOnce(() => {
    expect(unlocks.any).toBe(false)
    return Promise.resolve()
  })
  crate.says.get('orden://left')?.({ payload: null })
  expect(crate.hears.mock.calls).toEqual([heard, heard])
})
