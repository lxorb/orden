import { inMatter, trimmed, valueAt } from '@orden/markdown/values'
import * as Y from 'yjs'

const BEFORE = /(^|\n)[\s>]*([-*+]|\d+[.)])[ \t]+\[$/
const AFTER = /^\](\s|$)/
const LEAD = 64
type Way = 'left' | 'right'
type Come = (item: Y.Item) => boolean
const said = (item: Y.Item): string =>
  item.deleted || !item.countable ? '' : item.content instanceof Y.ContentString ? item.content.str : '\n'
function beside(item: Y.Item, way: Way, most: number): string {
  let words = ''
  for (let at = item[way]; at && words.length < most; at = at[way]) {
    words = way === 'left' ? said(at) + words : words + said(at)
  }
  return words
}
function reach(mine: Y.Item, come: Come): Y.Item[] {
  const reached = [mine]
  let origin = mine.origin
  for (let at = mine.left; at; at = at.left) {
    if (Y.compareIDs(at.lastId, origin)) {
      if (!at.deleted || !come(at)) break
      origin = at.origin
    } else if (said(at)) reached.unshift(at)
  }
  for (let at = mine.right; at && !Y.compareIDs(at.id, mine.rightOrigin); at = at.right) if (said(at)) reached.push(at)
  return reached
}
function isBox(cell: readonly Y.Item[]): boolean {
  const [first, last] = [cell[0], cell.at(-1)]
  if (!first || !last || !cell.every((one) => /^[^[\]\n]$/.test(said(one)))) return false
  return BEFORE.test(beside(first, 'left', LEAD)) && AFTER.test(beside(last, 'right', 2))
}
const KEYED = /^([^\s#-][^\n]*?):(?: [^\n]*)?\n$/
function keysIn(cell: readonly Y.Item[], come: Come): (string | undefined)[] {
  const runs: Y.Item[][] = []
  for (const one of cell) {
    const last = runs.at(-1)
    if (last?.[0] && come(last[0]) === come(one)) last.push(one)
    else runs.push([one])
  }
  return runs.flatMap((run) => run.map(() => KEYED.exec(run.map(said).join(''))?.[1]))
}
function overwritten(cell: readonly Y.Item[], mine: Y.Item, come: Come): Y.Item[] {
  const [first, last] = [cell[0], cell.at(-1)]
  if (!first || !last) return []
  const region = cell.map(said).join('')
  const before = beside(first, 'left', Infinity)
  const text = before + region + beside(last, 'right', Infinity)
  const all = { from: before.length, to: before.length + region.length }
  if (!inMatter(text, all)) return []
  const keys = keysIn(cell, come)
  const key = keys[cell.indexOf(mine)]
  if (key) return cell.filter((_, at) => keys[at] === key)
  const written = trimmed(text, all)
  const value = valueAt(text, written)
  return value?.from === written.from && value.to === written.to ? [...cell] : []
}
export function oneWriting(turn: Y.Transaction): boolean {
  const { store } = turn.doc
  const come: Come = ({ id }) => id.clock >= (turn.beforeState.get(id.client) ?? 0)
  let ruled = false
  for (const [client, items] of store.clients) {
    const from = turn.beforeState.get(client) ?? 0
    if (from >= Y.getState(store, client)) continue
    for (const mine of items.slice(Y.findIndexSS(items, from))) {
      if (!(mine instanceof Y.Item) || mine.parentSub !== null || !said(mine)) continue
      const cell = reach(mine, come)
      if (cell.every(come)) continue
      for (const one of isBox(cell) ? cell : overwritten(cell, mine, come)) {
        if (come(one)) continue
        one.delete(turn)
        ruled = true
      }
    }
  }
  return ruled
}
