import { api, type By } from '../../accounts/src/api'
import { sha256 } from '../../platform/src/api'

const AT_ONCE = 100
const unixLines = (text: string): string => text.replace(/\r\n/gu, '\n')
export async function hashesOf(words: string): Promise<string[]> {
  return Promise.all((words.includes('\r') ? [words, unixLines(words)] : [words]).map((one) => sha256(one)))
}
export async function behind(token: By, copies: readonly { id: string; hash: string }[]): Promise<Set<string>> {
  const found = new Set<string>()
  for (let at = 0; at < copies.length; at += AT_ONCE) {
    const { said } = await api.said(token, copies.slice(at, at + AT_ONCE))
    for (const id of said) found.add(id)
  }
  return found
}
