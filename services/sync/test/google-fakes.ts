import { forgetAccess } from '../src/sync-server/src/push/fcm'
import type { TestEnv } from './harness'

export interface Pushed {
  token: string
  data: Record<string, string>
}
export async function serviceAccount(): Promise<string> {
  const pair = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair
  const der = new Uint8Array((await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer)
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der))}\n-----END PRIVATE KEY-----\n`
  return JSON.stringify({ client_email: 'orden@x.iam', private_key: pem, project_id: 'orden-test' })
}
export async function google(env: TestEnv) {
  forgetAccess()
  env.FCM_SERVICE_ACCOUNT = await serviceAccount()
  const pushed: Pushed[] = []
  const send: typeof fetch = (input, init) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url.includes('oauth2')) return Promise.resolve(Response.json({ access_token: 'access', expires_in: 3600 }))
    const { token, data } = (JSON.parse(init?.body as string) as { message: Pushed }).message
    pushed.push({ token, data })
    return Promise.resolve(Response.json({ name: 'projects/orden-test/messages/1' }))
  }
  return { send, pushed, tokens: () => pushed.map((one) => one.token) }
}
