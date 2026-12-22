import type { Arrived } from '@orden/contracts'
import { fromBase64, method, waited } from '../../platform/src/api'

const SLICE = 256 * 1024
export async function sharedBytes(arrived: Arrived, word: string): Promise<Map<number, Uint8Array>> {
  const read = method('sharedBytes')
  const held = new Map<number, Uint8Array>()
  if (!read) return held
  for (const [at, item] of arrived.items.entries()) {
    if (item.text !== null || item.size <= 0) continue
    const parts: Uint8Array[] = []
    let got = 0
    while (got < item.size) {
      const text = read(word, at, got, SLICE)
      if (!text) break
      const bytes = fromBase64(text)
      if (!bytes.length) break
      parts.push(bytes)
      got += bytes.length
      await waited()
    }
    if (!got) continue
    const whole = new Uint8Array(got)
    let put = 0
    for (const part of parts) {
      whole.set(part, put)
      put += part.length
    }
    held.set(at, whole)
  }
  return held
}
export async function letGo<T>(word: string, said: string, asked: () => Promise<T>): Promise<T> {
  const answer = await asked()
  if (method('shared')?.(word) === said) method('sharedDone')?.(word)
  return answer
}
