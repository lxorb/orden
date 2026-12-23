import { isMap, isScalar, isSeq, parseDocument } from 'yaml'
import { bare, readsAsNumber } from '../plain'
import { member } from '../rollup'
import { type Node, parseExpression } from './parse'

const COMPARE = new Set(['==', '!=', '<', '>', '<=', '>='])
const CONTAINS = new Set(['contains', 'containsAll', 'containsAny'])
function reads(node: Node, name: string): boolean {
  if (node.type === 'name') return node.name === name
  if (node.type === 'member') return node.name === name && isNote(node.object)
  if (node.type === 'index') return node.index.type === 'literal' && node.index.value === name && isNote(node.object)
  return false
}
const isNote = (node: Node) => node.type === 'name' && node.name === 'note'
export function renamedLiteral(source: string, property: string, from: string, to: string): string {
  const name = bare(property)
  let tree: Node
  try {
    tree = parseExpression(source)
  } catch {
    return source
  }
  const spans: Span[] = []
  const take = (node: Node) => {
    if (node.type === 'list') node.items.forEach(take)
    else if (node.type === 'literal' && node.value !== null && String(node.value) === from)
      spans.push([node.at, node.end, typeof node.value === 'number' && readsAsNumber(to) ? to : JSON.stringify(to)])
  }
  const walk = (node: Node): void => {
    if (node.type === 'binary' && COMPARE.has(node.op)) {
      if (reads(node.left, name)) take(node.right)
      else if (reads(node.right, name)) take(node.left)
    }
    if (node.type === 'call' && node.callee.type === 'member' && CONTAINS.has(node.callee.name)) {
      const { object } = node.callee
      if (reads(object, name)) node.args.forEach(take)
      else if (node.args.some((one) => reads(one, name))) take(object)
    }
    children(node).forEach(walk)
  }
  walk(tree)
  return respelled(source, spans)
}
export function renamedFormula(source: string, from: string, to: string): string {
  let tree: Node
  try {
    tree = parseExpression(source)
  } catch {
    return source
  }
  const spans: Span[] = []
  const walk = (node: Node): void => {
    if ((node.type === 'member' || node.type === 'index') && isFormula(node.object)) {
      if (node.type === 'member' && node.name === from)
        spans.push([source.lastIndexOf('.', node.at), node.at + from.length, member('', to)])
      if (node.type === 'index' && node.index.type === 'literal' && node.index.value === from)
        spans.push([node.index.at, node.index.end, JSON.stringify(to)])
    }
    children(node).forEach(walk)
  }
  walk(tree)
  return respelled(source, spans)
}
const isFormula = (node: Node) => node.type === 'name' && node.name === 'formula'
type Span = [at: number, end: number, words: string]
const respelled = (source: string, spans: Span[]): string =>
  spans
    .sort((one, other) => other[0] - one[0])
    .reduce((text, [at, end, words]) => text.slice(0, at) + words + text.slice(end), source)
const PLACES = new Set(['folder', 'path'])
const isFile = (node: Node) => node.type === 'name' && node.name === 'file'
const isPlace = (node: Node) => node.type === 'member' && PLACES.has(node.name) && isFile(node.object)
function children(node: Node): Node[] {
  switch (node.type) {
    case 'binary':
    case 'logical':
      return [node.left, node.right]
    case 'call':
      return [node.callee, ...node.args]
    case 'unary':
      return [node.argument]
    case 'member':
      return [node.object]
    case 'index':
      return [node.object, node.index]
    case 'list':
      return node.items
    case 'object':
      return node.entries.map(([, value]) => value)
    case 'literal':
    case 'regex':
    case 'name':
      return []
  }
}
function placeLiterals(node: Node): Node[] {
  const named: Node[] = []
  if (node.type === 'binary' && COMPARE.has(node.op)) {
    if (isPlace(node.left)) named.push(node.right)
    else if (isPlace(node.right)) named.push(node.left)
  }
  if (node.type === 'call' && node.callee.type === 'member') {
    const { name, object } = node.callee
    if ((name === 'inFolder' && isFile(object)) || (name === 'startsWith' && isPlace(object)))
      named.push(...node.args.slice(0, 1))
  }
  return [...named, ...children(node).flatMap(placeLiterals)]
}
type Stepping = (path: string) => string
const unmoved: Stepping = (path) => path
export function placedUnder(source: string, under: string, moved = unmoved): string {
  const folder = under.replace(/^\/+|\/+$/g, '')
  let tree: Node
  try {
    tree = parseExpression(source)
  } catch {
    return source
  }
  const spans = placeLiterals(tree).flatMap((node): Span[] => {
    if (node.type !== 'literal' || typeof node.value !== 'string') return []
    const written = node.value.replace(/^\/+/, '')
    const now = moved(written)
    if (!folder && now === written) return []
    return [[node.at, node.end, JSON.stringify(folder ? (now ? `${folder}/${now}` : folder) : now)]]
  })
  return respelled(source, spans)
}
export function baseUnder(yaml: string, under: string, moved = unmoved): string {
  const document = parseDocument(yaml)
  if (document.errors.length || !isMap(document.contents)) return yaml
  const follow = (node: unknown): number => {
    if (isScalar(node) && typeof node.value === 'string') {
      const placed = placedUnder(node.value, under, moved)
      if (placed === node.value) return 0
      node.value = placed
      return 1
    }
    if (isSeq(node)) return node.items.reduce((sum: number, one) => sum + follow(one), 0)
    if (isMap(node)) return node.items.reduce((sum: number, pair) => sum + follow(pair.value), 0)
    return 0
  }
  const views = document.contents.get('views', true)
  const expressions = [
    document.contents.get('filters', true),
    document.contents.get('formulas', true),
    ...(isSeq(views) ? views.items.map((view) => (isMap(view) ? view.get('filters', true) : null)) : []),
  ]
  const changed = expressions.reduce((sum: number, one) => sum + follow(one), 0)
  return changed ? document.toString({ lineWidth: 0 }) : yaml
}
