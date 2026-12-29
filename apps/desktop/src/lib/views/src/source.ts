import { drawnFences, readBase, type Row, writeBase } from '@orden/bases'
import { type Into, pathOf } from '@orden/contracts'
import { links } from '../../link-index/src/api'
import { rows } from '../../rows/src/api'
import { insideSpace, samePath, quietly } from '../../platform/src/api'
import { noteText, replaceInNotes, workspace } from '../../workspace/src/api'
import type { Shown, Source } from './live.svelte'

export function rowAt(path: Into): Row | undefined {
  return typeof path === 'string' ? rows.at(path).find((one) => one.kind === 'note') : undefined
}
async function rewritten(path: string, after: (now: string) => string | null): Promise<boolean> {
  let same = false
  const make = (now: string) => {
    const next = after(now)
    same = next === now
    return same ? null : next
  }
  return (await replaceInNotes(workspace, [{ path, make }], { anyFile: true })) > 0 || same
}
const watchFile = (path: string) => (changed: () => void) =>
  links.hearSaves((saved) => {
    if (samePath(saved, path)) changed()
  })
export function fileSource(path: string, view?: string, self?: () => Row | undefined): Source {
  return {
    scope: workspace.rootAround(path),
    from: path,
    view,
    ...(self ? { self } : {}),
    async load() {
      const text = await noteText(workspace, path)
      if (text === null) throw new Error('no such base')
      return readBase(text)
    },
    change: (edit) =>
      rewritten(path, (now) => {
        const made = edit(readBase(now))
        return made && writeBase(made, now)
      }),
    watch: watchFile(path),
  }
}
export const fenceWords = (words: string) => words.replace(/\r/g, '').trimEnd()
export function fenceAt(text: string, code: string): { from: number; to: number } | null {
  const wanted = fenceWords(code)
  const same = drawnFences(text).filter((one) => fenceWords(one.words) === wanted)
  const [only] = same
  return only?.margin && same.length === 1 ? { from: only.from, to: only.to } : null
}
const fenceViews = new Map<string, Shown>()
const KEPT_PLACES = 200
function remember(key: string, place: Shown) {
  fenceViews.delete(key)
  fenceViews.set(key, place)
  for (const old of fenceViews.keys()) {
    if (fenceViews.size <= KEPT_PLACES) break
    fenceViews.delete(old)
  }
}
const fenceKey = (path: string, words: string) => `${path}\n${words.replace(/\s+$/, '')}`
export function fenceSource(code: string, from: Into, onwords?: (code: string) => void): Source {
  const path = pathOf(from)
  let words = code
  let shown = path === null ? undefined : fenceViews.get(fenceKey(path, code))
  let fixed = true
  return {
    scope: workspace.rootAround(from),
    from,
    fixed: () => fixed,
    self: () => rowAt(from),
    shown: () => shown,
    keep(now) {
      shown = now
      if (path !== null) remember(fenceKey(path, words), now)
    },
    async load() {
      const text = path === null ? null : await noteText(workspace, path).catch(quietly)
      fixed = !text || fenceAt(text, words) === null
      return readBase(words)
    },
    async change(edit) {
      if (path === null) return false
      let next = words
      const wrote = await rewritten(path, (now) => {
        const at = fenceAt(now, words)
        const made = at && edit(readBase(words))
        if (!made) return null
        next = writeBase(made, words)
        if (next === words) return now
        if (shown) remember(fenceKey(path, next), shown)
        return now.slice(0, at.from) + (next.endsWith('\n') ? next : `${next}\n`) + now.slice(at.to)
      })
      if (!wrote) return false
      words = next
      onwords?.(next)
      return true
    },
  }
}
export function embeddedPath(target: string, from: Into): string | null {
  const root = links.topOf(from)
  if (root === null) return null
  const plain = target.split('#')[0] ?? target
  const found = links.targetOf(from, { kind: 'wikilink', target: plain })
  return found === null ? null : insideSpace(root, found)
}
