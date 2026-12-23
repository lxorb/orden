import type { Arrived } from '@orden/contracts'
import { fromBase64, log, method, waited } from '../../platform/src/api'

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
export function eachShared(ask: (said: string, word: string) => Promise<unknown>): (word: string) => void {
  let asking = false
  const take = async (word: string): Promise<void> => {
    const said = asking ? '' : method('shared')?.(word)
    if (!said) return
    asking = true
    let asked = false
    try {
      await ask(said, word)
      asked = true
    } catch (error) {
      log('error', `shared: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      asking = false
    }
    if (method('shared')?.(word) === said) {
      if (!asked) return
      method('sharedDone')?.(word)
    }
    await take(word)
  }
  return (word) => void take(word)
}
