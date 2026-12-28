import { leadOf } from '@orden/markdown/lead'
import * as Y from 'yjs'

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
  const before = beside(first, 'left', LEAD).split('\n').at(-1) ?? ''
  const { marker, item } = leadOf(before)
  return marker !== '' && before.slice(item) === '[' && AFTER.test(beside(last, 'right', 2))
}
export function oneMark(turn: Y.Transaction): boolean {
  const { store } = turn.doc
  const come: Come = ({ id }) => id.clock >= (turn.beforeState.get(id.client) ?? 0)
  let ruled = false
  for (const [client, items] of store.clients) {
    const from = turn.beforeState.get(client) ?? 0
    if (from >= Y.getState(store, client)) continue
    for (const mine of items.slice(Y.findIndexSS(items, from))) {
      if (!(mine instanceof Y.Item) || mine.parentSub !== null || !said(mine)) continue
      const cell = reach(mine, come)
      if (cell.every(come) || !isBox(cell)) continue
      for (const one of cell) {
        if (come(one)) continue
        one.delete(turn)
        ruled = true
      }
    }
  }
  return ruled
}
