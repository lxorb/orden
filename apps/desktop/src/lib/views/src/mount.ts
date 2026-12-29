import { type Into, placeKey } from '@orden/contracts'
import { mountInTab, nameOf, placeBefore, shownName } from '../../platform/src/api'
import BaseBlock from './BaseBlock.svelte'
import { embeddedPath, fenceAt, fenceWords } from './source'

export type BaseAsk = { code: string } | { target: string; view: string | null }
export function mountBase(host: HTMLElement, ask: BaseAsk, from: Into, onwords?: (code: string) => void): () => void {
  const file = 'target' in ask ? embeddedPath(ask.target, from) : null
  if ('target' in ask && file === null) return () => undefined
  const title = file === null ? '' : shownName(nameOf(file))
  return 'code' in ask
    ? mountInTab(BaseBlock, host, { code: ask.code, from, title, onwords })
    : mountInTab(BaseBlock, host, { file, from, title, ...(ask.view ? { view: ask.view } : {}) })
}
interface Held {
  host: HTMLElement
  words: string
  at: string
  stop: () => void
}
export function basesOf(): {
  draw(places: readonly HTMLElement[], text: string, from: Into): void
  stop(): void
} {
  let held: Held[] = []
  const stop = (gone: readonly Held[]) => {
    for (const one of gone) one.stop()
  }
  function draw(places: readonly HTMLElement[], text: string, from: Into) {
    const before = held
    held = []
    for (const place of places) {
      const { baseCode: code, file = '', view = null } = place.dataset
      const words = code === undefined ? `${embeddedPath(file, from) ?? ''}\n${view ?? ''}` : fenceWords(code)
      const at = `${placeKey(from)}\n${code === undefined ? 'file' : String(fenceAt(text, code) !== null)}`
      const same = before.findIndex(
        (one) => one.words === words && one.at === at && (one.host === place || !places.includes(one.host)),
      )
      const [known] = same < 0 ? [] : before.splice(same, 1)
      if (known) {
        held.push(known)
        if (known.host === place) continue
        Object.assign(known.host.dataset, place.dataset)
        if (place.parentElement) placeBefore(place.parentElement, known.host, place)
        place.remove()
        continue
      }
      const host = document.createElement(code === undefined ? 'div' : 'figure')
      if (code !== undefined) host.className = place.className
      Object.assign(host.dataset, place.dataset)
      place.replaceWith(host)
      const now: Held = { host, words, at, stop: () => undefined }
      held.push(now)
      now.stop = mountBase(host, code === undefined ? { target: file, view } : { code }, from, (next) => {
        now.words = fenceWords(next)
        host.dataset.baseCode = next
      })
    }
    stop(before)
  }
  return { draw, stop: () => stop(held.splice(0)) }
}
