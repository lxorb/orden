import { quietly } from '../../platform/src/api'
import { type SignIn, turnedDown } from '../../accounts/src/api'

export interface Kept {
  token: string
  id: string
  user: string
}
export interface PushWorld {
  app: string
  token: () => Promise<string>
  me: () => { user: string; session: SignIn } | null
  kept: () => Kept | null
  keep: (kept: Kept | null) => void
  register: (session: SignIn, body: Record<string, string>) => Promise<string | null>
  remove: (session: SignIn, id: string) => Promise<void>
  zone: () => string
}
export function registrar(world: PushWorld): { settle: () => Promise<boolean> } {
  let running = Promise.resolve(false)
  let fresh = true
  async function once(): Promise<boolean> {
    const me = world.me()
    const kept = world.kept()
    if (!me) {
      if (kept) world.keep(null)
      fresh = true
      return false
    }
    const token = await world.token()
    if (!token) return false
    const mine = kept?.user === me.user ? kept : null
    if (mine?.token === token && !fresh) return false
    if (mine && mine.token !== token) await world.remove(me.session, mine.id).catch(quietly)
    const zone = world.zone()
    let owed = true
    const id = await world
      .register(me.session, { kind: 'fcm', token, app: world.app, ...(zone ? { zone } : {}) })
      .catch((error: unknown) => {
        owed = !turnedDown(error)
        return null
      })
    if (!me.session.stands()) return false
    if (id === null) {
      if (kept && !mine) world.keep(null)
      return owed
    }
    fresh = false
    world.keep({ token, id, user: me.user })
    return false
  }
  return {
    settle: () => {
      running = running.then(once, once)
      return running
    },
  }
}
