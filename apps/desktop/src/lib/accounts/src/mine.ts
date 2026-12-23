import { account } from './account.svelte'
import type { SignIn } from './client'
import { sha256, withOrWithout } from '../../platform/src/api'
import { dropAvatar, type OwnProfile, type ProfileChanges, saveAvatar, saveNick, saveProfile } from './calls'
import { type Availability, availabilityOf } from './availability'
import type { Square } from './encode'
import type { Face } from './face'

function held(): SignIn {
  if (!account.me) throw new Error('sign in first')
  return account.me
}
function worn(profile: Partial<OwnProfile>): void {
  if (account.user) account.user = { ...account.user, ...profile }
}
export async function changeProfile(changes: ProfileChanges): Promise<void> {
  worn(await saveProfile(held(), changes))
}
export async function chooseAvailability(availability: Availability): Promise<void> {
  const me = held()
  const was = availabilityOf(account.user)
  worn({ availability })
  try {
    await changeProfile({ availability })
  } catch (error) {
    if (me.stands()) worn({ availability: was })
    throw error
  }
}
export async function wearFace(picture: HTMLCanvasElement, square: Square) {
  const me = held()
  const { faceFrom } = await import('./encode')
  const { s, l } = await faceFrom(picture, square)
  const [small, large] = await Promise.all([sha256(s.bytes), sha256(l.bytes)])
  worn(
    await saveAvatar(me, {
      s: { ...s, hash: small },
      l: { ...l, hash: large },
    }),
  )
}
export async function removeFace(): Promise<void> {
  worn(await dropAvatar(held()))
}
export async function nameIn(space: string, nick: string): Promise<void> {
  const kept = await saveNick(held(), space, nick)
  const user = account.user
  if (user) account.user = { ...user, nicks: withOrWithout(user.nicks ?? {}, space, kept) }
}
export async function keepZone(): Promise<void> {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  if (!account.user || !zone || account.user.zone === zone) return
  await changeProfile({ zone })
}
export function ownFace(): Face | null {
  const { name, known, user } = account
  if (!name) return null
  return { name, avatar: user?.avatar ?? null, ...(known ? { key: known.id } : {}) }
}
