import { scrypt } from './scrypt'
import type { Asked } from './scrypt-off'

self.onmessage = (event: MessageEvent<Asked>) => {
  const { id, password, salt, cost, length } = event.data
  try {
    self.postMessage({ id, key: scrypt(password, salt, cost, length) })
  } catch (error) {
    self.postMessage({ id, error: String(error) })
  }
}
