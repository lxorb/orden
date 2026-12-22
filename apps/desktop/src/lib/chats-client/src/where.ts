import { type ChatPlaces, portOf } from '@orden/contracts'

let known: ChatPlaces | null = null
export async function places(): Promise<ChatPlaces | null> {
  const port = portOf('chats.places')
  if (!known && port.ok) known = await port.value.load()
  return known
}
