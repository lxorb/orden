import { pemKey, signedToken } from './keys'
import type { Delivery, Message } from './send'

export interface ApnsConfig {
  key: string
  keyId: string
  teamId: string
  topic: string
  sandbox: boolean
}
const TOKEN_FOR = 30 * 60
let held = { for: '', token: '' }
async function providerToken({ key, keyId, teamId }: ApnsConfig, now: number): Promise<string> {
  const iat = Math.floor(now / 1000 / TOKEN_FOR) * TOKEN_FOR
  const name = JSON.stringify([iat, teamId, keyId, key])
  if (held.for !== name) {
    const token = await signedToken({ alg: 'ES256', kid: keyId }, { iss: teamId, iat }, await pemKey(key, 'ec'))
    if (held.for !== name) held = { for: name, token }
  }
  return held.token
}
export async function sendApns(
  token: string,
  { id, title, body, fields }: Message,
  config: ApnsConfig,
  options: { now: number; fetch?: typeof fetch },
): Promise<Delivery> {
  const bearer = await providerToken(config, options.now)
  const host = config.sandbox ? 'api.sandbox.push.apple.com' : 'api.push.apple.com'
  const answer = await (options.fetch ?? fetch)(`https://${host}/3/device/${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: {
      authorization: `bearer ${bearer}`,
      'apns-topic': config.topic,
      'apns-push-type': 'alert',
      'apns-priority': '10',
      'apns-collapse-id': id,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ ...fields, aps: { alert: { title, body }, sound: 'default', category: 'orden.chat' }, id }),
  })
  if (answer.status === 410) return 'gone'
  if (answer.ok) return 'sent'
  if (answer.status === 429 || answer.status === 503) return 'busy'
  const said = await answer.text()
  return /BadDeviceToken|Unregistered/.test(said) ? 'gone' : 'failed'
}
