import { beforeEach } from 'vitest'
import { staysInside } from '@orden/markdown/paths'
import { isName } from '@orden/sync-core'
import { call, joined, signIn, testEnv, type TestEnv } from './harness'

export type Field = 'archived' | 'arranged' | 'bookmarks' | 'excluded' | 'graph' | 'icons' | 'sort' | 'tints' | 'vault'
export function aSpace() {
  const at = {} as { env: TestEnv; token: string; space: string }
  beforeEach(async () => {
    at.env = testEnv()
    at.token = await signIn(at.env, 'a@b.dev')
    at.space = (await call(at.env, '/v1/spaces', { token: at.token, body: { name: 'Notes' } })).json.space.id
  })
  return at
}
function rowsFor({ env, space }: { env: TestEnv; space: string }, arranged: unknown) {
  const folder = env.db.prepare(
    `insert or ignore into folders (id, space_id, parent_id, name, name_key, seq, updated_at)
     values (?1, ?2, ?3, ?4, ?4, 1, 1)`,
  )
  const note = env.db.prepare(
    `insert or ignore into notes (id, space_id, folder_id, path, name, name_key, hash, seq, updated_at)
     values (?1, ?2, ?3, ?1, ?4, ?4, '', 1, 1)`,
  )
  env.db.prepare('update spaces set prepared_at = 1 where id = ?').run(space)
  for (const [at, names] of Object.entries(arranged ?? {})) {
    if (!staysInside(at) || !Array.isArray(names)) continue
    const parts = at ? at.split('/') : []
    parts.forEach((name, deep) => {
      folder.run(parts.slice(0, deep + 1).join('/'), space, parts.slice(0, deep).join('/') || null, name)
    })
    for (const name of names) if (isName(name)) note.run(`${at}/${name}`, space, at || null, name)
  }
}
export function spaceFields() {
  const at = aSpace()
  const kept = async (as: string) => {
    const { json } = await call(at.env, '/v1/spaces', { token: as })
    const setup = await call<object>(at.env, `/v1/spaces/${at.space}/setup`, { token: as })
    return { ...json.spaces.find((one) => one.id === at.space)!, ...setup.json }
  }
  return {
    at,
    put: async (field: Field, value: unknown, options: { as?: string | null; id?: string; was?: unknown } = {}) => {
      if (field === 'arranged') rowsFor(at, value)
      const was = options.was ?? (await kept(options.as ?? at.token))
      return call(at.env, `/v1/spaces/${options.id ?? at.space}/${field === 'tints' ? 'icons' : field}`, {
        method: 'PUT',
        ...(options.as === null ? {} : { token: options.as ?? at.token }),
        body: { ...(field === 'tints' ? { icons: {} } : field === 'icons' && { tints: {} }), [field]: value, was },
      })
    },
    listed: async (field: Field | 'icon' | 'updatedAt', as = at.token) => (await kept(as))[field],
    member: (role: 'read' | 'write') => joined(at.env, at.token, at.space, 'c@d.dev', role),
  }
}
