import '../../no-workspace-ports'
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { providePort } from '@orden/contracts'
import { memoryStorage } from '../../../../test/disk'
import { call, signIn, testEnv, worker } from '../test/service'
import { newMirror, notePass } from './api'

vi.stubGlobal('localStorage', memoryStorage())
const { seed, webInvoke } = await import('../../web-backend/src/web/commands')
providePort('backend.web', { invoke: webInvoke })
const { pull, push } = await notePass()
let env: ReturnType<typeof testEnv>
beforeEach(() => {
  env = testEnv()
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => worker.fetch(new Request(url, init), env))
})
afterEach(() => env.close())
test('the first space of a browser still syncs after its last note is deleted (lxorb/orden-issues#2552)', async () => {
  await seed()
  const token = await signIn(env, 'm@example.com')
  const made = await call<{ space: { id: string } }>(env, '/v1/spaces', { token, body: { name: 'Notes' } })
  const id = made.json.space.id
  const mirror = newMirror(id, '/Notes')
  const passes = async () => {
    for (let pass = 0; pass < 3; pass++) {
      await pull(mirror, token, new Set())
      await push(mirror, token, new Set())
    }
  }
  await passes()
  await webInvoke('trash_item', { path: '/Notes/Read me.md', kind: 'note' })
  await passes()
  await call(env, `/v1/spaces/${id}/notes`, { token, body: { path: 'phone.md', content: 'from the phone' } })
  await passes()
  expect(await webInvoke('read_note', { path: '/Notes/phone.md' })).toBe('from the phone')
})
