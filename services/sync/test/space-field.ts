import { afterEach, beforeEach } from 'vitest'
import { call, joined, signIn, testEnv, type TestEnv } from './harness'

export type Field = 'archived' | 'arranged' | 'bookmarks' | 'excluded' | 'graph' | 'icons' | 'sort' | 'tints' | 'vault'
export function aSpace() {
  const at = {} as { env: TestEnv; token: string; space: string }
  beforeEach(async () => {
    at.env = testEnv()
    at.token = await signIn(at.env, 'a@b.dev')
    at.space = (await call(at.env, '/v1/spaces', { token: at.token, body: { name: 'Notes' } })).json.space.id
  })
  afterEach(() => at.env.close())
  return at
}
export function spaceFields() {
  const at = aSpace()
  return {
    at,
    put: (field: Field, value: unknown, options: { as?: string | null; id?: string; was?: unknown } = {}) =>
      call(at.env, `/v1/spaces/${options.id ?? at.space}/${field === 'tints' ? 'icons' : field}`, {
        method: 'PUT',
        ...(options.as === null ? {} : { token: options.as ?? at.token }),
        body: { ...(field === 'tints' ? { icons: {} } : {}), [field]: value, was: options.was },
      }),
    listed: async (field: Field | 'icon' | 'updatedAt', as = at.token) =>
      (await call(at.env, '/v1/spaces', { token: as })).json.spaces.find((one) => one.id === at.space)?.[field],
    member: (role: 'read' | 'write') => joined(at.env, at.token, at.space, 'c@d.dev', role),
  }
}
