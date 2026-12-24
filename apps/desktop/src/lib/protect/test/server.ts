import { serveSyncStore } from '../../../../test/sync-store'
import './storage'

export type Ways = Record<string, string>
interface Body {
  protected: Ways
  base: Ways
}
export const server = {
  spaces: {} as Record<string, Ways>,
  remote: 's1' as string | null,
  most: Infinity,
  refuses: null as 'GET' | 'PUT' | null,
  holds: new Set<'GET' | 'PUT'>(),
  puts: [] as { body: Body; land: () => void }[],
  gets: [] as (() => void)[],
}
export function merged(held: Ways, { base, protected: sent }: Body): Ways {
  const out = Object.fromEntries(Object.entries(held).filter(([key]) => !(key in base) || key in sent))
  for (const [key, way] of Object.entries(sent)) if (base[key] !== way) out[key] = way
  return Object.fromEntries(Object.entries(out).slice(0, server.most))
}
export const accounts = {
  account: { signIn: 'token', user: { id: 'u1' } },
  request: (path: string, options: { method?: 'PUT'; body?: unknown } = {}) =>
    new Promise((resolve, reject) => {
      const method = options.method ?? 'GET'
      const say = () => ({ password: null, spaces: { ...server.spaces } })
      if (server.refuses === method) {
        reject(new Error('offline'))
      } else if (method === 'GET') {
        const said = say()
        if (server.holds.has(method)) server.gets.push(() => resolve(said))
        else resolve(said)
      } else {
        const id = decodeURIComponent(path.split('/').pop() ?? '')
        const body = options.body as Body
        const land = () => {
          server.spaces[id] = merged(server.spaces[id] ?? {}, body)
          resolve(say())
        }
        server.puts.push({ body, land })
        if (!server.holds.has(method)) land()
      }
    }),
}
serveSyncStore({ remoteIdFor: () => server.remote })
