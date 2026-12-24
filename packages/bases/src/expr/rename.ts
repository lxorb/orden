import { isMap, isScalar, isSeq, parseDocument } from 'yaml'
import { bare, readsAsNumber } from '../plain'
import { member } from '../rollup'
import { type Node, parseExpression } from './parse'

type Span = [at: number, end: number, words: string]
const COMPARE = new Set(['==', '!=', '<', '>', '<=', '>='])
const CONTAINS = new Set(['contains', 'containsAll', 'containsAny'])
const isNamed = (node: Node, name: string) => node.type === 'name' && node.name === name
const insideOf = (node: Node): Node[] =>
  Object.values(node)
    .flat(2)
    .filter((one): one is Node => typeof one === 'object' && one !== null)
function respelled(source: string, spansAt: (node: Node) => Span[]): string {
  const within = (node: Node): Span[] => [...spansAt(node), ...insideOf(node).flatMap(within)]
  let spans: Span[]
  try {
    spans = within(parseExpression(source))
  } catch {
    return source
  }
  return spans
    .sort((one, other) => other[0] - one[0])
    .reduce((text, [at, end, words]) => text.slice(0, at) + words + text.slice(end), source)
}
function comparedWith(node: Node, is: (side: Node) => boolean): Node[] {
  if (node.type !== 'binary' || !COMPARE.has(node.op)) return []
  return is(node.left) ? [node.right] : is(node.right) ? [node.left] : []
}
export function renamedLiteral(source: string, property: string, from: string, to: string): string {
  const name = bare(property)
  const reads = (node: Node): boolean => {
    if (node.type === 'member') return node.name === name && isNamed(node.object, 'note')
    if (node.type !== 'index') return isNamed(node, name)
    return node.index.type === 'literal' && node.index.value === name && isNamed(node.object, 'note')
  }
  const spelled = (node: Node): Span[] => {
    if (node.type === 'list') return node.items.flatMap(spelled)
    if (node.type !== 'literal' || node.value === null || String(node.value) !== from) return []
    return [[node.at, node.end, typeof node.value === 'number' && readsAsNumber(to) ? to : JSON.stringify(to)]]
  }
  return respelled(source, (node) => {
    const beside = comparedWith(node, reads)
    if (node.type === 'call' && node.callee.type === 'member' && CONTAINS.has(node.callee.name)) {
      const { object } = node.callee
      if (reads(object)) beside.push(...node.args)
      else if (node.args.some(reads)) beside.push(object)
    }
    return beside.flatMap(spelled)
  })
}
export const renamedFormula = (source: string, from: string, to: string): string =>
  respelled(source, (node) => {
    if ((node.type !== 'member' && node.type !== 'index') || !isNamed(node.object, 'formula')) return []
    if (node.type === 'member')
      return node.name === from ? [[source.lastIndexOf('.', node.at), node.at + from.length, member('', to)]] : []
    const { index } = node
    return index.type === 'literal' && index.value === from ? [[index.at, index.end, JSON.stringify(to)]] : []
  })
type Stepping = (path: string) => string
const unmoved: Stepping = (path) => path
export function placedUnder(source: string, under: string, moved = unmoved): string {
  const folder = under.replace(/^\/+|\/+$/g, '')
  const isPlace = (node: Node) =>
    node.type === 'member' && (node.name === 'folder' || node.name === 'path') && isNamed(node.object, 'file')
  return respelled(source, (node) => {
    const places = comparedWith(node, isPlace)
    if (node.type === 'call' && node.callee.type === 'member') {
      const { name, object } = node.callee
      if ((name === 'inFolder' && isNamed(object, 'file')) || (name === 'startsWith' && isPlace(object)))
        places.push(...node.args.slice(0, 1))
    }
    return places.flatMap((place): Span[] => {
      if (place.type !== 'literal' || typeof place.value !== 'string') return []
      const written = place.value.replace(/^\/+/, '')
      const now = moved(written)
      if (!folder && now === written) return []
      return [[place.at, place.end, JSON.stringify(folder && now ? `${folder}/${now}` : folder || now)]]
    })
  })
}
export function baseUnder(yaml: string, under: string, moved = unmoved): string {
  const document = parseDocument(yaml)
  if (document.errors.length || !isMap(document.contents)) return yaml
  let changes = 0
  const follow = (node: unknown): void => {
    if (isScalar(node) && typeof node.value === 'string') {
      const placed = placedUnder(node.value, under, moved)
      if (placed !== node.value) changes++
      node.value = placed
    } else if (isSeq(node)) node.items.forEach(follow)
    else if (isMap(node)) for (const { value } of node.items) follow(value)
  }
  follow(document.contents.get('filters', true))
  follow(document.contents.get('formulas', true))
  const views = document.contents.get('views', true)
  if (isSeq(views)) for (const view of views.items) if (isMap(view)) follow(view.get('filters', true))
  return changes ? document.toString({ lineWidth: 0 }) : yaml
}
