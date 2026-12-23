import { account } from './account.svelte'
import type { SignIn } from './client'
import { InOrder, withOrWithout } from '../../platform/src/api'
import { dropAvatar, type ProfileChanges, saveAvatar, saveNick, saveProfile, sendPicture } from './calls'
import type { Availability } from './availability'
import type { Square } from './encode'
import type { Face } from './face'

function held(): SignIn {
  if (!account.me) throw new Error('sign in first')
  return account.me
}
export async function changeProfile(changes: ProfileChanges): Promise<void> {
  const me = held()
  await account.change(() => saveProfile(me, changes))
}
export async function chooseAvailability(availability: Availability): Promise<void> {
  const me = held()
  await account.change(() => saveProfile(me, { availability }), { availability })
}
const faces = new InOrder()
export async function wearFace(picture: HTMLCanvasElement, square: Square) {
  const me = held()
  const newest = faces.ask()
  const { faceFrom } = await import('./encode')
  const face = await faceFrom(picture, square)
  const [s, l] = await Promise.all([sendPicture(me, face.s), sendPicture(me, face.l)])
  if (newest()) await account.change(() => saveAvatar(me, { s, l }))
}
export async function removeFace(): Promise<void> {
  const me = held()
  faces.past()
  await account.change(() => dropAvatar(me))
}
export async function nameIn(space: string, nick: string): Promise<void> {
  const me = held()
  await account.change(async () => {
    const kept = await saveNick(me, space, nick)
    return { nicks: withOrWithout(account.user?.nicks ?? {}, space, kept) }
  })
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
