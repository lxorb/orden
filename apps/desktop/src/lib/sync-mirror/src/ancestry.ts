import { api, type SignIn } from '../../accounts/src/api'
import { sha256, invokeArriving, readDisk } from '../../platform/src/api'

const AT_ONCE = 100
const LOOKED_AT = 12
export function unixLines(text: string): string {
  return text.replace(/\r\n/gu, '\n')
}
export async function behind(
  token: SignIn | string,
  copies: readonly { id: string; hash: string }[],
): Promise<Set<string>> {
  const found = new Set<string>()
  for (let at = 0; at < copies.length; at += AT_ONCE) {
    const { said } = await api.said(token, copies.slice(at, at + AT_ONCE))
    for (const id of said) found.add(id)
  }
  return found
}
export async function baseOf(token: string, path: string, id: string, hash: string): Promise<string | null> {
  if (!hash) return null
  const kept = await readDisk('list_snapshots', { path })
  for (const one of kept.kind === 'there' ? kept.value.slice(0, LOOKED_AT) : []) {
    const text = await invokeArriving<string>('read_snapshot', { path: one.path, notePath: path }).catch(() => null)
    if (text !== null && (await sha256(text)) === hash) return text
  }
  const held = await api.saidAs(token, id, hash).catch(() => null)
  return held?.content ?? null
}
