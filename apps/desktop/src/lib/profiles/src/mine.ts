import { account, type Availability, faceMaking, type SignIn, type Square } from '../../accounts/src/api'
import { InOrder, withOrWithout } from '../../platform/src/api'
import { dropAvatar, type ProfileChanges, saveAvatar, saveNick, saveProfile, sendPicture } from './calls'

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
  const { faceFrom } = await faceMaking()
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
