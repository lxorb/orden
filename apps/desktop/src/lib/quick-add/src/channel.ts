import type { Entry } from './entry'

const CHANNEL = 'orden-quick-add'
export const ANSWERING = 'orden-quick-add-answering'
export type Said =
  | { kind: 'hello' }
  | { kind: 'world'; lang: string; smart: boolean }
  | { kind: 'task'; id: string; entry: Entry; open: boolean }
  | { kind: 'added'; id: string; ok: boolean }
export function talking(heard: (said: Said) => void): { say: (said: Said) => void; close: () => void } {
  const channel = new BroadcastChannel(CHANNEL)
  channel.onmessage = (event: MessageEvent<Said>) => heard(event.data)
  return { say: (said) => channel.postMessage(said), close: () => channel.close() }
}
export function asking(say: (said: Said) => void, within: number) {
  const waiting = new Map<string, (ok: boolean) => void>()
  const unsettled = new Map<string, string>()
  return {
    answered(id: string, ok: boolean) {
      waiting.get(id)?.(ok)
      waiting.delete(id)
    },
    ask(entry: Entry, open: boolean): Promise<boolean> {
      const same = JSON.stringify([entry, open])
      const id = unsettled.get(same) ?? crypto.randomUUID()
      unsettled.set(same, id)
      return new Promise<boolean>((resolve) => {
        const unanswered = setTimeout(() => {
          waiting.delete(id)
          resolve(false)
        }, within)
        waiting.set(id, (ok) => {
          clearTimeout(unanswered)
          if (ok) unsettled.delete(same)
          resolve(ok)
        })
        say({ kind: 'task', id, entry, open })
      })
    },
  }
}
const REMEMBERED = 200
export function addingOnce(add: (entry: Entry, open: boolean) => Promise<boolean>) {
  const adding = new Map<string, Promise<boolean>>()
  return (id: string, entry: Entry, open: boolean): Promise<boolean> => {
    const already = adding.get(id)
    if (already) return already
    const added = add(entry, open).catch(() => false)
    adding.set(id, added)
    for (const old of adding.keys()) {
      if (adding.size <= REMEMBERED) break
      adding.delete(old)
    }
    void added.then((ok) => {
      if (!ok && adding.get(id) === added) adding.delete(id)
    })
    return added
  }
}
